import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { loginAgent, registerFakeGoogleStrategy } from '../../test/auth.js';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from '../../test/database.js';
import { User } from '../auth/user.model.js';
import { CommunityMembership } from './community-membership.model.js';
import { Community } from './community.model.js';
import { CommunityPicture } from './community-picture.model.js';

type Agent = ReturnType<typeof request.agent>;

interface CommunityBody {
  id: string;
  name: string;
  pictureVersion: string | null;
  jobsSeenAt: string;
}
interface ErrorBody {
  error: { code: string };
}

const MAX_PICTURE_BYTES = 200 * 1024;
// The server detects the picture type from the first bytes; the rest is not decoded.
const PNG_HEADER = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG_HEADER = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);
const WEBP_HEADER = Buffer.concat([
  Buffer.from('RIFF'),
  Buffer.from([0x24, 0x00, 0x00, 0x00]),
  Buffer.from('WEBP'),
]);
const PNG = Buffer.concat([PNG_HEADER, Buffer.from('png body one')]);
const PNG_TWO = Buffer.concat([PNG_HEADER, Buffer.from('png body two')]);
const JPEG = Buffer.concat([JPEG_HEADER, Buffer.from('jpeg body')]);
const WEBP = Buffer.concat([WEBP_HEADER, Buffer.from('webp body')]);
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>');

let app: ReturnType<typeof createApp>;
let admin: Agent;
let mod: Agent;
let member: Agent;
let outsider: Agent;
let pending: Agent;
let communityId: string;
let base: string;

function login(name: string): Promise<Agent> {
  return loginAgent(app, {
    sub: `google-${name}`,
    email: `${name}@example.com`,
    email_verified: true,
    name,
  });
}
function dataOf<T>(res: request.Response): T {
  return (res.body as { data: T }).data;
}
function errorCode(res: request.Response): string {
  return (res.body as ErrorBody).error.code;
}
async function userIdOf(name: string): Promise<string> {
  return (await User.findOne({ email: `${name}@example.com` }).orFail())._id.toString();
}
async function addMember(
  name: string,
  options: { role?: 'MODERATOR'; status?: 'ACTIVE' | 'PENDING' } = {},
): Promise<void> {
  const status = options.status ?? 'ACTIVE';
  await CommunityMembership.create({
    communityId,
    userId: await userIdOf(name),
    status,
    ...(options.role !== undefined && { role: options.role }),
    ...(status === 'ACTIVE' && { joinedAt: new Date() }),
  });
}
function upload(agent: Agent, data: Buffer, contentType = 'image/png'): request.Test {
  return agent.post(`${base}/picture`).set('Content-Type', contentType).send(data);
}
function getPicture(agent: Agent, query: object = {}): request.Test {
  return agent.get(`${base}/picture`).query(query);
}
function deletePicture(agent: Agent): request.Test {
  return agent.delete(`${base}/picture`);
}
async function readCommunity(agent: Agent): Promise<CommunityBody> {
  const res = await agent.get(base);
  expect(res.status).toBe(200);
  return dataOf<{ community: CommunityBody }>(res).community;
}

beforeAll(async () => {
  await startTestDatabase();
  await Promise.all([
    User.init(),
    Community.init(),
    CommunityMembership.init(),
    CommunityPicture.init(),
  ]);
  app = createApp();
  registerFakeGoogleStrategy();
});
afterAll(stopTestDatabase);

beforeEach(async () => {
  await clearTestDatabase();
  admin = await login('admin');
  mod = await login('mod');
  member = await login('member');
  outsider = await login('outsider');
  pending = await login('pending');

  const res = await admin.post('/api/communities').send({ name: 'Batch' });
  expect(res.status).toBe(201);
  communityId = dataOf<{ community: CommunityBody }>(res).community.id;
  base = `/api/communities/${communityId}`;
  await addMember('mod', { role: 'MODERATOR' });
  await addMember('member');
  await addMember('pending', { status: 'PENDING' });
});

describe('authentication', () => {
  it('requires a session for the picture routes', async () => {
    const routes = [
      ['get', `${base}/picture`],
      ['post', `${base}/picture`],
      ['delete', `${base}/picture`],
    ] as const;

    for (const [method, path] of routes) {
      const req = request(app)[method](path);
      if (method === 'post') {
        req.set('Content-Type', 'image/png').send(PNG);
      }
      const res = await req;
      expect(res.status).toBe(401);
      expect(errorCode(res)).toBe('UNAUTHORIZED');
    }
  });
});

describe('pictures', () => {
  it('lets the admin upload JPEG, PNG and WebP, replaces the old picture and serves the latest', async () => {
    const initial = await readCommunity(member);
    expect(initial.pictureVersion).toBeNull();
    expect((await getPicture(member)).status).toBe(404);

    const first = await upload(admin, PNG, 'image/png');
    expect(first.status).toBe(200);
    const firstCommunity = dataOf<{ community: CommunityBody }>(first).community;
    expect(firstCommunity).toMatchObject({
      id: communityId,
      name: 'Batch',
      pictureVersion: expect.any(String) as string,
      jobsSeenAt: expect.any(String) as string,
    });
    const firstVersion = firstCommunity.pictureVersion ?? '';
    expect(firstVersion).not.toBe('');

    const firstDoc = await CommunityPicture.findOne({ communityId });
    expect(firstDoc?.contentType).toBe('image/png');
    expect(firstDoc?.data.equals(PNG)).toBe(true);
    expect((await Community.findById(communityId).orFail()).pictureId?.toString()).toBe(
      firstVersion,
    );

    const served = await getPicture(member, { v: firstVersion, ignored: 'yes' });
    expect(served.status).toBe(200);
    expect(served.headers['content-type']).toBe('image/png');
    expect(served.headers['cache-control']).toBe('private, max-age=86400');
    expect(served.headers['cross-origin-resource-policy']).toBe('same-site');
    expect(served.headers['content-disposition']).toBe('inline');
    expect(Buffer.isBuffer(served.body)).toBe(true);
    expect((served.body as Buffer).equals(PNG)).toBe(true);

    const second = await upload(admin, JPEG, 'image/jpeg');
    expect(second.status).toBe(200);
    const secondVersion = dataOf<{ community: CommunityBody }>(second).community.pictureVersion;
    expect(secondVersion).not.toBe(firstVersion);
    expect(await CommunityPicture.countDocuments({ communityId })).toBe(1);
    expect(await CommunityPicture.findById(firstDoc?._id)).toBeNull();
    const servedJpeg = await getPicture(mod);
    expect(servedJpeg.status).toBe(200);
    expect(servedJpeg.headers['content-type']).toBe('image/jpeg');
    expect((servedJpeg.body as Buffer).equals(JPEG)).toBe(true);

    const third = await upload(admin, WEBP, 'image/webp');
    expect(third.status).toBe(200);
    const thirdVersion = dataOf<{ community: CommunityBody }>(third).community.pictureVersion;
    expect(thirdVersion).not.toBe(secondVersion);
    expect(await CommunityPicture.countDocuments({ communityId })).toBe(1);
    const servedWebp = await getPicture(member);
    expect(servedWebp.status).toBe(200);
    expect(servedWebp.headers['content-type']).toBe('image/webp');
    expect((servedWebp.body as Buffer).equals(WEBP)).toBe(true);
  });

  it('answers 404 when there is no picture, and deletes a picture when there is none', async () => {
    expect((await getPicture(member)).status).toBe(404);

    const res = await deletePicture(admin);
    expect(res.status).toBe(200);
    expect(dataOf<{ community: CommunityBody }>(res).community.pictureVersion).toBeNull();
    expect(await CommunityPicture.countDocuments({ communityId })).toBe(0);
    expect((await getPicture(member)).status).toBe(404);
  });

  it('deletes the stored picture and clears pictureVersion', async () => {
    const uploaded = await upload(admin, PNG);
    const version = dataOf<{ community: CommunityBody }>(uploaded).community.pictureVersion ?? '';
    expect(await CommunityPicture.countDocuments({ communityId })).toBe(1);

    const res = await deletePicture(admin);
    expect(res.status).toBe(200);
    expect(dataOf<{ community: CommunityBody }>(res).community).toMatchObject({
      id: communityId,
      pictureVersion: null,
    });
    expect(await CommunityPicture.countDocuments({ communityId })).toBe(0);
    expect((await getPicture(member)).status).toBe(404);
    expect((await getPicture(member, { v: version })).status).toBe(404);
  });

  it('lets only members read a picture, and answers 403 or 404 to the rest', async () => {
    await upload(admin, PNG);

    expect((await getPicture(mod)).status).toBe(200);
    expect((await getPicture(member)).status).toBe(200);

    for (const agent of [outsider, pending]) {
      expect((await getPicture(agent)).status).toBe(404);
      const up = await upload(agent, PNG);
      expect(up.status).toBe(404);
      expect(errorCode(up)).toBe('NOT_FOUND');
      const del = await deletePicture(agent);
      expect(del.status).toBe(404);
      expect(errorCode(del)).toBe('NOT_FOUND');
    }

    for (const agent of [mod, member]) {
      const up = await upload(agent, PNG_TWO);
      expect(up.status).toBe(403);
      expect(errorCode(up)).toBe('FORBIDDEN');
      const del = await deletePicture(agent);
      expect(del.status).toBe(403);
      expect(errorCode(del)).toBe('FORBIDDEN');
    }

    const stillThere = await getPicture(member);
    expect(stillThere.status).toBe(200);
    expect((stillThere.body as Buffer).equals(PNG)).toBe(true);
  });

  it.each([
    ['an SVG declared as image/svg+xml', SVG, 'image/svg+xml'],
    ['a GIF declared as image/gif', Buffer.from('GIF89a'), 'image/gif'],
    ['plain text declared as text/plain', Buffer.from('hello'), 'text/plain'],
    ['SVG bytes declared as PNG', SVG, 'image/png'],
  ])('rejects %s with 415 PICTURE_TYPE_NOT_SUPPORTED', async (_label, body, contentType) => {
    const res = await upload(admin, body, contentType);

    expect(res.status).toBe(415);
    expect(errorCode(res)).toBe('PICTURE_TYPE_NOT_SUPPORTED');
    expect(await CommunityPicture.countDocuments()).toBe(0);
    expect((await readCommunity(admin)).pictureVersion).toBeNull();
  });

  it.each([
    ['PNG declared as JPEG', PNG, 'image/jpeg'],
    ['JPEG declared as PNG', JPEG, 'image/png'],
    ['PNG declared as WebP', PNG, 'image/webp'],
    ['random bytes declared as PNG', Buffer.from('not an image'), 'image/png'],
    ['WebP header without WEBP', Buffer.from('RIFF0000XXXX'), 'image/webp'],
    ['a cut-off PNG header', Buffer.from([0x89, 0x50]), 'image/png'],
  ])('rejects mismatched bytes (%s) with 415 PICTURE_TYPE_NOT_SUPPORTED', async (_label, body, contentType) => {
    const res = await upload(admin, body, contentType);

    expect(res.status).toBe(415);
    expect(errorCode(res)).toBe('PICTURE_TYPE_NOT_SUPPORTED');
    expect(await CommunityPicture.countDocuments()).toBe(0);
  });

  it('accepts a picture of exactly 200 KB and refuses one byte more', async () => {
    const atLimit = Buffer.concat([
      PNG_HEADER,
      Buffer.alloc(MAX_PICTURE_BYTES - PNG_HEADER.length),
    ]);
    expect(atLimit.length).toBe(MAX_PICTURE_BYTES);

    const ok = await upload(admin, atLimit);
    expect(ok.status).toBe(200);
    const served = await getPicture(member);
    expect(Buffer.isBuffer(served.body)).toBe(true);
    expect((served.body as Buffer).length).toBe(MAX_PICTURE_BYTES);

    const tooLarge = Buffer.concat([
      PNG_HEADER,
      Buffer.alloc(MAX_PICTURE_BYTES - PNG_HEADER.length + 1),
    ]);
    const refused = await upload(admin, tooLarge);
    expect(refused.status).toBe(413);
    expect(errorCode(refused)).toBe('PICTURE_TOO_LARGE');
    expect(await CommunityPicture.countDocuments({ communityId })).toBe(1);
    expect((await getPicture(member)).status).toBe(200);
  });

  it('rejects an empty body with 400 VALIDATION_ERROR', async () => {
    const res = await upload(admin, Buffer.alloc(0), 'image/png');

    expect(res.status).toBe(400);
    expect(errorCode(res)).toBe('VALIDATION_ERROR');
    expect(await CommunityPicture.countDocuments()).toBe(0);
  });

  it('deletes its pictures when a community is deleted, and no other community’s', async () => {
    await upload(admin, PNG);
    const otherRes = await admin.post('/api/communities').send({ name: 'Other' });
    expect(otherRes.status).toBe(201);
    const otherId = dataOf<{ community: CommunityBody }>(otherRes).community.id;
    const otherUpload = await admin
      .post(`/api/communities/${otherId}/picture`)
      .set('Content-Type', 'image/png')
      .send(PNG_TWO);
    expect(otherUpload.status).toBe(200);
    expect(await CommunityPicture.countDocuments()).toBe(2);

    expect((await admin.delete(base)).status).toBe(200);
    expect(await CommunityPicture.countDocuments({ communityId })).toBe(0);
    expect(await CommunityPicture.countDocuments({ communityId: otherId })).toBe(1);
  });
});
