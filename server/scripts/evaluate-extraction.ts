/**
 * Scores link reading on the saved pages of `evaluation/extraction/`.
 *
 *   npx tsx --env-file=<path to the server .env> scripts/evaluate-extraction.ts \
 *     [--set tune|final|all] [--mode gemini|combined|both] [--only name,name] [--pause-ms 4000]
 *
 * Or `npm run evaluate:extraction -- <the same options>`. It reads GEMINI_API_KEY,
 * GEMINI_MODEL_PRIMARY and GEMINI_MODEL_FALLBACK from the environment, and never prints the key.
 * It asks Gemini once for each page and uses that one answer for both modes:
 *
 *   gemini    Gemini alone: `buildDraft` without the site's own job data.
 *   combined  What the worker does: `readJobPage`, where the site's job data wins.
 *
 * The default set is `tune`. The `final` pages are for the last check only.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ExtractionErrorCode } from '../src/modules/extraction/extraction.model.js';
import { extractFromHtml } from '../src/modules/extraction/extractors.js';
import type { PageExtraction } from '../src/modules/extraction/extractors.js';
import {
  createGeminiExtractor,
  type GeminiExtractor,
  type JobReadResult,
} from '../src/modules/extraction/gemini.client.js';
import { extractFromLinkedIn } from '../src/modules/extraction/linkedin-extractor.js';
import { buildDraft, readJobPage } from '../src/modules/extraction/read-job-page.js';
import { loadGeminiModels } from '../src/modules/ai/gemini.config.js';
import { createGeminiTransport } from '../src/modules/ai/gemini.transport.js';
import {
  FIELD_NAMES,
  scorePosting,
  tallyScores,
  type DraftFields,
  type FieldScore,
  type Posting,
} from './extraction-score.js';

type Mode = 'gemini' | 'combined';
type SetChoice = 'tune' | 'final' | 'all';
type Outcome = { kind: 'draft'; draft: DraftFields } | { kind: 'refused'; code: ExtractionErrorCode };

interface Options {
  set: SetChoice;
  modes: Mode[];
  only: string[] | null;
  pauseMs: number;
}

const here = dirname(fileURLToPath(import.meta.url));
const EVALUATION_DIR = join(here, '..', 'evaluation', 'extraction');
const DEFAULT_PAUSE_MS = 4_000;
/** What the worker answers for each kind of page that is not one job. */
const EXPECTED_REFUSAL: Record<Exclude<Posting['kind'], 'ONE_JOB'>, ExtractionErrorCode> = {
  JOB_LIST: 'JOB_LIST',
  NO_JOB: 'NOTHING_EXTRACTED',
};
const EMPTY_DRAFT: DraftFields = {
  title: null,
  company: null,
  location: null,
  employmentType: null,
  experience: null,
  salary: null,
  internshipDuration: null,
  skills: [],
  closingDate: null,
};

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function parseOptions(argv: readonly string[]): Options {
  const values = new Map<string, string>();
  for (let index = 0; index < argv.length; index += 2) {
    const flag = argv[index];
    const value = argv[index + 1];
    if (flag === undefined || !flag.startsWith('--') || value === undefined) {
      fail(`Unknown or incomplete option "${flag ?? ''}". Options: --set, --mode, --only, --pause-ms.`);
    }
    values.set(flag.slice(2), value);
  }
  for (const name of values.keys()) {
    if (!['set', 'mode', 'only', 'pause-ms'].includes(name)) {
      fail(`Unknown option "--${name}". Options: --set, --mode, --only, --pause-ms.`);
    }
  }
  const set = values.get('set') ?? 'tune';
  if (set !== 'tune' && set !== 'final' && set !== 'all') {
    fail('--set must be tune, final or all.');
  }
  const mode = values.get('mode') ?? 'both';
  if (mode !== 'gemini' && mode !== 'combined' && mode !== 'both') {
    fail('--mode must be gemini, combined or both.');
  }
  const pauseMs = Number(values.get('pause-ms') ?? DEFAULT_PAUSE_MS);
  if (!Number.isInteger(pauseMs) || pauseMs < 0) {
    fail('--pause-ms must be a whole number of milliseconds.');
  }
  const only = values.get('only');
  return {
    set,
    modes: mode === 'both' ? ['gemini', 'combined'] : [mode],
    only: only ? only.split(',').map((name) => name.trim()) : null,
    pauseMs,
  };
}

function loadPostings(options: Options): Posting[] {
  const all = JSON.parse(readFileSync(join(EVALUATION_DIR, 'postings.json'), 'utf8')) as Posting[];
  if (options.only) {
    const unknown = options.only.filter((name) => !all.some((posting) => posting.name === name));
    if (unknown.length > 0) {
      fail(`No such page in postings.json: ${unknown.join(', ')}`);
    }
    return all.filter((posting) => options.only?.includes(posting.name));
  }
  return options.set === 'all' ? all : all.filter((posting) => posting.set === options.set);
}

function readPage(posting: Posting): { html: string; page: PageExtraction | null } {
  const html = readFileSync(join(EVALUATION_DIR, 'pages', `${posting.name}.html`), 'utf8');
  return { html, page: posting.linkedIn ? extractFromLinkedIn(html) : extractFromHtml(html) };
}

/** Asks Gemini once for each content and replays the answer after that. */
function createRecordingExtractor(inner: GeminiExtractor): GeminiExtractor & { answer: () => JobReadResult | null } {
  let recorded: JobReadResult | null = null;
  return {
    async extract(content: string): Promise<JobReadResult> {
      recorded ??= await inner.extract(content);
      return recorded;
    },
    answer: () => recorded,
  };
}

function refusalOf(reading: JobReadResult | null, fallback: ExtractionErrorCode): ExtractionErrorCode {
  if (reading === null) {
    return fallback;
  }
  if (!reading.ok) {
    return reading.reason === 'RATE_LIMIT' ? 'RATE_LIMITED' : reading.reason === 'AUTH' ? 'AI_KEY_REJECTED' : 'AI_UNAVAILABLE';
  }
  return reading.reading.pageKind === 'JOB_LIST' ? 'JOB_LIST' : 'NOTHING_EXTRACTED';
}

function geminiOnlyOutcome(page: PageExtraction | null, reading: JobReadResult | null, combined: Outcome): Outcome {
  if (page === null || reading === null) {
    // Nothing was asked: the page was refused before Gemini, as in the worker.
    return combined.kind === 'refused' ? combined : { kind: 'refused', code: 'NOTHING_EXTRACTED' };
  }
  if (!reading.ok || reading.reading.pageKind !== 'ONE_JOB') {
    return { kind: 'refused', code: refusalOf(reading, 'NOTHING_EXTRACTED') };
  }
  return { kind: 'draft', draft: buildDraft({ ...page, jobData: null }, reading.reading) };
}

interface PageRun {
  posting: Posting;
  outcomes: Partial<Record<Mode, Outcome>>;
  usedGemini: boolean;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runPostings(postings: readonly Posting[], options: Options, ai: GeminiExtractor): Promise<{ runs: PageRun[]; stoppedBy: string | null }> {
  const runs: PageRun[] = [];
  for (const [index, posting] of postings.entries()) {
    const { html, page } = readPage(posting);
    const recorder = createRecordingExtractor(ai);
    const read = await readJobPage({ html, isLinkedIn: posting.linkedIn, ai: recorder });
    const combined: Outcome = read.ok ? { kind: 'draft', draft: read.data } : { kind: 'refused', code: read.code };
    const outcomes: PageRun['outcomes'] = {};
    if (options.modes.includes('combined')) {
      outcomes.combined = combined;
    }
    if (options.modes.includes('gemini')) {
      outcomes.gemini = geminiOnlyOutcome(page, recorder.answer(), combined);
    }
    const usedGemini = recorder.answer() !== null;
    runs.push({ posting, outcomes, usedGemini });
    console.log(`[${String(index + 1)}/${String(postings.length)}] ${posting.name}${usedGemini ? '' : ' (not sent to Gemini)'}`);

    if (!read.ok && read.code === 'RATE_LIMITED') {
      return { runs, stoppedBy: `Gemini reported a rate limit after ${posting.name}. Wait, then run again with --only for the rest.` };
    }
    if (!read.ok && read.code === 'AI_KEY_REJECTED') {
      return { runs, stoppedBy: 'Google refused the Gemini API key. Check GEMINI_API_KEY.' };
    }
    if (usedGemini && index < postings.length - 1) {
      await sleep(options.pauseMs);
    }
  }
  return { runs, stoppedBy: null };
}

// --- the report -------------------------------------------------------------------------------

function quote(value: string | null): string {
  return value === null ? 'nothing' : JSON.stringify(value.length > 120 ? `${value.slice(0, 117)}...` : value);
}

function report(mode: Mode, runs: readonly PageRun[]): void {
  const jobRuns = runs.filter((run) => run.posting.kind === 'ONE_JOB' && run.posting.truth !== null && run.outcomes[mode] !== undefined);
  const scored = jobRuns.map((run) => {
    const outcome = run.outcomes[mode];
    const truth = run.posting.truth;
    if (!truth) {
      throw new Error(`${run.posting.name} has no truth`);
    }
    const scores: FieldScore[] = scorePosting(truth, outcome?.kind === 'draft' ? outcome.draft : EMPTY_DRAFT);
    return { run, scores };
  });
  const tally = tallyScores(scored.map((entry) => entry.scores));

  console.log(`\n=== ${mode} : ${String(jobRuns.length)} job pages ===`);
  console.log(`${'field'.padEnd(20)}${'right'.padStart(7)}${'wrong'.padStart(7)}${'missed'.padStart(8)}${'invented'.padStart(10)}${'empty ok'.padStart(10)}`);
  for (const field of FIELD_NAMES) {
    const counts = tally[field];
    console.log(
      `${field.padEnd(20)}${String(counts.right).padStart(7)}${String(counts.wrong).padStart(7)}${String(counts.missed).padStart(8)}${String(counts.invented).padStart(10)}${String(counts.emptyOk).padStart(10)}`,
    );
  }

  console.log('\nWrong and invented values:');
  let listed = 0;
  for (const { run, scores } of scored) {
    for (const score of scores) {
      if (score.result === 'wrong' || score.result === 'invented') {
        listed += 1;
        console.log(`  ${run.posting.name}  ${score.field} ${score.result}: wanted ${quote(score.expected)}, got ${quote(score.actual)}`);
      }
    }
  }
  if (listed === 0) {
    console.log('  none');
  }

  console.log('\nPage kinds:');
  for (const kind of ['ONE_JOB', 'JOB_LIST', 'NO_JOB'] as const) {
    const ofKind = runs.filter((run) => run.posting.kind === kind && run.outcomes[mode] !== undefined);
    const counts = new Map<string, number>();
    for (const run of ofKind) {
      const outcome = run.outcomes[mode];
      const label = outcome?.kind === 'draft' ? 'draft' : (outcome?.code ?? 'none');
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }
    const text = [...counts.entries()].map(([label, count]) => `${label} ${String(count)}`).join(', ');
    console.log(`  ${kind.padEnd(9)}${String(ofKind.length).padStart(3)} pages: ${text || 'none'}`);
  }

  console.log('\nFailures:');
  let failures = 0;
  for (const run of runs) {
    const outcome = run.outcomes[mode];
    if (!outcome) {
      continue;
    }
    if (run.posting.kind === 'ONE_JOB' && outcome.kind === 'refused') {
      failures += 1;
      console.log(`  readable page refused: ${run.posting.name} (${outcome.code})`);
    }
    if (run.posting.kind !== 'ONE_JOB' && outcome.kind === 'draft') {
      failures += 1;
      console.log(`  ${run.posting.kind} page turned into a draft: ${run.posting.name}`);
    }
    if (run.posting.kind !== 'ONE_JOB' && outcome.kind === 'refused' && outcome.code !== EXPECTED_REFUSAL[run.posting.kind]) {
      console.log(`  ${run.posting.name}: refused as ${outcome.code}, not ${EXPECTED_REFUSAL[run.posting.kind]} (no draft, so not a failure)`);
    }
  }
  if (failures === 0) {
    console.log('  none');
  }

  const titles = tally.title;
  const titlePages = titles.right + titles.wrong + titles.missed;
  console.log(`\nTitles right: ${String(titles.right)} of ${String(titlePages)}`);
}

async function main(): Promise<void> {
  const options = parseOptions(process.argv.slice(2));
  const apiKey = process.env.GEMINI_API_KEY?.trim() ?? '';
  const models = loadGeminiModels(process.env);
  if (apiKey === '' || models.length === 0) {
    fail('Set GEMINI_API_KEY and GEMINI_MODEL_PRIMARY (and optionally GEMINI_MODEL_FALLBACK), for example with --env-file.');
  }
  const postings = loadPostings(options);
  console.log(`Pages: ${String(postings.length)} (set ${options.only ? 'chosen by --only' : options.set}). Models: ${models.join(', ')}. Modes: ${options.modes.join(', ')}.`);

  const ai = createGeminiExtractor({ transport: createGeminiTransport(apiKey), models });
  const { runs, stoppedBy } = await runPostings(postings, options, ai);
  for (const mode of options.modes) {
    report(mode, runs);
  }
  if (stoppedBy) {
    console.error(`\nStopped early: ${stoppedBy} Scores above cover ${String(runs.length)} of ${String(postings.length)} pages.`);
    process.exitCode = 2;
  }
}

main().catch((error: unknown) => {
  const key = process.env.GEMINI_API_KEY?.trim() ?? '';
  const message = error instanceof Error ? error.message : 'The evaluation failed.';
  console.error(key === '' ? message : message.replaceAll(key, '[key]'));
  process.exitCode = 1;
});
