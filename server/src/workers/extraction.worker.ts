import 'dotenv/config';
import { connectDatabase, disconnectDatabase } from '../config/database.js';
import { loadWorkerConfig, type AiConfig, type WorkerConfig } from '../config/worker-env.js';
import { createAiResolver } from '../modules/ai-keys/ai-key.resolver.js';
import { createUserKeyReader } from '../modules/ai-keys/user-key.reader.js';
import { ExtractionTask } from '../modules/extraction/extraction.model.js';
import type { ProcessorDeps } from '../modules/extraction/extraction.processor.js';
import { createBrowserHost } from '../modules/extraction/browser-host.js';
import { createChromeReader } from '../modules/extraction/chrome-reader.js';
import { createCrawl4aiFetcher } from '../modules/extraction/crawl4ai-fetcher.js';
import { createExtractionPublisher } from '../modules/extraction/extraction.events.js';
import { createGeminiExtractor, describeGeminiEvent } from '../modules/extraction/gemini.client.js';
import { createGeminiTransport } from '../modules/ai/gemini.transport.js';
import { createShortLinkResolver } from '../modules/extraction/linkedin-short-link.js';
import { createPlaywrightFetcher } from '../modules/extraction/page-fetcher.js';
import { createRobotsChecker } from '../modules/extraction/robots.service.js';
import { createEmbedder } from '../modules/embeddings/embedder.js';
import { SearchVector } from '../modules/embeddings/search-vector.model.js';
import { JobMatch } from '../modules/matching/job-match.model.js';
import { MatchRun } from '../modules/matching/match-run.model.js';
import { Resume, ResumeRead } from '../modules/resume/resume.model.js';
import { redactSecrets } from '../utils/redact.js';
import { startEmbeddingWorker, type EmbeddingWorkerHandle } from './embedding.runtime.js';
import { startExtractionWorker } from './extraction.runtime.js';
import { startMatchingWorker, type MatchingWorkerHandle } from './matching.runtime.js';
import { describePageReader } from './page-reader.js';
import { startResumeWorker, type ResumeWorkerHandle } from './resume.runtime.js';

/**
 * Entry point of the extraction worker: a separate process from the API. Start it with
 * `npm run dev:worker` (development) or `npm run start:worker` (after `npm run build`).
 */

function describeAi(config: WorkerConfig): string {
  if (!config.ai) {
    return 'Gemini: disabled (no AI_KEY_ENCRYPTION_SECRET); links cannot be read';
  }
  const [primary, fallback] = config.ai.models;
  return `Gemini: enabled for users with their own key (primary=${primary ?? '?'}, fallback=${fallback ?? 'none'})`;
}

/** Reads pages with the key of the task's owner. The key stays inside the transport's closure. */
function createAiFor(ai: AiConfig, log: (message: string) => void): ProcessorDeps['aiFor'] {
  return createAiResolver({
    encryptionSecret: ai.encryptionSecret,
    createExtractor: (apiKey, onAuthFailed) =>
      createGeminiExtractor({
        transport: createGeminiTransport(apiKey),
        models: ai.models,
        onEvent: (event) => {
          log(`gemini: ${describeGeminiEvent(event)}`);
          if (event.type === 'auth_failed') {
            onAuthFailed();
          }
        },
      }),
    onEvent: (event) => log(`ai key: ${event}`),
  });
}

async function main(): Promise<void> {
  const config = loadWorkerConfig(process.env);
  const secrets = [config.ai?.encryptionSecret, config.crawl4ai?.token, config.mongoUri, config.redisUrl];
  const log = (message: string): void => console.log(redactSecrets(message, secrets));

  await connectDatabase(config.mongoUri);
  await Promise.all([
    ExtractionTask.init(),
    Resume.init(),
    ResumeRead.init(),
    MatchRun.init(),
    JobMatch.init(),
    SearchVector.init(),
  ]);
  log('Connected to MongoDB');
  log(describeAi(config));
  log(describePageReader(config.chromeReader, config.crawl4ai !== null));

  const host = createBrowserHost();
  const readerOptions = {
    host,
    navigationTimeoutMs: config.navigationTimeoutMs,
    taskTimeoutMs: config.taskTimeoutMs,
    extraRestrictedDomains: config.extraRestrictedDomains,
  };
  const reader: ProcessorDeps['reader'] = config.chromeReader
    ? {
        fetcher: createChromeReader({ ...readerOptions, linkedIn: config.chromeReader.linkedIn }),
        obeysRobots: false,
        linkedIn: config.chromeReader.linkedIn,
      }
    : { fetcher: createPlaywrightFetcher(readerOptions), obeysRobots: true, linkedIn: false };
  const backup = config.crawl4ai
    ? createCrawl4aiFetcher({
        baseUrl: config.crawl4ai.url,
        token: config.crawl4ai.token,
        timeoutMs: config.crawl4ai.timeoutMs,
        concurrency: config.concurrency,
        onEvent: (event) => log(`crawl4ai: ${event}`),
      })
    : null;
  const publisher = createExtractionPublisher(config.redisUrl);
  const deps: ProcessorDeps = {
    reader,
    backup,
    notify: (taskId) => publisher.publish(taskId),
    resolveShortLink: createShortLinkResolver(),
    robots: createRobotsChecker({ url: { extraRestrictedDomains: config.extraRestrictedDomains } }),
    aiFor: config.ai ? createAiFor(config.ai, log) : null,
    extraRestrictedDomains: config.extraRestrictedDomains,
    log: (event) =>
      log(
        `task ${event.taskId} ${event.stage}${event.outcome ? ` ${event.outcome}` : ''}${event.fetcher ? ` fetcher=${event.fetcher}` : ''}${event.dropped?.length ? ` dropped=${event.dropped.join(',')}` : ''}`,
      ),
  };

  const handle = startExtractionWorker({
    redisUrl: config.redisUrl,
    concurrency: config.concurrency,
    jobsPerMinute: config.jobsPerMinute,
    deps,
    log,
  });
  log(`Extraction worker started (concurrency ${config.concurrency}, at most ${config.jobsPerMinute} per minute)`);

  let resumeHandle: ResumeWorkerHandle | undefined;
  let matchingHandle: MatchingWorkerHandle | undefined;
  let embeddingHandle: EmbeddingWorkerHandle | undefined;
  if (config.ai) {
    const ai = config.ai;
    const readKey = createUserKeyReader({
      encryptionSecret: ai.encryptionSecret,
      onEvent: (event) => log(`ai key: ${event}`),
    });
    resumeHandle = startResumeWorker({
      redisUrl: config.redisUrl,
      concurrency: 3,
      deps: {
        encryptionSecret: ai.encryptionSecret,
        models: ai.models,
        readKey,
        createTransport: (apiKey) => createGeminiTransport(apiKey),
        log: (event) => log(`resume ${event.readId} ${event.outcome}`),
      },
      log,
    });
    log('Resume worker started (concurrency 3)');
    matchingHandle = startMatchingWorker({
      redisUrl: config.redisUrl,
      concurrency: 5,
      deps: {
        models: ai.models,
        readKey,
        createTransport: (apiKey) => createGeminiTransport(apiKey),
        log: (event) => log(`matching ${event.runId} ${event.outcome}`),
      },
      log,
    });
    log('Matching worker started (concurrency 5)');

    const embedder = createEmbedder({
      modelDir: config.embeddingModelDir,
      allowDownload: config.nodeEnv !== 'production',
    });
    embeddingHandle = startEmbeddingWorker({
      redisUrl: config.redisUrl,
      deps: { embedder },
      log,
    });
    // Load the model in the background so link reading, resumes and matching are not delayed.
    void embedder.embed('JOB', 'warm-up').then(
      () => log('Embedding model ready'),
      () => log('Embedding model not available; run "npm run model:download"'),
    );
  }

  let stopping = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (stopping) {
      return;
    }
    stopping = true;
    log(`${signal} received, shutting down...`);
    setTimeout(() => process.exit(1), 30_000).unref();
    await handle.close(); // lets running tasks finish
    await resumeHandle?.close();
    await matchingHandle?.close();
    await embeddingHandle?.close();
    publisher.close();
    await host.close();
    await disconnectDatabase();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((error: unknown) => {
  // Config errors name variables, never values; redaction covers anything else.
  const message = error instanceof Error ? error.message : 'unknown error';
  console.error('Extraction worker failed to start:', redactSecrets(message, [process.env.AI_KEY_ENCRYPTION_SECRET]));
  process.exit(1);
});
