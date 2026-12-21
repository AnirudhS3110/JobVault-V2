import { Router } from 'express';
import { requireAuth } from '../../middlewares/require-auth.middleware.js';
import { createAiKeysHandlers } from './ai-keys.controller.js';
import { createAiKeysService, type AiKeysOptions } from './ai-keys.service.js';
import { checkGeminiKey } from './gemini-key-check.js';

export function createAiKeysRouter(options: Partial<AiKeysOptions> = {}): Router {
  const handlers = createAiKeysHandlers(
    createAiKeysService({
      encryptionSecret: options.encryptionSecret ?? null,
      checkKey: options.checkKey ?? checkGeminiKey,
    }),
  );

  const router = Router();
  router.use(requireAuth);
  router.get('/', handlers.get);
  router.post('/', handlers.save);
  router.delete('/', handlers.remove);
  return router;
}
