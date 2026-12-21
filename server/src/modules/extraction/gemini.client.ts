import { createGeminiRunner, type GeminiFailureReason, type GeminiRunLimits } from '../ai/gemini.runner.js';
import type { GeminiEvent, GeminiTransport } from '../ai/gemini.types.js';
import { answerSchema, checkAnswer, type JobReading } from './gemini.answer.js';
import { buildPrompt } from './gemini.prompt.js';

/**
 * Lets Gemini read a job page. It fills in every field the page states, and code checks each value
 * against the page (gemini.answer.ts). It never writes the description: it only marks where that
 * starts and ends. It is bounded: at most MAX_CALLS requests and 60 seconds for one page.
 *
 * Model names come from configuration. Nothing here assumes the two models share a quota, that
 * switching models helps, or that any model is free to use: a second 429 simply stops the chain.
 */

export { GeminiApiError } from '../ai/gemini.types.js';
export type { GeminiRequest } from '../ai/gemini.types.js';
export type { GeminiEvent, GeminiFailureReason, GeminiTransport };
export { MAX_CALLS } from '../ai/gemini.runner.js';
export { answerSchema, checkAnswer, type JobReading, type PageKind } from './gemini.answer.js';
export { buildPrompt } from './gemini.prompt.js';

export const EXTRACTION_MAX_OUTPUT_TOKENS = 8192;
/** With both page readers and two readings, a task stays under the 5 minutes it may take. */
const LIMITS: GeminiRunLimits = { callTimeoutMs: 30_000, totalBudgetMs: 60_000 };

export interface GeminiExtractorOptions {
  transport: GeminiTransport;
  /** In order of preference; the second is used only when the first cannot answer. */
  models: readonly string[];
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  onEvent?: (event: GeminiEvent) => void;
}

export type JobReadResult = { ok: true; reading: JobReading } | { ok: false; reason: GeminiFailureReason };

export interface GeminiExtractor {
  /** Returns checked values, or why there are none. Never throws. */
  extract(content: string): Promise<JobReadResult>;
}

export function createGeminiExtractor(options: GeminiExtractorOptions): GeminiExtractor {
  const runner = createGeminiRunner(options);

  async function extract(content: string): Promise<JobReadResult> {
    if (content.trim() === '') {
      return { ok: false, reason: 'FAILED' };
    }
    const result = await runner.run({
      prompt: buildPrompt(content),
      schema: answerSchema,
      maxOutputTokens: EXTRACTION_MAX_OUTPUT_TOKENS,
      limits: LIMITS,
    });
    return result.ok
      ? { ok: true, reading: { ...checkAnswer(result.value, content), model: result.model } }
      : { ok: false, reason: result.reason };
  }

  return { extract };
}

/** A log line about a call: what happened and why. Never a model answer, a prompt or a key. */
export function describeGeminiEvent(event: GeminiEvent): string {
  switch (event.type) {
    case 'model_failed':
      return `${event.type} ${event.kind}`;
    case 'stopped':
      return `${event.type} ${event.reason}`;
    default:
      return event.type;
  }
}
