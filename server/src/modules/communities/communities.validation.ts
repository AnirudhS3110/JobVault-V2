import { z } from 'zod';
import { PICTURE_CONTENT_TYPES } from './community-picture.js';
import { MEMBERSHIP_ROLES } from './community-membership.model.js';
import { SHARING_POLICIES } from './community.model.js';

const MAX_COMMUNITY_NAME = 80;
const MAX_COMMUNITY_DESCRIPTION = 500;
const MAX_PAGE_SIZE = 100;
const DEFAULT_PAGE_SIZE = 50;

const objectId = z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid id');

const name = z.string().trim().min(1).max(MAX_COMMUNITY_NAME);
const description = z
  .string()
  .trim()
  .max(MAX_COMMUNITY_DESCRIPTION)
  .nullable()
  .transform((value) => (value === '' ? null : value));

/** `adminId`, `inviteCode` and timestamps are never accepted from a client. */
export const createCommunitySchema = z.strictObject({
  name,
  description: description.default(null),
});

export const updateCommunitySchema = z
  .strictObject({
    name: name.optional(),
    description: description.optional(),
    sharingPolicy: z.enum(SHARING_POLICIES).optional(),
  })
  .refine((input) => Object.keys(input).length > 0, 'At least one field is required');

export const communityParamsSchema = z.object({ id: objectId });
export const membershipParamsSchema = z.object({ id: objectId, membershipId: objectId });
export const communityJobParamsSchema = z.object({ id: objectId, jobId: objectId });

/** 16 random bytes in base64url. */
export const inviteParamsSchema = z.object({
  code: z.string().regex(/^[A-Za-z0-9_-]{22}$/, 'Invalid invite code'),
});

export const updateMemberSchema = z.strictObject({ role: z.enum(MEMBERSHIP_ROLES) });
export const transferAdminSchema = z.strictObject({ membershipId: objectId });

export const memberListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
});

/** The newest share time shown on screen, as an ISO datetime. */
export const markJobsSeenSchema = z.strictObject({
  upTo: z.iso.datetime({ offset: true }).transform((value) => new Date(value)),
});

export const pictureContentTypeSchema = z.enum(PICTURE_CONTENT_TYPES);
export const pictureBodySchema = z
  .instanceof(Buffer)
  .refine((value) => value.length > 0, 'Picture is empty');

export type CreateCommunityInput = z.infer<typeof createCommunitySchema>;
export type UpdateCommunityInput = z.infer<typeof updateCommunitySchema>;
export type MemberListQuery = z.infer<typeof memberListQuerySchema>;
