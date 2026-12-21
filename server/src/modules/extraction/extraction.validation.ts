import { z } from 'zod';
import { JOB_VISIBILITIES } from '../jobs/job.model.js';
import { checkCommunities, createJobBaseSchema } from '../jobs/jobs.validation.js';

const MAX_URL_LENGTH = 2048;

export const submitExtractionSchema = z.strictObject({
  url: z.string().trim().min(1).max(MAX_URL_LENGTH),
});

export const extractionIdParamsSchema = z.object({
  id: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid extraction id'),
});

/**
 * The reviewed draft. Same rules as creating a Job, with two differences: `sourceUrl` comes from
 * the task (a client cannot change what was extracted), and `visibility` has no default, so
 * nothing is published or kept private by accident (docs/DECISIONS.md H12).
 */
export const confirmExtractionSchema = createJobBaseSchema
  .omit({ sourceUrl: true, visibility: true })
  .extend({ visibility: z.enum(JOB_VISIBILITIES) })
  .superRefine(checkCommunities);

export type ConfirmExtractionInput = z.infer<typeof confirmExtractionSchema>;
