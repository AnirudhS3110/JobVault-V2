import { z } from 'zod';
import { departmentFieldSchema } from '../departments.js';
import { contactEmailsField, contactPhonesField } from '../jobs/job-contacts.js';

const text = (maxLength: number) => z.string().trim().min(1).max(maxLength).nullable();

/**
 * The draft a worker stores on a task and the user reviews. Every value the page did not state is
 * null; nothing is guessed. It has no `sourceUrl` (the task owns that) and no `visibility` (the
 * user chooses it when confirming). Page text is untrusted: values are plain text only.
 */
export const extractedJobDataSchema = z.strictObject({
  title: text(200),
  company: text(200),
  description: text(20000),
  applicationUrl: z.url({ protocol: /^https?$/ }).max(2048).nullable(),
  location: text(200),
  employmentType: text(100),
  experience: text(200),
  salary: text(200),
  internshipDuration: text(100),
  skills: z.array(z.string().trim().min(1).max(50)).max(30),
  contactEmails: contactEmailsField.default([]),
  contactPhones: contactPhonesField.default([]),
  /** `YYYY-MM-DD`. */
  closingDate: z.iso.date().nullable(),
  department: departmentFieldSchema.default(null),
  /** Whether a language model filled in any value. */
  usedAi: z.boolean(),
  aiModel: z.string().max(100).nullable(),
});

export type ExtractedJobData = z.infer<typeof extractedJobDataSchema>;

export const EMPTY_EXTRACTED_DATA: ExtractedJobData = {
  title: null,
  company: null,
  description: null,
  applicationUrl: null,
  location: null,
  employmentType: null,
  experience: null,
  salary: null,
  internshipDuration: null,
  skills: [],
  contactEmails: [],
  contactPhones: [],
  closingDate: null,
  department: null,
  usedAi: false,
  aiModel: null,
};

/** A task with none of these has nothing worth reviewing. */
export function hasUsefulContent(data: ExtractedJobData): boolean {
  return data.title !== null || data.company !== null || data.description !== null;
}

/** The single-value fields a language model reads from the page and may fill in. */
export const EXTRACTED_FIELDS_FOR_AI = [
  'title',
  'company',
  'location',
  'employmentType',
  'experience',
  'salary',
  'internshipDuration',
  'applicationUrl',
] as const;
