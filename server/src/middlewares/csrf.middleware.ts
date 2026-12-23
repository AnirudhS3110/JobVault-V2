import type { NextFunction, Request, Response } from 'express';
import { env } from '../config/env.js';
import { AppError } from '../utils/app-error.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF guard for state-changing requests. Browsers always send `Origin` (or `Sec-Fetch-Site`)
 * on cross-site writes, so a request that names a foreign origin is rejected. Requests with
 * neither header are not from a browser and are allowed. SameSite=Lax stays as a second layer.
 */
export function csrfGuard(req: Request, _res: Response, next: NextFunction): void {
  if (SAFE_METHODS.has(req.method)) {
    next();
    return;
  }

  const origin = req.get('origin');
  if (origin !== undefined) {
    const isExtensionBatch =
      env.EXTENSION_ID !== null &&
      req.method === 'POST' &&
      req.originalUrl.split('?')[0] === '/api/extractions/batch' &&
      origin === `chrome-extension://${env.EXTENSION_ID}`;
    if (!isExtensionBatch && origin !== new URL(env.CLIENT_URL).origin) {
      next(new AppError(403, 'ORIGIN_NOT_ALLOWED', 'Request origin is not allowed'));
      return;
    }
    next();
    return;
  }

  const fetchSite = req.get('sec-fetch-site');
  if (fetchSite === 'cross-site' || fetchSite === 'same-site') {
    next(new AppError(403, 'ORIGIN_NOT_ALLOWED', 'Request origin is not allowed'));
    return;
  }

  next();
}
