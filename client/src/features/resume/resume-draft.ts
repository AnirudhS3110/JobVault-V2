import type { JobPreferences } from '@/features/job-preferences/job-preferences-api'
import { toJobPreferencesFormValues, type JobPreferencesFormValues } from '@/features/job-preferences/job-preferences-schema'
import type { ResumeDraft } from '@/features/resume/resume-api'

/**
 * The preferences form's starting values when a resume draft opens it. A field the draft leaves empty (an empty list
 * or null) keeps the saved preference; 0 years is a value, not empty.
 */
export function mergeResumeDraft(saved: JobPreferences | null, draft: ResumeDraft): JobPreferencesFormValues {
  const base = toJobPreferencesFormValues(saved)
  const summary = draft.summary !== null && draft.summary !== '' ? draft.summary : base.summary
  return {
    roles: draft.roles.length > 0 ? [...draft.roles] : base.roles,
    skills: draft.skills.length > 0 ? [...draft.skills] : base.skills,
    experienceYears:
      draft.experienceYears !== null ? String(draft.experienceYears) : base.experienceYears,
    summary,
    locations: draft.locations.length > 0 ? [...draft.locations] : base.locations,
    jobTypes: draft.jobTypes.length > 0 ? [...draft.jobTypes] : base.jobTypes,
  }
}
