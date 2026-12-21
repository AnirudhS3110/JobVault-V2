import { describe, expect, it } from 'vitest';
import { EMPTY_EXTRACTED_DATA } from './extraction.data.js';
import {
  GeminiApiError,
  MAX_CALLS,
  createGeminiExtractor,
  groundOutput,
  hasAiGaps,
  mergeAiFields,
  type AiOutput,
  type GeminiEvent,
  type GeminiTransport,
} from './gemini.client.js';

const PAGE = 'Backend Engineer at Acme Corp. Location: Chennai, India. Full-time. Apply by 2027-03-31. Skills: Node.js, MongoDB.';
const GOOD = {
  title: 'Backend Engineer',
  company: 'Acme Corp',
  location: 'Chennai, India',
  employmentType: 'Full-time',
  experience: null,
  salary: null,
  internshipDuration: null,
  skills: ['Node.js', 'MongoDB'],
  closingDate: '2027-03-31',
};

type Step = string | GeminiApiError | Error;

interface Harness {
  extractor: ReturnType<typeof createGeminiExtractor>;
  calls: string[];
  sleeps: number[];
  events: GeminiEvent[];
  advance(ms: number): void;
}

function harness(steps: Step[], models: string[] = ['primary-model', 'fallback-model']): Harness {
  const calls: string[] = [];
  const sleeps: number[] = [];
  const events: GeminiEvent[] = [];
  let clock = 1_000_000;
  const queue = [...steps];
  const transport: GeminiTransport = {
    generate: ({ model }) => {
      calls.push(model);
      const step = queue.shift();
      if (step === undefined) {
        return Promise.reject(new Error('test script ran out of steps'));
      }
      return typeof step === 'string' ? Promise.resolve(step) : Promise.reject(step);
    },
  };
  const extractor = createGeminiExtractor({
    transport,
    models,
    now: () => clock,
    sleep: (ms) => {
      sleeps.push(ms);
      clock += ms;
      return Promise.resolve();
    },
    random: () => 0,
    onEvent: (event) => events.push(event),
  });
  return { extractor, calls, sleeps, events, advance: (ms) => (clock += ms) };
}

const ok = (value: unknown = GOOD): string => JSON.stringify(value);
const http = (status: number, options: ConstructorParameters<typeof GeminiApiError>[2] = {}): GeminiApiError =>
  new GeminiApiError(status, `HTTP ${status}`, options);

describe('successful extraction', () => {
  it('returns validated values from the primary model with one call', async () => {
    const h = harness([ok()]);

    const result = await h.extractor.extract(PAGE);

    expect(result?.model).toBe('primary-model');
    expect(result?.fields).toMatchObject({ title: 'Backend Engineer', company: 'Acme Corp', skills: ['Node.js', 'MongoDB'] });
    expect(h.calls).toEqual(['primary-model']);
  });

  it('does nothing without models or page text', async () => {
    expect(await harness([], []).extractor.extract(PAGE)).toBeNull();
    const h = harness([ok()]);
    expect(await h.extractor.extract('   ')).toBeNull();
    expect(h.calls).toHaveLength(0);
  });
});

describe('grounding and merging', () => {
  it('drops every value that the page does not contain', async () => {
    const invented = { ...GOOD, company: 'Globex Inc', salary: '$500k', skills: ['Node.js', 'Kubernetes'], closingDate: '2031-01-01' };

    const result = await harness([ok(invented)]).extractor.extract(PAGE);

    expect(result?.fields).toMatchObject({ company: null, salary: null, skills: ['Node.js'], closingDate: null, title: 'Backend Engineer' });
  });

  it('matches case and spacing loosely, but not different words', () => {
    const output = { ...GOOD, title: 'BACKEND   engineer', company: 'Acme' } as AiOutput;

    const grounded = groundOutput(output, PAGE);

    expect(grounded.title).toBe('BACKEND   engineer');
    expect(grounded.company).toBe('Acme');
    expect(groundOutput({ ...GOOD, company: 'Acme Corporation' }, PAGE).company).toBeNull();
  });

  it('fills only gaps, never overwrites page data, and never touches the description', () => {
    const page = { ...EMPTY_EXTRACTED_DATA, title: 'From the page', description: 'Page description' };

    const merged = mergeAiFields(page, { ...GOOD }, 'primary-model');

    expect(merged).toMatchObject({
      title: 'From the page',
      company: 'Acme Corp',
      description: 'Page description',
      usedAi: true,
      aiModel: 'primary-model',
    });
  });

  it('never replaces a field that already has a value, whatever the model says', () => {
    const page = {
      ...EMPTY_EXTRACTED_DATA,
      title: 'T', company: 'C', location: 'L', employmentType: 'E', experience: 'X', salary: 'S', internshipDuration: 'D',
      skills: ['Go'], closingDate: '2026-01-01',
    };
    const other: AiOutput = { ...GOOD, experience: '5 years', salary: '$1', internshipDuration: '6 months' };

    expect(mergeAiFields(page, other, 'primary-model')).toEqual(page);
    expect(hasAiGaps(page)).toBe(false);
  });

  it.each(['title', 'company', 'location', 'employmentType', 'experience', 'salary', 'internshipDuration', 'closingDate'] as const)(
    'sees a gap when only %s is missing',
    (field) => {
      const full = { title: 'T', company: 'C', location: 'L', employmentType: 'E', experience: 'X', salary: 'S', internshipDuration: 'D' };
      const page = { ...EMPTY_EXTRACTED_DATA, ...full, skills: ['Go'], closingDate: '2026-01-01', [field]: null };

      expect(hasAiGaps(page)).toBe(true);
      expect(hasAiGaps({ ...page, [field]: '2026-01-01', skills: [] })).toBe(true);
    },
  );

  it('drops a closing date when the page only mentions its year', () => {
    expect(groundOutput({ ...GOOD, closingDate: '2027-04-01' }, PAGE).closingDate).toBeNull();
    expect(groundOutput(GOOD, PAGE).closingDate).toBe('2027-03-31');
  });

  it('keeps usedAi false when the model added nothing', () => {
    const complete = { ...EMPTY_EXTRACTED_DATA, title: 'T', company: 'C' };
    const empty: AiOutput = { ...GOOD, title: null, company: null, location: null, employmentType: null, skills: [], closingDate: null };

    expect(mergeAiFields(complete, empty, 'primary-model')).toEqual(complete);
  });
});

describe('invalid output', () => {
  it.each([
    ['text that is not JSON', 'Sure! Here is the data'],
    ['JSON of the wrong shape', ok({ title: 5 })],
    ['a bad date', ok({ ...GOOD, closingDate: 'tomorrow' })],
  ])('moves to the next model once for %s, without repeating the prompt', async (_label, bad) => {
    const h = harness([bad, ok()]);

    const result = await h.extractor.extract(PAGE);

    expect(h.calls).toEqual(['primary-model', 'fallback-model']);
    expect(result?.model).toBe('fallback-model');
  });

  it('returns null when every model returns unusable output', async () => {
    const h = harness(['nope', 'still nope']);

    expect(await h.extractor.extract(PAGE)).toBeNull();
    expect(h.calls).toHaveLength(2);
  });
});

describe('authentication and permission errors', () => {
  it.each([
    ['401', http(401)],
    ['403', http(403)],
    ['400 with an invalid key', http(400, { invalidKey: true })],
  ])('%s stops at once: no second model, no retry', async (_label, error) => {
    const h = harness([error, ok()]);

    expect(await h.extractor.extract(PAGE)).toBeNull();

    expect(h.calls).toEqual(['primary-model']);
    expect(h.events).toContainEqual({ type: 'auth_failed' });
  });

  it('stays off for the cool-down period, then tries again', async () => {
    const h = harness([http(403), ok()]);
    await h.extractor.extract(PAGE);

    expect(await h.extractor.extract(PAGE)).toBeNull();
    expect(h.calls).toHaveLength(1);

    h.advance(16 * 60_000);
    expect((await h.extractor.extract(PAGE))?.model).toBe('primary-model');
  });

  it('treats an ordinary 400 as a bad request for that model only', async () => {
    const h = harness([http(400), ok()]);

    expect((await h.extractor.extract(PAGE))?.model).toBe('fallback-model');
  });
});

describe('rate limits (429)', () => {
  it('waits a short server-requested delay once and retries the same model', async () => {
    const h = harness([http(429, { retryAfterMs: 2000 }), ok()]);

    const result = await h.extractor.extract(PAGE);

    expect(h.sleeps).toEqual([2000]);
    expect(h.calls).toEqual(['primary-model', 'primary-model']);
    expect(result?.model).toBe('primary-model');
  });

  it('does not wait for a long delay: cools the model down and probes the fallback once', async () => {
    const h = harness([http(429, { retryAfterMs: 60_000 }), ok()]);

    const result = await h.extractor.extract(PAGE);

    expect(h.sleeps).toEqual([]);
    expect(h.calls).toEqual(['primary-model', 'fallback-model']);
    expect(result?.model).toBe('fallback-model');
  });

  it('stops after a second 429 and does not assume switching models helps', async () => {
    const h = harness([http(429), http(429), ok()]);

    expect(await h.extractor.extract(PAGE)).toBeNull();

    expect(h.calls).toEqual(['primary-model', 'fallback-model']);
    expect(h.events).toContainEqual({ type: 'stopped', reason: 'rate_limit' });
  });

  it('skips the fallback probe when the quota is project-wide', async () => {
    const h = harness([http(429, { projectWide: true }), ok()]);

    expect(await h.extractor.extract(PAGE)).toBeNull();

    expect(h.calls).toEqual(['primary-model']);
  });

  it('retries a short delay only once, even if the server keeps asking', async () => {
    const h = harness([http(429, { retryAfterMs: 1000 }), http(429, { retryAfterMs: 1000 }), http(429, { retryAfterMs: 1000 })]);

    expect(await h.extractor.extract(PAGE)).toBeNull();

    expect(h.sleeps).toEqual([1000]);
    expect(h.calls.length).toBeLessThanOrEqual(3);
  });

  it('remembers a rate-limited model and starts with the other one next time', async () => {
    const h = harness([http(429), ok(), ok()]);
    await h.extractor.extract(PAGE);

    await h.extractor.extract(PAGE);

    expect(h.calls).toEqual(['primary-model', 'fallback-model', 'fallback-model']);
    h.advance(6 * 60_000);
  });
});

describe('temporary errors', () => {
  it.each([500, 503, 504, 0])('backs off and retries the same model once for %i', async (status) => {
    const h = harness([http(status), ok()]);

    const result = await h.extractor.extract(PAGE);

    expect(h.calls).toEqual(['primary-model', 'primary-model']);
    expect(h.sleeps).toEqual([1000]);
    expect(result?.model).toBe('primary-model');
  });

  it('tries each model at most twice, then gives up with null', async () => {
    const h = harness([http(503), http(503), http(503), http(503), ok()]);

    expect(await h.extractor.extract(PAGE)).toBeNull();

    expect(h.calls).toEqual(['primary-model', 'primary-model', 'fallback-model', 'fallback-model']);
    expect(h.calls.length).toBeLessThanOrEqual(MAX_CALLS);
    expect(Math.max(...h.sleeps)).toBeLessThanOrEqual(4000 * 1.25);
  });

  it('treats an unknown thrown error like a temporary one', async () => {
    const h = harness([new Error('socket hang up'), ok()]);

    expect((await h.extractor.extract(PAGE))?.model).toBe('primary-model');
  });
});

describe('timeouts', () => {
  it('moves to the next model at once instead of retrying a call that hung', async () => {
    const h = harness([http(0, { timedOut: true }), ok()]);

    const result = await h.extractor.extract(PAGE);

    expect(h.calls).toEqual(['primary-model', 'fallback-model']);
    expect(h.sleeps).toEqual([]);
    expect(result?.model).toBe('fallback-model');
  });
});

describe('model not found (404)', () => {
  it('moves straight to the next model without retrying', async () => {
    const h = harness([http(404), ok()]);

    const result = await h.extractor.extract(PAGE);

    expect(h.calls).toEqual(['primary-model', 'fallback-model']);
    expect(result?.model).toBe('fallback-model');
  });

  it('works with a single configured model', async () => {
    const h = harness([http(404)], ['only-model']);

    expect(await h.extractor.extract(PAGE)).toBeNull();
    expect(h.calls).toEqual(['only-model']);
  });
});

describe('bounds', () => {
  it('never makes more than MAX_CALLS requests, whatever the errors', async () => {
    const h = harness(Array.from({ length: 20 }, () => http(500)));

    await h.extractor.extract(PAGE);

    expect(h.calls.length).toBeLessThanOrEqual(MAX_CALLS);
  });

  it('never throws, even when the transport throws something odd', async () => {
    const h = harness([Object.assign(new Error('boom'), { status: 'weird' })]);

    await expect(h.extractor.extract(PAGE)).resolves.toBeNull();
  });
});
