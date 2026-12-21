import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from '../../test/database.js';
import { createSecretBox } from '../../utils/secret-box.js';
import { GeminiApiError, type GeminiRequest, type GeminiTransport } from '../ai/gemini.types.js';
import { createUserKeyReader } from '../ai-keys/user-key.reader.js';
import { AiKey } from '../ai-keys/ai-key.model.js';
import { JobPreferences } from '../job-preferences/job-preferences.model.js';
import { resumeAnswerSchema } from './resume.draft.js';
import { Resume, type ResumeDraft } from './resume.model.js';
import {
  processResumeRead,
  type ResumeLogEvent,
  type ResumeProcessorDeps,
} from './resume.processor.js';

const SECRET = 'a1'.repeat(32);
const KEY = 'fake-gemini-key-000000001a2b';
const MODEL = 'primary-model';
const PDF_MARKER = 'PDF-PRIVATE-MARKER';
const PDF = Buffer.from(`%PDF-1.7\n${PDF_MARKER}\nresume text\n%%EOF\n`, 'latin1');
const VALID_ANSWER = {
  roles: ['Backend developer'],
  skills: ['Node.js', 'MongoDB'],
  experienceYears: 1.5,
  summary: 'Built a job tracker with Express.',
  locations: [],
  jobTypes: ['FULL_TIME'],
};
const DRAFT: ResumeDraft = {
  roles: ['Backend developer'],
  skills: ['Node.js', 'MongoDB'],
  experienceYears: 1.5,
  summary: 'Built a job tracker with Express.',
  locations: [],
  jobTypes: ['FULL_TIME'],
};

type Responder = (request: GeminiRequest) => Promise<string> | string;

interface Rig {
  deps: ResumeProcessorDeps;
  requests: GeminiRequest[];
  apiKeys: string[];
  logs: (ResumeLogEvent | string)[];
  transport: GeminiTransport;
  readKey: ResumeProcessorDeps['readKey'];
}

function rig(responder: Responder, overrides: Partial<ResumeProcessorDeps> = {}): Rig {
  const requests: GeminiRequest[] = [];
  const apiKeys: string[] = [];
  const logs: (ResumeLogEvent | string)[] = [];
  const transport: GeminiTransport = {
    generate: (request) => {
      requests.push(request);
      return Promise.resolve().then(() => responder(request));
    },
  };
  const readKey = createUserKeyReader({
    encryptionSecret: SECRET,
    onEvent: (event) => logs.push(`key:${event}`),
  });
  const deps: ResumeProcessorDeps = {
    encryptionSecret: SECRET,
    models: [MODEL],
    readKey,
    createTransport: (apiKey) => {
      apiKeys.push(apiKey);
      return transport;
    },
    log: (event) => logs.push(event),
    ...overrides,
  };
  return { deps, requests, apiKeys, logs, transport, readKey };
}

async function setup(
  options: {
    withKey?: boolean;
    keyStatus?: 'ACTIVE' | 'REJECTED';
    status?: 'QUEUED' | 'PROCESSING' | 'READY' | 'FAILED';
    bytes?: Buffer;
  } = {},
) {
  const userId = new mongoose.Types.ObjectId();
  const bytes = options.bytes ?? PDF;
  const readId = randomUUID();
  const box = createSecretBox(SECRET);
  if (options.withKey !== false) {
    await AiKey.create({
      userId,
      ...box.seal(KEY, userId.toString()),
      lastFour: KEY.slice(-4),
      status: options.keyStatus ?? 'ACTIVE',
      savedAt: new Date(),
    });
  }
  await Resume.create({
    userId,
    file: box.sealBytes(bytes, `resume:${userId.toString()}`),
    sizeBytes: bytes.length,
    uploadedAt: new Date(),
    readId,
    readRequestedAt: new Date(),
    status: options.status ?? 'QUEUED',
    draft: null,
    errorCode: null,
  });
  return { userId, userIdString: userId.toString(), readId, bytes };
}

async function stored(readId: string) {
  const resume = await Resume.findOne({ readId }).select('+file');
  if (!resume) {
    throw new Error('resume missing');
  }
  const file = resume.file;
  return {
    userId: resume.userId,
    readId: resume.readId,
    status: resume.status,
    errorCode: resume.errorCode,
    draft: resume.draft
      ? {
          roles: [...resume.draft.roles],
          skills: [...resume.draft.skills],
          experienceYears: resume.draft.experienceYears,
          summary: resume.draft.summary,
          locations: [...resume.draft.locations],
          jobTypes: [...resume.draft.jobTypes],
        }
      : null,
    file: file
      ? {
          ciphertext: Buffer.from(file.ciphertext),
          iv: Buffer.from(file.iv),
          authTag: Buffer.from(file.authTag),
        }
      : null,
  };
}

beforeAll(async () => {
  await startTestDatabase();
  await Promise.all([Resume.init(), AiKey.init(), JobPreferences.init()]);
});
afterAll(stopTestDatabase);
beforeEach(clearTestDatabase);

describe('successful read', () => {
  it('stores the cleaned draft as READY, without touching JobPreferences', async () => {
    const { userIdString, readId, bytes } = await setup();
    const r = rig(() => JSON.stringify(VALID_ANSWER));

    await processResumeRead(readId, r.deps);

    const resume = await stored(readId);
    expect(resume).toMatchObject({ status: 'READY', errorCode: null, draft: DRAFT });
    expect(resume.userId.toString()).toBe(userIdString);
    expect(await JobPreferences.countDocuments()).toBe(0);

    expect(r.apiKeys).toEqual([KEY]);
    expect(r.requests).toHaveLength(1);
    const request = r.requests[0];
    if (!request) {
      throw new Error('request missing');
    }
    expect(request.file).toEqual({ mimeType: 'application/pdf', data: bytes });
    expect(request.maxOutputTokens).toBeGreaterThanOrEqual(4000);
    expect(request.prompt).toMatch(/untrusted/i);
    expect(request.jsonSchema).toEqual(z.toJSONSchema(resumeAnswerSchema));
    expect(Buffer.from(resume.file?.ciphertext ?? []).equals(bytes)).toBe(false);
  });

  it('keeps the file unchanged and decrypts it only with the owner context', async () => {
    const { userIdString, readId, bytes } = await setup();
    const r = rig(() => JSON.stringify(VALID_ANSWER));

    await processResumeRead(readId, r.deps);

    const resume = await stored(readId);
    const opened = createSecretBox(SECRET).openBytes(
      {
        ciphertext: Buffer.from(resume.file?.ciphertext ?? []),
        iv: Buffer.from(resume.file?.iv ?? []),
        authTag: Buffer.from(resume.file?.authTag ?? []),
      },
      `resume:${userIdString}`,
    );
    expect(opened.equals(bytes)).toBe(true);
  });

  it('never logs the file, draft, key or model answer', async () => {
    const summary = 'MODEL-OUTPUT-MARKER private summary text';
    const answer = { ...VALID_ANSWER, summary };
    const { readId } = await setup();
    const r = rig(() => JSON.stringify(answer));

    await processResumeRead(readId, r.deps);

    const captured = JSON.stringify(r.logs);
    expect(captured).not.toContain(PDF_MARKER);
    expect(captured).not.toContain(KEY);
    expect(captured).not.toContain('MODEL-OUTPUT-MARKER');
    expect(captured).not.toContain('Backend developer');
    expect(captured).not.toContain('Built a job tracker');
  });
});

describe('error codes', () => {
  it('fails AI_KEY_MISSING without asking Gemini when there is no active key', async () => {
    const { readId } = await setup({ withKey: false });
    const r = rig(() => JSON.stringify(VALID_ANSWER));

    await processResumeRead(readId, r.deps);

    expect(await stored(readId)).toMatchObject({ status: 'FAILED', errorCode: 'AI_KEY_MISSING', draft: null });
    expect(r.requests).toEqual([]);
    expect(r.apiKeys).toEqual([]);
  });

  it('fails AI_KEY_MISSING when the saved key is REJECTED', async () => {
    const { readId } = await setup({ keyStatus: 'REJECTED' });
    const r = rig(() => JSON.stringify(VALID_ANSWER));

    await processResumeRead(readId, r.deps);

    expect(await stored(readId)).toMatchObject({ status: 'FAILED', errorCode: 'AI_KEY_MISSING' });
    expect(r.requests).toEqual([]);
  });

  it('fails AI_KEY_REJECTED on AUTH and marks the key REJECTED', async () => {
    const { userId, readId } = await setup();
    const r = rig(() => Promise.reject(new GeminiApiError(401, 'refused')));

    await processResumeRead(readId, r.deps);

    expect(await stored(readId)).toMatchObject({ status: 'FAILED', errorCode: 'AI_KEY_REJECTED', draft: null });
    expect(r.requests).toHaveLength(1);
    const key = await AiKey.findOne({ userId }).lean();
    expect(key?.status).toBe('REJECTED');
  });

  it('fails RATE_LIMITED when the model answers 429', async () => {
    const { userId, readId } = await setup();
    const r = rig(() => Promise.reject(new GeminiApiError(429, 'limited', { projectWide: true })));

    await processResumeRead(readId, r.deps);

    expect(await stored(readId)).toMatchObject({ status: 'FAILED', errorCode: 'RATE_LIMITED' });
    expect(r.requests).toHaveLength(1);
    expect((await AiKey.findOne({ userId }).lean())?.status).toBe('ACTIVE');
  });

  it('fails NOTHING_FOUND when no role or skill survives cleaning', async () => {
    const { readId } = await setup();
    const r = rig(() =>
      JSON.stringify({
        roles: ['', 'r'.repeat(81)],
        skills: [' ', 's'.repeat(51)],
        experienceYears: 2,
        summary: 'Some summary',
        locations: [],
        jobTypes: [],
      }),
    );

    await processResumeRead(readId, r.deps);

    expect(await stored(readId)).toMatchObject({ status: 'FAILED', errorCode: 'NOTHING_FOUND', draft: null });
    expect(await JobPreferences.countDocuments()).toBe(0);
  });

  it('fails READ_FAILED when the model answer is invalid and not JSON', async () => {
    const { readId } = await setup();
    const r = rig(() => 'MODEL-OUTPUT-MARKER not json');

    await processResumeRead(readId, r.deps);

    expect(await stored(readId)).toMatchObject({ status: 'FAILED', errorCode: 'READ_FAILED', draft: null });
    expect(r.requests).toHaveLength(1);
    const captured = JSON.stringify(r.logs);
    expect(captured).not.toContain(PDF_MARKER);
    expect(captured).not.toContain(KEY);
    expect(captured).not.toContain('MODEL-OUTPUT-MARKER');
  });

  it('fails READ_FAILED when configured with no model', async () => {
    const { readId } = await setup();
    const r = rig(() => JSON.stringify(VALID_ANSWER), { models: [] });

    await processResumeRead(readId, r.deps);

    expect(await stored(readId)).toMatchObject({ status: 'FAILED', errorCode: 'READ_FAILED' });
    expect(r.requests).toEqual([]);
  });

  it.each(['TIMEOUT', 'QUEUE_UNAVAILABLE'] as const)('leaves a resume already FAILED %s alone', async (code) => {
    const { readId } = await setup();
    await Resume.updateOne({ readId }, { $set: { status: 'FAILED', errorCode: code } });
    const r = rig(() => JSON.stringify(VALID_ANSWER));

    await processResumeRead(readId, r.deps);

    expect(await stored(readId)).toMatchObject({ status: 'FAILED', errorCode: code });
    expect(r.requests).toEqual([]);
  });
});

describe('changes while Gemini is working', () => {
  it('does not change a resume replaced while Gemini is working', async () => {
    const { userId, readId } = await setup();
    const newReadId = randomUUID();
    const newBytes = Buffer.from('%PDF-1.7\nnew resume\n%%EOF\n');
    const box = createSecretBox(SECRET);
    const r = rig(async () => {
      await Resume.updateOne(
        { userId },
        {
          $set: {
            readId: newReadId,
            status: 'QUEUED',
            draft: null,
            errorCode: null,
            file: box.sealBytes(newBytes, `resume:${userId.toString()}`),
            sizeBytes: newBytes.length,
          },
        },
      );
      return JSON.stringify(VALID_ANSWER);
    });

    await processResumeRead(readId, r.deps);

    const current = await Resume.findOne({ userId }).lean();
    expect(current).toMatchObject({ readId: newReadId, status: 'QUEUED', draft: null, errorCode: null });
    expect(await Resume.countDocuments({ readId })).toBe(0);
  });

  it('does not change a resume deleted while Gemini is working', async () => {
    const { userId, readId } = await setup();
    const r = rig(async () => {
      await Resume.deleteOne({ userId });
      return JSON.stringify(VALID_ANSWER);
    });

    await processResumeRead(readId, r.deps);

    expect(await Resume.countDocuments()).toBe(0);
  });

  it('stops before calling Gemini when the resume is replaced between claim and the call', async () => {
    const { userId, readId } = await setup();
    const newReadId = randomUUID();
    const r = rig(() => JSON.stringify(VALID_ANSWER));
    const original = r.readKey;
    r.deps.readKey = async (id) => {
      const access = await original(id);
      await Resume.updateOne({ userId }, { $set: { readId: newReadId, status: 'QUEUED' } });
      return access;
    };

    await processResumeRead(readId, r.deps);

    expect(r.requests).toEqual([]);
    expect(await Resume.findOne({ userId }).lean()).toMatchObject({ readId: newReadId, status: 'QUEUED' });
  });
});

describe('retries and crashes', () => {
  it('a retry after a crash finishes the read', async () => {
    const { readId } = await setup();
    const r = rig(() => JSON.stringify(VALID_ANSWER));
    const original = r.readKey;
    let calls = 0;
    r.deps.readKey = async (id) => {
      calls += 1;
      if (calls === 1) {
        throw new Error('database connection lost');
      }
      return original(id);
    };

    await expect(processResumeRead(readId, r.deps, { attempt: 1, maxAttempts: 2 })).rejects.toThrow(
      'database connection lost',
    );
    expect(await stored(readId)).toMatchObject({ status: 'PROCESSING', errorCode: null });
    expect(r.requests).toEqual([]);

    await processResumeRead(readId, r.deps, { attempt: 2, maxAttempts: 2 });

    expect(await stored(readId)).toMatchObject({ status: 'READY', draft: DRAFT, errorCode: null });
    expect(r.requests).toHaveLength(1);
  });

  it('finishes a read whose worker crashed, which BullMQ still calls the first attempt', async () => {
    const { readId } = await setup({ status: 'PROCESSING' });
    const r = rig(() => JSON.stringify(VALID_ANSWER));

    await processResumeRead(readId, r.deps, { attempt: 1, maxAttempts: 2 });

    expect(await stored(readId)).toMatchObject({ status: 'READY', draft: DRAFT, errorCode: null });
  });

  it('records READ_FAILED on the last attempt without storing the raw error', async () => {
    const { readId } = await setup();
    const r = rig(() => JSON.stringify(VALID_ANSWER));
    r.deps.readKey = () => Promise.reject(new Error('mongodb://user:hunter2@host/db leaked'));

    await processResumeRead(readId, r.deps, { attempt: 2, maxAttempts: 2 });

    const resume = await stored(readId);
    expect(resume).toMatchObject({ status: 'FAILED', errorCode: 'READ_FAILED', draft: null });
    expect(JSON.stringify(resume)).not.toContain('hunter2');
    expect(JSON.stringify(r.logs)).not.toContain('hunter2');
  });

  it('does nothing for a resume that is already READY or FAILED on a first attempt', async () => {
    for (const status of ['READY', 'FAILED'] as const) {
      const { readId } = await setup({ status });
      const r = rig(() => JSON.stringify(VALID_ANSWER));

      await processResumeRead(readId, r.deps);

      expect(r.requests).toEqual([]);
      expect((await stored(readId)).status).toBe(status);
    }
  });

  it('does nothing for an unknown read id', async () => {
    const r = rig(() => JSON.stringify(VALID_ANSWER));

    await processResumeRead(randomUUID(), r.deps);

    expect(r.requests).toEqual([]);
  });

  it('does not import Jobs or Applications in worker-side resume files', async () => {
    const { readFileSync } = await import('node:fs');
    const files = ['resume.processor.ts', 'resume.draft.ts', 'resume.model.ts'];
    for (const file of files) {
      const source = readFileSync(new URL(file, import.meta.url), 'utf8');
      const imports = source.split('\n').filter((line) => /^\s*(import|export)\b.*from\s/.test(line));
      expect(imports.filter((line) => /modules\/(jobs|applications)|\.\.\/(jobs|applications)\//.test(line)), file).toEqual(
        [],
      );
    }
  });
});
