import { z } from 'zod';
import {
  GeminiApiError,
  type ErrorKind,
  type GeminiEvent,
  type GeminiFile,
  type GeminiTransport,
} from './gemini.types.js';

/**
 * Shared Gemini call chain: bounded retry, rate-limit handling, model fallback and time budget.
 * A runner remembers refusals and cooldowns, so it belongs to one API key; never share one runner
 * between users. Nothing here assumes the configured models share a quota, that switching models
 * helps, or that any model is free to use: a second 429 simply stops the chain.
 */

export const MAX_CALLS = 4;
export const TOTAL_BUDGET_MS = 30_000;
export const CALL_TIMEOUT_MS = 15_000;
const SHORT_RETRY_MAX_MS = 5_000;
const MODEL_COOLDOWN_MS = 5 * 60_000;
const AUTH_BREAKER_MS = 15 * 60_000;
const BACKOFF_BASE_MS = 1_000;
const BACKOFF_CAP_MS = 4_000;
const MAX_ATTEMPTS_PER_MODEL = 2;

function classify(error: unknown): { kind: ErrorKind; retryAfterMs?: number; projectWide: boolean } {
  if (!(error instanceof GeminiApiError)) {
    return { kind: 'TEMPORARY', projectWide: false };
  }
  const { status, options } = error;
  const projectWide = options.projectWide === true;
  if (options.timedOut === true) {
    // A call that hung will probably hang again; retrying it would use up the whole time budget.
    return { kind: 'TIMEOUT', projectWide };
  }
  if (status === 401 || status === 403 || (status === 400 && options.invalidKey === true)) {
    return { kind: 'AUTH', projectWide };
  }
  if (status === 429) {
    return { kind: 'RATE_LIMIT', retryAfterMs: options.retryAfterMs, projectWide };
  }
  if (status === 404) {
    return { kind: 'MODEL_NOT_FOUND', projectWide };
  }
  if (status === 0 || status === 408 || status >= 500) {
    return { kind: 'TEMPORARY', projectWide };
  }
  return { kind: 'BAD_REQUEST', projectWide };
}

export interface GeminiRunnerOptions {
  transport: GeminiTransport;
  /** In order of preference; the second is used only when the first cannot answer. */
  models: readonly string[];
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  onEvent?: (event: GeminiEvent) => void;
}

export interface GeminiRunLimits {
  maxCalls?: number;
  totalBudgetMs?: number;
  callTimeoutMs?: number;
}

export interface GeminiRunInput<T> {
  prompt: string;
  schema: z.ZodType<T>;
  maxOutputTokens: number;
  file?: GeminiFile;
  limits?: GeminiRunLimits;
}

export type GeminiFailureReason = 'NOT_CONFIGURED' | 'AUTH' | 'RATE_LIMIT' | 'FAILED';

export type GeminiResult<T> =
  | { ok: true; value: T; model: string }
  | { ok: false; reason: GeminiFailureReason };

export interface GeminiRunner {
  /** Returns validated values, or a failure reason. Never throws. */
  run<T>(input: GeminiRunInput<T>): Promise<GeminiResult<T>>;
}

export function createGeminiRunner(options: GeminiRunnerOptions): GeminiRunner {
  const { transport, models } = options;
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const random = options.random ?? Math.random;
  const emit = options.onEvent ?? (() => undefined);

  // Memory of this runner: stop hammering an account or model that just refused us. It belongs to
  // one API key, so never share a runner between users.
  let authBlockedUntil = 0;
  const modelCooldownUntil = new Map<string, number>();

  async function run<T>(input: GeminiRunInput<T>): Promise<GeminiResult<T>> {
    if (models.length === 0) {
      return { ok: false, reason: 'NOT_CONFIGURED' };
    }
    if (now() < authBlockedUntil) {
      return { ok: false, reason: 'AUTH' };
    }

    let jsonSchema: unknown;
    try {
      jsonSchema = z.toJSONSchema(input.schema);
    } catch {
      return { ok: false, reason: 'FAILED' };
    }

    const maxCalls = input.limits?.maxCalls ?? MAX_CALLS;
    const totalBudgetMs = input.limits?.totalBudgetMs ?? TOTAL_BUDGET_MS;
    const callTimeoutMs = input.limits?.callTimeoutMs ?? CALL_TIMEOUT_MS;
    const deadline = now() + totalBudgetMs;
    let calls = 0;
    let rateLimitedEarlier = false;
    let triedModel = false;
    let endedWithRateLimit = false;

    for (const model of models) {
      if (now() < (modelCooldownUntil.get(model) ?? 0)) {
        continue;
      }
      triedModel = true;
      endedWithRateLimit = false;

      let attempts = 0;
      let shortRetryUsed = false;
      while (attempts < MAX_ATTEMPTS_PER_MODEL) {
        if (calls >= maxCalls) {
          emit({ type: 'stopped', reason: 'calls' });
          return { ok: false, reason: 'FAILED' };
        }
        const remaining = deadline - now();
        if (remaining <= 0) {
          emit({ type: 'stopped', reason: 'budget' });
          return { ok: false, reason: 'FAILED' };
        }

        calls += 1;
        attempts += 1;
        try {
          const raw = await transport.generate({
            model,
            prompt: input.prompt,
            signal: AbortSignal.timeout(Math.min(callTimeoutMs, remaining)),
            jsonSchema,
            maxOutputTokens: input.maxOutputTokens,
            ...(input.file ? { file: input.file } : {}),
          });
          const parsed = input.schema.safeParse(JSON.parse(raw));
          if (!parsed.success) {
            emit({ type: 'model_failed', model, kind: 'INVALID_OUTPUT' });
            break;
          }
          return { ok: true, value: parsed.data, model };
        } catch (error) {
          const failure = error instanceof SyntaxError ? null : classify(error);
          if (failure === null) {
            emit({ type: 'model_failed', model, kind: 'INVALID_OUTPUT' });
            break; // not JSON: do not repeat the same prompt on this model
          }

          if (failure.kind === 'AUTH') {
            // The key or project is refused. Another model cannot fix that, so stop everything.
            authBlockedUntil = now() + AUTH_BREAKER_MS;
            emit({ type: 'auth_failed' });
            emit({ type: 'breaker_open' });
            return { ok: false, reason: 'AUTH' };
          }

          if (failure.kind === 'RATE_LIMIT') {
            emit({ type: 'rate_limited', model });
            const retryAfter = failure.retryAfterMs;
            if (!shortRetryUsed && !rateLimitedEarlier && retryAfter !== undefined && retryAfter <= SHORT_RETRY_MAX_MS) {
              shortRetryUsed = true;
              attempts -= 1; // a short, server-requested wait does not use up a retry
              await sleep(Math.min(retryAfter, Math.max(0, deadline - now())));
              continue;
            }
            modelCooldownUntil.set(model, now() + MODEL_COOLDOWN_MS);
            // One probe of the next model, and only if this refusal is not project-wide or a
            // repeat. Whether models share a quota is unknown, so a second 429 ends it.
            if (failure.projectWide || rateLimitedEarlier) {
              emit({ type: 'stopped', reason: 'rate_limit' });
              return { ok: false, reason: 'RATE_LIMIT' };
            }
            rateLimitedEarlier = true;
            endedWithRateLimit = true;
            break;
          }

          if (failure.kind === 'TEMPORARY' && attempts < MAX_ATTEMPTS_PER_MODEL) {
            const backoff = Math.min(BACKOFF_CAP_MS, BACKOFF_BASE_MS * 2 ** (attempts - 1));
            const jitter = Math.floor(random() * backoff * 0.25);
            await sleep(Math.min(backoff + jitter, Math.max(0, deadline - now())));
            continue;
          }

          emit({ type: 'model_failed', model, kind: failure.kind });
          break; // 404, other 4xx, or temporary errors that persisted: next model
        }
      }
    }
    if (!triedModel || endedWithRateLimit) {
      return { ok: false, reason: 'RATE_LIMIT' };
    }
    return { ok: false, reason: 'FAILED' };
  }

  return { run };
}
