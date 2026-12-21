import { request as httpRequest } from 'node:http';
import type { AddressInfo } from 'node:net';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../app.js';
import { loginAgent, registerFakeGoogleStrategy, type TestGoogleClaims } from '../../test/auth.js';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from '../../test/database.js';
import { createSecretBox } from '../../utils/secret-box.js';
import { AiKey } from '../ai-keys/ai-key.model.js';
import { User } from '../auth/user.model.js';
import { JobPreferences } from '../job-preferences/job-preferences.model.js';
import {
  Resume,
  ResumeRead,
  type ResumeDraft,
  type ResumeErrorCode,
  type ResumeStatus,
} from './resume.model.js';
import type { ResumeRouterOptions } from './resume.routes.js';
import { MAX_RESUME_BYTES, type ResumeQueue } from './resume.service.js';

type Agent = ReturnType<typeof request.agent>;

interface ErrorBody {
  success: false;
  error: { code: string; message: string; details?: unknown };
}

interface ResumeView {
  status: ResumeStatus;
  sizeBytes: number;
  uploadedAt: string;
  draft: ResumeDraft | null;
  error: { code: ResumeErrorCode; message: string } | null;
}

interface ResumeBody {
  success: true;
  data: { available: boolean; resume: ResumeView | null };
}

const SECRET = 'a1'.repeat(32);
const KEY = 'fake-gemini-key-000000001a2b';
const aliceClaims: TestGoogleClaims = {
  sub: 'google-alice',
  email: 'alice@example.com',
  email_verified: true,
  name: 'Alice',
};
const bobClaims: TestGoogleClaims = {
  sub: 'google-bob',
  email: 'bob@example.com',
  email_verified: true,
  name: 'Bob',
};
const PDF_MARKER = 'PDF-PRIVATE-MARKER';
const PDF = Buffer.from(`%PDF-1.7\n1 0 obj\n<< /Title (${PDF_MARKER}) >>\nendobj\ntrailer\n<<>>\n%%EOF\n`, 'latin1');
const DRAFT: ResumeDraft = {
  roles: ['Backend developer'],
  skills: ['Node.js', 'MongoDB'],
  experienceYears: 0.5,
  summary: 'Final-year B.Tech student. Built a job tracker with Express.',
  locations: [],
  jobTypes: [],
};

let enqueued: string[];
let queue: ResumeQueue;

function fakeQueue(): ResumeQueue {
  return {
    enqueue: vi.fn((readId: string) => {
      enqueued.push(readId);
      return Promise.resolve();
    }),
  };
}

interface Harness {
  app: ReturnType<typeof createApp>;
  alice: Agent;
  bob: Agent;
}

async function harness(options: ResumeRouterOptions = {}): Promise<Harness> {
  const app = createApp({
    resume: {
      encryptionSecret: options.encryptionSecret === undefined ? SECRET : options.encryptionSecret,
      queue: options.queue === undefined ? queue : options.queue,
      now: options.now,
    },
  });
  // createApp() installs the real Google strategy; swap the fake back in before signing in.
  registerFakeGoogleStrategy();
  return { app, alice: await loginAgent(app, aliceClaims), bob: await loginAgent(app, bobClaims) };
}

async function userIdOf(email: string): Promise<string> {
  const user = await User.findOne({ email }).lean();
  if (!user) {
    throw new Error('Test user is missing');
  }
  return user._id.toString();
}

async function seedKey(email: string, status: 'ACTIVE' | 'REJECTED' = 'ACTIVE'): Promise<string> {
  const userId = await userIdOf(email);
  const box = createSecretBox(SECRET);
  await AiKey.updateOne(
    { userId },
    {
      $set: {
        ...box.seal(KEY, userId),
        lastFour: KEY.slice(-4),
        status,
        savedAt: new Date(),
      },
    },
    { upsert: true },
  );
  return userId;
}

interface SeedResume {
  status?: ResumeStatus;
  draft?: ResumeDraft | null;
  errorCode?: ResumeErrorCode | null;
  readId?: string;
  bytes?: Buffer;
  uploadedAt?: Date;
  readRequestedAt?: Date;
}

async function seedResume(email: string, options: SeedResume = {}) {
  const userId = await userIdOf(email);
  const bytes = options.bytes ?? PDF;
  const readId = options.readId ?? randomUUID();
  const at = options.uploadedAt ?? new Date();
  const box = createSecretBox(SECRET);
  await Resume.create({
    userId,
    file: box.sealBytes(bytes, `resume:${userId}`),
    sizeBytes: bytes.length,
    uploadedAt: at,
    readId,
    readRequestedAt: options.readRequestedAt ?? at,
    status: options.status ?? 'READY',
    draft: options.draft ?? null,
    errorCode: options.errorCode ?? null,
  });
  return { userId, readId, bytes };
}

async function snapshot(userId: string) {
  const doc = await Resume.findOne({ userId }).select('+file');
  if (!doc) {
    return null;
  }
  return {
    status: doc.status,
    readId: doc.readId,
    sizeBytes: doc.sizeBytes,
    uploadedAt: doc.uploadedAt.toISOString(),
    readRequestedAt: doc.readRequestedAt.toISOString(),
    draft: doc.draft
      ? {
          roles: [...doc.draft.roles],
          skills: [...doc.draft.skills],
          experienceYears: doc.draft.experienceYears,
          summary: doc.draft.summary,
          locations: [...doc.draft.locations],
          jobTypes: [...doc.draft.jobTypes],
        }
      : null,
    errorCode: doc.errorCode,
    ciphertext: doc.file ? Buffer.from(doc.file.ciphertext).toString('base64') : null,
    iv: doc.file ? Buffer.from(doc.file.iv).toString('base64') : null,
    authTag: doc.file ? Buffer.from(doc.file.authTag).toString('base64') : null,
    readCount: await ResumeRead.countDocuments({ userId }),
  };
}

function upload(agent: Agent, body: Buffer, contentType = 'application/pdf') {
  return agent.post('/api/resume').set('Content-Type', contentType).send(body);
}

function pdfBytes(size: number): Buffer {
  const bytes = Buffer.alloc(size);
  bytes.write('%PDF-', 0, 'ascii');
  return bytes;
}

async function setPreferences(agent: Agent): Promise<void> {
  const res = await agent.post('/api/job-preferences').send(DRAFT);
  expect(res.status).toBe(200);
}

let ctx: Harness;
let alice: Agent;
let bob: Agent;

beforeAll(async () => {
  await startTestDatabase();
  await Promise.all([User.init(), AiKey.init(), JobPreferences.init(), Resume.init(), ResumeRead.init()]);
});
afterAll(stopTestDatabase);
beforeEach(async () => {
  await clearTestDatabase();
  enqueued = [];
  queue = fakeQueue();
  ctx = await harness();
  alice = ctx.alice;
  bob = ctx.bob;
});

describe('authentication', () => {
  it.each([
    ['get', '/api/resume'],
    ['post', '/api/resume'],
    ['post', '/api/resume/read'],
    ['delete', '/api/resume/draft'],
    ['delete', '/api/resume'],
  ] as const)('requires a session for %s %s', async (method, path) => {
    const req = request(ctx.app)[method](path);
    if (method === 'post' && path === '/api/resume') {
      req.set('Content-Type', 'application/pdf').send(PDF);
    }
    const res = await req;

    expect(res.status).toBe(401);
    expect((res.body as ErrorBody).error.code).toBe('UNAUTHORIZED');
  });

  it('refuses a signed-out upload without waiting for its body', async () => {
    const server = ctx.app.listen(0);
    try {
      const { port } = server.address() as AddressInfo;
      const status = await new Promise<number | undefined>((resolve, reject) => {
        const req = httpRequest(
          { port, path: '/api/resume', method: 'POST', headers: { 'Content-Type': 'application/pdf', 'Content-Length': 5_000_000 } },
          (res) => {
            resolve(res.statusCode);
            req.destroy();
          },
        );
        req.on('error', reject);
        req.write(PDF); // The rest is never sent, so an answer means the body was not awaited.
      });

      expect(status).toBe(401);
      expect(enqueued).toHaveLength(0);
    } finally {
      server.closeAllConnections();
      server.close();
    }
  });

  it('checks the session before availability', async () => {
    const off = await harness({ encryptionSecret: null, queue: null });
    const res = await request(off.app).post('/api/resume').set('Content-Type', 'application/pdf').send(PDF);

    expect(res.status).toBe(401);
  });
});

describe('GET /api/resume', () => {
  it('returns no resume with available true when a secret and queue exist', async () => {
    const res = await alice.get('/api/resume');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: { available: true, resume: null } });
  });

  it.each([
    ['no secret', null, 'default'],
    ['no queue', SECRET, null],
  ] as const)(
    'reports available false when a required setting is missing (%s)',
    async (_label, secret, queueOption) => {
      const off = await harness({
        encryptionSecret: secret,
        queue: queueOption === 'default' ? queue : queueOption,
      });

      const res = await off.alice.get('/api/resume');

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ success: true, data: { available: false, resume: null } });
    },
  );

  it('reports a read older than five minutes as FAILED TIMEOUT and keeps that', async () => {
    const { userId } = await seedResume(aliceClaims.email, {
      status: 'PROCESSING',
      readRequestedAt: new Date(Date.now() - 6 * 60 * 1000),
    });

    const res = await alice.get('/api/resume');

    expect(res.status).toBe(200);
    const { resume } = (res.body as ResumeBody).data;
    expect(resume).toMatchObject({
      status: 'FAILED',
      error: { code: 'TIMEOUT', message: expect.any(String) as string },
      draft: null,
    });
    expect((await alice.get('/api/resume')).body).toEqual(res.body);
    const stored = await Resume.findOne({ userId }).lean();
    expect(stored).toMatchObject({ status: 'FAILED', errorCode: 'TIMEOUT', draft: null });
  });

  it('does not touch a read that is still within five minutes', async () => {
    await seedResume(aliceClaims.email, {
      status: 'PROCESSING',
      readRequestedAt: new Date(Date.now() - 4 * 60 * 1000),
    });

    const { resume } = ((await alice.get('/api/resume')).body as ResumeBody).data;

    expect(resume).toMatchObject({ status: 'PROCESSING', error: null, draft: null });
  });

  it('returns a READY draft and never the file, read id, user id or ciphertext', async () => {
    const userId = await seedKey(aliceClaims.email);
    const uploadRes = await upload(alice, PDF);
    expect(uploadRes.status).toBe(202);
    const readId = enqueued[0] ?? '';
    await Resume.updateOne({ userId }, { $set: { status: 'READY', draft: DRAFT, errorCode: null } });

    const res = await alice.get('/api/resume');

    expect(res.status).toBe(200);
    const { resume } = (res.body as ResumeBody).data;
    expect(resume).toMatchObject({ status: 'READY', draft: DRAFT, error: null, sizeBytes: PDF.length });
    expect(Object.keys(resume ?? {}).sort()).toEqual(['draft', 'error', 'sizeBytes', 'status', 'uploadedAt']);
    expect(Object.keys(resume?.draft ?? {}).sort()).toEqual([
      'experienceYears',
      'jobTypes',
      'locations',
      'roles',
      'skills',
      'summary',
    ]);
    const text = JSON.stringify(res.body);
    expect(text).not.toContain(userId);
    expect(text).not.toContain(readId);
    expect(text).not.toContain('ciphertext');
    expect(text).not.toContain('authTag');
    expect(text).not.toContain(PDF_MARKER);
  });
});

describe('POST /api/resume', () => {
  it('stores the PDF encrypted, queues only its read id and answers 202', async () => {
    const userId = await seedKey(aliceClaims.email);

    const res = await upload(alice, PDF);

    expect(res.status).toBe(202);
    const { available, resume } = (res.body as ResumeBody).data;
    expect(available).toBe(true);
    expect(resume).toMatchObject({
      status: 'QUEUED',
      sizeBytes: PDF.length,
      uploadedAt: expect.any(String) as string,
      draft: null,
      error: null,
    });
    expect(Object.keys(resume ?? {}).sort()).toEqual(['draft', 'error', 'sizeBytes', 'status', 'uploadedAt']);
    expect(enqueued).toHaveLength(1);

    const readId = enqueued[0] ?? '';
    const stored = await Resume.findOne({ userId }).select('+file');
    if (!stored?.file) {
      throw new Error('Stored resume is missing its file');
    }
    expect(stored).toMatchObject({
      userId: stored.userId,
      readId,
      status: 'QUEUED',
      sizeBytes: PDF.length,
      draft: null,
      errorCode: null,
    });
    expect(await ResumeRead.countDocuments({ userId })).toBe(1);
    expect(await JobPreferences.countDocuments()).toBe(0);

    // The stored document does not contain the plain PDF bytes.
    expect(stored.file.ciphertext.includes(Buffer.from(PDF_MARKER))).toBe(false);
    expect(Buffer.from(stored.file.ciphertext).equals(PDF)).toBe(false);
    expect(createSecretBox(SECRET).openBytes(
      {
        ciphertext: Buffer.from(stored.file.ciphertext),
        iv: Buffer.from(stored.file.iv),
        authTag: Buffer.from(stored.file.authTag),
      },
      `resume:${userId}`,
    ).equals(PDF)).toBe(true);
    expect(JSON.stringify(stored)).not.toContain(PDF_MARKER);

    const text = JSON.stringify(res.body);
    expect(text).not.toContain(userId);
    expect(text).not.toContain(readId);
    expect(text).not.toContain('ciphertext');
    expect(text).not.toContain(PDF_MARKER);
  });

  it('accepts a PDF of exactly 5,242,880 bytes and refuses one more byte', async () => {
    const userId = await seedKey(aliceClaims.email);
    expect(MAX_RESUME_BYTES).toBe(5_242_880);

    const ok = await upload(alice, pdfBytes(MAX_RESUME_BYTES));
    expect(ok.status).toBe(202);
    const before = await snapshot(userId);

    const tooLarge = await upload(alice, pdfBytes(MAX_RESUME_BYTES + 1));

    expect(tooLarge.status).toBe(413);
    expect((tooLarge.body as ErrorBody).error.code).toBe('RESUME_TOO_LARGE');
    expect(await snapshot(userId)).toEqual(before);
  });

  it.each([
    ['an empty body', Buffer.alloc(0)],
    ['a body that is not a PDF', Buffer.from('GIF89a not a pdf')],
    ['a body that only looks almost like a PDF', Buffer.from('%PDF')],
  ])('refuses %s with 400 RESUME_INVALID', async (_label, body) => {
    await seedKey(aliceClaims.email);

    const res = await upload(alice, body);

    expect(res.status).toBe(400);
    expect((res.body as ErrorBody).error.code).toBe('RESUME_INVALID');
    expect(await Resume.countDocuments()).toBe(0);
    expect(enqueued).toHaveLength(0);
    expect(await ResumeRead.countDocuments()).toBe(0);
  });

  it.each(['application/json', 'image/png', 'application/octet-stream', 'text/plain'])(
    'refuses content type %s with 415 RESUME_TYPE_NOT_SUPPORTED',
    async (contentType) => {
      await seedKey(aliceClaims.email);

      const res = await upload(alice, Buffer.from('{"resume":"text"}'), contentType);

      expect(res.status).toBe(415);
      expect((res.body as ErrorBody).error.code).toBe('RESUME_TYPE_NOT_SUPPORTED');
      expect(await Resume.countDocuments()).toBe(0);
      expect(enqueued).toHaveLength(0);
    },
  );

  it.each(['missing', 'REJECTED'] as const)(
    'refuses with 409 AI_KEY_REQUIRED when the key is %s',
    async (keyState) => {
      if (keyState === 'REJECTED') {
        await seedKey(aliceClaims.email, 'REJECTED');
      }

      const res = await upload(alice, PDF);

      expect(res.status).toBe(409);
      expect((res.body as ErrorBody).error.code).toBe('AI_KEY_REQUIRED');
      expect(await Resume.countDocuments()).toBe(0);
      expect(enqueued).toHaveLength(0);
    },
  );

  it('refuses the 11th read in 24 hours with 429 RESUME_LIMIT_REACHED', async () => {
    const userId = await seedKey(aliceClaims.email);
    for (let i = 0; i < 10; i += 1) {
      await ResumeRead.create({ userId, createdAt: new Date() });
    }

    const res = await upload(alice, PDF);

    expect(res.status).toBe(429);
    expect((res.body as ErrorBody).error.code).toBe('RESUME_LIMIT_REACHED');
    expect(await Resume.countDocuments()).toBe(0);
    expect(enqueued).toHaveLength(0);
  });

  it('counts only the last 24 hours', async () => {
    let clock = new Date('2026-12-21T10:00:00.000Z');
    const timed = await harness({ now: () => clock });
    const userId = await seedKey(aliceClaims.email);
    const old = new Date(clock.getTime() - 23 * 60 * 60 * 1000);
    for (let i = 0; i < 10; i += 1) {
      await ResumeRead.create({ userId, createdAt: old });
    }

    expect((await upload(timed.alice, PDF)).status).toBe(429);

    clock = new Date(clock.getTime() + 2 * 60 * 60 * 1000);
    expect((await upload(timed.alice, PDF)).status).toBe(202);
  });

  it('answers 503 RESUME_UNAVAILABLE and stores nothing when unavailable', async () => {
    await seedKey(aliceClaims.email);
    const off = await harness({ encryptionSecret: null });

    const res = await upload(off.alice, PDF);
    const wrongType = await upload(off.alice, Buffer.from('x'), 'text/plain');

    expect(res.status).toBe(503);
    expect((res.body as ErrorBody).error.code).toBe('RESUME_UNAVAILABLE');
    expect(wrongType.status).toBe(503);
    expect(await Resume.countDocuments()).toBe(0);
    expect(enqueued).toHaveLength(0);
  });

  it('marks the resume FAILED QUEUE_UNAVAILABLE and answers 503 when queueing fails', async () => {
    const failing: ResumeQueue = {
      enqueue: () => Promise.reject(new Error('connect ECONNREFUSED redis://:s3cret-pass@redis.internal:6379')),
    };
    const broken = await harness({ queue: failing });
    const userId = await seedKey(aliceClaims.email);

    const res = await upload(broken.alice, PDF);

    expect(res.status).toBe(503);
    expect((res.body as ErrorBody).error.code).toBe('RESUME_UNAVAILABLE');
    expect(JSON.stringify(res.body)).not.toContain('s3cret-pass');
    const stored = await Resume.findOne({ userId }).lean();
    expect(stored).toMatchObject({ status: 'FAILED', errorCode: 'QUEUE_UNAVAILABLE', draft: null });
    const getRes = await broken.alice.get('/api/resume');
    const resume = (getRes.body as ResumeBody).data.resume;
    expect(resume?.status).toBe('FAILED');
    expect(resume?.error?.code).toBe('QUEUE_UNAVAILABLE');
    expect(resume?.error?.message).not.toContain('s3cret-pass');
  });

  it.each([
    ['invalid PDF', 400, 'RESUME_INVALID', 'pdf'],
    ['wrong type', 415, 'RESUME_TYPE_NOT_SUPPORTED', 'type'],
    ['too large', 413, 'RESUME_TOO_LARGE', 'large'],
    ['missing key', 409, 'AI_KEY_REQUIRED', 'key'],
    ['limit reached', 429, 'RESUME_LIMIT_REACHED', 'limit'],
    ['unavailable', 503, 'RESUME_UNAVAILABLE', 'unavailable'],
  ] as const)('a refused upload (%s) leaves the old resume, draft and status as they were', async (_label, status, code, kind) => {
    const seeded = await seedResume(aliceClaims.email, { draft: DRAFT });
    let agent = alice;
    let body: Buffer | string = PDF;
    let contentType = 'application/pdf';
    let uploader: (a: Agent, b: Buffer) => request.Test = upload;

    if (kind === 'key') {
      // No working key.
    } else {
      await seedKey(aliceClaims.email);
    }
    if (kind === 'pdf') {
      body = Buffer.from('not a pdf');
    } else if (kind === 'type') {
      contentType = 'text/plain';
      body = 'hello';
      uploader = (a, b) => a.post('/api/resume').set('Content-Type', contentType).send(b.toString());
    } else if (kind === 'large') {
      body = pdfBytes(MAX_RESUME_BYTES + 1);
    } else if (kind === 'limit') {
      for (let i = 0; i < 10; i += 1) {
        await ResumeRead.create({ userId: seeded.userId, createdAt: new Date() });
      }
    } else if (kind === 'unavailable') {
      const off = await harness({ queue: null });
      agent = off.alice;
    }

    const before = await snapshot(seeded.userId);
    let res: request.Response;
    if (kind === 'type') {
      res = await agent.post('/api/resume').set('Content-Type', contentType).send(body);
    } else {
      res = await uploader(agent, body as Buffer);
    }

    expect(res.status).toBe(status);
    expect((res.body as ErrorBody).error.code).toBe(code);
    expect(await snapshot(seeded.userId)).toEqual(before);
  });

  it('replaces the resume and clears its draft in one upsert with a new read id', async () => {
    const userId = await seedKey(aliceClaims.email);
    const first = await upload(alice, PDF);
    expect(first.status).toBe(202);
    const firstReadId = enqueued[0] ?? '';
    await Resume.updateOne({ userId }, { $set: { status: 'READY', draft: DRAFT, errorCode: null } });
    await seedKey(aliceClaims.email);
    const newPdf = Buffer.from('%PDF-1.7\nreplacement\n%%EOF\n');

    const second = await upload(alice, newPdf);

    expect(second.status).toBe(202);
    const resume = (second.body as ResumeBody).data.resume;
    expect(resume).toMatchObject({ status: 'QUEUED', draft: null, error: null, sizeBytes: newPdf.length });
    expect(await Resume.countDocuments({ userId })).toBe(1);
    expect(enqueued).toHaveLength(2);
    expect(enqueued[1]).not.toBe(firstReadId);
    const stored = await Resume.findOne({ userId }).select('+file');
    expect(stored?.readId).toBe(enqueued[1]);
    expect(stored?.status).toBe('QUEUED');
    expect(stored?.draft).toBeNull();
    expect(stored?.errorCode).toBeNull();
    const opened = createSecretBox(SECRET).openBytes(
      {
        ciphertext: Buffer.from(stored?.file?.ciphertext ?? []),
        iv: Buffer.from(stored?.file?.iv ?? []),
        authTag: Buffer.from(stored?.file?.authTag ?? []),
      },
      `resume:${userId}`,
    );
    expect(opened.equals(newPdf)).toBe(true);
  });
});

describe('POST /api/resume/read', () => {
  it('is 404 when nothing is stored', async () => {
    const res = await alice.post('/api/resume/read');

    expect(res.status).toBe(404);
    expect((res.body as ErrorBody).error.code).toBe('NOT_FOUND');
  });

  it('reads the stored file again: clears the draft, keeps the file, starts a new read', async () => {
    const seeded = await seedResume(aliceClaims.email, { draft: DRAFT });
    await seedKey(aliceClaims.email);
    const uploadedAt = (await Resume.findOne({ userId: seeded.userId }).lean())?.uploadedAt.toISOString();

    const res = await alice.post('/api/resume/read');

    expect(res.status).toBe(202);
    const resume = (res.body as ResumeBody).data.resume;
    expect(resume).toMatchObject({
      status: 'QUEUED',
      draft: null,
      error: null,
      sizeBytes: seeded.bytes.length,
      uploadedAt,
    });
    expect(enqueued).toHaveLength(1);
    expect(enqueued[0]).not.toBe(seeded.readId);
    const stored = await Resume.findOne({ userId: seeded.userId }).select('+file');
    expect(stored).toMatchObject({ readId: enqueued[0], status: 'QUEUED', draft: null, errorCode: null });
    expect(stored?.uploadedAt.toISOString()).toBe(uploadedAt);
    expect(await ResumeRead.countDocuments({ userId: seeded.userId })).toBe(1);
  });

  it.each([['FAILED', 'READ_FAILED'] as const, ['READY', null] as const])(
    'can start again from %s',
    async (status, errorCode) => {
      await seedKey(aliceClaims.email);
      await seedResume(aliceClaims.email, { status, errorCode, draft: status === 'READY' ? DRAFT : null });

      const res = await alice.post('/api/resume/read');

      expect(res.status).toBe(202);
      expect((res.body as ResumeBody).data.resume).toMatchObject({ status: 'QUEUED', draft: null, error: null });
    },
  );

  it.each(['QUEUED', 'PROCESSING'] as const)('is 409 RESUME_BUSY while %s', async (status) => {
    const seeded = await seedResume(aliceClaims.email, { status });
    await seedKey(aliceClaims.email);
    const before = await snapshot(seeded.userId);

    const res = await alice.post('/api/resume/read');

    expect(res.status).toBe(409);
    expect((res.body as ErrorBody).error.code).toBe('RESUME_BUSY');
    expect(await snapshot(seeded.userId)).toEqual(before);
    expect(enqueued).toHaveLength(0);
  });

  it('requires a working key and respects the limit without changing the stored resume', async () => {
    const seeded = await seedResume(aliceClaims.email, { draft: DRAFT });
    const before = await snapshot(seeded.userId);

    const noKey = await alice.post('/api/resume/read');
    expect(noKey.status).toBe(409);
    expect((noKey.body as ErrorBody).error.code).toBe('AI_KEY_REQUIRED');
    expect(await snapshot(seeded.userId)).toEqual(before);

    await seedKey(aliceClaims.email);
    for (let i = 0; i < 10; i += 1) {
      await ResumeRead.create({ userId: seeded.userId, createdAt: new Date() });
    }
    const limitedBefore = await snapshot(seeded.userId);
    const limited = await alice.post('/api/resume/read');
    expect(limited.status).toBe(429);
    expect((limited.body as ErrorBody).error.code).toBe('RESUME_LIMIT_REACHED');
    expect(await snapshot(seeded.userId)).toEqual(limitedBefore);
    expect(enqueued).toHaveLength(0);
  });

  it('is 503 RESUME_UNAVAILABLE when unavailable', async () => {
    await seedKey(aliceClaims.email);
    await seedResume(aliceClaims.email, { draft: DRAFT });
    const off = await harness({ encryptionSecret: null });

    const res = await off.alice.post('/api/resume/read');

    expect(res.status).toBe(503);
    expect((res.body as ErrorBody).error.code).toBe('RESUME_UNAVAILABLE');
  });

  it('marks the read FAILED QUEUE_UNAVAILABLE and answers 503 when queueing fails', async () => {
    const failing: ResumeQueue = { enqueue: () => Promise.reject(new Error('redis down')) };
    const broken = await harness({ queue: failing });
    const seeded = await seedResume(aliceClaims.email, { draft: DRAFT });
    await seedKey(aliceClaims.email);

    const res = await broken.alice.post('/api/resume/read');

    expect(res.status).toBe(503);
    expect((res.body as ErrorBody).error.code).toBe('RESUME_UNAVAILABLE');
    const stored = await Resume.findOne({ userId: seeded.userId }).lean();
    expect(stored).toMatchObject({ status: 'FAILED', errorCode: 'QUEUE_UNAVAILABLE', draft: null });
    expect(stored?.readId).not.toBe(seeded.readId);
    expect(await ResumeRead.countDocuments({ userId: seeded.userId })).toBe(1);
  });

  it('lets only one of two simultaneous calls start a read', async () => {
    const seeded = await seedResume(aliceClaims.email, { draft: DRAFT });
    await seedKey(aliceClaims.email);

    const responses = await Promise.all([
      alice.post('/api/resume/read'),
      alice.post('/api/resume/read'),
    ]);

    expect(responses.map((res) => res.status).sort()).toEqual([202, 409]);
    const busy = responses.find((res) => res.status === 409);
    expect((busy?.body as ErrorBody).error.code).toBe('RESUME_BUSY');
    expect(enqueued).toHaveLength(1);
    expect(await ResumeRead.countDocuments({ userId: seeded.userId })).toBe(1);
  });

  it('can start a stale read again after five minutes', async () => {
    const clock = new Date('2026-12-21T10:00:00.000Z');
    const timed = await harness({ now: () => clock });
    const seeded = await seedResume(aliceClaims.email, {
      status: 'PROCESSING',
      readRequestedAt: new Date(clock.getTime() - 6 * 60 * 1000),
    });
    await seedKey(aliceClaims.email);

    const res = await timed.alice.post('/api/resume/read');

    expect(res.status).toBe(202);
    expect((res.body as ResumeBody).data.resume).toMatchObject({ status: 'QUEUED', error: null, draft: null });
    expect(enqueued).toHaveLength(1);
    expect(enqueued[0]).not.toBe(seeded.readId);
    expect(await ResumeRead.countDocuments({ userId: seeded.userId })).toBe(1);
  });

  it('counts uploads and re-reads together in the 10-in-24-hours limit, and deleting does not reset it', async () => {
    const userId = await seedKey(aliceClaims.email);
    expect((await upload(alice, PDF)).status).toBe(202);

    for (let i = 0; i < 9; i += 1) {
      await Resume.updateOne({ userId }, { $set: { status: 'READY', draft: null, errorCode: null } });
      expect((await alice.post('/api/resume/read')).status).toBe(202);
    }
    expect(await ResumeRead.countDocuments({ userId })).toBe(10);

    await Resume.updateOne({ userId }, { $set: { status: 'READY', draft: null, errorCode: null } });
    const blockedRead = await alice.post('/api/resume/read');
    expect(blockedRead.status).toBe(429);
    expect((blockedRead.body as ErrorBody).error.code).toBe('RESUME_LIMIT_REACHED');

    const blockedUpload = await upload(alice, pdfBytes(64));
    expect(blockedUpload.status).toBe(429);

    expect((await alice.delete('/api/resume')).status).toBe(200);
    const afterDelete = await upload(alice, pdfBytes(64));
    expect(afterDelete.status).toBe(429);
    expect(await Resume.countDocuments({ userId })).toBe(0);
    expect(await ResumeRead.countDocuments({ userId })).toBe(10);
  });
});

describe('DELETE /api/resume/draft', () => {
  it('clears only the draft, keeps the file and status, and works when there is none', async () => {
    await seedResume(aliceClaims.email, { status: 'READY', draft: DRAFT });

    const res = await alice.delete('/api/resume/draft');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: { deleted: true } });
    const { resume } = ((await alice.get('/api/resume')).body as ResumeBody).data;
    expect(resume).toMatchObject({ status: 'READY', draft: null, error: null });
    expect(await Resume.countDocuments()).toBe(1);

    const again = await alice.delete('/api/resume/draft');
    expect(again.status).toBe(200);
    expect(again.body).toEqual({ success: true, data: { deleted: true } });

    const none = await bob.delete('/api/resume/draft');
    expect(none.status).toBe(200);
    expect(none.body).toEqual({ success: true, data: { deleted: true } });
  });

  it('works when unavailable', async () => {
    await seedResume(aliceClaims.email, { status: 'READY', draft: DRAFT });
    const off = await harness({ queue: null });

    const res = await off.alice.delete('/api/resume/draft');

    expect(res.status).toBe(200);
    const stored = await Resume.findOne({ userId: await userIdOf(aliceClaims.email) }).lean();
    expect(stored?.draft).toBeNull();
  });
});

describe('DELETE /api/resume', () => {
  it('deletes the file and draft, also while being read, twice, and keeps read records', async () => {
    const { userId } = await seedResume(aliceClaims.email, { status: 'PROCESSING', draft: null });
    await ResumeRead.create({ userId, createdAt: new Date() });

    for (let i = 0; i < 2; i += 1) {
      const res = await alice.delete('/api/resume');
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ success: true, data: { deleted: true } });
    }

    expect(await Resume.countDocuments({ userId })).toBe(0);
    expect(await ResumeRead.countDocuments({ userId })).toBe(1);
    expect((await alice.get('/api/resume')).body).toEqual({
      success: true,
      data: { available: true, resume: null },
    });
  });

  it('works when nothing was ever stored and when unavailable', async () => {
    const off = await harness({ encryptionSecret: null });

    for (const agent of [alice, off.alice]) {
      const res = await agent.delete('/api/resume');
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ success: true, data: { deleted: true } });
    }
  });
});

describe('ownership and saved preferences', () => {
  it('keeps one user from seeing, reading again, clearing or deleting another user\'s resume', async () => {
    const seeded = await seedResume(aliceClaims.email, { status: 'READY', draft: DRAFT });
    await seedKey(aliceClaims.email);

    const bobGet = await bob.get('/api/resume');
    expect(bobGet.body).toEqual({ success: true, data: { available: true, resume: null } });

    const bobRead = await bob.post('/api/resume/read');
    expect(bobRead.status).toBe(404);
    expect((bobRead.body as ErrorBody).error.code).toBe('NOT_FOUND');

    expect((await bob.delete('/api/resume/draft')).status).toBe(200);
    expect((await bob.delete('/api/resume')).status).toBe(200);

    const stored = await Resume.findOne({ userId: seeded.userId }).lean();
    expect(stored).toMatchObject({ status: 'READY', draft: DRAFT, readId: seeded.readId });
    expect(enqueued).toHaveLength(0);

    // Bob can store his own resume without touching Alice's.
    await seedKey(bobClaims.email);
    const bobUpload = await upload(bob, Buffer.from('%PDF-1.7\nbob\n%%EOF\n'));
    expect(bobUpload.status).toBe(202);
    expect(await Resume.countDocuments()).toBe(2);
    expect((await alice.get('/api/resume')).body).toMatchObject({
      data: { resume: { status: 'READY', draft: DRAFT } },
    });
  });

  it('leaves saved job preferences untouched by every resume operation', async () => {
    await setPreferences(alice);
    const savedBefore = (await alice.get('/api/job-preferences')).body as { success: boolean; data: unknown };
    await seedKey(aliceClaims.email);

    expect((await upload(alice, PDF)).status).toBe(202);
    const userId = await userIdOf(aliceClaims.email);
    await Resume.updateOne({ userId }, { $set: { status: 'READY', draft: DRAFT } });
    expect((await alice.post('/api/resume/read')).status).toBe(202);
    await Resume.updateOne({ userId }, { $set: { status: 'READY', draft: DRAFT } });
    expect((await alice.delete('/api/resume/draft')).status).toBe(200);
    expect((await upload(alice, Buffer.from('nope'))).status).toBe(400);
    expect((await alice.delete('/api/resume')).status).toBe(200);

    expect((await alice.get('/api/job-preferences')).body).toEqual(savedBefore);
  });
});
