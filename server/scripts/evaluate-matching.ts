import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { createGeminiRunner } from '../src/modules/ai/gemini.runner.js';
import { createGeminiTransport } from '../src/modules/ai/gemini.transport.js';
import type { GeminiTransport } from '../src/modules/ai/gemini.types.js';
import { createEmbedder, type Embedder } from '../src/modules/embeddings/embedder.js';
import { DEFAULT_EMBEDDING_MODEL_DIR } from '../src/modules/embeddings/embedding.config.js';
import { similarity } from '../src/modules/embeddings/embeddings.service.js';
import {
  buildJobSearchText,
  buildPreferencesSearchText,
} from '../src/modules/embeddings/search-index.js';
import {
  toJobContent,
  toPreferencesContent,
  type JobContent,
  type PreferencesContent,
} from '../src/modules/matching/matching.content.js';
import {
  MATCHING_BATCH_CALL_TIMEOUT_MS,
  MATCHING_BATCH_MAX_CALLS,
  MATCHING_BATCH_TOTAL_BUDGET_MS,
} from '../src/modules/matching/matching.processor.js';
import {
  chooseQuickReadJobs,
  cleanQuickReadAnswer,
  planQuickReadRequests,
  QUICK_READ_JOBS_PER_RUN,
  QUICK_READ_MAX_OUTPUT_TOKENS,
  quickReadAnswerSchema,
  type QuickReadRating,
  type QuickReadRequestPlan,
} from '../src/modules/matching/matching.quick-read.js';
import {
  rankCandidates,
  type RankingCandidate,
} from '../src/modules/matching/matching.ranking.js';
import { createRelevanceScorer } from '../src/modules/matching/matching.shortlist.js';

const JOB_TYPES = ['FULL_TIME', 'PART_TIME', 'INTERNSHIP', 'CONTRACT'] as const;

const profileSchema = z.object({
  id: z.string().min(1),
  description: z.string().optional(),
  preferences: z.object({
    roles: z.array(z.string()),
    skills: z.array(z.string()),
    experienceYears: z.number().nullable(),
    summary: z.string().nullable(),
    locations: z.array(z.string()),
    jobTypes: z.array(z.enum(JOB_TYPES)),
  }),
});

const jobSchema = z.object({
  id: z.string().min(1),
  title: z.string(),
  company: z.string(),
  description: z.string().nullable(),
  location: z.string().nullable(),
  employmentType: z.string().nullable(),
  experience: z.string().nullable(),
  salary: z.string().nullable().default(null),
  internshipDuration: z.string().nullable().default(null),
  skills: z.array(z.string()),
});

const profilesSchema = z.array(profileSchema);
const jobsSchema = z.array(jobSchema);
const relevanceSchema = z.record(z.string(), z.record(z.string(), z.number().int()));

export type EvaluationProfile = z.infer<typeof profileSchema>;
export type EvaluationJob = z.infer<typeof jobSchema>;
export type EvaluationRelevance = z.infer<typeof relevanceSchema>;

export interface EvaluationSet {
  profiles: EvaluationProfile[];
  jobs: EvaluationJob[];
  relevance: EvaluationRelevance;
}

async function readJsonFile(file: string): Promise<unknown> {
  const text = await readFile(file, 'utf8');
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new Error(`${path.basename(file)} is not valid JSON`);
  }
}

export async function loadEvaluationSet(setDir: string): Promise<EvaluationSet> {
  const [profilesRaw, jobsRaw, relevanceRaw] = await Promise.all([
    readJsonFile(path.join(setDir, 'profiles.json')),
    readJsonFile(path.join(setDir, 'jobs.json')),
    readJsonFile(path.join(setDir, 'relevance.json')),
  ]);
  const profiles = profilesSchema.safeParse(profilesRaw);
  if (!profiles.success) {
    throw new Error(`profiles.json is invalid: ${profiles.error.issues[0]?.message ?? 'unknown error'}`);
  }
  const jobs = jobsSchema.safeParse(jobsRaw);
  if (!jobs.success) {
    throw new Error(`jobs.json is invalid: ${jobs.error.issues[0]?.message ?? 'unknown error'}`);
  }
  const relevance = relevanceSchema.safeParse(relevanceRaw);
  if (!relevance.success) {
    throw new Error(`relevance.json is invalid: ${relevance.error.issues[0]?.message ?? 'unknown error'}`);
  }
  return { profiles: profiles.data, jobs: jobs.data, relevance: relevance.data };
}

export interface GeminiEvaluationOptions {
  apiKey: string;
  models: readonly string[];
  /** For tests; the CLI never sets this. */
  transport?: GeminiTransport;
  requestDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

export interface EvaluateOptions {
  setDir: string;
  exportQuickReadDir?: string;
  importQuickReadDir?: string;
  /** Defaults to the real ONNX model from EMBEDDING_MODEL_DIR. */
  embedder?: Embedder;
  gemini?: GeminiEvaluationOptions;
  log?: (line: string) => void;
}

interface ProfileRanking {
  profile: EvaluationProfile;
  preferences: PreferencesContent;
  rankOrder: string[];
  keywordOrder: string[];
  grade3: Set<string>;
}

interface QuickReadScore {
  chosen: number;
  chosenGrade3: number;
  chosenGrade0: number;
  grade3Total: number;
}

interface QuickReadAccumulator {
  label: string;
  scores: QuickReadScore[];
  totals: QuickReadScore;
}

function roundPercent(hits: number, total: number): string {
  if (total === 0) {
    return `${hits}/0 (-)`;
  }
  return `${hits}/${total} (${Math.round((100 * hits) / total)}%)`;
}

function countInPrefix(order: readonly string[], wanted: ReadonlySet<string>, size: number): number {
  let hits = 0;
  for (const jobId of order.slice(0, size)) {
    if (wanted.has(jobId)) {
      hits += 1;
    }
  }
  return hits;
}

function quickReadScore(
  chosenJobIds: readonly string[],
  grade3: ReadonlySet<string>,
  grades: Readonly<Record<string, number>>,
): QuickReadScore {
  let chosenGrade3 = 0;
  let chosenGrade0 = 0;
  for (const jobId of chosenJobIds) {
    if (grade3.has(jobId)) {
      chosenGrade3 += 1;
    }
    if ((grades[jobId] ?? 0) === 0) {
      chosenGrade0 += 1;
    }
  }
  return {
    chosen: chosenJobIds.length,
    chosenGrade3,
    chosenGrade0,
    grade3Total: grade3.size,
  };
}

function addQuickScore(target: QuickReadScore, value: QuickReadScore): void {
  target.chosen += value.chosen;
  target.chosenGrade3 += value.chosenGrade3;
  target.chosenGrade0 += value.chosenGrade0;
  target.grade3Total += value.grade3Total;
}

function safeFilePart(profileId: string): string {
  return profileId.replace(/[^A-Za-z0-9_-]/g, '_');
}

function requestBaseName(profileId: string, requestIndex: number): string {
  return `${safeFilePart(profileId)}-${requestIndex + 1}`;
}

function quickPlansFor(
  ranking: ProfileRanking,
  contentById: ReadonlyMap<string, JobContent>,
): { plans: QuickReadRequestPlan[]; jobs: { jobId: string }[] } {
  const top = ranking.rankOrder.slice(0, QUICK_READ_JOBS_PER_RUN);
  const jobs = top.map((jobId) => {
    const content = contentById.get(jobId);
    if (!content) {
      throw new Error(`Job ${jobId} is missing from jobs.json`);
    }
    return { jobId, content };
  });
  return {
    plans: planQuickReadRequests(ranking.preferences, jobs),
    jobs: top.map((jobId) => ({ jobId })),
  };
}

export async function evaluateMatching(options: EvaluateOptions): Promise<void> {
  const log = options.log ?? console.log;
  const setDir = path.resolve(options.setDir);
  const set = await loadEvaluationSet(setDir);
  const embedder =
    options.embedder ??
    createEmbedder({
      modelDir: path.resolve(process.env.EMBEDDING_MODEL_DIR || DEFAULT_EMBEDDING_MODEL_DIR),
      allowDownload: false,
    });

  const contentById = new Map<string, JobContent>();
  const jobTextById = new Map<string, string>();
  for (const job of set.jobs) {
    const content = toJobContent(job);
    contentById.set(job.id, content);
    jobTextById.set(
      job.id,
      buildJobSearchText({
        _id: job.id,
        title: job.title,
        skills: content.skills,
        employmentType: content.employmentType,
        location: content.location,
        description: content.description,
        visibility: 'PUBLIC',
      }),
    );
  }

  const jobVectors = new Map<string, Float32Array>();
  for (const job of set.jobs) {
    const text = jobTextById.get(job.id) ?? '';
    jobVectors.set(job.id, await embedder.embed('JOB', text));
  }

  const tieDate = new Date('2026-01-01T00:00:00.000Z');
  const rankings: ProfileRanking[] = [];
  for (const profile of set.profiles) {
    const preferences = toPreferencesContent(profile.preferences);
    const preferencesVector = await embedder.embed(
      'PREFERENCES',
      buildPreferencesSearchText(preferences),
    );
    const scorer = createRelevanceScorer(preferences);
    const candidates: RankingCandidate[] = [];
    for (const job of set.jobs) {
      const content = contentById.get(job.id);
      const vector = jobVectors.get(job.id);
      if (!content || !vector) {
        continue;
      }
      const relevance = scorer({
        title: content.title,
        description: content.description,
        skills: content.skills,
        location: content.location,
        employmentType: content.employmentType,
      });
      candidates.push({
        jobId: job.id,
        createdAt: tieDate,
        keywordScore: relevance?.total ?? null,
        similarity: similarity(preferencesVector, vector),
        experience: content.experience,
      });
    }
    const ranked = rankCandidates(candidates, preferences.experienceYears, {
      hasPreferencesVector: true,
    });
    const keywordRanked = rankCandidates(candidates, preferences.experienceYears, {
      hasPreferencesVector: false,
    });
    const grades = set.relevance[profile.id] ?? {};
    const grade3 = new Set(
      Object.entries(grades)
        .filter(([, grade]) => grade === 3)
        .map(([jobId]) => jobId),
    );
    rankings.push({
      profile,
      preferences,
      rankOrder: ranked.map((entry) => entry.jobId),
      keywordOrder: keywordRanked.map((entry) => entry.jobId),
      grade3,
    });
  }

  // Export the exact quick-read prompts that would be sent, with a label->job id map.
  if (options.exportQuickReadDir) {
    const exportDir = path.resolve(options.exportQuickReadDir);
    await mkdir(exportDir, { recursive: true });
    for (const ranking of rankings) {
      const { plans } = quickPlansFor(ranking, contentById);
      for (let index = 0; index < plans.length; index += 1) {
        const plan = plans[index];
        if (!plan) {
          continue;
        }
        const base = requestBaseName(ranking.profile.id, index);
        await writeFile(path.join(exportDir, `${base}.txt`), plan.prompt, 'utf8');
        const labelMap: Record<string, string> = {};
        plan.labels.forEach((label, labelIndex) => {
          const jobId = plan.jobIds[labelIndex];
          if (jobId !== undefined) {
            labelMap[label] = jobId;
          }
        });
        await writeFile(
          path.join(exportDir, `${base}.map.json`),
          `${JSON.stringify(labelMap, null, 2)}\n`,
          'utf8',
        );
      }
    }
  }

  let quickRead: QuickReadAccumulator | null = null;

  if (options.importQuickReadDir) {
    const importDir = path.resolve(options.importQuickReadDir);
    const scores: QuickReadScore[] = [];
    const totals: QuickReadScore = {
      chosen: 0,
      chosenGrade3: 0,
      chosenGrade0: 0,
      grade3Total: 0,
    };
    for (const ranking of rankings) {
      const { plans, jobs } = quickPlansFor(ranking, contentById);
      const ratings = new Map<string, QuickReadRating>();
      for (let index = 0; index < plans.length; index += 1) {
        const plan = plans[index];
        if (!plan) {
          continue;
        }
        const base = requestBaseName(ranking.profile.id, index);
        let raw: string;
        try {
          raw = await readFile(path.join(importDir, `${base}.answer.json`), 'utf8');
        } catch {
          try {
            raw = await readFile(path.join(importDir, `${base}.txt.answer.json`), 'utf8');
          } catch {
            throw new Error(`Missing answer file for ${base} in ${importDir}`);
          }
        }
        let parsedJson: unknown;
        try {
          parsedJson = JSON.parse(raw) as unknown;
        } catch {
          throw new Error(`Answer file for ${base} is not valid JSON`);
        }
        const parsed = quickReadAnswerSchema.safeParse(parsedJson);
        if (!parsed.success) {
          throw new Error(`Answer file for ${base} does not match the answer schema`);
        }
        const cleaned = cleanQuickReadAnswer(parsed.data, plan.labels);
        plan.labels.forEach((label, labelIndex) => {
          const rating = cleaned.get(label);
          const jobId = plan.jobIds[labelIndex];
          if (rating !== undefined && jobId !== undefined) {
            ratings.set(jobId, rating);
          }
        });
      }
      const choice = chooseQuickReadJobs(jobs, ratings);
      const score = quickReadScore(
        choice.chosenJobIds,
        ranking.grade3,
        set.relevance[ranking.profile.id] ?? {},
      );
      scores.push(score);
      addQuickScore(totals, score);
    }
    quickRead = {
      label: `Quick read (imported answers from ${importDir})`,
      scores,
      totals,
    };
  } else if (options.gemini) {
    const gemini = options.gemini;
    const delayMs = gemini.requestDelayMs ?? 4000;
    const sleep =
      gemini.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
    const runner = createGeminiRunner({
      transport: gemini.transport ?? createGeminiTransport(gemini.apiKey),
      models: gemini.models,
    });
    let requestsSent = 0;
    const scores: QuickReadScore[] = [];
    const totals: QuickReadScore = {
      chosen: 0,
      chosenGrade3: 0,
      chosenGrade0: 0,
      grade3Total: 0,
    };
    for (const ranking of rankings) {
      const { plans, jobs } = quickPlansFor(ranking, contentById);
      const ratings = new Map<string, QuickReadRating>();
      for (const plan of plans) {
        if (requestsSent > 0 && delayMs > 0) {
          await sleep(delayMs);
        }
        requestsSent += 1;
        const result = await runner.run({
          prompt: plan.prompt,
          schema: quickReadAnswerSchema,
          maxOutputTokens: QUICK_READ_MAX_OUTPUT_TOKENS,
          limits: {
            maxCalls: MATCHING_BATCH_MAX_CALLS,
            callTimeoutMs: MATCHING_BATCH_CALL_TIMEOUT_MS,
            totalBudgetMs: MATCHING_BATCH_TOTAL_BUDGET_MS,
          },
        });
        if (!result.ok) {
          if (result.reason === 'AUTH' || result.reason === 'RATE_LIMIT') {
            throw new Error(`Gemini quick read failed: ${result.reason}`);
          }
          log(`Quick read request failed for ${ranking.profile.id}; its jobs count as unrated`);
          continue;
        }
        const cleaned = cleanQuickReadAnswer(result.value, plan.labels);
        plan.labels.forEach((label, labelIndex) => {
          const rating = cleaned.get(label);
          const jobId = plan.jobIds[labelIndex];
          if (rating !== undefined && jobId !== undefined) {
            ratings.set(jobId, rating);
          }
        });
      }
      const choice = chooseQuickReadJobs(jobs, ratings);
      const score = quickReadScore(
        choice.chosenJobIds,
        ranking.grade3,
        set.relevance[ranking.profile.id] ?? {},
      );
      scores.push(score);
      addQuickScore(totals, score);
    }
    quickRead = { label: 'Quick read (Gemini)', scores, totals };
  }

  log(`Matching evaluation: ${setDir}`);
  log(`Profiles: ${set.profiles.length}, jobs: ${set.jobs.length}`);
  log('');
  log('Meaning ranking');
  log('Profile  First 20          First 50          First 100         Missed grade 3 in first 100');
  const meaningTotals = {
    total: 0,
    hits20: 0,
    hits50: 0,
    hits100: 0,
  };
  for (const ranking of rankings) {
    const total = ranking.grade3.size;
    const hits20 = countInPrefix(ranking.rankOrder, ranking.grade3, 20);
    const hits50 = countInPrefix(ranking.rankOrder, ranking.grade3, 50);
    const hits100 = countInPrefix(ranking.rankOrder, ranking.grade3, 100);
    const first100 = new Set(ranking.rankOrder.slice(0, 100));
    const missed = [...ranking.grade3].filter((jobId) => !first100.has(jobId)).sort();
    meaningTotals.total += total;
    meaningTotals.hits20 += hits20;
    meaningTotals.hits50 += hits50;
    meaningTotals.hits100 += hits100;
    log(
      `${ranking.profile.id.padEnd(7)}  ${roundPercent(hits20, total).padEnd(17)}  ${roundPercent(hits50, total).padEnd(17)}  ${roundPercent(hits100, total).padEnd(17)}  ${missed.length > 0 ? missed.join(', ') : '-'}`,
    );
  }
  log(
    `${'Total'.padEnd(7)}  ${roundPercent(meaningTotals.hits20, meaningTotals.total).padEnd(17)}  ${roundPercent(meaningTotals.hits50, meaningTotals.total).padEnd(17)}  ${roundPercent(meaningTotals.hits100, meaningTotals.total).padEnd(17)}`,
  );

  log('');
  log('Keywords alone');
  log('Profile  First 20          First 50          First 100');
  const keywordTotals = {
    total: 0,
    hits20: 0,
    hits50: 0,
    hits100: 0,
  };
  for (const ranking of rankings) {
    const total = ranking.grade3.size;
    const hits20 = countInPrefix(ranking.keywordOrder, ranking.grade3, 20);
    const hits50 = countInPrefix(ranking.keywordOrder, ranking.grade3, 50);
    const hits100 = countInPrefix(ranking.keywordOrder, ranking.grade3, 100);
    keywordTotals.total += total;
    keywordTotals.hits20 += hits20;
    keywordTotals.hits50 += hits50;
    keywordTotals.hits100 += hits100;
    log(
      `${ranking.profile.id.padEnd(7)}  ${roundPercent(hits20, total).padEnd(17)}  ${roundPercent(hits50, total).padEnd(17)}  ${roundPercent(hits100, total).padEnd(17)}`,
    );
  }
  log(
    `${'Total'.padEnd(7)}  ${roundPercent(keywordTotals.hits20, keywordTotals.total).padEnd(17)}  ${roundPercent(keywordTotals.hits50, keywordTotals.total).padEnd(17)}  ${roundPercent(keywordTotals.hits100, keywordTotals.total).padEnd(17)}`,
  );

  if (quickRead) {
    log('');
    log(quickRead.label);
    log('Profile  Grade 3 among chosen  Grade 0 among chosen');
    quickRead.scores.forEach((score, index) => {
      const profileId = rankings[index]?.profile.id ?? `#${index + 1}`;
      log(
        `${profileId.padEnd(7)}  ${roundPercent(score.chosenGrade3, score.grade3Total).padEnd(21)}  ${score.chosenGrade0}`,
      );
    });
    log(
      `${'Total'.padEnd(7)}  ${roundPercent(quickRead.totals.chosenGrade3, quickRead.totals.grade3Total).padEnd(21)}  ${quickRead.totals.chosenGrade0}`,
    );
  } else {
    log('');
    log('Quick read: not run (set GEMINI_API_KEY and GEMINI_MODEL_PRIMARY, or pass --import-quick-read <folder>)');
  }
}

export interface CliOptions {
  setDir: string;
  exportQuickReadDir?: string;
  importQuickReadDir?: string;
  help: boolean;
}

export function parseCliArgs(args: readonly string[], defaultSetDir: string): CliOptions {
  let setDir: string | undefined;
  let exportQuickReadDir: string | undefined;
  let importQuickReadDir: string | undefined;
  let help = false;

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === undefined) {
      continue;
    }
    if (arg === '--help' || arg === '-h') {
      help = true;
      continue;
    }
    if (arg === '--export-quick-read' || arg === '--import-quick-read') {
      const value = args[index + 1];
      if (value === undefined || value.startsWith('--')) {
        throw new Error(`${arg} needs a folder`);
      }
      index += 1;
      if (arg === '--export-quick-read') {
        exportQuickReadDir = value;
      } else {
        importQuickReadDir = value;
      }
      continue;
    }
    if (arg.startsWith('--')) {
      throw new Error(`Unknown option: ${arg}`);
    }
    if (setDir === undefined) {
      setDir = arg;
    } else {
      throw new Error(`Unexpected argument: ${arg}`);
    }
  }

  return {
    setDir: setDir ?? defaultSetDir,
    ...(exportQuickReadDir !== undefined && { exportQuickReadDir }),
    ...(importQuickReadDir !== undefined && { importQuickReadDir }),
    help,
  };
}

function usage(): string {
  return `Usage: npm run evaluate:matching -- [set folder] [options]

Loads profiles.json, jobs.json and relevance.json from the evaluation folder
(default: server/evaluation/matching) and reports how well meaning ranking finds
grade-3 jobs, compared with keywords alone. Needs no database, Redis or server/.env.

Options:
  --export-quick-read <folder>  Write one prompt file per quick-read request and a
                                <name>.map.json from labels to job ids.
  --import-quick-read <folder>  Read <name>.answer.json answers and report the quick
                                read result as if Gemini had given them.
  --help                        Show this help.

When GEMINI_API_KEY and GEMINI_MODEL_PRIMARY are set, the quick read also runs
against Gemini (unless --import-quick-read is given).`;
}

async function main(): Promise<void> {
  const defaultSetDir = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '../evaluation/matching',
  );
  let cli: CliOptions;
  try {
    cli = parseCliArgs(process.argv.slice(2), defaultSetDir);
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Invalid arguments');
    process.exitCode = 1;
    return;
  }
  if (cli.help) {
    console.log(usage());
    return;
  }

  const embedder = createEmbedder({
    modelDir: path.resolve(process.env.EMBEDDING_MODEL_DIR || DEFAULT_EMBEDDING_MODEL_DIR),
    allowDownload: false,
  });
  const apiKey = process.env.GEMINI_API_KEY?.trim() ?? '';
  const primary = process.env.GEMINI_MODEL_PRIMARY?.trim() ?? '';
  const gemini =
    apiKey !== '' && primary !== ''
      ? { apiKey, models: [primary] }
      : undefined;

  try {
    await evaluateMatching({
      setDir: cli.setDir,
      ...(cli.exportQuickReadDir !== undefined && { exportQuickReadDir: cli.exportQuickReadDir }),
      ...(cli.importQuickReadDir !== undefined && { importQuickReadDir: cli.importQuickReadDir }),
      embedder,
      ...(gemini !== undefined && { gemini }),
      log: (line) => console.log(line),
    });
  } catch (error) {
    // Messages name files or reasons only; the key is never included.
    console.error(error instanceof Error ? error.message : 'Evaluation failed');
    process.exitCode = 1;
  }
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedPath.toLowerCase() === fileURLToPath(import.meta.url).toLowerCase()) {
  void main();
}
