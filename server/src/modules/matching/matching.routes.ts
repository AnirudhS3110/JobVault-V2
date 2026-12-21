import { Router } from 'express';
import { requireAuth } from '../../middlewares/require-auth.middleware.js';
import { createMatchingHandlers } from './matching.controller.js';
import { createMatchingService, type MatchingQueue } from './matching.service.js';

export interface MatchingRouterOptions {
  /** Absent or `null` means no encryption secret: no run can be started. */
  encryptionSecret?: string | null;
  /** Absent or `null` means no Redis: no run can be started. */
  queue?: MatchingQueue | null;
  now?: () => Date;
}

export function createMatchingRouter(options: MatchingRouterOptions = {}): Router {
  const service = createMatchingService({
    encryptionSecret: options.encryptionSecret ?? null,
    queue: options.queue ?? null,
    now: options.now ?? (() => new Date()),
  });
  const handlers = createMatchingHandlers(service);

  const router = Router();
  router.use(requireAuth);
  router.get('/', handlers.get);
  router.post('/runs', handlers.startRun);
  return router;
}
