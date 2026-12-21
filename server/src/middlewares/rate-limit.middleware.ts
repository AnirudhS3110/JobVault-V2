import type { RequestHandler } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { AppError } from '../utils/app-error.js';

export interface RateLimitTier {
  windowMs: number;
  max: number;
}

export interface RateLimitOptions {
  /** Sign-in and logout routes, counted per client IP. */
  auth: RateLimitTier;
  /** Every API route except health, counted per signed-in user (or IP when signed out). */
  general: RateLimitTier;
  /** POST, PATCH and DELETE requests, counted per signed-in user (or IP when signed out). */
  write: RateLimitTier;
  /** POST /api/matches/runs, because ranking every job uses the server's own processor. */
  matchingRuns: RateLimitTier;
}

const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;

/** V1 defaults. Sized so extraction status polling and bulk tracker moves stay well under them. */
export const DEFAULT_RATE_LIMITS: RateLimitOptions = {
  auth: { windowMs: FIFTEEN_MINUTES_MS, max: 30 },
  general: { windowMs: FIFTEEN_MINUTES_MS, max: 1500 },
  write: { windowMs: FIFTEEN_MINUTES_MS, max: 300 },
  matchingRuns: { windowMs: FIFTEEN_MINUTES_MS, max: 20 },
};

const WRITE_METHODS = new Set(['POST', 'PATCH', 'DELETE']);

function createLimiter(tier: RateLimitTier, perUser: boolean, skip?: (req: Parameters<RequestHandler>[0]) => boolean): RequestHandler {
  return rateLimit({
    windowMs: tier.windowMs,
    limit: tier.max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skip,
    keyGenerator: (req) => (perUser && req.user ? `user:${req.user.id}` : ipKeyGenerator(req.ip ?? '')),
    handler: (_req, _res, next) => {
      next(new AppError(429, 'RATE_LIMITED', 'Too many requests, please try again later'));
    },
  });
}

/** Limiters in the order they must run. General and write limiters need the session, so mount after Passport. */
export function createRateLimiters(options: RateLimitOptions): {
  auth: RequestHandler;
  general: RequestHandler;
  write: RequestHandler;
  matchingRuns: RequestHandler;
} {
  return {
    auth: createLimiter(options.auth, false),
    general: createLimiter(options.general, true),
    write: createLimiter(options.write, true, (req) => !WRITE_METHODS.has(req.method)),
    matchingRuns: createLimiter(options.matchingRuns, true),
  };
}
