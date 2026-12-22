/**
 * Scores link reading on the saved pages of `evaluation/extraction/`.
 *
 *   npx tsx --env-file=<path to the server .env> scripts/evaluate-extraction.ts \
 *     [--set tune|final|all] [--mode gemini|combined|both] [--only name,name] [--pause-ms 4000] \
 *     [--save runs/tune-0.json]
 *   npx tsx scripts/evaluate-extraction.ts --from runs/tune-0.json [--mode gemini|combined|both] [--only name,name]
 *
 * Or `npm run evaluate:extraction -- <the same options>`. It reads GEMINI_API_KEY,
 * GEMINI_MODEL_PRIMARY and GEMINI_MODEL_FALLBACK from the environment, and never prints the key.
 * It asks Gemini once for each page and uses that one answer for both modes:
 *
 *   gemini    Gemini alone: `buildDraft` without the site's own job data.
 *   combined  What the worker does: `readJobPage`, where the site's job data wins.
 *
 * `--save <file>` writes the raw Gemini result, the seconds and any failure kind of each page to
 * that file after every page. A relative path is under `evaluation/extraction/`, so the usual
 * value is `runs/<name>.json`. If the file already has pages, their entries are kept (or replaced
 * when the same page runs again), so a stopped run can go on with `--only` and the same file.
 * `--from <file>` scores a saved run without calling Gemini or needing a key.
 *
 * The default set is `tune`. The `final` pages are for the last check only.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ExtractionErrorCode } from '../src/modules/extraction/extraction.model.js';
import { extractFromHtml } from '../src/modules/extraction/extractors.js';
import type { PageExtraction } from '../src/modules/extraction/extractors.js';
import {
  createGeminiExtractor,
  describeGeminiEvent,
  type GeminiExtractor,
  type GeminiFailureReason,
  type GeminiTransport,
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
  tallySkillsFound,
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
  save: string | null;
  from: string | null;
}

/** One page in a saved run. The raw Gemini result is enough to score the page again. */
interface SavedPage {
  name: string;
  /** The JobReadResult, or null when the page was not sent to Gemini. */
  result: JobReadResult | null;
  /** Seconds the page took. */
  seconds: number;
  /** Why Gemini failed, when it did. */
  failureKind: GeminiFailureReason | null;
  /** Why the worker refused the page, when it did. */
  refusal: ExtractionErrorCode | null;
  /** How many requests were sent to Gemini for this page. */
  calls: number;
}

interface SavedRun {
  format: 1;
  savedAt: string;
  set: string;
  modes: Mode[];
  models: string[];
  pages: SavedPage[];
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
  const known = ['set', 'mode', 'only', 'pause-ms', 'save', 'from'];
  const values = new Map<string, string>();
  for (let index = 0; index < argv.length; index += 2) {
    const flag = argv[index];
    const value = argv[index + 1];
    if (flag === undefined || !flag.startsWith('--') || value === undefined) {
      fail(`Unknown or incomplete option "${flag ?? ''}". Options: --set, --mode, --only, --pause-ms, --save, --from.`);
    }
    values.set(flag.slice(2), value);
  }
  for (const name of values.keys()) {
    if (!known.includes(name)) {
      fail(`Unknown option "--${name}". Options: --set, --mode, --only, --pause-ms, --save, --from.`);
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
  const save = values.get('save') ?? null;
  const from = values.get('from') ?? null;
  if (save === '') {
    fail('--save needs a file path.');
  }
  if (from === '') {
    fail('--from needs a file path.');
  }
  if (save !== null && from !== null) {
    fail('Use --save or --from, not both.');
  }
  return {
    set,
    modes: mode === 'both' ? ['gemini', 'combined'] : [mode],
    only: only ? only.split(',').map((name) => name.trim()) : null,
    pauseMs,
    save,
    from,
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
  return { html, page: posting.linkedIn ? extractFromLinkedIn(html) : extractFromHtml(html, posting.url) };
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

// --- saved runs -------------------------------------------------------------------------------

function resolveRunPath(file: string): string {
  return isAbsolute(file) ? file : join(EVALUATION_DIR, file);
}

function isSavedResult(value: unknown): value is JobReadResult {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  return typeof (value as Record<string, unknown>).ok === 'boolean';
}

function isSavedRun(value: unknown): value is SavedRun {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const run = value as Record<string, unknown>;
  if (!Array.isArray(run.pages) || !Array.isArray(run.models) || !run.models.every((model: unknown) => typeof model === 'string')) {
    return false;
  }
  return run.pages.every((page: unknown) => {
    if (typeof page !== 'object' || page === null) {
      return false;
    }
    const entry = page as Record<string, unknown>;
    return typeof entry.name === 'string' && typeof entry.seconds === 'number' && (entry.result === null || isSavedResult(entry.result));
  });
}

function readSavedFile(path: string): SavedRun {
  const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'));
  if (!isSavedRun(parsed)) {
    throw new Error('the file is not a saved run');
  }
  return parsed;
}

/** Starts a saved run, keeping the pages an earlier run wrote to the same file. */
function startSavedRun(savePath: string, options: Options, models: readonly string[]): SavedRun {
  mkdirSync(dirname(savePath), { recursive: true });
  const earlier = existsSync(savePath) ? readSavedFile(savePath) : null;
  return {
    format: 1,
    savedAt: new Date().toISOString(),
    set: options.only ? 'chosen by --only' : options.set,
    modes: options.modes,
    models: [...models],
    pages: earlier?.pages ?? [],
  };
}

function writeSavedRun(path: string, saved: SavedRun): void {
  saved.savedAt = new Date().toISOString();
  writeFileSync(path, `${JSON.stringify(saved, null, 2)}\n`, 'utf8');
}

/** Replaces or adds one page and writes the file at once, so a stop loses nothing. */
function recordSavedPage(path: string, saved: SavedRun, page: SavedPage): void {
  const index = saved.pages.findIndex((entry) => entry.name === page.name);
  if (index === -1) {
    saved.pages.push(page);
  } else {
    saved.pages[index] = page;
  }
  writeSavedRun(path, saved);
}

function createCountingTransport(inner: GeminiTransport): { transport: GeminiTransport; count: () => number } {
  let calls = 0;
  const transport: GeminiTransport = {
    generate(request) {
      calls += 1;
      return inner.generate(request);
    },
  };
  return { transport, count: () => calls };
}

async function runPostings(
  postings: readonly Posting[],
  options: Options,
  ai: GeminiExtractor,
  countCalls: () => number,
  save: { path: string; state: SavedRun } | null,
): Promise<{ runs: PageRun[]; stoppedBy: string | null }> {
  const runs: PageRun[] = [];
  for (const [index, posting] of postings.entries()) {
    const startedAt = Date.now();
    const callsBefore = countCalls();
    const { html, page } = readPage(posting);
    const recorder = createRecordingExtractor(ai);
    const read = await readJobPage({ html, url: posting.url, isLinkedIn: posting.linkedIn, ai: recorder });
    const seconds = Math.round((Date.now() - startedAt) / 10) / 100;
    const raw = recorder.answer();
    const combined: Outcome = read.ok ? { kind: 'draft', draft: read.data } : { kind: 'refused', code: read.code };
    const outcomes: PageRun['outcomes'] = {};
    if (options.modes.includes('combined')) {
      outcomes.combined = combined;
    }
    if (options.modes.includes('gemini')) {
      outcomes.gemini = geminiOnlyOutcome(page, raw, combined);
    }
    const usedGemini = raw !== null;
    runs.push({ posting, outcomes, usedGemini });
    if (save) {
      recordSavedPage(save.path, save.state, {
        name: posting.name,
        result: raw,
        seconds,
        failureKind: raw !== null && !raw.ok ? raw.reason : null,
        refusal: read.ok ? null : read.code,
        calls: countCalls() - callsBefore,
      });
    }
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

/** Scores one page again from its saved Gemini result, without calling Gemini. */
async function replaySavedPage(posting: Posting, saved: SavedPage): Promise<Partial<Record<Mode, Outcome>>> {
  const { html, page } = readPage(posting);
  const replay: GeminiExtractor = {
    extract(): Promise<JobReadResult> {
      if (saved.result === null) {
        return Promise.reject(new Error(`${posting.name} has no saved Gemini result, but reading the page asked for one.`));
      }
      return Promise.resolve(saved.result);
    },
  };
  const read = await readJobPage({ html, url: posting.url, isLinkedIn: posting.linkedIn, ai: replay });
  const combined: Outcome = read.ok ? { kind: 'draft', draft: read.data } : { kind: 'refused', code: read.code };
  return {
    combined,
    gemini: geminiOnlyOutcome(page, saved.result, combined),
  };
}

async function scoreFromFile(options: Options, file: string): Promise<void> {
  const path = resolveRunPath(file);
  let saved: SavedRun;
  try {
    saved = readSavedFile(path);
  } catch (error) {
    fail(`Cannot read the saved run ${path}: ${error instanceof Error ? error.message : 'unknown error'}`);
  }
  const all = JSON.parse(readFileSync(join(EVALUATION_DIR, 'postings.json'), 'utf8')) as Posting[];
  const postingsByName = new Map(all.map((posting) => [posting.name, posting]));
  const unknown = saved.pages.filter((page) => !postingsByName.has(page.name)).map((page) => page.name);
  if (unknown.length > 0) {
    fail(`The saved run has pages that are not in postings.json: ${unknown.join(', ')}.`);
  }
  let pages = saved.pages;
  if (options.only) {
    const known = new Set(pages.map((page) => page.name));
    const missing = options.only.filter((name) => !known.has(name));
    if (missing.length > 0) {
      fail(`No such page in the saved run: ${missing.join(', ')}`);
    }
    pages = pages.filter((page) => options.only?.includes(page.name));
  }
  const models = saved.models.length > 0 ? saved.models.join(', ') : 'not recorded';
  console.log(`Saved run: ${path}. Pages: ${String(pages.length)}. Models: ${models}. Modes: ${options.modes.join(', ')}.`);
  const runs: PageRun[] = [];
  for (const savedPage of pages) {
    const posting = postingsByName.get(savedPage.name);
    if (!posting) {
      continue;
    }
    const outcomes = await replaySavedPage(posting, savedPage);
    runs.push({ posting, outcomes, usedGemini: savedPage.result !== null });
  }
  for (const mode of options.modes) {
    report(mode, runs);
  }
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
  const skillsFound = tallySkillsFound(scored.map((entry) => entry.scores));
  console.log(`\nSkills found: ${String(skillsFound.found)} of ${String(skillsFound.total)} stated`);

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
  if (options.from !== null) {
    await scoreFromFile(options, options.from);
    return;
  }
  const apiKey = process.env.GEMINI_API_KEY?.trim() ?? '';
  const models = loadGeminiModels(process.env);
  if (apiKey === '' || models.length === 0) {
    fail('Set GEMINI_API_KEY and GEMINI_MODEL_PRIMARY (and optionally GEMINI_MODEL_FALLBACK), for example with --env-file.');
  }
  const postings = loadPostings(options);
  console.log(`Pages: ${String(postings.length)} (set ${options.only ? 'chosen by --only' : options.set}). Models: ${models.join(', ')}. Modes: ${options.modes.join(', ')}.`);

  let save: { path: string; state: SavedRun } | null = null;
  if (options.save !== null) {
    const path = resolveRunPath(options.save);
    try {
      save = { path, state: startSavedRun(path, options, models) };
      writeSavedRun(path, save.state);
    } catch (error) {
      fail(`Cannot write the saved run ${path}: ${error instanceof Error ? error.message : 'unknown error'}`);
    }
  }
  const counting = createCountingTransport(createGeminiTransport(apiKey));
  const ai = createGeminiExtractor({
    transport: counting.transport,
    models,
    onEvent: (event) => console.log(`  Gemini: ${describeGeminiEvent(event)}`),
  });
  const { runs, stoppedBy } = await runPostings(postings, options, ai, counting.count, save);
  for (const mode of options.modes) {
    report(mode, runs);
  }
  console.log(`\nGemini calls: ${String(counting.count())}`);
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
