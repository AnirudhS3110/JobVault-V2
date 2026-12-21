import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  CALL_TIMEOUT_MS,
  MAX_CALLS,
  createGeminiRunner,
  type GeminiRunLimits,
  type GeminiRunner,
} from './gemini.runner.js';
import { GeminiApiError, type GeminiEvent, type GeminiRequest, type GeminiTransport } from './gemini.types.js';

const ANSWER_SCHEMA = z.object({ answer: z.string(), count: z.number().int() });
const GOOD = { answer: 'hello', count: 3 };
const PROMPT = 'Reply with a greeting.';

type Step = string | GeminiApiError | Error;

interface Harness {
  runner: GeminiRunner;
  calls: string[];
  requests: GeminiRequest[];
  sleeps: number[];
  events: GeminiEvent[];
  advance(ms: number): void;
}

function harness(steps: Step[], models: string[] = ['primary-model', 'fallback-model']): Harness {
  const calls: string[] = [];
  const requests: GeminiRequest[] = [];
  const sleeps: number[] = [];
  const events: GeminiEvent[] = [];
  let clock = 1_000_000;
  const queue = [...steps];
  const transport: GeminiTransport = {
    generate: (request) => {
      calls.push(request.model);
      requests.push(request);
      const step = queue.shift();
      if (step === undefined) {
        return Promise.reject(new Error('test script ran out of steps'));
      }
      return typeof step === 'string' ? Promise.resolve(step) : Promise.reject(step);
    },
  };
  const runner = createGeminiRunner({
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
  return { runner, calls, requests, sleeps, events, advance: (ms) => (clock += ms) };
}

const ok = (value: unknown = GOOD): string => JSON.stringify(value);
const http = (status: number, options: ConstructorParameters<typeof GeminiApiError>[2] = {}): GeminiApiError =>
  new GeminiApiError(status, `HTTP ${status}`, options);

const ask = (
  h: Harness,
  overrides: {
    prompt?: string;
    limits?: GeminiRunLimits;
    file?: { mimeType: string; data: Buffer };
    maxOutputTokens?: number;
  } = {},
) =>
  h.runner.run({
    prompt: PROMPT,
    schema: ANSWER_SCHEMA,
    maxOutputTokens: 512,
    ...overrides,
  });

afterEach(() => {
  vi.restoreAllMocks();
});

describe('successful run', () => {
  it('returns validated values from the primary model with one call', async () => {
    const h = harness([ok()]);

    const result = await ask(h);

    expect(result).toEqual({ ok: true, value: GOOD, model: 'primary-model' });
    expect(h.calls).toEqual(['primary-model']);
  });

  it('sends the prompt, schema, output limit and file to the transport', async () => {
    const h = harness([ok()]);
    const file = { mimeType: 'application/pdf', data: Buffer.from('%PDF-1.7 resume') };

    const result = await ask(h, { maxOutputTokens: 777, file });

    expect(result).toEqual({ ok: true, value: GOOD, model: 'primary-model' });
    expect(h.requests).toEqual([
      expect.objectContaining({
        model: 'primary-model',
        prompt: PROMPT,
        jsonSchema: z.toJSONSchema(ANSWER_SCHEMA),
        maxOutputTokens: 777,
        file,
      }),
    ]);
    expect(h.requests[0]?.signal).toBeInstanceOf(AbortSignal);
  });
});

describe('failure reasons', () => {
  it('reports NOT_CONFIGURED when no model is configured', async () => {
    const h = harness([ok()], []);

    expect(await ask(h)).toEqual({ ok: false, reason: 'NOT_CONFIGURED' });
    expect(h.calls).toEqual([]);
    expect(h.events).toEqual([]);
  });

  it.each([
    ['401', http(401)],
    ['403', http(403)],
    ['400 with an invalid key', http(400, { invalidKey: true })],
  ])('reports AUTH for %s and emits the auth events in order', async (_label, error) => {
    const h = harness([error, ok()]);

    expect(await ask(h)).toEqual({ ok: false, reason: 'AUTH' });
    expect(h.calls).toEqual(['primary-model']);
    expect(h.events).toEqual([{ type: 'auth_failed' }, { type: 'breaker_open' }]);
  });

  it('reports AUTH while the block lasts, then tries again after it', async () => {
    const h = harness([http(403), ok()]);
    await ask(h);

    expect(await ask(h)).toEqual({ ok: false, reason: 'AUTH' });
    expect(h.calls).toHaveLength(1);
    expect(h.events).toEqual([{ type: 'auth_failed' }, { type: 'breaker_open' }]);

    h.advance(16 * 60_000);
    expect(await ask(h)).toEqual({ ok: true, value: GOOD, model: 'primary-model' });
  });

  it('reports RATE_LIMIT when a project-wide 429 stops the chain', async () => {
    const h = harness([http(429, { projectWide: true }), ok()]);

    expect(await ask(h)).toEqual({ ok: false, reason: 'RATE_LIMIT' });
    expect(h.calls).toEqual(['primary-model']);
    expect(h.events).toEqual([
      { type: 'rate_limited', model: 'primary-model' },
      { type: 'stopped', reason: 'rate_limit' },
    ]);
  });

  it('reports RATE_LIMIT after a second 429', async () => {
    const h = harness([http(429), http(429), ok()]);

    expect(await ask(h)).toEqual({ ok: false, reason: 'RATE_LIMIT' });
    expect(h.calls).toEqual(['primary-model', 'fallback-model']);
    expect(h.events).toEqual([
      { type: 'rate_limited', model: 'primary-model' },
      { type: 'rate_limited', model: 'fallback-model' },
      { type: 'stopped', reason: 'rate_limit' },
    ]);
  });

  it('reports RATE_LIMIT while every model is cooling down after a 429', async () => {
    const h = harness([http(429), ok()], ['only-model']);

    expect(await ask(h)).toEqual({ ok: false, reason: 'RATE_LIMIT' });
    const eventsAfterFirstRun = [...h.events];

    expect(await ask(h)).toEqual({ ok: false, reason: 'RATE_LIMIT' });
    expect(h.calls).toEqual(['only-model']);
    expect(h.events).toEqual(eventsAfterFirstRun);
  });

  it('reports FAILED when every model returns invalid JSON or the wrong shape', async () => {
    for (const bad of ['not json at all', ok({ answer: 5, count: 3 }), ok({ answer: 'hello' })]) {
      const h = harness([bad, bad]);

      expect(await ask(h)).toEqual({ ok: false, reason: 'FAILED' });
      expect(h.calls).toEqual(['primary-model', 'fallback-model']);
      expect(h.events).toEqual([
        { type: 'model_failed', model: 'primary-model', kind: 'INVALID_OUTPUT' },
        { type: 'model_failed', model: 'fallback-model', kind: 'INVALID_OUTPUT' },
      ]);
    }
  });

  it('reports FAILED for timeouts', async () => {
    const h = harness([http(0, { timedOut: true }), http(0, { timedOut: true })]);

    expect(await ask(h)).toEqual({ ok: false, reason: 'FAILED' });
    expect(h.calls).toEqual(['primary-model', 'fallback-model']);
    expect(h.events).toEqual([
      { type: 'model_failed', model: 'primary-model', kind: 'TIMEOUT' },
      { type: 'model_failed', model: 'fallback-model', kind: 'TIMEOUT' },
    ]);
  });

  it('reports FAILED for server errors and emits the model failures', async () => {
    const h = harness([http(503), http(503), http(503), http(503)]);

    expect(await ask(h)).toEqual({ ok: false, reason: 'FAILED' });
    expect(h.calls).toEqual(['primary-model', 'primary-model', 'fallback-model', 'fallback-model']);
    expect(h.events).toEqual([
      { type: 'model_failed', model: 'primary-model', kind: 'TEMPORARY' },
      { type: 'model_failed', model: 'fallback-model', kind: 'TEMPORARY' },
    ]);
  });

  it('reports FAILED when the time budget is used up', async () => {
    const h = harness([http(500), http(500)]);

    expect(await ask(h, { limits: { totalBudgetMs: 500 } })).toEqual({ ok: false, reason: 'FAILED' });
    expect(h.calls).toEqual(['primary-model']);
    expect(h.sleeps).toEqual([500]);
    expect(h.events).toEqual([{ type: 'stopped', reason: 'budget' }]);
  });

  it('reports FAILED when the call count is used up', async () => {
    const h = harness(Array.from({ length: 6 }, () => http(500)), ['m1', 'm2', 'm3']);

    expect(await ask(h)).toEqual({ ok: false, reason: 'FAILED' });
    expect(h.calls).toHaveLength(MAX_CALLS);
    expect(h.events).toContainEqual({ type: 'stopped', reason: 'calls' });
  });

  it('never throws, even when the transport throws something odd', async () => {
    const h = harness([Object.assign(new Error('boom'), { status: 'weird' }), new Error('boom')], ['only-model']);

    await expect(ask(h)).resolves.toEqual({ ok: false, reason: 'FAILED' });
  });
});

describe('limits', () => {
  it('overrides maxCalls for one run only', async () => {
    const h = harness(Array.from({ length: 5 }, () => http(500)));

    expect(await ask(h, { limits: { maxCalls: 1 } })).toEqual({ ok: false, reason: 'FAILED' });
    expect(h.calls).toEqual(['primary-model']);
    expect(h.events).toContainEqual({ type: 'stopped', reason: 'calls' });

    await ask(h);
    expect(h.calls.length).toBeGreaterThan(1);
  });

  it('overrides the total budget for one run only', async () => {
    const h = harness([http(500), http(500)]);

    expect(await ask(h, { limits: { totalBudgetMs: 500 } })).toEqual({ ok: false, reason: 'FAILED' });
    expect(h.sleeps).toEqual([500]);

    const other = harness([http(500), ok()]);
    expect(await ask(other)).toEqual({ ok: true, value: GOOD, model: 'primary-model' });
    expect(other.sleeps).toEqual([1000]);
  });

  it('overrides the per-call timeout for one run only', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    const h = harness([ok(), ok()]);

    await ask(h, { limits: { callTimeoutMs: 1234 } });
    expect(timeout).toHaveBeenLastCalledWith(1234);

    await ask(h);
    expect(timeout).toHaveBeenLastCalledWith(CALL_TIMEOUT_MS);
  });
});

describe('runner memory', () => {
  it('does not share an auth block between two runners', async () => {
    const a = harness([http(403), ok()]);
    const b = harness([ok()]);

    expect(await ask(a)).toEqual({ ok: false, reason: 'AUTH' });
    expect(await ask(b)).toEqual({ ok: true, value: GOOD, model: 'primary-model' });
  });

  it('does not share model cooldowns between two runners', async () => {
    const a = harness([http(429), ok()], ['only-model']);
    const b = harness([ok()], ['only-model']);

    expect(await ask(a)).toEqual({ ok: false, reason: 'RATE_LIMIT' });
    expect(await ask(a)).toEqual({ ok: false, reason: 'RATE_LIMIT' });
    expect(await ask(b)).toEqual({ ok: true, value: GOOD, model: 'only-model' });
    expect(b.calls).toEqual(['only-model']);
  });
});
