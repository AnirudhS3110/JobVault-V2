import type { Server } from 'node:http';
import { createApp } from './app.js';
import { connectDatabase, disconnectDatabase } from './config/database.js';
import { deploymentWarnings } from './config/deployment-check.js';
import { env } from './config/env.js';
import { AiKey } from './modules/ai-keys/ai-key.model.js';
import { Application } from './modules/applications/application.model.js';
import { CommunityMembership } from './modules/communities/community-membership.model.js';
import { Community } from './modules/communities/community.model.js';
import { createEmbeddingProducer, type EmbeddingProducer } from './modules/embeddings/embedding.queue.js';
import { createEmbeddingsService } from './modules/embeddings/embeddings.service.js';
import { configureSearchIndex, repairSearchVectors, reportSearchIndexFailure } from './modules/embeddings/search-index.js';
import { SearchVector } from './modules/embeddings/search-vector.model.js';
import { ExtractionTask } from './modules/extraction/extraction.model.js';
import { createExtractionSubscriber, type ExtractionSubscriber } from './modules/extraction/extraction.events.js';
import { createExtractionProducer, type ExtractionProducer } from './modules/extraction/extraction.queue.js';
import { createExtractionStreams, type ExtractionStreams } from './modules/extraction/extraction.stream.js';
import { JobPreferences } from './modules/job-preferences/job-preferences.model.js';
import { Job } from './modules/jobs/job.model.js';
import { JobMatch } from './modules/matching/job-match.model.js';
import { MatchRun } from './modules/matching/match-run.model.js';
import { createMatchingProducer, type MatchingProducer } from './modules/matching/matching.queue.js';
import { Resume, ResumeRead } from './modules/resume/resume.model.js';
import { createResumeProducer, type ResumeProducer } from './modules/resume/resume.queue.js';

let server: Server | undefined;
let extractionProducer: ExtractionProducer | undefined;
let resumeProducer: ResumeProducer | undefined;
let matchingProducer: MatchingProducer | undefined;
let embeddingProducer: EmbeddingProducer | undefined;
let extractionSubscriber: ExtractionSubscriber | undefined;
let extractionStreams: ExtractionStreams | undefined;
let shuttingDown = false;

async function start(): Promise<void> {
  if (env.NODE_ENV === 'production') {
    for (const warning of deploymentWarnings(env.CLIENT_URL, env.GOOGLE_CALLBACK_URL)) {
      console.warn(`Deployment warning: ${warning}`);
    }
  }

  await connectDatabase(env.MONGODB_URI);
  console.log('Connected to MongoDB');

  // Build indexes before serving traffic so the first requests never run unindexed.
  await Promise.all([
    Job.init(),
    Application.init(),
    ExtractionTask.init(),
    AiKey.init(),
    JobPreferences.init(),
    Community.init(),
    CommunityMembership.init(),
    Resume.init(),
    ResumeRead.init(),
    MatchRun.init(),
    JobMatch.init(),
    SearchVector.init(),
  ]);

  // Without Redis the API still runs; only URL extraction answers 503.
  extractionProducer = env.REDIS_URL ? createExtractionProducer(env.REDIS_URL) : undefined;
  resumeProducer = env.REDIS_URL ? createResumeProducer(env.REDIS_URL) : undefined;
  matchingProducer = env.REDIS_URL ? createMatchingProducer(env.REDIS_URL) : undefined;
  embeddingProducer = env.REDIS_URL ? createEmbeddingProducer(env.REDIS_URL) : undefined;
  extractionSubscriber = env.REDIS_URL ? createExtractionSubscriber(env.REDIS_URL) : undefined;
  extractionStreams = extractionSubscriber && createExtractionStreams({ events: extractionSubscriber });
  if (!extractionProducer) {
    console.warn('REDIS_URL is not set: URL extraction, resume reading and matching are disabled');
  }

  if (!env.AI_KEY_ENCRYPTION_SECRET) {
    console.warn('AI_KEY_ENCRYPTION_SECRET is not set: users cannot save their own Gemini key, so links cannot be read');
  }

  configureSearchIndex(createEmbeddingsService({ queue: embeddingProducer ?? null }));

  const app = createApp({
    aiKeys: { encryptionSecret: env.AI_KEY_ENCRYPTION_SECRET ?? null },
    resume: {
      encryptionSecret: env.AI_KEY_ENCRYPTION_SECRET ?? null,
      queue: resumeProducer ?? null,
    },
    matching: {
      encryptionSecret: env.AI_KEY_ENCRYPTION_SECRET ?? null,
      queue: matchingProducer ?? null,
    },
    extraction: {
      encryptionSecret: env.AI_KEY_ENCRYPTION_SECRET ?? null,
      queue: extractionProducer ?? null,
      streams: extractionStreams ?? null,
      limits: {
        maxActivePerUser: env.EXTRACTION_MAX_ACTIVE_PER_USER,
        maxTasksPerUserPerDay: env.EXTRACTION_MAX_TASKS_PER_USER_PER_DAY,
      },
      extraRestrictedDomains: env.EXTRACTION_BLOCKED_DOMAINS,
      allowLinkedIn: env.LINKEDIN_EXTRACTION_ENABLED,
    },
  });
  server = app.listen(env.PORT, () => {
    console.log(`JobVault API listening on port ${env.PORT} (${env.NODE_ENV})`);
    if (env.AI_KEY_ENCRYPTION_SECRET && matchingProducer && embeddingProducer) {
      void repairSearchVectors({ shouldStop: () => shuttingDown }).catch(reportSearchIndexFailure);
    }
  });
}

async function shutdown(signal: string): Promise<void> {
  shuttingDown = true;
  console.log(`${signal} received, shutting down...`);
  // Force exit if open connections keep the process alive.
  setTimeout(() => process.exit(1), 10_000).unref();

  try {
    // Before closing the server, which waits for open responses to end.
    extractionStreams?.close();
    extractionSubscriber?.close();
    if (server) {
      const httpServer = server;
      await new Promise<void>((resolve, reject) => {
        httpServer.close((err) => (err ? reject(err) : resolve()));
      });
    }
    await extractionProducer?.close();
    await resumeProducer?.close();
    await matchingProducer?.close();
    await embeddingProducer?.close();
    await disconnectDatabase();
    process.exit(0);
  } catch (err) {
    console.error('Error during shutdown:', err);
    process.exit(1);
  }
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled promise rejection:', reason);
});

start().catch((err: unknown) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
