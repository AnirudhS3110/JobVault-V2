import { monitorEventLoopDelay } from 'node:perf_hooks';
import { Types } from 'mongoose';
import { createSecretBox } from '../src/utils/secret-box.js';
import { AiKey } from '../src/modules/ai-keys/ai-key.model.js';
import { createEmbeddingsService } from '../src/modules/embeddings/embeddings.service.js';
import {
  buildPreferencesSearchText,
  configureSearchIndex,
} from '../src/modules/embeddings/search-index.js';
import { encodeVector, SearchVector } from '../src/modules/embeddings/search-vector.model.js';
import { JobPreferences } from '../src/modules/job-preferences/job-preferences.model.js';
import { Job } from '../src/modules/jobs/job.model.js';
import { JobMatch } from '../src/modules/matching/job-match.model.js';
import { MatchRun } from '../src/modules/matching/match-run.model.js';
import { createMatchingService } from '../src/modules/matching/matching.service.js';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from '../src/test/database.js';

const JOB_COUNT = 10_000;
const SECRET = 'd1'.repeat(32);
const KEY = 'fake-gemini-key-measure-0001';
const SKILLS = Array.from({ length: 50 }, (_, index) =>
  index === 0 ? 'Node.js' : index === 1 ? 'MongoDB' : `Skill${index}`,
);

async function main(): Promise<void> {
  await startTestDatabase();
  await Promise.all([
    Job.init(),
    JobPreferences.init(),
    SearchVector.init(),
    MatchRun.init(),
    JobMatch.init(),
    AiKey.init(),
  ]);
  await clearTestDatabase();

  const userId = new Types.ObjectId();
  const userIdString = userId.toString();
  const service = createEmbeddingsService({ queue: null });
  const preferences = {
    roles: ['Backend developer'],
    skills: SKILLS,
    experienceYears: 1,
    summary: 'Build backend APIs and services.',
    locations: ['Remote'],
    jobTypes: ['FULL_TIME' as const],
  };
  const box = createSecretBox(SECRET);
  await AiKey.create({
    userId,
    ...box.seal(KEY, userIdString),
    lastFour: KEY.slice(-4),
    status: 'ACTIVE',
    savedAt: new Date(),
  });
  await JobPreferences.create({ userId, ...preferences });

  const filler = 'Build reliable services and work with the team. '.repeat(60).slice(0, 2400);
  const jobs = Array.from({ length: JOB_COUNT }, (_value, index) => {
    const skillA = SKILLS[index % SKILLS.length];
    const skillB = SKILLS[(index * 7 + 3) % SKILLS.length];
    const description = `${filler} Use ${skillA} and ${skillB}.`.slice(0, 2500);
    return {
      _id: new Types.ObjectId(),
      title: index % 2 === 0 ? 'Backend Developer' : 'Server-side Engineer',
      company: 'Acme',
      description,
      sourceUrl: `https://example.com/job-${index}`,
      location: 'Remote',
      employmentType: 'Full-time',
      skills: [skillA, skillB],
      visibility: 'PUBLIC',
      createdBy: userId,
      createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, index)),
      updatedAt: new Date(Date.UTC(2026, 0, 1, 0, 0, index)),
    };
  });
  for (let offset = 0; offset < jobs.length; offset += 1000) {
    await Job.insertMany(jobs.slice(offset, offset + 1000));
  }

  const vector = new Float32Array(384).fill(1 / Math.sqrt(384));
  const encoded = encodeVector(vector);
  const validJobHash = service.hashText('measure');
  for (let offset = 0; offset < jobs.length; offset += 1000) {
    await SearchVector.insertMany(
      jobs.slice(offset, offset + 1000).map((job) => ({
        kind: 'JOB' as const,
        ownerId: job._id,
        contentHash: validJobHash,
        text: null,
        vector: encoded,
      })),
      { ordered: false },
    );
  }
  await SearchVector.create({
    kind: 'PREFERENCES',
    ownerId: userId,
    contentHash: service.hashText(buildPreferencesSearchText(preferences)),
    text: null,
    vector: encoded,
  });

  configureSearchIndex(service);
  const matching = createMatchingService({
    encryptionSecret: SECRET,
    queue: { enqueue: () => Promise.resolve() },
    now: () => new Date(),
  });

  const before = process.memoryUsage();
  let peakRss = before.rss;
  const memoryTimer = setInterval(() => {
    peakRss = Math.max(peakRss, process.memoryUsage().rss);
  }, 50);
  const loopDelay = monitorEventLoopDelay({ resolution: 10 });
  loopDelay.enable();
  const started = performance.now();
  const result = await matching.startRun(userIdString);
  const elapsedMs = performance.now() - started;
  loopDelay.disable();
  clearInterval(memoryTimer);
  const after = process.memoryUsage();

  const mb = (bytes: number): string => (bytes / (1024 * 1024)).toFixed(1);
  console.log(`jobs: ${JOB_COUNT}, skills: ${SKILLS.length}, description chars: 2500`);
  console.log(`result: ${result.statusCode}, considered jobs: ${result.data.run?.consideredJobs ?? 0}`);
  console.log(`time: ${elapsedMs.toFixed(0)} ms`);
  console.log(`max event loop delay: ${(loopDelay.max / 1e6).toFixed(1)} ms`);
  console.log(`rss before: ${mb(before.rss)} MB, peak: ${mb(peakRss)} MB, after: ${mb(after.rss)} MB`);
  console.log(
    `heap before: ${mb(before.heapUsed)} MB, after: ${mb(after.heapUsed)} MB, delta: ${mb(after.heapUsed - before.heapUsed)} MB`,
  );

  configureSearchIndex(null);
  await stopTestDatabase();
}

main().catch((error: unknown) => {
  console.error('Measurement failed:', error instanceof Error ? error.name : 'unknown');
  process.exitCode = 1;
});
