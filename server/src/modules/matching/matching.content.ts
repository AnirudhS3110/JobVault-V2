import { createHash } from 'node:crypto';
import type { JobType } from '../job-preferences/job-preferences.model.js';

/** Descriptions longer than this are cut before they are stored, hashed or sent to Gemini. */
export const MAX_JOB_DESCRIPTION_CHARS = 6000;

/** Exactly the job fields sent to Gemini (and therefore covered by `contentHash`). */
export interface JobContent {
  title: string;
  company: string;
  description: string | null;
  location: string | null;
  employmentType: string | null;
  experience: string | null;
  salary: string | null;
  internshipDuration: string | null;
  skills: string[];
}

/** Exactly the preference fields sent to Gemini (and therefore covered by `preferencesHash`). */
export interface PreferencesContent {
  roles: string[];
  skills: string[];
  experienceYears: number | null;
  summary: string | null;
  locations: string[];
  jobTypes: JobType[];
}

/** The subset of a Job document that `toJobContent` reads. Visibility and closingDate are not part of it. */
export interface JobContentSource {
  title: string;
  company: string;
  description: string | null;
  location: string | null;
  employmentType: string | null;
  experience: string | null;
  salary: string | null;
  internshipDuration: string | null;
  skills: readonly string[];
}

export interface PreferencesContentSource {
  roles: readonly string[];
  skills: readonly string[];
  experienceYears: number | null;
  summary: string | null;
  locations: readonly string[];
  jobTypes: readonly JobType[];
}

function cutDescription(description: string | null): string | null {
  if (description === null) {
    return null;
  }
  return description.slice(0, MAX_JOB_DESCRIPTION_CHARS);
}

/**
 * Copies the job text into the canonical shape used for hashing and prompting. Visibility,
 * communities, closing date, URLs, ids, creator and timestamps are deliberately left out, so
 * changing any of them leaves the content hash unchanged.
 */
export function toJobContent(job: JobContentSource): JobContent {
  return {
    title: job.title,
    company: job.company,
    description: cutDescription(job.description),
    location: job.location,
    employmentType: job.employmentType,
    experience: job.experience,
    salary: job.salary,
    internshipDuration: job.internshipDuration,
    skills: [...job.skills],
  };
}

export function toPreferencesContent(preferences: PreferencesContentSource): PreferencesContent {
  return {
    roles: [...preferences.roles],
    skills: [...preferences.skills],
    experienceYears: preferences.experienceYears,
    summary: preferences.summary,
    locations: [...preferences.locations],
    jobTypes: [...preferences.jobTypes],
  };
}

/** Stable JSON: object keys are sorted at every level, so key insertion order never changes a hash. */
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((item: unknown) => canonicalJson(item)).join(',')}]`;
  }
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const entries = Object.keys(record)
      .sort()
      .filter((key) => record[key] !== undefined)
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`);
    return `{${entries.join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

function sha256(value: unknown): string {
  return createHash('sha256').update(canonicalJson(value), 'utf8').digest('hex');
}

/** SHA-256 of exactly the job fields sent to Gemini. */
export function jobContentHash(content: JobContent): string {
  return sha256(content);
}

/** SHA-256 of exactly the preference fields sent to Gemini. */
export function preferencesContentHash(content: PreferencesContent): string {
  return sha256(content);
}
