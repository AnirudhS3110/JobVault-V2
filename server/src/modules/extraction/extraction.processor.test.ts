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
    fetcher,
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
    const files = ['extraction.processor.ts', 'crawl4ai-fetcher.ts', 'linkedin-extractor.ts', 'linkedin-short-link.ts', 'extractors.ts', 'page-text.ts', 'job-data.ts', 'read-job-page.ts', 'gemini.client.ts', 'gemini.answer.ts', 'gemini.prompt.ts', 'extraction.data.ts', '../ai/gemini.config.ts', '../ai/gemini.runner.ts', '../ai/gemini.transport.ts', '../ai/gemini.types.ts', '../ai-keys/user-key.reader.ts'];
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

  it.each([404, 500, 301])('HTTP %i is NAVIGATION_FAILED', async (status) => {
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
      descriptionStart: null,
      descriptionEnd: null,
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

describe('Crawl4AI fallback', () => {
  const LINKEDIN = 'https://www.linkedin.com/jobs/view/4500977840';
  const linkedInPage: FetchedPage = {
    html: html('<h1 class="topcard__title">Intern</h1><a class="topcard__org-name-link">Acme</a><form><input type="password"></form>'),
    finalUrl: LINKEDIN,
    status: 200,
  };
  const emptyPage = html('<div id="root"></div>').replace('<title>Careers</title>', '');
  const deeplyNested = html(`${'<div>'.repeat(20_000)}We build tools${'</div>'.repeat(20_000)}`);

  /** A rig whose fallback is a second, separate rig's fetcher. */
  function withFallback(
    primary: Parameters<typeof rig>[0] = {},
    second: Parameters<typeof rig>[0] = {},
    linkedIn = true,
  ): { r: Rig; fallbackFetched: string[]; deps: ProcessorDeps } {
    const r = rig(primary);
    const other = rig(second);
    return {
      r,
      fallbackFetched: other.fetched,
      deps: { ...r.deps, fallback: { fetcher: other.deps.fetcher, linkedIn } },
    };
  }

  it('is not used when Playwright reads the page', async () => {
    const id = await newTask();
    const { deps, fallbackFetched } = withFallback();

    await processExtractionTask(id, deps);

    expect((await stored(id)).status).toBe('COMPLETED');
    expect(fallbackFetched).toEqual([]);
  });

  it.each([
    ['a bot wall', { page: { html: '', finalUrl: URL_OK, status: 403 } }],
    ['a CAPTCHA', { page: { html: html('<div class="g-recaptcha"></div>'), finalUrl: URL_OK, status: 200 } }],
    ['a load error', { fetchError: new PageFetchError('NAVIGATION_FAILED') }],
    ['a timeout', { fetchError: new PageFetchError('PAGE_TIMEOUT') }],
    ['an empty page', { page: { html: emptyPage, finalUrl: URL_OK, status: 200 } }],
  ])('reads the page once more after %s', async (_name, primary) => {
    const id = await newTask();
    const { r, deps, fallbackFetched } = withFallback(primary);

    await processExtractionTask(id, deps);

    expect(await stored(id)).toMatchObject({ status: 'COMPLETED', errorCode: null, extractedData: { company: 'Acme Corp' } });
    expect(fallbackFetched).toEqual([URL_OK]);
    expect(r.events.filter((event) => event.stage === 'OPENING_PAGE')).toEqual([
      expect.objectContaining({ fetcher: 'playwright' }),
      expect.objectContaining({ fetcher: 'crawl4ai' }),
    ]);
  });

  it('reads the page once more when no job was found on it', async () => {
    const id = await newTask();
    const { r, deps, fallbackFetched } = withFallback({ page: { html: bareJobPage, finalUrl: URL_OK, status: 200 } });
    r.ai.extract.mockResolvedValueOnce(answer({}, { pageKind: 'NO_JOB' }));

    await processExtractionTask(id, deps);

    expect(await stored(id)).toMatchObject({ status: 'COMPLETED', extractedData: { company: 'Acme Corp' } });
    expect(fallbackFetched).toEqual([URL_OK]);
    expect(r.aiFor).toHaveBeenCalledOnce();
  });

  it.each<[string, Parameters<typeof rig>[0]]>([
    ['JOB_LIST', { aiResult: answer({}, { pageKind: 'JOB_LIST' }) }],
    ['RATE_LIMITED', { aiResult: { ok: false, reason: 'RATE_LIMIT' } }],
    ['AI_UNAVAILABLE', { aiResult: { ok: false, reason: 'FAILED' } }],
    ['AI_KEY_REJECTED', { aiResult: { ok: false, reason: 'AUTH' } }],
    ['AI_KEY_MISSING', { withoutKey: true }],
    ['UNSUPPORTED_CONTENT', { page: { html: deeplyNested, finalUrl: URL_OK, status: 200 } }],
  ])('is never used for %s: the page itself was not the problem', async (code, primary) => {
    const id = await newTask();
    const { deps, fallbackFetched } = withFallback({ page: { html: bareJobPage, finalUrl: URL_OK, status: 200 }, ...primary });

    await processExtractionTask(id, deps);

    expect(await stored(id)).toMatchObject({ status: 'FAILED', errorCode: code });
    expect(fallbackFetched).toEqual([]);
  }, 20_000);

  it('does not retry a page nested too deeply to read', async () => {
    const id = await newTask();
    const { deps, fallbackFetched } = withFallback({ page: { html: deeplyNested, finalUrl: URL_OK, status: 200 } });

    await expect(processExtractionTask(id, deps, { attempt: 1, maxAttempts: 2 })).resolves.toBeUndefined();
    expect(await stored(id)).toMatchObject({ status: 'FAILED', errorCode: 'UNSUPPORTED_CONTENT' });
    expect(fallbackFetched).toEqual([]);
  }, 20_000);

  it('ends with the second failure when both readers fail', async () => {
    const id = await newTask();
    const { deps } = withFallback(
      { fetchError: new PageFetchError('PAGE_TIMEOUT') },
      { page: { html: '', finalUrl: URL_OK, status: 429 } },
    );

    await processExtractionTask(id, deps);

    expect(await stored(id)).toMatchObject({ status: 'FAILED', errorCode: 'ACCESS_RESTRICTED' });
  });

  it.each(['DISALLOWED_BY_ROBOTS', 'UNVERIFIABLE'] as const)(
    'skips Playwright and asks robots.txt only once when it answers %s',
    async (reason) => {
      const id = await newTask();
      const { r, deps, fallbackFetched } = withFallback({ robots: () => ({ allowed: false, reason }) });

      await processExtractionTask(id, deps);

      expect((await stored(id)).status).toBe('COMPLETED');
      expect(r.fetched).toEqual([]);
      expect(r.robotsCalls).toEqual([URL_OK]);
      expect(fallbackFetched).toEqual([URL_OK]);
    },
  );

  it('is used when robots.txt refuses a redirect hop', async () => {
    const id = await newTask();
    const { deps, fallbackFetched } = withFallback({
      hops: ['https://other.example.org/x'],
      robots: (url) => (url === URL_OK ? { allowed: true } : { allowed: false, reason: 'DISALLOWED_BY_ROBOTS' }),
    });

    await processExtractionTask(id, deps);

    expect(fallbackFetched).toEqual([URL_OK]);
  });

  it.each([
    ['a private address', { robots: () => ({ allowed: false, reason: 'URL_NOT_ALLOWED' }) as const }, 'URL_BLOCKED'],
    ['a redirect to a private address', { hops: ['http://127.0.0.1/'] }, 'URL_BLOCKED'],
    ['a redirect to a restricted site', { hops: ['https://lnkd.in/abc'] }, 'SITE_RESTRICTED'],
    ['a redirect to LinkedIn', { hops: [LINKEDIN] }, 'SITE_RESTRICTED'],
    ['a file that is not a page', { fetchError: new PageFetchError('UNSUPPORTED_CONTENT') }, 'UNSUPPORTED_CONTENT'],
  ])('is never used for %s', async (_name, primary, code) => {
    const id = await newTask();
    const { deps, fallbackFetched } = withFallback(primary);

    await processExtractionTask(id, deps);

    expect(await stored(id)).toMatchObject({ status: 'FAILED', errorCode: code });
    expect(fallbackFetched).toEqual([]);
  });

  it('is never used for a domain the operator blocked, LinkedIn included', async () => {
    const id = await newTask(LINKEDIN);
    const { deps, fallbackFetched } = withFallback();

    await processExtractionTask(id, { ...deps, extraRestrictedDomains: ['linkedin.com'] });

    expect(await stored(id)).toMatchObject({ errorCode: 'SITE_RESTRICTED' });
    expect(fallbackFetched).toEqual([]);
  });

  it('rejects a page the container was redirected to when that URL is not allowed', async () => {
    const id = await newTask();
    const { deps } = withFallback(
      { fetchError: new PageFetchError('PAGE_TIMEOUT') },
      { page: { html: jobPage, finalUrl: 'http://169.254.169.254/latest', status: 200 } },
    );

    await processExtractionTask(id, deps);

    expect(await stored(id)).toMatchObject({ errorCode: 'URL_BLOCKED', extractedData: null });
  });

  it('reads LinkedIn directly, without robots.txt or Playwright', async () => {
    const id = await newTask(LINKEDIN);
    const { r, deps, fallbackFetched } = withFallback({}, { page: linkedInPage });

    await processExtractionTask(id, deps);

    expect(await stored(id)).toMatchObject({ status: 'COMPLETED', extractedData: { title: 'Intern', company: 'Acme' } });
    expect(r.robotsCalls).toEqual([]);
    expect(r.fetched).toEqual([]);
    expect(fallbackFetched).toEqual([LINKEDIN]);
  });

  it.each([
    ['a redirect to the sign-in page', { ...linkedInPage, finalUrl: 'https://www.linkedin.com/authwall?x=1' }],
    ['a page with neither a job nor a post', { ...linkedInPage, html: html('<p>Sign in</p>') }],
  ])('reports %s on LinkedIn as ACCESS_RESTRICTED', async (_name, page) => {
    const id = await newTask(LINKEDIN);
    const { deps } = withFallback({}, { page });

    await processExtractionTask(id, deps);

    expect(await stored(id)).toMatchObject({ errorCode: 'ACCESS_RESTRICTED', extractedData: null });
  });

  it('keeps LinkedIn restricted when the fallback is on but LinkedIn is not', async () => {
    const id = await newTask(LINKEDIN);
    const { deps, fallbackFetched } = withFallback({}, {}, false);

    await processExtractionTask(id, deps);

    expect(await stored(id)).toMatchObject({ errorCode: 'SITE_RESTRICTED' });
    expect(fallbackFetched).toEqual([]);
  });

  it('lets a crashed browser use its retry first, then falls back on the last attempt', async () => {
    const id = await newTask();
    const { deps, fallbackFetched } = withFallback({ fetchError: new PageFetchError('NAVIGATION_FAILED', true) });

    await expect(processExtractionTask(id, deps, { attempt: 1, maxAttempts: 2 })).rejects.toThrow();
    expect(fallbackFetched).toEqual([]);
    await processExtractionTask(id, deps, { attempt: 2, maxAttempts: 2 });

    expect(fallbackFetched).toEqual([URL_OK]);
    expect((await stored(id)).status).toBe('COMPLETED');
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

  function shortLinkRig(destination: string | null, primary: Parameters<typeof rig>[0] = {}, second: Parameters<typeof rig>[0] = {}) {
    const r = rig(primary);
    const other = rig(second);
    const resolveShortLink = vi.fn(() => Promise.resolve(destination));
    const deps: ProcessorDeps = { ...r.deps, resolveShortLink, fallback: { fetcher: other.deps.fetcher, linkedIn: true } };
    return { r, deps, resolveShortLink, fallbackFetched: other.fetched };
  }

  it('reads the LinkedIn post it leads to, without tracking parameters', async () => {
    const id = await newTask(SHORT);
    const { r, deps, fallbackFetched } = shortLinkRig(`${POST}/?rcm=person`, {}, { page: postPage });

    await processExtractionTask(id, deps);

    expect(await stored(id)).toMatchObject({
      status: 'COMPLETED',
      sourceUrl: SHORT,
      finalUrl: POST,
      extractedData: { description: 'We are hiring a Backend Engineer.' },
    });
    expect(fallbackFetched).toEqual([POST]);
    expect(r.fetched).toEqual([]);
  });

  it('reads another site the normal way: robots.txt, Playwright, then the fallback', async () => {
    const id = await newTask(SHORT);
    const { r, deps, fallbackFetched } = shortLinkRig(URL_OK, { fetchError: new PageFetchError('PAGE_TIMEOUT') });

    await processExtractionTask(id, deps);

    expect((await stored(id)).status).toBe('COMPLETED');
    expect(r.robotsCalls[0]).toBe(URL_OK);
    expect(r.fetched).toEqual([URL_OK]);
    expect(fallbackFetched).toEqual([URL_OK]);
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
    const { r, deps, fallbackFetched } = shortLinkRig(destination);

    await processExtractionTask(id, { ...deps, extraRestrictedDomains: ['blocked.example'] });

    expect(await stored(id)).toMatchObject({ status: 'FAILED', errorCode: code });
    expect([...r.fetched, ...fallbackFetched]).toEqual([]);
  });

  it('stays restricted, and is not looked up, while LinkedIn is off', async () => {
    const id = await newTask(SHORT);
    const { deps, resolveShortLink } = shortLinkRig(POST);

    await processExtractionTask(id, { ...deps, fallback: null });

    expect(await stored(id)).toMatchObject({ errorCode: 'SITE_RESTRICTED' });
    expect(resolveShortLink).not.toHaveBeenCalled();
  });
});
