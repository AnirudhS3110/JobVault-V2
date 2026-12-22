import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import passport from 'passport';
import { env } from './config/env.js';
import { createSessionMiddleware } from './config/session.js';
import { csrfGuard } from './middlewares/csrf.middleware.js';
import { errorHandler, notFoundHandler } from './middlewares/error.middleware.js';
import {
  createRateLimiters,
  DEFAULT_RATE_LIMITS,
  type RateLimitOptions,
} from './middlewares/rate-limit.middleware.js';
import { requestLogger } from './middlewares/request-logger.middleware.js';
import type { AiKeysOptions } from './modules/ai-keys/ai-keys.service.js';
import { createAiKeysRouter } from './modules/ai-keys/ai-keys.routes.js';
import { applicationsRouter } from './modules/applications/applications.routes.js';
import { configurePassport } from './modules/auth/auth.passport.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { communitiesRouter } from './modules/communities/communities.routes.js';
import { contactsRouter } from './modules/contacts/contacts.routes.js';
import { dashboardRouter } from './modules/dashboard/dashboard.routes.js';
import { healthRouter } from './modules/health/health.routes.js';
import { createExtractionRouter, type ExtractionRouterOptions } from './modules/extraction/extraction.routes.js';
import { jobPreferencesRouter } from './modules/job-preferences/job-preferences.routes.js';
import { jobsRouter } from './modules/jobs/jobs.routes.js';
import { createMatchingRouter, type MatchingRouterOptions } from './modules/matching/matching.routes.js';
import { createResumeRouter, type ResumeRouterOptions } from './modules/resume/resume.routes.js';

export interface AppOptions {
  extraction?: ExtractionRouterOptions;
  resume?: ResumeRouterOptions;
  matching?: MatchingRouterOptions;
  /** Without an encryption secret, users cannot save their own Gemini key. */
  aiKeys?: Partial<AiKeysOptions>;
  /** Rate limits. Defaults to DEFAULT_RATE_LIMITS, except under NODE_ENV=test where limiting is off unless given. */
  rateLimit?: RateLimitOptions;
}

/** Builds the Express app. Requires an established Mongoose connection (session store). */
export function createApp(options: AppOptions = {}): Express {
  const app = express();
  const rateLimitOptions = options.rateLimit ?? (env.NODE_ENV === 'test' ? undefined : DEFAULT_RATE_LIMITS);

  app.disable('x-powered-by');
  if (env.NODE_ENV === 'production') {
    // Required so `secure` cookies work behind the host's reverse proxy.
    app.set('trust proxy', 1);
  }

  app.use(helmet());
  app.use(cors({ origin: env.CLIENT_URL, credentials: true }));
  app.use(requestLogger);
  app.use('/api', csrfGuard);
  app.use(express.json({ limit: '1mb' }));
  app.use(createSessionMiddleware());

  configurePassport();
  app.use(passport.initialize());
  app.use(passport.session());

  app.use('/api/health', healthRouter);

  // Health stays unlimited (probes). Limiters run after Passport so they can key on the user.
  if (rateLimitOptions) {
    const limiters = createRateLimiters(rateLimitOptions);
    app.use('/api/auth', limiters.auth);
    app.use('/api', limiters.general, limiters.write);
    app.post('/api/matches/runs', limiters.matchingRuns);
  }

  app.use('/api/auth', authRouter);
  app.use('/api/jobs', jobsRouter);
  app.use('/api/applications', applicationsRouter);
  app.use('/api/communities', communitiesRouter);
  app.use('/api/contacts', contactsRouter);
  app.use('/api/dashboard', dashboardRouter);
  app.use('/api/extractions', createExtractionRouter(options.extraction));
  app.use('/api/ai-key', createAiKeysRouter(options.aiKeys));
  app.use('/api/job-preferences', jobPreferencesRouter);
  app.use('/api/resume', createResumeRouter(options.resume));
  app.use('/api/matches', createMatchingRouter(options.matching));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
