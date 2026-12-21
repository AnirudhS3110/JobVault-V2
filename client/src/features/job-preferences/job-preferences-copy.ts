import type { JobType } from '@/features/job-preferences/job-preferences-api'
import { JOB_PREFERENCES_LIMITS } from '@/features/job-preferences/job-preferences-limits'

// The words of the "job preferences" feature, in one place.

export const SECTION_TITLE = 'Job preferences'
export const INTRO =
  'Say what kind of work you want. Only you can see these preferences. They are used on For you to find and rank jobs by how well they meet what each posting asks for.'
export const LOADING = 'Loading your job preferences'
export const LOAD_FAILED = "Couldn't load your job preferences"
export const TRY_AGAIN = 'Try again'

export const FIELD_LABELS = {
  roles: 'Roles',
  skills: 'Skills',
  experienceYears: 'Years of experience',
  summary: 'Experience and education',
  locations: 'Locations',
  jobTypes: 'Job types',
} as const

export const FIELD_HELP = {
  roles: `Up to ${JOB_PREFERENCES_LIMITS.roles}. Press Enter or comma to add one.`,
  skills: `Up to ${JOB_PREFERENCES_LIMITS.skills}. Press Enter or comma to add one.`,
  experienceYears: 'Optional. Enter 0 if you are a fresher. Use at most one decimal place.',
  summary: `Optional. Up to ${JOB_PREFERENCES_LIMITS.summary} characters. Plain text; line breaks are kept.`,
  locations: `Up to ${JOB_PREFERENCES_LIMITS.locations}. Press Enter or comma to add one. You can add Remote for remote work.`,
} as const

export const ROLES_LIST_LABEL = 'Added roles'
export const SKILLS_LIST_LABEL = 'Added skills'
export const LOCATIONS_LIST_LABEL = 'Added locations'

export const JOB_TYPE_LABELS: Record<JobType, string> = {
  FULL_TIME: 'Full-time',
  PART_TIME: 'Part-time',
  INTERNSHIP: 'Internship',
  CONTRACT: 'Contract',
}

export const SAVE = 'Save preferences'
export const SAVING = 'Saving…'
export const CANCEL = 'Cancel'
export const EDIT = 'Edit preferences'
export const REMOVE = 'Remove preferences'
export const REMOVE_TITLE = 'Remove your job preferences?'
export const REMOVE_BODY = 'Your roles, skills, experience, locations, job types and your matches will be deleted. You can add them again at any time.'
export const SAVED = 'Job preferences saved'
export const REMOVED = 'Job preferences removed'
export const REMOVE_FAILED = "Couldn't remove your job preferences"

export const NO_ROLE_OR_SKILL = 'Add at least one role or skill.'
export const YEARS_INVALID = `Enter a number from ${JOB_PREFERENCES_LIMITS.experienceMin} to ${JOB_PREFERENCES_LIMITS.experienceMax} with at most one decimal place, or leave it empty.`
export const SUMMARY_TOO_LONG = `Experience and education must be at most ${JOB_PREFERENCES_LIMITS.summary} characters.`

export const ROLE_TOO_LONG = `A role must be at most ${JOB_PREFERENCES_LIMITS.role} characters.`
export const ROLE_DUPLICATE = 'That role is already in the list.'
export const ROLE_TOO_MANY = `You can add up to ${JOB_PREFERENCES_LIMITS.roles} roles.`

export const SKILL_TOO_LONG = `A skill must be at most ${JOB_PREFERENCES_LIMITS.skill} characters.`
export const SKILL_DUPLICATE = 'That skill is already in the list.'
export const SKILL_TOO_MANY = `You can add up to ${JOB_PREFERENCES_LIMITS.skills} skills.`

export const LOCATION_TOO_LONG = `A location must be at most ${JOB_PREFERENCES_LIMITS.location} characters.`
export const LOCATION_DUPLICATE = 'That location is already in the list.'
export const LOCATION_TOO_MANY = `You can add up to ${JOB_PREFERENCES_LIMITS.locations} locations.`

export const characterCounter = (used: number, max: number) => `${used} / ${max}`
export const yearsLabel = (years: number) => `${years} ${years === 1 ? 'year' : 'years'}`
