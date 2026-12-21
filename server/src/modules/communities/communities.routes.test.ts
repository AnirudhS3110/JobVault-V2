import type request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { loginAgent, registerFakeGoogleStrategy } from '../../test/auth.js';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from '../../test/database.js';
import { User } from '../auth/user.model.js';
import { MAX_COMMUNITIES_PER_ADMIN } from './communities.service.js';
import { CommunityMembership } from './community-membership.model.js';
import { Community } from './community.model.js';

type Agent = ReturnType<typeof request.agent>;

interface CommunityBody {
  id: string;
  name: string;
  role: string;
  canShare: boolean;
  inviteCode?: string;
}
interface MemberBody {
  id: string;
  user: { name: string } | null;
  role: string;
  isMe: boolean;
}

let app: ReturnType<typeof createApp>;
let admin: Agent;
let mod: Agent;
let member: Agent;
let outsider: Agent;
let base: string;
let communityId: string;
let code: string;

function login(name: string): Promise<Agent> {
  return loginAgent(app, {
    sub: `google-${name}`,
    email: `${name.toLowerCase()}@example.com`,
    email_verified: true,
    name,
  });
}
function dataOf<T>(res: request.Response): T {
  return (res.body as { data: T }).data;
}
function errorCode(res: request.Response): string {
  return (res.body as { error: { code: string } }).error.code;
}
async function create(agent: Agent, name: string): Promise<CommunityBody> {
  const res = await agent.post('/api/communities').send({ name });
  expect(res.status).toBe(201);
  return dataOf<{ community: CommunityBody }>(res).community;
}
async function read(agent: Agent): Promise<CommunityBody> {
  const res = await agent.get(base);
  expect(res.status).toBe(200);
  return dataOf<{ community: CommunityBody }>(res).community;
}
function ask(agent: Agent, invite = code) {
  return agent.post(`/api/communities/invites/${invite}/requests`);
}
async function requestIds(): Promise<string[]> {
  const res = await admin.get(`${base}/requests`);
  return dataOf<{ requests: { id: string }[] }>(res).requests.map((r) => r.id);
}
async function join(agent: Agent): Promise<void> {
  expect((await ask(agent)).status).toBe(200);
  const [id] = await requestIds();
  expect((await admin.post(`${base}/requests/${id}/approve`)).status).toBe(200);
}
async function memberId(name: string): Promise<string> {
  const res = await admin.get(`${base}/members`);
  const found = dataOf<{ members: MemberBody[] }>(res).members.find((m) => m.user?.name === name);
  if (!found) {
    throw new Error(`${name} is not a member`);
  }
  return found.id;
}
async function userIdOf(name: string) {
  return (await User.findOne({ email: `${name}@example.com` }).orFail())._id;
}

beforeAll(async () => {
  await startTestDatabase();
  await Promise.all([User.init(), Community.init(), CommunityMembership.init()]);
  app = createApp();
  registerFakeGoogleStrategy();
});
afterAll(stopTestDatabase);

/** One community with an admin, a moderator and a member; the outsider does not belong to it. */
beforeEach(async () => {
  await clearTestDatabase();
  admin = await login('Admin');
  mod = await login('Mod');
  member = await login('Member');
  outsider = await login('Outsider');
  const community = await create(admin, 'Batch 2027');
  communityId = community.id;
  base = `/api/communities/${communityId}`;
  code = community.inviteCode ?? '';
  await join(mod);
  await join(member);
  const res = await admin
    .patch(`${base}/members/${await memberId('Mod')}`)
    .send({ role: 'MODERATOR' });
  expect(res.status).toBe(200);
});

describe('creating and listing', () => {
  it('makes the creator the admin, with everyone allowed to share', async () => {
    expect(await read(admin)).toMatchObject({
      name: 'Batch 2027',
      description: null,
      sharingPolicy: 'EVERYONE',
      role: 'ADMIN',
      canShare: true,
      memberCount: 3,
      pendingCount: 0,
    });
    expect(code).toMatch(/^[A-Za-z0-9_-]{22}$/);
  });

  it.each([
    ['no name', {}],
    ['a blank name', { name: '  ' }],
    ['a long name', { name: 'x'.repeat(81) }],
    ['an admin id', { name: 'A', adminId: '665f1c2e9b1e8a0012345678' }],
    ['an invite code', { name: 'A', inviteCode: 'x'.repeat(22) }],
  ])('rejects %s', async (_label, body) => {
    expect((await admin.post('/api/communities').send(body)).status).toBe(400);
  });

  it('lists my communities by name, and separately the requests I am waiting on', async () => {
    await create(member, 'Alpha');
    const mine = dataOf<{ communities: CommunityBody[] }>(await member.get('/api/communities'));
    expect(mine.communities.map((c) => [c.name, c.role])).toEqual([
      ['Alpha', 'ADMIN'],
      ['Batch 2027', 'MEMBER'],
    ]);

    await ask(outsider);
    const theirs = dataOf<Record<string, unknown>>(await outsider.get('/api/communities'));
    expect(theirs).toMatchObject({
      communities: [],
      pendingRequests: [{ community: { id: communityId, name: 'Batch 2027' } }],
    });
  });

  it('limits how many communities one person runs', async () => {
    const adminId = await userIdOf('outsider');
    await Community.insertMany(
      Array.from({ length: MAX_COMMUNITIES_PER_ADMIN }, (_, i) => ({
        name: `C${i}`,
        adminId,
        inviteCode: `code-${i}`,
      })),
    );
    const res = await outsider.post('/api/communities').send({ name: 'One more' });
    expect(res.status).toBe(409);
    expect(errorCode(res)).toBe('COMMUNITY_LIMIT_REACHED');
  });
});

describe('joining', () => {
  it('shows a link holder the name and size only, and gives no access until approved', async () => {
    expect(dataOf(await outsider.get(`/api/communities/invites/${code}`))).toEqual({
      community: { name: 'Batch 2027', description: null, memberCount: 3 },
      status: 'NONE',
      communityId: null,
    });

    expect(dataOf(await ask(outsider))).toMatchObject({ status: 'PENDING', communityId: null });
    expect((await outsider.get(base)).status).toBe(404);
    expect((await outsider.get(`${base}/members`)).status).toBe(404);

    const [id] = await requestIds();
    expect((await mod.post(`${base}/requests/${id}/approve`)).status).toBe(200);
    expect(await read(outsider)).toMatchObject({ role: 'MEMBER', memberCount: 4 });
    expect(dataOf(await outsider.get(`/api/communities/invites/${code}`))).toMatchObject({
      status: 'ACTIVE',
      communityId,
    });
  });

  it('keeps one request however often it is sent, also at the same time', async () => {
    const all = await Promise.all([ask(outsider), ask(outsider), ask(outsider), ask(outsider)]);
    expect(all.map((res) => res.status)).toEqual([200, 200, 200, 200]);
    expect(await requestIds()).toHaveLength(1);
  });

  it('does not demote a moderator who opens the link and asks again', async () => {
    await ask(mod);
    expect(await read(mod)).toMatchObject({ role: 'MODERATOR' });
    expect(await requestIds()).toHaveLength(0);
  });

  it('lets a moderator decline; the person can ask again', async () => {
    await ask(outsider);
    const [id] = await requestIds();
    expect((await mod.delete(`${base}/requests/${id}`)).status).toBe(200);
    expect((await mod.post(`${base}/requests/${id}/approve`)).status).toBe(404);
    expect((await ask(outsider)).status).toBe(200);
    expect(await requestIds()).toHaveLength(1);
  });

  it('lets a person withdraw their request', async () => {
    await ask(outsider);
    expect((await outsider.delete(`${base}/members/me`)).status).toBe(200);
    expect(await requestIds()).toHaveLength(0);
  });

  it('stops the old link after a reset', async () => {
    const { inviteCode } = dataOf<{ inviteCode: string }>(await mod.post(`${base}/invite-code`));
    expect(inviteCode).not.toBe(code);
    expect((await ask(outsider)).status).toBe(404);
    expect((await ask(outsider, inviteCode)).status).toBe(200);
  });

  it('does not decline an existing member, or approve a request of another community', async () => {
    const id = await memberId('Member');
    expect((await mod.delete(`${base}/requests/${id}`)).status).toBe(404);

    await ask(outsider);
    const [pending] = await requestIds();
    const other = await create(member, 'Other');
    const res = await member.post(`/api/communities/${other.id}/requests/${pending}/approve`);
    expect(res.status).toBe(404);
    expect(await requestIds()).toEqual([pending]);
  });
});

describe('roles', () => {
  it('answers 403 to a member for everything above their role', async () => {
    const id = await memberId('Member');
    const calls = [
      () => member.patch(base).send({ name: 'Mine' }),
      () => member.delete(base),
      () => member.post(`${base}/invite-code`),
      () => member.get(`${base}/requests`),
      () => member.post(`${base}/requests/${id}/approve`),
      () => member.delete(`${base}/requests/${id}`),
      () => member.patch(`${base}/members/${id}`).send({ role: 'MODERATOR' }),
      () => member.delete(`${base}/members/${id}`),
      () => member.post(`${base}/admin`).send({ membershipId: id }),
    ];
    for (const call of calls) {
      expect((await call()).status).toBe(403);
    }
    expect(await read(admin)).toMatchObject({ name: 'Batch 2027', role: 'ADMIN', inviteCode: code });
  });

  it('answers 404 to an outsider for everything', async () => {
    const id = await memberId('Member');
    const calls = [
      () => outsider.get(base),
      () => outsider.get(`${base}/members`),
      () => outsider.patch(base).send({ name: 'Mine' }),
      () => outsider.delete(base),
      () => outsider.post(`${base}/invite-code`),
      () => outsider.get(`${base}/requests`),
      () => outsider.delete(`${base}/members/${id}`),
      () => outsider.delete(`${base}/members/me`),
      () => outsider.post(`${base}/admin`).send({ membershipId: id }),
    ];
    for (const call of calls) {
      expect((await call()).status).toBe(404);
    }
  });

  it('keeps settings, roles, handover and deletion for the admin, not moderators', async () => {
    const id = await memberId('Member');
    expect((await mod.patch(base).send({ sharingPolicy: 'MODERATORS' })).status).toBe(403);
    expect((await mod.delete(base)).status).toBe(403);
    expect((await mod.patch(`${base}/members/${id}`).send({ role: 'MODERATOR' })).status).toBe(403);
    expect((await mod.post(`${base}/admin`).send({ membershipId: id })).status).toBe(403);
  });

  it('shows the invite code and waiting requests only to the admin and moderators', async () => {
    await ask(outsider);
    expect(await read(mod)).toMatchObject({ inviteCode: code, pendingCount: 1 });
    const seen = await read(member);
    expect(seen).not.toHaveProperty('inviteCode');
    expect(seen).not.toHaveProperty('pendingCount');
  });

  it('applies the sharing policy to members but not to moderators or the admin', async () => {
    expect((await read(member)).canShare).toBe(true);
    expect((await admin.patch(base).send({ sharingPolicy: 'MODERATORS' })).status).toBe(200);
    expect((await read(member)).canShare).toBe(false);
    expect((await read(mod)).canShare).toBe(true);
    expect((await read(admin)).canShare).toBe(true);
  });

  it('lists members with their roles, without user ids or email addresses', async () => {
    const res = await member.get(`${base}/members`);
    const { members } = dataOf<{ members: MemberBody[] }>(res);
    expect(members.map((m) => [m.user?.name, m.role, m.isMe])).toEqual([
      ['Admin', 'ADMIN', false],
      ['Mod', 'MODERATOR', false],
      ['Member', 'MEMBER', true],
    ]);
    expect(res.text).not.toContain('@example.com');
    for (const user of await User.find()) {
      expect(res.text).not.toContain(user._id.toString());
    }
  });
});

describe('leaving, removing and handing over', () => {
  it('takes access away from someone who leaves or is removed', async () => {
    expect((await member.delete(`${base}/members/me`)).status).toBe(200);
    expect((await member.get(base)).status).toBe(404);

    await join(outsider);
    expect((await mod.delete(`${base}/members/${await memberId('Outsider')}`)).status).toBe(200);
    expect((await outsider.get(base)).status).toBe(404);
  });

  it('lets only the admin remove a moderator, and a moderator never remove the admin', async () => {
    await join(outsider);
    const target = `${base}/members/${await memberId('Outsider')}`;
    await admin.patch(target).send({ role: 'MODERATOR' });

    expect((await mod.delete(target)).status).toBe(403);
    expect((await mod.delete(`${base}/members/${await memberId('Admin')}`)).status).toBe(403);
    expect((await admin.delete(target)).status).toBe(200);
  });

  it('does not let the admin leave, be removed or be demoted before handing over', async () => {
    const self = `${base}/members/${await memberId('Admin')}`;
    const attempts = [
      await admin.delete(`${base}/members/me`),
      await admin.delete(self),
      await admin.patch(self).send({ role: 'MEMBER' }),
    ];
    for (const res of attempts) {
      expect(res.status).toBe(409);
      expect(errorCode(res)).toBe('ADMIN_CANNOT_LEAVE');
    }
  });

  it('hands over: the old admin becomes a moderator and can then leave', async () => {
    const membershipId = await memberId('Member');
    expect((await admin.post(`${base}/admin`).send({ membershipId })).status).toBe(200);
    expect(await read(admin)).toMatchObject({ role: 'MODERATOR' });
    expect(await read(member)).toMatchObject({ role: 'ADMIN' });

    // Handing it back: the member was never a moderator, but a former admin always is.
    const back = { membershipId: await memberId('Admin') };
    expect((await member.post(`${base}/admin`).send(back)).status).toBe(200);
    expect(await read(member)).toMatchObject({ role: 'MODERATOR' });
    expect((await member.delete(`${base}/members/me`)).status).toBe(200);
  });

  it('does not hand over to someone whose request is still pending', async () => {
    await ask(outsider);
    const [membershipId] = await requestIds();
    expect((await admin.post(`${base}/admin`).send({ membershipId })).status).toBe(404);
    expect(await read(admin)).toMatchObject({ role: 'ADMIN' });
  });

  it('always keeps an admin who is a member when the new admin leaves during the handover', async () => {
    const adminId = await userIdOf('admin');
    const outsiderId = await userIdOf('outsider');
    for (let round = 0; round < 10; round += 1) {
      await join(outsider);
      const membershipId = await memberId('Outsider');
      await Promise.all([
        admin.post(`${base}/admin`).send({ membershipId }),
        outsider.delete(`${base}/members/me`),
      ]);
      const community = await Community.findById(communityId).orFail();
      expect(
        await CommunityMembership.countDocuments({
          communityId,
          userId: community.adminId,
          status: 'ACTIVE',
        }),
      ).toBe(1);

      // Back to the start for the next round.
      await Community.updateOne({ _id: communityId }, { adminId });
      await CommunityMembership.deleteOne({ communityId, userId: outsiderId });
    }
  });

  it('deletes a community with its memberships, and no other', async () => {
    const other = await create(admin, 'Other');
    expect((await admin.delete(base)).status).toBe(200);
    expect((await admin.get(base)).status).toBe(404);
    expect((await member.get(base)).status).toBe(404);
    expect((await ask(outsider)).status).toBe(404);
    expect(await CommunityMembership.countDocuments({ communityId })).toBe(0);
    expect((await admin.get(`/api/communities/${other.id}`)).status).toBe(200);
  });
});
