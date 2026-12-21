import { readFileSync } from 'node:fs';
import mongoose from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from '../../test/database.js';
import { Application } from '../applications/application.model.js';
import { Job } from '../jobs/job.model.js';
import { extractedJobDataSchema } from './extraction.data.js';
import { ExtractionTask, type ExtractionErrorCode } from './extraction.model.js';
import {
  PageFetchError,
  processExtractionTask,
  type FetchedPage,
  type PageFetcher,
  type ProcessorDeps,
} from './extraction.processor.js';
import { createGeminiExtractor, type JobReading, type JobReadResult } from './gemini.client.js';
import type { RobotsDecision } from './robots.service.js';

const URL_OK = 'https://careers.example.com/jobs/42';

const posting = {
  '@context': 'https://schema.org',
  '@type': 'JobPosting',
  title: 'Backend Engineer',
  description: '<p>Build APIs for payments.</p>',
  hiringOrganization: { name: 'Acme Corp' },
};
const LONG = 'We build reliable payment systems and need someone who enjoys owning services. '.repeat(3);

function html(body: string, head = ''): string {
  return `<!doctype html><html><head><title>Careers</title>${head}</head><body>${body}</body></html>`;
}
const jobPage = html('<main><h1>Backend Engineer</h1></main>', `<script type="application/ld+json">${JSON.stringify(posting)}</script>`);
const jsonLdPage = (data: object): string => html('', `<script type="application/ld+json">${JSON.stringify(data)}</script>`);
const bareJobPage = html(`<main><h1>Platform Engineer</h1><p>${LONG}</p></main>`);

const NO_FIELDS: JobReading['fields'] = {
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
/** A reading by the model: one job, with only the given values. */
const answer = (fields: Partial<JobReading['fields']> = {}, changes: Partial<JobReading> = {}): JobReadResult => ({
  ok: true,
  reading: { pageKind: 'ONE_JOB', fields: { ...NO_FIELDS, ...fields }, description: null, model: 'm', dropped: [], ...changes },
});

interface Rig {
  deps: ProcessorDeps;
  fetched: string[];
  authorized: string[];
  robotsCalls: string[];
  events: { stage: string; outcome?: string; host?: string; fetcher?: string; dropped?: readonly string[] }[];
  ai: { extract: ReturnType<typeof vi.fn> };
  aiFor: ReturnType<typeof vi.fn>;
}

function rig(overrides: {
  page?: FetchedPage | (() => FetchedPage | Promise<FetchedPage>);
  fetchError?: Error;
  robots?: (url: string) => RobotsDecision;
  aiResult?: JobReadResult;
  withAi?: boolean;
  /** The owner has not saved a (working) key. */
  withoutKey?: boolean;
  hops?: string[];
  obeysRobots?: boolean;
  linkedIn?: boolean;
} = {}): Rig {
  const fetched: string[] = [];
  const authorized: string[] = [];
  const robotsCalls: string[] = [];
  const events: Rig['events'] = [];
  const ai = { extract: vi.fn(() => Promise.resolve(overrides.aiResult ?? answer())) };
  const aiFor = vi.fn(() => Promise.resolve(overrides.withoutKey ? null : ai));

  const fetcher: PageFetcher = {
    fetch: async (url, authorize) => {
      fetched.push(url);
      for (const hop of [url, ...(overrides.hops ?? [])]) {
        authorized.push(hop);
        const refusal = await authorize(hop);
        if (refusal) {
          throw new PageFetchError(refusal);
        }
      }
      if (overrides.fetchError) {
        throw overrides.fetchError;
      }
      const page = overrides.page ?? { html: jobPage, finalUrl: url, status: 200 };
      return typeof page === 'function' ? page() : page;
    },
  };
  const deps: ProcessorDeps = {
    reader: {
      fetcher,
      obeysRobots: overrides.obeysRobots ?? true,
      linkedIn: overrides.linkedIn ?? false,
    },
    robots: {
      check: (url) => {
        robotsCalls.push(url);
        return Promise.resolve(overrides.robots ? overrides.robots(url) : { allowed: true });
      },
    },
    aiFor: overrides.withAi === false ? null : aiFor,
    extraRestrictedDomains: [],
    log: (event) => events.push(event),
  };
  return { deps, fetched, authorized, robotsCalls, events, ai, aiFor };
}

type RigOptions = NonNullable<Parameters<typeof rig>[0]>;

async function newTask(sourceUrl: string = URL_OK): Promise<string> {
  const task = await ExtractionTask.create({ userId: new mongoose.Types.ObjectId(), sourceUrl });
  return task.id;
}

async function stored(taskId: string) {
  const task = await ExtractionTask.findById(taskId).lean();
  if (!task) {
    throw new Error('task missing');
  }
  return task;
}

beforeAll(async () => {
  await startTestDatabase();
  await Promise.all([ExtractionTask.init(), Job.init(), Application.init()]);
});
afterAll(stopTestDatabase);
beforeEach(clearTestDatabase);

describe('a page with schema.org data', () => {
  it('completes the task with a validated draft and the final URL', async () => {
    const id = await newTask();
    const r = rig({ page: { html: jobPage, finalUrl: 'https://careers.example.com/jobs/42?ref=x', status: 200 } });

    await processExtractionTask(id, r.deps);

    const task = await stored(id);
    expect(task).toMatchObject({
      status: 'COMPLETED',
      stage: 'COMPLETED',
      finalUrl: 'https://careers.example.com/jobs/42?ref=x',
      errorCode: null,
      errorMessage: null,
    });
    expect(extractedJobDataSchema.safeParse(task.extractedData).success).toBe(true);
    expect(task.extractedData).toMatchObject({ title: 'Backend Engineer', company: 'Acme Corp', usedAi: false });
  });

  it('walks the stages in order and logs only the stage and host', async () => {
    const id = await newTask();
    const r = rig();

    await processExtractionTask(id, r.deps);

    expect(r.events.map((event) => event.stage)).toEqual([
      'URL_VALIDATED',
      'OPENING_PAGE',
      'EXTRACTING_METADATA',
      'NORMALIZING',
      'COMPLETED',
    ]);
    expect(JSON.stringify(r.events)).not.toContain('/jobs/42');
    expect(r.events[0]?.host).toBe('careers.example.com');
    expect(r.events.find((event) => event.stage === 'OPENING_PAGE')?.fetcher).toBe('polite');
  });

  it('lets the model fill in what the site does not state, and keeps what it does', async () => {
    const id = await newTask();
    const r = rig({ aiResult: answer({ title: 'Something else', location: 'Pune' }, { model: 'primary-model' }) });

    await processExtractionTask(id, r.deps);

    expect(r.ai.extract).toHaveBeenCalledTimes(1);
    expect((await stored(id)).extractedData).toMatchObject({
      title: 'Backend Engineer',
      company: 'Acme Corp',
      location: 'Pune',
      usedAi: true,
      aiModel: 'primary-model',
    });
  });
});

describe('boundary: the worker never creates or reads Jobs', () => {
  it('leaves the jobs and applications collections empty and the task owner unchanged', async () => {
    const id = await newTask();
    const before = await stored(id);

    await processExtractionTask(id, rig().deps);

    expect(await Job.countDocuments()).toBe(0);
    expect(await Application.countDocuments()).toBe(0);
    const after = await stored(id);
    expect(after.userId).toEqual(before.userId);
    expect(after.jobId).toBeNull();
    expect(after.expiresAt).toEqual(before.expiresAt);
  });

  it('does not import the jobs or applications modules', () => {
    const files = ['extraction.processor.ts', 'browser-host.ts', 'chrome-reader.ts', 'linkedin-extractor.ts', 'linkedin-short-link.ts', 'extractors.ts', 'page-text.ts', 'job-data.ts', 'read-job-page.ts', 'gemini.client.ts', 'gemini.answer.ts', 'gemini.prompt.ts', 'extraction.data.ts', '../ai/gemini.config.ts', '../ai/gemini.runner.ts', '../ai/gemini.transport.ts', '../ai/gemini.types.ts', '../ai-keys/user-key.reader.ts'];
    for (const file of files) {
      const source = readFileSync(new URL(file, import.meta.url), 'utf8');
      const imports = source.split('\n').filter((line) => /^\s*(import|export)\b.*from\s/.test(line));
      expect(imports.filter((line) => /modules\/(jobs|applications)|\.\.\/(jobs|applications)\//.test(line)), file).toEqual([]);
    }
  });
});

describe('restricted sites and robots.txt', () => {
  it.each(['https://www.linkedin.com/jobs/view/4500977840/', 'https://lnkd.in/abc'])(
    'fails %s as SITE_RESTRICTED before robots.txt or any page request',
    async (url) => {
      const id = await newTask(url);
      const r = rig();

      await processExtractionTask(id, r.deps);

      expect(await stored(id)).toMatchObject({ status: 'FAILED', errorCode: 'SITE_RESTRICTED' });
      expect(r.robotsCalls).toEqual([]);
      expect(r.fetched).toEqual([]);
    },
  );

  it('also honours domains added through configuration', async () => {
    const id = await newTask('https://jobs.blocked.example/1');
    const r = rig();

    await processExtractionTask(id, { ...r.deps, extraRestrictedDomains: ['blocked.example'] });

    expect(await stored(id)).toMatchObject({ errorCode: 'SITE_RESTRICTED' });
    expect(r.fetched).toEqual([]);
  });

  it.each([
    ['RESTRICTED_SITE', 'SITE_RESTRICTED'],
    ['DISALLOWED_BY_ROBOTS', 'SITE_RESTRICTED'],
    ['UNVERIFIABLE', 'SITE_RESTRICTED'],
    ['URL_NOT_ALLOWED', 'URL_BLOCKED'],
  ] as const)('maps robots decision %s to %s and never opens the page', async (reason, code) => {
    const id = await newTask();
    const r = rig({ robots: () => ({ allowed: false, reason }) });

    await processExtractionTask(id, r.deps);

    expect(await stored(id)).toMatchObject({ status: 'FAILED', stage: 'FAILED', errorCode: code });
    expect(r.fetched).toEqual([]);
  });

  it('fails the task when a redirect hop is refused, and keeps the fixed message', async () => {
    const id = await newTask();
    const r = rig({
      hops: ['https://www.linkedin.com/jobs/view/1'],
    });

    await processExtractionTask(id, r.deps);

    const task = await stored(id);
    expect(r.authorized).toEqual([URL_OK, 'https://www.linkedin.com/jobs/view/1']);
    expect(task).toMatchObject({ status: 'FAILED', errorCode: 'SITE_RESTRICTED' });
    expect(task.errorMessage).toBe("This website can't be read. Enter the job details yourself and post it.");
  });

  it('fails when the page ended up on a restricted site, even if the fetcher did not notice', async () => {
    const id = await newTask();
    const r = rig({ page: { html: jobPage, finalUrl: 'https://www.linkedin.com/jobs/view/1', status: 200 } });

    await processExtractionTask(id, r.deps);

    expect(await stored(id)).toMatchObject({ status: 'FAILED', errorCode: 'SITE_RESTRICTED', extractedData: null });
  });

  it('fails when robots.txt disallows the page it was redirected to', async () => {
    const id = await newTask();
    const r = rig({
      page: { html: jobPage, finalUrl: 'https://other.example.org/private', status: 200 },
      robots: (url) => (url.includes('other.example.org') ? { allowed: false, reason: 'DISALLOWED_BY_ROBOTS' } : { allowed: true }),
    });

    await processExtractionTask(id, r.deps);

    expect(await stored(id)).toMatchObject({ errorCode: 'SITE_RESTRICTED' });
  });
});

describe('access barriers and bad pages', () => {
  it.each([401, 403, 429, 999])('HTTP %i is ACCESS_RESTRICTED, without reading the body', async (status) => {
    const id = await newTask();

    await processExtractionTask(id, rig({ page: { html: jobPage, finalUrl: URL_OK, status } }).deps);

    expect(await stored(id)).toMatchObject({ errorCode: 'ACCESS_RESTRICTED', extractedData: null });
  });

  it.each([404, 410])('HTTP %i says that there is no such job', async (status) => {
    const id = await newTask();
    const { deps, events } = rig({ page: { html: jobPage, finalUrl: URL_OK, status } });

    await processExtractionTask(id, deps);

    expect(await stored(id)).toMatchObject({ status: 'FAILED', errorCode: 'NOTHING_EXTRACTED' });
    expect(events).toContainEqual(expect.objectContaining({ stage: 'PAGE_REFUSED', outcome: `HTTP ${status}` }));
  });

  it.each([500, 301])('HTTP %i is NAVIGATION_FAILED', async (status) => {
    const id = await newTask();

    await processExtractionTask(id, rig({ page: { html: '', finalUrl: URL_OK, status } }).deps);

    expect(await stored(id)).toMatchObject({ errorCode: 'NAVIGATION_FAILED' });
  });

  it('a CAPTCHA page is ACCESS_RESTRICTED and the model is never asked', async () => {
    const id = await newTask();
    const r = rig({ page: { html: html('<div class="g-recaptcha"></div>'), finalUrl: URL_OK, status: 200 } });

    await processExtractionTask(id, r.deps);

    expect(await stored(id)).toMatchObject({ errorCode: 'ACCESS_RESTRICTED' });
    expect(r.ai.extract).not.toHaveBeenCalled();
  });

  it('a login wall is ACCESS_RESTRICTED', async () => {
    const id = await newTask();
    const page = { html: html('<form><input type="password"></form><p>Please sign in</p>'), finalUrl: URL_OK, status: 200 };

    await processExtractionTask(id, rig({ page }).deps);

    expect(await stored(id)).toMatchObject({ errorCode: 'ACCESS_RESTRICTED' });
  });

  it('an empty app shell is NOTHING_EXTRACTED', async () => {
    const id = await newTask();
    const page = { html: html('<div id="root"></div>').replace('<title>Careers</title>', ''), finalUrl: URL_OK, status: 200 };

    await processExtractionTask(id, rig({ page }).deps);

    expect(await stored(id)).toMatchObject({ errorCode: 'NOTHING_EXTRACTED', extractedData: null });
  });

  it.each(['PAGE_TIMEOUT', 'UNSUPPORTED_CONTENT', 'NAVIGATION_FAILED', 'ACCESS_RESTRICTED'] as ExtractionErrorCode[])(
    'passes the fetcher failure %s through',
    async (code) => {
      const id = await newTask();

      await processExtractionTask(id, rig({ fetchError: new PageFetchError(code) }).deps);

      expect(await stored(id)).toMatchObject({ status: 'FAILED', errorCode: code });
    },
  );

  it('always gives a fixed user message that offers to enter the job', async () => {
    const id = await newTask();

    await processExtractionTask(id, rig({ fetchError: new PageFetchError('PAGE_TIMEOUT') }).deps);

    expect((await stored(id)).errorMessage).toBe(
      "This website can't be read. Enter the job details yourself and post it.",
    );
  });
});

describe("reading with the owner's Gemini key", () => {
  const barePage = { html: bareJobPage, finalUrl: URL_OK, status: 200 };

  it('stores what the model read, marks the draft as AI-assisted, and sends the content only', async () => {
    const id = await newTask();
    const aiResult = answer({ title: 'Platform Engineer', company: 'Acme Corp' }, { model: 'primary-model' });
    const r = rig({ page: barePage, aiResult });

    await processExtractionTask(id, r.deps);

    const task = await stored(id);
    expect(task.extractedData).toMatchObject({ title: 'Platform Engineer', company: 'Acme Corp', usedAi: true, aiModel: 'primary-model' });
    expect(r.aiFor).toHaveBeenCalledExactlyOnceWith(task.userId.toString());
    expect(r.ai.extract).toHaveBeenCalledTimes(1);
    const sent = String(r.ai.extract.mock.calls[0]?.[0]);
    expect(sent).toContain('reliable payment systems');
    expect(sent).not.toContain('careers.example.com');
  });

  it('opens nothing when the owner has no usable key: AI_KEY_MISSING', async () => {
    const id = await newTask();
    const r = rig({ withoutKey: true });

    await processExtractionTask(id, r.deps);

    expect(await stored(id)).toMatchObject({
      status: 'FAILED',
      errorCode: 'AI_KEY_MISSING',
      errorMessage: 'Reading links needs a working Gemini key. Add one, or enter the details yourself.',
    });
    expect(r.fetched).toEqual([]);
    expect(r.robotsCalls).toEqual([]);
  });

  it('checks the address before the key', async () => {
    const id = await newTask('https://www.linkedin.com/jobs/view/4500977840/');
    const r = rig({ withoutKey: true });

    await processExtractionTask(id, r.deps);

    expect(await stored(id)).toMatchObject({ errorCode: 'SITE_RESTRICTED' });
    expect(r.aiFor).not.toHaveBeenCalled();
  });

  it('opens nothing on a server without AI: AI_UNAVAILABLE', async () => {
    const id = await newTask();
    const r = rig({ withAi: false });

    await processExtractionTask(id, r.deps);

    expect(await stored(id)).toMatchObject({ status: 'FAILED', errorCode: 'AI_UNAVAILABLE' });
    expect(r.fetched).toEqual([]);
  });

  it.each([
    ['AUTH', 'AI_KEY_REJECTED'],
    ['RATE_LIMIT', 'RATE_LIMITED'],
    ['FAILED', 'AI_UNAVAILABLE'],
  ] as const)('fails with a clear reason when Gemini answers %s, or uses the data of the site', async (reason, code) => {
    const failed: JobReadResult = { ok: false, reason };
    const [bare, withJobData] = [await newTask(), await newTask()];

    await processExtractionTask(bare, rig({ page: barePage, aiResult: failed }).deps);
    await processExtractionTask(withJobData, rig({ aiResult: failed }).deps);

    expect(await stored(bare)).toMatchObject({ status: 'FAILED', errorCode: code, extractedData: null });
    expect(await stored(withJobData)).toMatchObject({
      status: 'COMPLETED',
      extractedData: { title: 'Backend Engineer', company: 'Acme Corp', usedAi: false },
    });
  });

  it.each([
    ['JOB_LIST', 'JOB_LIST'],
    ['NO_JOB', 'NOTHING_EXTRACTED'],
  ] as const)('makes no draft from a page that is %s', async (pageKind, code) => {
    const id = await newTask();

    await processExtractionTask(id, rig({ page: barePage, aiResult: answer({}, { pageKind }) }).deps);

    expect(await stored(id)).toMatchObject({ status: 'FAILED', errorCode: code, extractedData: null });
  });

  it('logs the names of dropped fields and never a value', async () => {
    const id = await newTask();
    const r = rig({ aiResult: answer({ location: 'Pune' }, { dropped: ['company', 'skills'] }) });

    await processExtractionTask(id, r.deps);

    expect(r.events.at(-1)).toMatchObject({ stage: 'COMPLETED', outcome: 'ai', dropped: ['company', 'skills'] });
    expect(JSON.stringify(r.events)).not.toContain('Pune');
  });

  it('uses only what the page states, whatever the model answers', async () => {
    const description =
      '<p>You bring 𝟯+ 𝘆𝗲𝗮𝗿𝘀 of experience with TypeScript and Node.js.</p><p>Salary: ₹12,00,000 - ₹15,00,000 per year.</p>';
    const r = rig({ page: { html: jsonLdPage({ ...posting, description }), finalUrl: URL_OK, status: 200 } });
    // The real client with a scripted model, so the check and the combining both run for real.
    const raw = {
      pageKind: 'ONE_JOB',
      title: 'TypeScript', // on the page, but the site already gives a title
      company: 'Globex', // not on the page, and already known
      locations: ['Bengaluru'], // invented
      employmentType: 'Full-time', // inferred
      experience: '3+ years',
      salary: '₹12,00,000 - ₹15,00,000 per year',
      internshipDuration: '6 months', // invented
      skills: ['TypeScript', 'Node.js', 'Java', 'Kubernetes'], // the last two are not stated
      closingDate: '2027-01-15', // invented
      descriptionFirstLine: null,
      descriptionLastLine: null,
    };
    const ai = createGeminiExtractor({ transport: { generate: () => Promise.resolve(JSON.stringify(raw)) }, models: ['m'] });
    const id = await newTask();

    await processExtractionTask(id, { ...r.deps, aiFor: () => Promise.resolve(ai) });

    expect(await stored(id)).toMatchObject({
      status: 'COMPLETED',
      extractedData: {
        title: 'Backend Engineer',
        company: 'Acme Corp',
        experience: '3+ years',
        salary: '₹12,00,000 - ₹15,00,000 per year',
        skills: ['TypeScript', 'Node.js'],
        location: null,
        employmentType: null,
        internshipDuration: null,
        closingDate: null,
        usedAi: true,
      },
    });
  });
});

describe('retries and duplicate delivery', () => {
  it('rethrows an unexpected error on a non-final attempt so the queue retries, keeping the task open', async () => {
    const id = await newTask();
    const r = rig({ fetchError: new Error('boom') });

    await expect(processExtractionTask(id, r.deps, { attempt: 1, maxAttempts: 2 })).rejects.toThrow('boom');

    expect(await stored(id)).toMatchObject({ status: 'PROCESSING' });
  });

  it('ends the task as WORKER_ERROR on the final attempt, without storing the raw error', async () => {
    const id = await newTask();
    const r = rig({ fetchError: new Error('mongodb://user:hunter2@host/db leaked') });

    await processExtractionTask(id, r.deps, { attempt: 2, maxAttempts: 2 });

    const task = await stored(id);
    expect(task).toMatchObject({ status: 'FAILED', errorCode: 'WORKER_ERROR' });
    expect(JSON.stringify(task)).not.toContain('hunter2');
  });

  it('retries a transient fetch fault, then fails with its own code on the last attempt', async () => {
    const id = await newTask();
    const r = rig({ fetchError: new PageFetchError('NAVIGATION_FAILED', true) });

    await expect(processExtractionTask(id, r.deps, { attempt: 1, maxAttempts: 2 })).rejects.toThrow();
    await processExtractionTask(id, r.deps, { attempt: 2, maxAttempts: 2 });

    expect(await stored(id)).toMatchObject({ status: 'FAILED', errorCode: 'NAVIGATION_FAILED' });
  });

  it('a second attempt can finish a task the first attempt left PROCESSING', async () => {
    const id = await newTask();
    await expect(processExtractionTask(id, rig({ fetchError: new Error('x') }).deps, { attempt: 1, maxAttempts: 2 })).rejects.toThrow();

    await processExtractionTask(id, rig().deps, { attempt: 2, maxAttempts: 2 });

    expect(await stored(id)).toMatchObject({ status: 'COMPLETED' });
  });

  it.each(['COMPLETED', 'FAILED'] as const)('does nothing for a task that is already %s', async (status) => {
    const id = await newTask();
    await ExtractionTask.updateOne({ _id: id }, { $set: { status, stage: status } });
    const r = rig();

    await processExtractionTask(id, r.deps);

    expect(r.fetched).toEqual([]);
    expect((await stored(id)).status).toBe(status);
  });

  it('does not process an expired task or an unknown id', async () => {
    const id = await newTask();
    await ExtractionTask.updateOne({ _id: id }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    const r = rig();

    await processExtractionTask(id, r.deps);
    await processExtractionTask(new mongoose.Types.ObjectId().toString(), r.deps);

    expect(r.fetched).toEqual([]);
    expect((await stored(id)).status).toBe('QUEUED');
  });

  it('does not overwrite a task the API already timed out while it was running', async () => {
    const id = await newTask();
    const r = rig({
      page: async () => {
        await ExtractionTask.updateOne(
          { _id: id },
          { $set: { status: 'FAILED', stage: 'FAILED', errorCode: 'TASK_TIMEOUT', errorMessage: 'Timed out.' } },
        );
        return { html: jobPage, finalUrl: URL_OK, status: 200 };
      },
    });

    await processExtractionTask(id, r.deps);

    expect(await stored(id)).toMatchObject({ status: 'FAILED', errorCode: 'TASK_TIMEOUT', extractedData: null });
  });
});

describe('the chrome reader path', () => {
  const LINKEDIN = 'https://www.linkedin.com/jobs/view/4500977840';
  const linkedInPage: FetchedPage = {
    html: html('<h1 class="topcard__title">Intern</h1><a class="topcard__org-name-link">Acme</a><form><input type="password"></form>'),
    finalUrl: LINKEDIN,
    status: 200,
  };
  const emptyPage = html('<div id="root"></div>').replace('<title>Careers</title>', '');
  const deeplyNested = html(`${'<div>'.repeat(20_000)}We build tools${'</div>'.repeat(20_000)}`);
  const barePage = { page: { html: bareJobPage, finalUrl: URL_OK, status: 200 } };

  it('opens the page with the chrome reader, without robots.txt', async () => {
    const id = await newTask();
    const r = rig({ obeysRobots: false });

    await processExtractionTask(id, r.deps);

    expect(await stored(id)).toMatchObject({ status: 'COMPLETED', errorCode: null, extractedData: { company: 'Acme Corp' } });
    expect(r.fetched).toEqual([URL_OK]);
    expect(r.robotsCalls).toEqual([]);
    expect(r.events.filter((event) => event.stage === 'OPENING_PAGE')).toEqual([
      expect.objectContaining({ fetcher: 'chrome' }),
    ]);
  });

  it.each<ExtractionErrorCode>(['NAVIGATION_FAILED', 'PAGE_TIMEOUT', 'WORKER_ERROR', 'ACCESS_RESTRICTED', 'UNSUPPORTED_CONTENT'])(
    'reports %s from the one reader without opening the page again',
    async (code) => {
      const id = await newTask();
      const r = rig({ obeysRobots: false, fetchError: new PageFetchError(code) });

      await processExtractionTask(id, r.deps);

      expect(await stored(id)).toMatchObject({ status: 'FAILED', errorCode: code });
      expect(r.fetched).toEqual([URL_OK]);
      expect(r.events.filter((event) => event.stage === 'OPENING_PAGE')).toHaveLength(1);
    },
  );

  it.each<[string, { html: string; finalUrl: string; status: number }, string]>([
    ['a bot wall', { html: '', finalUrl: URL_OK, status: 403 }, 'ACCESS_RESTRICTED'],
    ['a CAPTCHA', { html: html('<div class="g-recaptcha"></div>'), finalUrl: URL_OK, status: 200 }, 'ACCESS_RESTRICTED'],
    ['an empty page', { html: emptyPage, finalUrl: URL_OK, status: 200 }, 'NOTHING_EXTRACTED'],
  ])('reports %s as %s with the chrome reader', async (_name, page, code) => {
    const id = await newTask();
    const r = rig({ obeysRobots: false, page });

    await processExtractionTask(id, r.deps);

    expect(await stored(id)).toMatchObject({ status: 'FAILED', errorCode: code });
    expect(r.fetched).toEqual([URL_OK]);
  });

  it('reports a page with no job as NOTHING_EXTRACTED without reading again', async () => {
    const id = await newTask();
    const r = rig({ obeysRobots: false, ...barePage, aiResult: answer({}, { pageKind: 'NO_JOB' }) });

    await processExtractionTask(id, r.deps);

    expect(await stored(id)).toMatchObject({ status: 'FAILED', errorCode: 'NOTHING_EXTRACTED' });
    expect(r.fetched).toEqual([URL_OK]);
    expect(r.aiFor).toHaveBeenCalledOnce();
  });

  it('asks Gemini at most once per attempt', async () => {
    const id = await newTask();
    const r = rig({ obeysRobots: false });

    await processExtractionTask(id, r.deps);

    expect((await stored(id)).status).toBe('COMPLETED');
    expect(r.ai.extract).toHaveBeenCalledTimes(1);
  });

  it.each<[string, RigOptions]>([
    ['JOB_LIST', { obeysRobots: false, ...barePage, aiResult: answer({}, { pageKind: 'JOB_LIST' }) }],
    ['RATE_LIMITED', { obeysRobots: false, ...barePage, aiResult: { ok: false, reason: 'RATE_LIMIT' } }],
    ['AI_UNAVAILABLE', { obeysRobots: false, ...barePage, aiResult: { ok: false, reason: 'FAILED' } }],
    ['AI_KEY_REJECTED', { obeysRobots: false, ...barePage, aiResult: { ok: false, reason: 'AUTH' } }],
    ['AI_KEY_MISSING', { obeysRobots: false, ...barePage, withoutKey: true }],
    ['UNSUPPORTED_CONTENT', { obeysRobots: false, page: { html: deeplyNested, finalUrl: URL_OK, status: 200 } }],
    ['URL_BLOCKED', { obeysRobots: false, hops: ['http://127.0.0.1/'] }],
  ])('reports %s from the chrome reader without opening the page again', async (code, options) => {
    const id = await newTask();
    const r = rig(options);

    await processExtractionTask(id, r.deps);

    expect(await stored(id)).toMatchObject({ status: 'FAILED', errorCode: code });
    expect(r.fetched).toEqual(options.withoutKey ? [] : [URL_OK]);
    expect(r.events.filter((event) => event.stage === 'OPENING_PAGE').length).toBeLessThanOrEqual(1);
  }, 40_000);

  it('does not retry a page nested too deeply to read', async () => {
    const id = await newTask();
    const r = rig({ obeysRobots: false, page: { html: deeplyNested, finalUrl: URL_OK, status: 200 } });

    await expect(processExtractionTask(id, r.deps, { attempt: 1, maxAttempts: 2 })).resolves.toBeUndefined();
    expect(await stored(id)).toMatchObject({ status: 'FAILED', errorCode: 'UNSUPPORTED_CONTENT' });
    expect(r.fetched).toEqual([URL_OK]);
  }, 20_000);

  it.each(['DISALLOWED_BY_ROBOTS', 'UNVERIFIABLE'] as const)(
    'never asks robots.txt with the chrome reader (would be %s)',
    async (reason) => {
      const id = await newTask();
      const r = rig({ obeysRobots: false, robots: () => ({ allowed: false, reason }) });

      await processExtractionTask(id, r.deps);

      expect((await stored(id)).status).toBe('COMPLETED');
      expect(r.robotsCalls).toEqual([]);
      expect(r.fetched).toEqual([URL_OK]);
    },
  );

  it('makes the polite reader obey robots.txt on a redirect hop', async () => {
    const id = await newTask();
    const r = rig({
      obeysRobots: true,
      hops: ['https://other.example.org/x'],
      robots: (url) => (url === URL_OK ? { allowed: true } : { allowed: false, reason: 'DISALLOWED_BY_ROBOTS' }),
    });

    await processExtractionTask(id, r.deps);

    expect(await stored(id)).toMatchObject({ status: 'FAILED', errorCode: 'SITE_RESTRICTED' });
    expect(r.fetched).toEqual([URL_OK]);
  });

  it.each<[string, RigOptions, ExtractionErrorCode]>([
    ['a private address', { obeysRobots: false, page: { html: jobPage, finalUrl: 'http://127.0.0.1/', status: 200 } }, 'URL_BLOCKED'],
    ['a redirect to a restricted site', { obeysRobots: false, page: { html: jobPage, finalUrl: 'https://lnkd.in/abc', status: 200 } }, 'SITE_RESTRICTED'],
    ['a redirect to LinkedIn', { obeysRobots: false, page: { html: jobPage, finalUrl: LINKEDIN, status: 200 } }, 'SITE_RESTRICTED'],
    ['a file that is not a page', { obeysRobots: false, fetchError: new PageFetchError('UNSUPPORTED_CONTENT') }, 'UNSUPPORTED_CONTENT'],
    ['an error status on the page', { obeysRobots: false, page: { html: '', finalUrl: URL_OK, status: 500 } }, 'NAVIGATION_FAILED'],
    ['a blocked address', { obeysRobots: false, fetchError: new PageFetchError('URL_BLOCKED') }, 'URL_BLOCKED'],
  ])('reports %s from the chrome reader as %s', async (_name, options, code) => {
    const id = await newTask();
    const r = rig(options);

    await processExtractionTask(id, r.deps);

    expect(await stored(id)).toMatchObject({ status: 'FAILED', errorCode: code });
    expect(r.fetched).toEqual([URL_OK]);
  });

  it('is never used for a domain the operator blocked, LinkedIn included', async () => {
    const id = await newTask(LINKEDIN);
    const r = rig({ obeysRobots: false, linkedIn: true });

    await processExtractionTask(id, { ...r.deps, extraRestrictedDomains: ['linkedin.com'] });

    expect(await stored(id)).toMatchObject({ errorCode: 'SITE_RESTRICTED' });
    expect(r.fetched).toEqual([]);
  });

  it('rejects a page the chrome reader was redirected to when that URL is not allowed', async () => {
    const id = await newTask();
    const r = rig({ obeysRobots: false, page: { html: jobPage, finalUrl: 'http://169.254.169.254/latest', status: 200 } });

    await processExtractionTask(id, r.deps);

    expect(await stored(id)).toMatchObject({ errorCode: 'URL_BLOCKED', extractedData: null });
    expect(r.fetched).toEqual([URL_OK]);
  });

  it('reads LinkedIn directly, without robots.txt', async () => {
    const id = await newTask(LINKEDIN);
    const r = rig({ obeysRobots: false, linkedIn: true, page: linkedInPage });

    await processExtractionTask(id, r.deps);

    expect(await stored(id)).toMatchObject({ status: 'COMPLETED', extractedData: { title: 'Intern', company: 'Acme' } });
    expect(r.robotsCalls).toEqual([]);
    expect(r.fetched).toEqual([LINKEDIN]);
    expect(r.events.filter((event) => event.stage === 'OPENING_PAGE')).toEqual([
      expect.objectContaining({ fetcher: 'chrome' }),
    ]);
  });

  it('reports a LinkedIn reader failure directly, without a second reader', async () => {
    const id = await newTask(LINKEDIN);
    const r = rig({ obeysRobots: false, linkedIn: true, fetchError: new PageFetchError('NAVIGATION_FAILED') });

    await processExtractionTask(id, r.deps);

    expect(await stored(id)).toMatchObject({ status: 'FAILED', errorCode: 'NAVIGATION_FAILED' });
    expect(r.fetched).toEqual([LINKEDIN]);
  });

  it.each([
    ['a redirect to the sign-in page', { ...linkedInPage, finalUrl: 'https://www.linkedin.com/authwall?x=1' }],
    ['a page with neither a job nor a post', { ...linkedInPage, html: html('<p>Sign in</p>') }],
  ])('reports %s on LinkedIn as ACCESS_RESTRICTED', async (_name, page) => {
    const id = await newTask(LINKEDIN);
    const r = rig({ obeysRobots: false, linkedIn: true, page });

    await processExtractionTask(id, r.deps);

    expect(await stored(id)).toMatchObject({ errorCode: 'ACCESS_RESTRICTED', extractedData: null });
    expect(r.fetched).toEqual([LINKEDIN]);
  });

  it('keeps LinkedIn restricted when the chrome reader is on but LinkedIn is not', async () => {
    const id = await newTask(LINKEDIN);
    const r = rig({ obeysRobots: false, linkedIn: false });

    await processExtractionTask(id, r.deps);

    expect(await stored(id)).toMatchObject({ errorCode: 'SITE_RESTRICTED' });
    expect(r.fetched).toEqual([]);
  });

  it('lets a crashed browser use its retry, then reports its code on the last attempt', async () => {
    const id = await newTask();
    const r = rig({ obeysRobots: false, fetchError: new PageFetchError('NAVIGATION_FAILED', true) });

    await expect(processExtractionTask(id, r.deps, { attempt: 1, maxAttempts: 2 })).rejects.toThrow();
    expect((await stored(id)).status).toBe('PROCESSING');
    await processExtractionTask(id, r.deps, { attempt: 2, maxAttempts: 2 });

    expect(await stored(id)).toMatchObject({ status: 'FAILED', errorCode: 'NAVIGATION_FAILED' });
    expect(r.fetched).toEqual([URL_OK, URL_OK]);
  });
});

describe('Crawl4AI as the backup of the chrome reader', () => {
  const LINKEDIN = 'https://www.linkedin.com/jobs/view/4500977840';
  const emptyPage: FetchedPage = { html: html('<div id="root"></div>').replace('<title>Careers</title>', ''), finalUrl: URL_OK, status: 200 };
  const barePage: FetchedPage = { html: bareJobPage, finalUrl: URL_OK, status: 200 };

  /** A chrome reader that behaves as `chrome` says, and a separate rig's reader as the backup. */
  function withBackup(chrome: RigOptions, backup: RigOptions = {}) {
    const r = rig({ obeysRobots: false, linkedIn: true, ...chrome });
    const second = rig(backup);
    return { r, backupFetched: second.fetched, deps: { ...r.deps, backup: second.deps.reader.fetcher } };
  }

  it('is not used when Chrome reads the page', async () => {
    const id = await newTask();
    const { r, backupFetched, deps } = withBackup({});

    await processExtractionTask(id, deps);

    expect(await stored(id)).toMatchObject({ status: 'COMPLETED' });
    expect(backupFetched).toEqual([]);
    expect(r.events.at(-1)).toMatchObject({ stage: 'COMPLETED', fetcher: 'chrome' });
  });

  it.each<[string, RigOptions]>([
    ['a refusal', { page: { html: '', finalUrl: URL_OK, status: 403 } }],
    ['a page that did not open', { fetchError: new PageFetchError('NAVIGATION_FAILED') }],
    ['a time-out', { fetchError: new PageFetchError('PAGE_TIMEOUT') }],
    ['a crashed browser', { fetchError: new PageFetchError('NAVIGATION_FAILED', true) }],
    ['a browser that cannot start', { fetchError: new Error("Executable doesn't exist") }],
    ['an empty page', { page: emptyPage }],
  ])('reads the page after %s', async (_name, chrome) => {
    const id = await newTask();
    const { r, backupFetched, deps } = withBackup(chrome);

    await processExtractionTask(id, deps, { attempt: 1, maxAttempts: 2 });

    expect(await stored(id)).toMatchObject({ status: 'COMPLETED', extractedData: { company: 'Acme Corp' } });
    expect(backupFetched).toEqual([URL_OK]);
    expect(r.events.filter((event) => event.stage === 'OPENING_PAGE').map((event) => event.fetcher)).toEqual(['chrome', 'crawl4ai']);
    expect(r.events.at(-1)).toMatchObject({ stage: 'COMPLETED', fetcher: 'crawl4ai' });
    expect(r.robotsCalls).toEqual([]);
  });

  it('reads a LinkedIn job that refused Chrome', async () => {
    const id = await newTask(LINKEDIN);
    const page = { html: html('<h1 class="topcard__title">Intern</h1><a class="topcard__org-name-link">Acme</a>'), finalUrl: LINKEDIN, status: 200 };
    const { backupFetched, deps } = withBackup({ page: { html: '', finalUrl: LINKEDIN, status: 429 } }, { page });

    await processExtractionTask(id, deps);

    expect(await stored(id)).toMatchObject({ status: 'COMPLETED', extractedData: { title: 'Intern' } });
    expect(backupFetched).toEqual([LINKEDIN]);
  });

  it.each<[string, RigOptions]>([
    ['JOB_LIST', { page: barePage, aiResult: answer({}, { pageKind: 'JOB_LIST' }) }],
    ['RATE_LIMITED', { page: barePage, aiResult: { ok: false, reason: 'RATE_LIMIT' } }],
    ['AI_UNAVAILABLE', { page: barePage, aiResult: { ok: false, reason: 'FAILED' } }],
    ['AI_KEY_REJECTED', { page: barePage, aiResult: { ok: false, reason: 'AUTH' } }],
    ['AI_KEY_MISSING', { withoutKey: true }],
    ['UNSUPPORTED_CONTENT', { fetchError: new PageFetchError('UNSUPPORTED_CONTENT') }],
    ['NOTHING_EXTRACTED', { page: { html: '', finalUrl: URL_OK, status: 404 } }],
    ['NAVIGATION_FAILED', { page: { html: '', finalUrl: URL_OK, status: 500 } }],
    ['URL_BLOCKED', { page: { html: jobPage, finalUrl: 'http://10.0.0.1/', status: 200 } }],
  ])('is not used for %s when it would be the same again', async (code, chrome) => {
    const id = await newTask();
    const { backupFetched, deps } = withBackup(chrome);

    await processExtractionTask(id, deps);

    expect(await stored(id)).toMatchObject({ status: 'FAILED', errorCode: code });
    expect(backupFetched).toEqual([]);
  });

  it.each<[string, RigOptions, RigOptions, string]>([
    ["Chrome's failure when the backup cannot open the page either", { fetchError: new PageFetchError('PAGE_TIMEOUT') }, { page: { html: '', finalUrl: URL_OK, status: 403 } }, 'PAGE_TIMEOUT'],
    ["what the backup found when it could open the page", { page: { html: '', finalUrl: URL_OK, status: 403 } }, { page: emptyPage }, 'NOTHING_EXTRACTED'],
  ])('reports %s', async (_name, chrome, backup, code) => {
    const id = await newTask();
    const { deps } = withBackup(chrome, backup);

    await processExtractionTask(id, deps);

    expect(await stored(id)).toMatchObject({ status: 'FAILED', errorCode: code });
  });

  it('leaves the retry to the queue when Chrome could not start and the backup fails too', async () => {
    const id = await newTask();
    const { deps } = withBackup({ fetchError: new Error("Executable doesn't exist") }, { fetchError: new PageFetchError('NAVIGATION_FAILED') });

    await expect(processExtractionTask(id, deps, { attempt: 1, maxAttempts: 2 })).rejects.toThrow("Executable doesn't exist");
    expect(await stored(id)).toMatchObject({ status: 'PROCESSING' });
  });
});

describe('announcing changes', () => {
  it('announces every change after it is stored, ending with the finished task', async () => {
    const id = await newTask();
    const r = rig();
    const seen: string[] = [];
    r.deps.notify = async (taskId) => {
      expect(taskId).toBe(id);
      const task = await stored(taskId);
      seen.push(`${task.status} ${task.stage}`);
    };

    await processExtractionTask(id, r.deps);

    expect(seen).toEqual([
      'PROCESSING QUEUED',
      'PROCESSING URL_VALIDATED',
      'PROCESSING OPENING_PAGE',
      'PROCESSING EXTRACTING_METADATA',
      'PROCESSING NORMALIZING',
      'COMPLETED COMPLETED',
    ]);
  });

  it('announces a failed task', async () => {
    const id = await newTask();
    const r = rig({ fetchError: new PageFetchError('PAGE_TIMEOUT') });
    const notify = vi.fn(() => Promise.resolve());
    r.deps.notify = notify;

    await processExtractionTask(id, r.deps);

    expect((await stored(id)).status).toBe('FAILED');
    // Claim, URL_VALIDATED, OPENING_PAGE, FAILED.
    expect(notify).toHaveBeenCalledTimes(4);
  });

  it('says nothing for a task that was already finished', async () => {
    const id = await newTask();
    await ExtractionTask.updateOne({ _id: id }, { $set: { status: 'COMPLETED', stage: 'COMPLETED' } });
    const r = rig();
    const notify = vi.fn(() => Promise.resolve());
    r.deps.notify = notify;

    await processExtractionTask(id, r.deps);

    expect(notify).not.toHaveBeenCalled();
  });

  it('completes the task even when announcing fails', async () => {
    const id = await newTask();
    const r = rig();
    r.deps.notify = () => Promise.reject(new Error('redis://secret down'));

    await processExtractionTask(id, r.deps);

    expect((await stored(id)).status).toBe('COMPLETED');
    expect(r.events).toContainEqual({ taskId: id, stage: 'NOTIFY', outcome: 'failed' });
    expect(JSON.stringify(r.events)).not.toContain('secret');
  });
});

describe('lnkd.in short links', () => {
  const SHORT = 'https://lnkd.in/p/abc';
  const POST = 'https://www.linkedin.com/posts/acme_hiring-1';
  const postPage: FetchedPage = {
    html: html('<p data-test-id="main-feed-activity-card__commentary">We are hiring a Backend Engineer.</p>'),
    finalUrl: POST,
    status: 200,
  };

  function shortLinkRig(destination: string | null, options: RigOptions = {}) {
    const r = rig({ obeysRobots: false, linkedIn: true, ...options });
    const resolveShortLink = vi.fn(() => Promise.resolve(destination));
    const deps: ProcessorDeps = { ...r.deps, resolveShortLink };
    return { r, deps, resolveShortLink };
  }

  it('reads the LinkedIn post it leads to, without tracking parameters', async () => {
    const id = await newTask(SHORT);
    const { r, deps } = shortLinkRig(`${POST}/?rcm=person`, { page: postPage });

    await processExtractionTask(id, deps);

    expect(await stored(id)).toMatchObject({
      status: 'COMPLETED',
      sourceUrl: SHORT,
      finalUrl: POST,
      extractedData: { description: 'We are hiring a Backend Engineer.' },
    });
    expect(r.fetched).toEqual([POST]);
    expect(r.robotsCalls).toEqual([]);
  });

  it('reads another site the normal way with the chrome reader, without robots.txt', async () => {
    const id = await newTask(SHORT);
    const { r, deps } = shortLinkRig(URL_OK);

    await processExtractionTask(id, deps);

    expect((await stored(id)).status).toBe('COMPLETED');
    expect(r.robotsCalls).toEqual([]);
    expect(r.fetched).toEqual([URL_OK]);
  });

  it('reports a failed destination fetch with the one reader', async () => {
    const id = await newTask(SHORT);
    const { r, deps } = shortLinkRig(URL_OK, { fetchError: new PageFetchError('PAGE_TIMEOUT') });

    await processExtractionTask(id, deps);

    expect(await stored(id)).toMatchObject({ status: 'FAILED', errorCode: 'PAGE_TIMEOUT' });
    expect(r.fetched).toEqual([URL_OK]);
  });

  it.each([
    ['a private address', 'http://169.254.169.254/latest', 'URL_BLOCKED'],
    ['an unsafe scheme', 'file:///etc/passwd', 'URL_BLOCKED'],
    ['another LinkedIn page', 'https://www.linkedin.com/in/jane', 'SITE_RESTRICTED'],
    ['another short link', 'https://lnkd.in/other', 'SITE_RESTRICTED'],
    ['a domain the operator blocked', 'https://blocked.example/1', 'SITE_RESTRICTED'],
    ['nowhere', null, 'NAVIGATION_FAILED'],
  ])('opens nothing when it leads to %s', async (_name, destination, code) => {
    const id = await newTask(SHORT);
    const { r, deps } = shortLinkRig(destination);

    await processExtractionTask(id, { ...deps, extraRestrictedDomains: ['blocked.example'] });

    expect(await stored(id)).toMatchObject({ status: 'FAILED', errorCode: code });
    expect(r.fetched).toEqual([]);
  });

  it('stays restricted, and is not looked up, while LinkedIn is off', async () => {
    const id = await newTask(SHORT);
    const { deps, resolveShortLink } = shortLinkRig(POST);

    await processExtractionTask(id, { ...deps, reader: { ...deps.reader, linkedIn: false } });

    expect(await stored(id)).toMatchObject({ errorCode: 'SITE_RESTRICTED' });
    expect(resolveShortLink).not.toHaveBeenCalled();
  });
});
