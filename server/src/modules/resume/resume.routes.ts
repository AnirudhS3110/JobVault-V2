import express, { Router, type RequestHandler } from 'express';
import { requireAuth } from '../../middlewares/require-auth.middleware.js';
import { AppError } from '../../utils/app-error.js';
import { createResumeHandlers } from './resume.controller.js';
import { RESUME_REQUEST_MESSAGES } from './resume.messages.js';
import {
  createResumeService,
  MAX_RESUME_BYTES,
  type ResumeQueue,
} from './resume.service.js';

export interface ResumeRouterOptions {
  /** Absent or `null` means no encryption secret: resumes cannot be uploaded or read. */
  encryptionSecret?: string | null;
  /** Absent or `null` means no Redis: resumes cannot be uploaded or read. */
  queue?: ResumeQueue | null;
  now?: () => Date;
}

function isTooLargeError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const candidate = error as { type?: unknown; status?: unknown };
  return candidate.type === 'entity.too.large' || candidate.status === 413;
}

export function createResumeRouter(options: ResumeRouterOptions = {}): Router {
  const service = createResumeService({
    encryptionSecret: options.encryptionSecret ?? null,
    queue: options.queue ?? null,
    now: options.now ?? (() => new Date()),
  });
  const handlers = createResumeHandlers(service);

  const requireAvailable: RequestHandler = (_req, _res, next) => {
    if (!service.isAvailable()) {
      next(new AppError(503, 'RESUME_UNAVAILABLE', RESUME_REQUEST_MESSAGES.RESUME_UNAVAILABLE));
      return;
    }
    next();
  };

  const requirePdfContentType: RequestHandler = (req, _res, next) => {
    if (!req.is('application/pdf')) {
      next(new AppError(415, 'RESUME_TYPE_NOT_SUPPORTED', RESUME_REQUEST_MESSAGES.RESUME_TYPE_NOT_SUPPORTED));
      return;
    }
    next();
  };

  const pdfParser = express.raw({ type: 'application/pdf', limit: MAX_RESUME_BYTES });
  const parsePdfBody: RequestHandler = (req, res, next) => {
    pdfParser(req, res, (error?: unknown) => {
      if (error && isTooLargeError(error)) {
        next(new AppError(413, 'RESUME_TOO_LARGE', RESUME_REQUEST_MESSAGES.RESUME_TOO_LARGE));
        return;
      }
      if (error) {
        next(error);
        return;
      }
      next();
    });
  };

  const router = Router();
  // Session first: no resume request body is read for a signed-out caller.
  router.use(requireAuth);
  router.get('/', handlers.get);
  router.post('/', requireAvailable, requirePdfContentType, parsePdfBody, handlers.upload);
  router.post('/read', handlers.readAgain);
  router.delete('/draft', handlers.clearDraft);
  router.delete('/', handlers.remove);
  return router;
}
