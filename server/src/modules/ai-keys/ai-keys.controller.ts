import type { Request, RequestHandler } from 'express';
import { AppError } from '../../utils/app-error.js';
import type { AiKeysService } from './ai-keys.service.js';
import { saveAiKeySchema } from './ai-keys.validation.js';

/** The caller always comes from the verified session, never from the request body or URL. */
function currentUserId(req: Request): string {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
  }
  return req.user.id;
}

export function createAiKeysHandlers(service: AiKeysService): {
  get: RequestHandler;
  save: RequestHandler;
  remove: RequestHandler;
} {
  return {
    get: async (req, res) => {
      res.status(200).json({ success: true, data: await service.getAiKey(currentUserId(req)) });
    },
    save: async (req, res) => {
      const { apiKey } = saveAiKeySchema.parse(req.body);
      res.status(200).json({ success: true, data: await service.saveAiKey(currentUserId(req), apiKey) });
    },
    remove: async (req, res) => {
      await service.deleteAiKey(currentUserId(req));
      res.status(200).json({ success: true, data: { deleted: true } });
    },
  };
}
