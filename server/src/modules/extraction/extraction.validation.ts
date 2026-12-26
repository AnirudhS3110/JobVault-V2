import { z } from 'zod';
import { JOB_VISIBILITIES } from '../jobs/job.model.js';
import { JOB_SITES } from '../jobs/job-sites.js';
import { checkCommunities, createJobBaseSchema, listParam } from '../jobs/jobs.validation.js';
import { CAPTURED_POST_KINDS, EXTRACTION_AUDIENCES } from './extraction.model.js';

const MAX_URL_LENGTH = 2048;
const MAX_BATCH_POSTS = 10;
const MAX_CAPTURED_TEXT_LENGTH = 20_000;
const MAX_CAPTURED_FIELD_LENGTH = 200;
const MAX_PAGE_SIZE = 50;
const DEFAULT_PAGE_SIZE = 20;

export const submitExtractionSchema = z.strictObject({
  url: z.string().trim().min(1).max(MAX_URL_LENGTH),
});

export const extractionIdParamsSchema = z.object({
  id: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid extraction id'),
});

const capturedText = z
  .string()
  .trim()
  .max(MAX_CAPTURED_FIELD_LENGTH)
  .nullable()
  .transform((value) => (value === '' ? null : value));

const batchPostSchema = z
  .strictObject({
    clientId: z.string().min(1).max(200),
    kind: z.enum(CAPTURED_POST_KINDS),
    sourceUrl: z.string().trim().min(1).max(MAX_URL_LENGTH).nullable(),
    text: z.string().max(MAX_CAPTURED_TEXT_LENGTH),
    cutOff: z.boolean(),
    author: capturedText,
    title: capturedText,
    company: capturedText,
    location: capturedText,
    audience: z.enum(EXTRACTION_AUDIENCES),
  })
  .superRefine((post, ctx) => {
    if (post.kind === 'POST' && post.text.trim() === '') {
      ctx.addIssue({ code: 'custom', path: ['text'], message: 'Text is required for a post' });
    }
    if (post.kind !== 'POST' && post.sourceUrl === null) {
      ctx.addIssue({ code: 'custom', path: ['sourceUrl'], message: 'A link is required for this kind' });
    }
  });

export const submitBatchSchema = z
  .strictObject({
    posts: z.array(batchPostSchema).min(1).max(MAX_BATCH_POSTS),
  })
  .superRefine((input, ctx) => {
    const seen = new Set<string>();
    input.posts.forEach((post, index) => {
      if (seen.has(post.clientId)) {
        ctx.addIssue({
          code: 'custom',
          path: ['posts', index, 'clientId'],
          message: 'clientId must be unique in the request',
        });
      }
      seen.add(post.clientId);
    });
  });

export type BatchPostInput = z.infer<typeof batchPostSchema>;
export type SubmitBatchInput = z.infer<typeof submitBatchSchema>;

export const pendingQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
  site: listParam(z.enum(JOB_SITES)),
});

export type PendingQuery = z.infer<typeof pendingQuerySchema>;

/**
 * The reviewed draft. Same rules as creating a Job, with `sourceUrl` optional until the service
 * checks it against the task (needed only when the post had no link), and `visibility` with no
 * default, so nothing is published or kept private by accident (docs/DECISIONS.md H12).
 */
export const confirmExtractionSchema = createJobBaseSchema
  .omit({ visibility: true })
  .extend({
    sourceUrl: createJobBaseSchema.shape.sourceUrl.optional(),
    visibility: z.enum(JOB_VISIBILITIES),
  })
  .superRefine(checkCommunities);

export type ConfirmExtractionInput = z.infer<typeof confirmExtractionSchema>;
