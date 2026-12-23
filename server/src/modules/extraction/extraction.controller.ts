import type { Request, RequestHandler } from 'express';
import { AppError } from '../../utils/app-error.js';
import { EXTRACTION_ERROR_MESSAGES } from './extraction.messages.js';
import type { ExtractionService } from './extraction.service.js';
import type { ExtractionStreams } from './extraction.stream.js';
import {
  confirmExtractionSchema,
  extractionIdParamsSchema,
  pendingQuerySchema,
  submitBatchSchema,
  submitExtractionSchema,
} from './extraction.validation.js';

/** The caller always comes from the verified session, never from the request body or URL. */
function currentUserId(req: Request): string {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
  }
  return req.user.id;
}

export function createExtractionHandlers(service: ExtractionService, streams: ExtractionStreams | null): {
  submit: RequestHandler;
  batch: RequestHandler;
  pending: RequestHandler;
  get: RequestHandler;
  events: RequestHandler;
  retry: RequestHandler;
  dismiss: RequestHandler;
  confirm: RequestHandler;
} {
  return {
    submit: async (req, res) => {
      const { url } = submitExtractionSchema.parse(req.body);
      const { task, created } = await service.submitExtraction(currentUserId(req), url);
      res.status(created ? 202 : 200).json({ success: true, data: { task } });
    },
    batch: async (req, res) => {
      const { posts } = submitBatchSchema.parse(req.body);
      const results = await service.submitBatch(currentUserId(req), posts);
      res.status(200).json({ success: true, data: { results } });
    },
    pending: async (req, res) => {
      const query = pendingQuerySchema.parse(req.query);
      const data = await service.listPending(currentUserId(req), query);
      res.status(200).json({ success: true, data });
    },
    get: async (req, res) => {
      const { id } = extractionIdParamsSchema.parse(req.params);
      const task = await service.getExtraction(currentUserId(req), id);
      res.status(200).json({ success: true, data: { task } });
    },
    events: async (req, res) => {
      const { id } = extractionIdParamsSchema.parse(req.params);
      const userId = currentUserId(req);
      // Ownership first, so a refusal is an ordinary JSON answer.
      await service.getExtraction(userId, id);
      if (!streams) {
        throw new AppError(503, 'EXTRACTION_UNAVAILABLE', EXTRACTION_ERROR_MESSAGES.QUEUE_UNAVAILABLE);
      }
      streams.open({ userId, taskId: id, read: () => service.getExtraction(userId, id), res });
    },
    retry: async (req, res) => {
      const { id } = extractionIdParamsSchema.parse(req.params);
      const task = await service.retryExtraction(currentUserId(req), id);
      res.status(200).json({ success: true, data: { task } });
    },
    dismiss: async (req, res) => {
      const { id } = extractionIdParamsSchema.parse(req.params);
      await service.dismissExtraction(currentUserId(req), id);
      res.status(204).end();
    },
    confirm: async (req, res) => {
      const { id } = extractionIdParamsSchema.parse(req.params);
      const input = confirmExtractionSchema.parse(req.body);
      const { job, created } = await service.confirmExtraction(currentUserId(req), id, input);
      res.status(created ? 201 : 200).json({ success: true, data: { job } });
    },
  };
}
