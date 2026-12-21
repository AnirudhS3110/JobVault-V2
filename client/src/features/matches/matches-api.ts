import { z } from 'zod'
import { jobSchema } from '@/features/jobs/job-schemas'
import { apiGet, apiPost } from '@/services/api-client'
import { parseResponse } from '@/services/parse-response'

/** Query keys of the matches feature. Saving a job updates the cached matches too. */
export const matchesKeys = {
  all: ['matches'] as const,
}

/** Matching checks for finished batches every 2 seconds while a run is queued or processing (docs/API.md "Matches"). */
export const MATCH_POLL_MS = 2000

export const REQUIREMENT_IMPORTANCES = ['MUST', 'NICE'] as const
export const REQUIREMENT_RESULTS = ['MET', 'PARTLY', 'MISSING'] as const
export const MATCH_RUN_STATUSES = ['QUEUED', 'PROCESSING', 'COMPLETED', 'FAILED'] as const

export type RequirementImportance = (typeof REQUIREMENT_IMPORTANCES)[number]
export type RequirementResult = (typeof REQUIREMENT_RESULTS)[number]
export type MatchRunStatus = (typeof MATCH_RUN_STATUSES)[number]

const requirementSchema = z.object({
  text: z.string(),
  importance: z.enum(REQUIREMENT_IMPORTANCES),
  result: z.enum(REQUIREMENT_RESULTS),
})

const matchErrorSchema = z.object({
  code: z.string(),
  message: z.string(),
})

/** One scored job (docs/API.md "Matches"). `job` has no description in this list. */
const matchSchema = z.object({
  job: jobSchema,
  score: z.number().nullable(),
  requirements: z.array(requirementSchema),
  limitedByExperience: z.boolean().default(false),
  outdated: z.boolean(),
  scoredAt: z.string(),
})

const matchRunSchema = z.object({
  id: z.string(),
  status: z.enum(MATCH_RUN_STATUSES),
  consideredJobs: z.number().int().nonnegative().default(0),
  totalJobs: z.number().int().nonnegative(),
  scoredJobs: z.number().int().nonnegative(),
  incomplete: z.boolean(),
  error: matchErrorSchema.nullable(),
  createdAt: z.string(),
})

/**
 * `data` of `GET /api/matches` and `POST /api/matches/runs`. `nothingNew` is present only in the start answer when no
 * job is left to score. Checked at run time so a wrong shape becomes a readable error instead of a crash.
 */
export const matchesStateSchema = z.object({
  available: z.boolean(),
  matches: z.array(matchSchema),
  run: matchRunSchema.nullable(),
  nothingNew: z.boolean().optional(),
})

export type Requirement = z.infer<typeof requirementSchema>
export type MatchError = z.infer<typeof matchErrorSchema>
export type Match = z.infer<typeof matchSchema>
export type MatchRun = z.infer<typeof matchRunSchema>
export type MatchesState = z.infer<typeof matchesStateSchema>
export type MatchesStartState = MatchesState & { nothingNew?: boolean }

export async function fetchMatches(signal?: AbortSignal): Promise<MatchesState> {
  return parseResponse(matchesStateSchema, await apiGet<unknown>('/matches', { signal }))
}

/** `202` starts a run, `200` returns the active run or `nothingNew: true` when no job is left. */
export async function startMatchRun(): Promise<MatchesStartState> {
  return parseResponse(matchesStateSchema, await apiPost<unknown>('/matches/runs'))
}
