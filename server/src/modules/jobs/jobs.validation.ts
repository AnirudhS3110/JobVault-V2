import { z } from 'zod';
import { JOB_DELETION_REASONS, JOB_VISIBILITIES, type JobVisibility } from './job.model.js';
import { departmentFieldSchema, departmentSchema } from './job-departments.js';
import { JOB_TYPES, WORK_MODES } from './job-facets.js';
import { JOB_SITES } from './job-sites.js';
import { contactEmailsField, contactPhonesField } from './job-contacts.js';

export const MAX_PAGE_SIZE = 50;
export const DEFAULT_PAGE_SIZE = 20;

export const SALARY_BANDS = ['0-3', '3-6', '6-10', '10-15', '15-25', '25-50', '50+'] as const;
export type SalaryBand = (typeof SALARY_BANDS)[number];

export const STIPEND_BANDS = ['UNPAID', '0-10', '10-20', '20-30', '30+'] as const;
export type StipendBand = (typeof STIPEND_BANDS)[number];

export const DURATION_MONTHS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'] as const;
const MAX_FILTER_VALUES = 20;

const MAX_URL_LENGTH = 2048;
const MAX_SKILLS = 30;
const MAX_COMMUNITIES_PER_JOB = 10;

/** Syntactic check only: http(s), parseable, no embedded credentials. Nothing is fetched here. */
function isPlainHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      (url.protocol === 'http:' || url.protocol === 'https:') &&
      url.username === '' &&
      url.password === ''
    );
  } catch {
    return false;
  }
}

const httpUrl = z
  .string()
  .trim()
  .min(1)
  .max(MAX_URL_LENGTH)
  .refine(isPlainHttpUrl, 'Must be a valid http(s) URL without embedded credentials');

const emptyToNull = (value: string | null): string | null => (value === '' ? null : value);

/** Optional free-text field: trimmed, an empty string becomes null. */
const nullableText = (maxLength: number) =>
  z.string().trim().max(maxLength).nullable().transform(emptyToNull);

const nullableUrl = z
  .string()
  .trim()
  .nullable()
  .transform(emptyToNull)
  .pipe(z.union([z.null(), httpUrl]));

const skillsField = z
  .array(z.string().trim().min(1).max(50))
  .max(MAX_SKILLS)
  .transform((skills) => {
    const seen = new Set<string>();
    return skills.filter((skill) => {
      const key = skill.toLowerCase();
      if (seen.has(key)) {
        return false;
      }
      seen.add(key);
      return true;
    });
  });

/** `YYYY-MM-DD` or an ISO 8601 datetime with offset, parsed to a Date; `null` means none. */
export const nullableDateField = z
  .union([z.iso.date(), z.iso.datetime({ offset: true })])
  .transform((value) => new Date(value))
  .nullable();

const communityIdsField = z
  .array(z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid community id'))
  .max(MAX_COMMUNITIES_PER_JOB)
  .transform((ids) => [...new Set(ids.map((id) => id.toLowerCase()))]);

const requiredText = z.string().trim().min(1).max(200);

/** Fields a client may send. `createdBy`, `deletedAt` and timestamps are never accepted. */
const jobFields = {
  title: requiredText,
  company: requiredText,
  description: nullableText(20000),
  sourceUrl: httpUrl,
  applicationUrl: nullableUrl,
  location: nullableText(200),
  employmentType: nullableText(100),
  experience: nullableText(200),
  salary: nullableText(200),
  internshipDuration: nullableText(100),
  skills: skillsField,
  contactEmails: contactEmailsField,
  contactPhones: contactPhonesField,
  closingDate: nullableDateField,
  visibility: z.enum(JOB_VISIBILITIES),
  communityIds: communityIdsField,
  department: departmentFieldSchema,
};

/**
 * Communities go with the COMMUNITY visibility and with nothing else. On an update both are sent
 * together, so the stored pair always agrees.
 */
export function checkCommunities(
  input: { visibility?: JobVisibility; communityIds?: string[] },
  ctx: z.RefinementCtx,
): void {
  const chosen = input.communityIds?.length ?? 0;
  let message: string | undefined;
  if (input.communityIds !== undefined && input.visibility === undefined) {
    message = 'Send visibility together with communityIds';
  } else if (input.visibility === 'COMMUNITY' && chosen === 0) {
    message = 'Choose at least one community';
  } else if (input.visibility !== 'COMMUNITY' && chosen > 0) {
    message = 'Only a job with COMMUNITY visibility can have communities';
  }
  if (message) {
    ctx.addIssue({ code: 'custom', path: ['communityIds'], message });
  }
}

/** Without the community check, because a schema with a check cannot be narrowed with `omit`. */
export const createJobBaseSchema = z.strictObject({
  title: jobFields.title,
  company: jobFields.company,
  sourceUrl: jobFields.sourceUrl,
  description: jobFields.description.default(null),
  applicationUrl: jobFields.applicationUrl.default(null),
  location: jobFields.location.default(null),
  employmentType: jobFields.employmentType.default(null),
  experience: jobFields.experience.default(null),
  salary: jobFields.salary.default(null),
  internshipDuration: jobFields.internshipDuration.default(null),
  skills: jobFields.skills.default([]),
  contactEmails: jobFields.contactEmails.default([]),
  contactPhones: jobFields.contactPhones.default([]),
  closingDate: jobFields.closingDate.default(null),
  // Never publish by accident: omitting visibility keeps the job private.
  visibility: jobFields.visibility.default('PRIVATE'),
  communityIds: jobFields.communityIds.default([]),
  department: jobFields.department.default(null),
});

export const createJobSchema = createJobBaseSchema.superRefine(checkCommunities);

export const updateJobSchema = z
  .strictObject({
    title: jobFields.title.optional(),
    company: jobFields.company.optional(),
    sourceUrl: jobFields.sourceUrl.optional(),
    description: jobFields.description.optional(),
    applicationUrl: jobFields.applicationUrl.optional(),
    location: jobFields.location.optional(),
    employmentType: jobFields.employmentType.optional(),
    experience: jobFields.experience.optional(),
    salary: jobFields.salary.optional(),
    internshipDuration: jobFields.internshipDuration.optional(),
    skills: jobFields.skills.optional(),
    contactEmails: jobFields.contactEmails.optional(),
    contactPhones: jobFields.contactPhones.optional(),
    closingDate: jobFields.closingDate.optional(),
    visibility: jobFields.visibility.optional(),
    communityIds: jobFields.communityIds.optional(),
    department: jobFields.department.optional(),
  })
  .refine((input) => Object.keys(input).length > 0, 'At least one field is required')
  .superRefine(checkCommunities);

export const jobIdParamsSchema = z.object({
  id: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid job id'),
});

/** Optional on DELETE; omitting it records a plain removal by the creator. */
export const deleteJobQuerySchema = z.object({
  reason: z.enum(JOB_DELETION_REASONS).default('REMOVED_BY_CREATOR'),
});

const searchTerm = z
  .string()
  .trim()
  .max(100)
  .optional()
  .transform((value) => (value ? value : undefined));

const pagination = {
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
};

export const exploreQuerySchema = z.object({ q: searchTerm, ...pagination });

export function listParam<T extends z.ZodType>(
  item: T,
  dedupeKey: (value: z.output<T>) => string = (value) => String(value),
) {
  return z
    .preprocess(
      (value) => {
        if (typeof value === 'string') {
          return [value];
        }
        return value;
      },
      z
        .array(item)
        .min(1)
        .max(MAX_FILTER_VALUES)
        .transform((values) => {
          const seen = new Set<string>();
          return values.filter((value) => {
            const key = dedupeKey(value);
            if (seen.has(key)) {
              return false;
            }
            seen.add(key);
            return true;
          });
        }),
    )
    .optional();
}

const locationFilter = z.string().trim().min(1).max(80);
const skillFilter = z.string().trim().min(1).max(50);
const durationFilter = z.enum(DURATION_MONTHS).transform(Number);
const experienceFilter = z
  .string()
  .regex(/^\d{1,2}$/, 'Expected whole years')
  .transform(Number)
  .refine((value) => value >= 0 && value <= 50, 'Expected 0 to 50 years');
const postedWithinFilter = z.enum(['1', '7', '30']).transform((value) =>
  value === '1' ? 1 : value === '7' ? 7 : 30,
);
const openOnlyFilter = z
  .enum(['true', 'false'])
  .default('false')
  .transform((value) => value === 'true');
const sortFilter = z.enum(['newest', 'closing']).default('newest');

/** Explore's query: the old search and paging parameters plus the filter panel's parameters. */
export const exploreJobsQuerySchema = z.object({
  q: searchTerm,
  ...pagination,
  department: listParam(departmentSchema),
  workMode: listParam(z.enum(WORK_MODES)),
  site: listParam(z.enum(JOB_SITES)),
  location: listParam(locationFilter, (value) => value.toLowerCase()),
  experience: experienceFilter.optional(),
  jobType: listParam(z.enum(JOB_TYPES)),
  salary: listParam(z.enum(SALARY_BANDS)),
  stipend: listParam(z.enum(STIPEND_BANDS)),
  duration: listParam(durationFilter),
  skill: listParam(skillFilter, (value) => value.toLowerCase()),
  postedWithin: postedWithinFilter.optional(),
  openOnly: openOnlyFilter,
  sort: sortFilter,
});

export const myJobsQuerySchema = z.object({
  q: searchTerm,
  visibility: z.enum(JOB_VISIBILITIES).optional(),
  ...pagination,
});

export type CreateJobInput = z.infer<typeof createJobSchema>;
export type UpdateJobInput = z.infer<typeof updateJobSchema>;
export type ExploreQuery = z.infer<typeof exploreQuerySchema>;
export type ExploreJobsQuery = z.infer<typeof exploreJobsQuerySchema>;
export type MyJobsQuery = z.infer<typeof myJobsQuerySchema>;
export type DeleteJobQuery = z.infer<typeof deleteJobQuerySchema>;
