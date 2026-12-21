import type { Request, RequestHandler } from 'express';
import { AppError } from '../../utils/app-error.js';
import { RESUME_REQUEST_MESSAGES } from './resume.messages.js';
import type { ResumeService } from './resume.service.js';

/** The caller always comes from the verified session, never from the request body or URL. */
function currentUserId(req: Request): string {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', RESUME_REQUEST_MESSAGES.UNAUTHORIZED);
  }
  return req.user.id;
}

export function createResumeHandlers(service: ResumeService): {
  get: RequestHandler;
  upload: RequestHandler;
  readAgain: RequestHandler;
  clearDraft: RequestHandler;
  remove: RequestHandler;
} {
  return {
    get: async (req, res) => {
      res.status(200).json({ success: true, data: await service.getResume(currentUserId(req)) });
    },
    upload: async (req, res) => {
      const body: unknown = req.body;
      const bytes = Buffer.isBuffer(body) ? body : Buffer.alloc(0);
      const data = await service.uploadResume(currentUserId(req), bytes);
      res.status(202).json({ success: true, data });
    },
    readAgain: async (req, res) => {
      const data = await service.readAgain(currentUserId(req));
      res.status(202).json({ success: true, data });
    },
    clearDraft: async (req, res) => {
      await service.clearDraft(currentUserId(req));
      res.status(200).json({ success: true, data: { deleted: true } });
    },
    remove: async (req, res) => {
      await service.deleteResume(currentUserId(req));
      res.status(200).json({ success: true, data: { deleted: true } });
    },
  };
}
