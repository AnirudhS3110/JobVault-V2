import { Router } from 'express';
import { requireAuth } from '../../middlewares/require-auth.middleware.js';
import { createExtractionHandlers } from './extraction.controller.js';
import {
  createExtractionService,
  DEFAULT_EXTRACTION_LIMITS,
  DEFAULT_STALE_AFTER_MS,
  type ExtractionLimits,
  type ExtractionQueue,
} from './extraction.service.js';
import type { ExtractionStreams } from './extraction.stream.js';

export interface ExtractionRouterOptions {
  /** Absent or `null` means no Redis: submitting answers 503. */
  queue?: ExtractionQueue | null;
  /** Absent or `null` means users cannot save a Gemini key, which reading needs: submitting answers 503. */
  encryptionSecret?: string | null;
  /** Absent or `null` means no Redis: the event stream answers 503 and clients poll. */
  streams?: ExtractionStreams | null;
  limits?: ExtractionLimits;
  extraRestrictedDomains?: readonly string[];
  /** Tests only: see ExtractionServiceOptions. */
  allowedPorts?: ReadonlySet<string>;
  /** Off unless given: LinkedIn URLs are then refused. */
  allowLinkedIn?: boolean;
  now?: () => Date;
}

export function createExtractionRouter(options: ExtractionRouterOptions = {}): Router {
  const service = createExtractionService({
    queue: options.queue ?? null,
    encryptionSecret: options.encryptionSecret ?? null,
    limits: options.limits ?? DEFAULT_EXTRACTION_LIMITS,
    extraRestrictedDomains: options.extraRestrictedDomains ?? [],
    allowedPorts: options.allowedPorts,
    allowLinkedIn: options.allowLinkedIn ?? false,
    staleAfterMs: DEFAULT_STALE_AFTER_MS,
    now: options.now ?? (() => new Date()),
  });
  const handlers = createExtractionHandlers(service, options.streams ?? null);

  const router = Router();
  router.use(requireAuth);
  router.post('/', handlers.submit);
  // Before the '/:id' routes, so "batch" and "pending" are never read as task ids.
  router.post('/batch', handlers.batch);
  router.get('/pending', handlers.pending);
  router.get('/:id', handlers.get);
  router.get('/:id/events', handlers.events);
  router.post('/:id/retry', handlers.retry);
  router.post('/:id/dismiss', handlers.dismiss);
  router.post('/:id/confirm', handlers.confirm);
  return router;
}
