import { z } from 'zod';
import { JOB_VISIBILITIES } from '../jobs/job.model.js';
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from '../jobs/jobs.validation.js';

const searchTerm = z
  .string()
  .trim()
  .max(100)
  .optional()
  .transform((value) => (value ? value : undefined));

export const contactsQuerySchema = z.object({
  q: searchTerm,
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
});

const jobCommunitySchema = z.object({
  id: z.string(),
  name: z.string(),
});

const contactJobSchema = z.object({
  id: z.string(),
  title: z.string(),
  visibility: z.enum(JOB_VISIBILITIES),
  communities: z.array(jobCommunitySchema),
});

const companySchema = z.object({
  company: z.string(),
  emails: z.array(z.string()),
  phones: z.array(z.string()),
  jobs: z.array(contactJobSchema),
  jobCount: z.number().int(),
});

export const contactsResponseSchema = z.object({
  companies: z.array(companySchema),
  pagination: z.object({
    page: z.number().int(),
    limit: z.number().int(),
    total: z.number().int(),
    totalPages: z.number().int(),
  }),
});

export type ContactsQuery = z.infer<typeof contactsQuerySchema>;
export type ContactsResponse = z.infer<typeof contactsResponseSchema>;
