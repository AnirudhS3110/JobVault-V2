import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { loginAgent, registerFakeGoogleStrategy, validClaims } from '../../test/auth.js';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from '../../test/database.js';
import { User } from '../auth/user.model.js';
import { JobPreferences } from './job-preferences.model.js';

type Agent = Awaited<ReturnType<typeof loginAgent>>;

interface PreferencesBody {
  roles: string[];
  skills: string[];
  experienceYears: number | null;
  summary: string | null;
  locations: string[];
  jobTypes: string[];
  updatedAt: string;
}

interface ErrorBody {
  success: false;
  error: {
    code: string;
    message: string;
    details?: { path: string; message: string }[];
  };
}

const fullPreferences = {
  roles: ['Backend developer'],
  skills: ['Node.js', 'MongoDB'],
  experienceYears: 0.5,
  summary: 'Final-year B.Tech student. Built a job tracker with Express.',
  locations: ['Bengaluru', 'Remote'],
  jobTypes: ['FULL_TIME', 'INTERNSHIP'],
};

const documentedKeys = [
  'roles',
  'skills',
  'experienceYears',
  'summary',
  'locations',
  'jobTypes',
  'updatedAt',
];

let app: ReturnType<typeof createApp>;
let alice: Agent;
let bob: Agent;

const bobClaims = { ...validClaims, sub: 'google-bob', email: 'bob@example.com' };

beforeAll(async () => {
  await startTestDatabase();
  await Promise.all([User.init(), JobPreferences.init()]);
  app = createApp();
  // Last: createApp registers the real strategy each time.
  registerFakeGoogleStrategy();
});
afterAll(stopTestDatabase);
beforeEach(async () => {
  await clearTestDatabase();
  alice = await loginAgent(app, validClaims);
  bob = await loginAgent(app, bobClaims);
});

async function expectValidationError(
  agent: Agent,
  payload: object,
  path?: string,
): Promise<void> {
  const res = await agent.post('/api/job-preferences').send(payload);

  expect(res.status).toBe(400);
  const body = res.body as ErrorBody;
  expect(body.success).toBe(false);
  expect(body.error.code).toBe('VALIDATION_ERROR');
  if (path !== undefined) {
    expect(body.error.details?.map((detail) => detail.path)).toContain(path);
  }
}

describe('signed out', () => {
  it.each(['get', 'post', 'delete'] as const)('%s answers 401', async (method) => {
    const res = await request(app)[method]('/api/job-preferences').send({
      roles: ['Backend developer'],
    });

    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ success: false, error: { code: 'UNAUTHORIZED' } });
  });
});

describe('reading preferences', () => {
  it('returns preferences null when nothing is saved', async () => {
    const res = await alice.get('/api/job-preferences');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: { preferences: null } });
  });
});

describe('saving preferences', () => {
  it('saves and returns the same values with exactly the documented keys', async () => {
    const res = await alice.post('/api/job-preferences').send(fullPreferences);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      success: true,
      data: {
        preferences: { ...fullPreferences, updatedAt: expect.any(String) as string },
      },
    });
    const saved = (res.body as { data: { preferences: PreferencesBody } }).data.preferences;
    expect(Object.keys(saved).sort()).toEqual([...documentedKeys].sort());

    const getRes = await alice.get('/api/job-preferences');
    expect(getRes.status).toBe(200);
    expect(getRes.body).toEqual(res.body);
  });

  it('replaces the whole record on a second save, so omitted fields become empty', async () => {
    await alice.post('/api/job-preferences').send(fullPreferences);

    const res = await alice.post('/api/job-preferences').send({ roles: ['Data analyst'] });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      success: true,
      data: {
        preferences: {
          roles: ['Data analyst'],
          skills: [],
          experienceYears: null,
          summary: null,
          locations: [],
          jobTypes: [],
          updatedAt: expect.any(String) as string,
        },
      },
    });
    expect(await JobPreferences.countDocuments()).toBe(1);
    expect((await alice.get('/api/job-preferences')).body).toEqual(res.body);
  });

  it('trims text, drops case-insensitive repeats keeping the first, and turns an empty summary into null', async () => {
    const res = await alice.post('/api/job-preferences').send({
      roles: [' Backend Developer ', 'backend developer'],
      skills: [' Node.js ', 'NODE.JS'],
      summary: '',
      locations: [' Remote ', 'remote'],
      jobTypes: ['FULL_TIME', 'FULL_TIME'],
    });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      success: true,
      data: {
        preferences: {
          roles: ['Backend Developer'],
          skills: ['Node.js'],
          experienceYears: null,
          summary: null,
          locations: ['Remote'],
          jobTypes: ['FULL_TIME'],
          updatedAt: expect.any(String) as string,
        },
      },
    });
  });

  it('ignores unknown fields', async () => {
    const res = await alice.post('/api/job-preferences').send({
      roles: ['Backend developer'],
      unexpected: 'ignored',
    });

    expect(res.status).toBe(200);
    const saved = (res.body as { data: { preferences: PreferencesBody } }).data.preferences;
    expect(Object.keys(saved).sort()).toEqual([...documentedKeys].sort());
  });
});

describe('validation limits', () => {
  it('enforces the roles limits', async () => {
    const tenRoles = Array.from({ length: 10 }, (_, i) => `role-${i}`);
    const elevenRoles = Array.from({ length: 11 }, (_, i) => `role-${i}`);

    expect((await alice.post('/api/job-preferences').send({ roles: tenRoles })).status).toBe(200);
    await expectValidationError(alice, { roles: elevenRoles });

    expect(
      (await alice.post('/api/job-preferences').send({ roles: ['r'.repeat(80)] })).status,
    ).toBe(200);
    await expectValidationError(alice, { roles: ['r'.repeat(81)] });
  });

  it('enforces the skills limits', async () => {
    const fiftySkills = Array.from({ length: 50 }, (_, i) => `skill-${i}`);
    const fiftyOneSkills = Array.from({ length: 51 }, (_, i) => `skill-${i}`);

    expect(
      (await alice.post('/api/job-preferences').send({ skills: fiftySkills })).status,
    ).toBe(200);
    await expectValidationError(alice, { skills: fiftyOneSkills });

    expect(
      (await alice.post('/api/job-preferences').send({ roles: ['Dev'], skills: ['s'.repeat(50)] }))
        .status,
    ).toBe(200);
    await expectValidationError(alice, { roles: ['Dev'], skills: ['s'.repeat(51)] });
  });

  it('enforces the locations limits', async () => {
    const tenLocations = Array.from({ length: 10 }, (_, i) => `location-${i}`);
    const elevenLocations = Array.from({ length: 11 }, (_, i) => `location-${i}`);

    expect(
      (
        await alice
          .post('/api/job-preferences')
          .send({ roles: ['Dev'], locations: tenLocations })
      ).status,
    ).toBe(200);
    await expectValidationError(alice, { roles: ['Dev'], locations: elevenLocations });

    expect(
      (
        await alice
          .post('/api/job-preferences')
          .send({ roles: ['Dev'], locations: ['l'.repeat(80)] })
      ).status,
    ).toBe(200);
    await expectValidationError(alice, { roles: ['Dev'], locations: ['l'.repeat(81)] });
  });

  it('enforces the summary limit', async () => {
    expect(
      (
        await alice
          .post('/api/job-preferences')
          .send({ roles: ['Dev'], summary: 's'.repeat(2000) })
      ).status,
    ).toBe(200);
    await expectValidationError(alice, { roles: ['Dev'], summary: 's'.repeat(2001) });
  });
});

describe('roles and skills requirement', () => {
  it('refuses a record with neither roles nor skills, reporting path roles', async () => {
    await expectValidationError(alice, {}, 'roles');
    await expectValidationError(alice, { roles: [], skills: [] }, 'roles');
  });

  it('rejects blank-only entries', async () => {
    await expectValidationError(alice, { roles: [''] });
    await expectValidationError(alice, { roles: ['   '] });
    await expectValidationError(alice, { skills: [' '] });
    await expectValidationError(alice, { roles: ['Dev'], locations: ['  '] });
  });
});

describe('experienceYears', () => {
  it.each([0, 0.5, 50, null, 0.1, 0.3, 1.1, 2.3])('accepts %s', async (experienceYears) => {
    const res = await alice
      .post('/api/job-preferences')
      .send({ roles: ['Developer'], experienceYears });

    expect(res.status).toBe(200);
    const saved = (res.body as { data: { preferences: PreferencesBody } }).data.preferences;
    expect(saved.experienceYears).toBe(experienceYears);
  });

  it.each([-1, 50.1, 1.25, '3'])('rejects %s with VALIDATION_ERROR', async (experienceYears) => {
    await expectValidationError(alice, { roles: ['Developer'], experienceYears });
  });
});

describe('ownership', () => {
  it("keeps one user from seeing, changing or deleting another user's record", async () => {
    await alice.post('/api/job-preferences').send(fullPreferences);

    expect((await bob.get('/api/job-preferences')).body).toEqual({
      success: true,
      data: { preferences: null },
    });

    await bob.post('/api/job-preferences').send({ roles: ['Designer'] });
    expect((await alice.get('/api/job-preferences')).body).toMatchObject({
      data: { preferences: { roles: ['Backend developer'], skills: ['Node.js', 'MongoDB'] } },
    });
    expect(await JobPreferences.countDocuments()).toBe(2);

    await bob.delete('/api/job-preferences');
    expect((await alice.get('/api/job-preferences')).body).toMatchObject({
      data: { preferences: { roles: ['Backend developer'], skills: ['Node.js', 'MongoDB'] } },
    });
    expect(await JobPreferences.countDocuments()).toBe(1);
  });

  it('ignores a user id sent in the body', async () => {
    const aliceUser = await User.findOne({ googleId: validClaims.sub });
    const bobUser = await User.findOne({ googleId: bobClaims.sub });
    if (!aliceUser || !bobUser) {
      throw new Error('Test users are missing');
    }
    await alice.post('/api/job-preferences').send(fullPreferences);

    const res = await bob
      .post('/api/job-preferences')
      .send({ roles: ['Designer'], userId: aliceUser.id });

    expect(res.status).toBe(200);
    expect((await alice.get('/api/job-preferences')).body).toMatchObject({
      data: { preferences: { roles: ['Backend developer'] } },
    });
    expect((await bob.get('/api/job-preferences')).body).toMatchObject({
      data: { preferences: { roles: ['Designer'] } },
    });
    const saved = await JobPreferences.findOne({ roles: 'Designer' }).lean();
    expect(saved?.userId.toString()).toBe(bobUser.id);
  });
});

describe('deleting preferences', () => {
  it('deletes the record, and succeeds when there is none', async () => {
    await alice.post('/api/job-preferences').send(fullPreferences);

    for (let i = 0; i < 2; i += 1) {
      const res = await alice.delete('/api/job-preferences');
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ success: true, data: { deleted: true } });
    }
    expect(await JobPreferences.countDocuments()).toBe(0);
    expect((await alice.get('/api/job-preferences')).body).toEqual({
      success: true,
      data: { preferences: null },
    });
  });

  it('works when nothing was ever saved', async () => {
    const res = await bob.delete('/api/job-preferences');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: { deleted: true } });
  });
});
