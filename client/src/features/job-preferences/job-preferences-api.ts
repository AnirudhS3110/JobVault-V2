import { z } from 'zod'
import { apiDelete, apiGet, apiPost } from '@/services/api-client'
import { parseResponse } from '@/services/parse-response'

export const jobPreferencesKeys = { all: ['job-preferences'] as const }

export const JOB_TYPES = ['FULL_TIME', 'PART_TIME', 'INTERNSHIP', 'CONTRACT'] as const
export type JobType = (typeof JOB_TYPES)[number]

/** What work the caller is looking for (docs/API.md "Job preferences"). */
const jobPreferencesSchema = z.object({
  roles: z.array(z.string()),
  skills: z.array(z.string()),
  experienceYears: z.number().nullable(),
  summary: z.string().nullable(),
  locations: z.array(z.string()),
  jobTypes: z.array(z.enum(JOB_TYPES)),
  updatedAt: z.string(),
})

/** `data` of `GET` and `POST /api/job-preferences`; `preferences` is null when none are saved. */
const jobPreferencesStateSchema = z.object({
  preferences: jobPreferencesSchema.nullable(),
})

export type JobPreferences = z.infer<typeof jobPreferencesSchema>
export type JobPreferencesState = z.infer<typeof jobPreferencesStateSchema>

/** The body of `POST /api/job-preferences`; it replaces the whole record. */
export interface JobPreferencesInput {
  roles: string[]
  skills: string[]
  experienceYears: number | null
  summary: string | null
  locations: string[]
  jobTypes: JobType[]
}

export async function fetchJobPreferences(signal?: AbortSignal): Promise<JobPreferencesState> {
  return parseResponse(jobPreferencesStateSchema, await apiGet<unknown>('/job-preferences', { signal }))
}

export async function saveJobPreferences(preferences: JobPreferencesInput): Promise<JobPreferencesState> {
  return parseResponse(jobPreferencesStateSchema, await apiPost<unknown>('/job-preferences', preferences))
}

export async function deleteJobPreferences(): Promise<void> {
  await apiDelete<unknown>('/job-preferences')
}
