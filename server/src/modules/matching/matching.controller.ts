import type { Request, RequestHandler } from 'express';
import { AppError } from '../../utils/app-error.js';
import { MATCH_REQUEST_MESSAGES } from './matching.messages.js';
import type { MatchingService } from './matching.service.js';

/** The caller always comes from the verified session, never from the request body or URL. */
function currentUserId(req: Request): string {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', MATCH_REQUEST_MESSAGES.UNAUTHORIZED);
  }
  return req.user.id;
}

export function createMatchingHandlers(service: MatchingService): {
  get: RequestHandler;
  startRun: RequestHandler;
} {
  return {
    get: async (req, res) => {
      res.status(200).json({ success: true, data: await service.getMatches(currentUserId(req)) });
    },
    startRun: async (req, res) => {
      const result = await service.startRun(currentUserId(req));
      res.status(result.statusCode).json({ success: true, data: result.data });
    },
  };
}
