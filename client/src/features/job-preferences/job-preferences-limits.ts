/**
 * The server's limits for job preferences (docs/API.md "Job preferences"), in one place so the form, its messages
 * and its tests cannot drift apart. The server stays the authority.
 */
export const JOB_PREFERENCES_LIMITS = {
  roles: 10,
  role: 80,
  skills: 50,
  skill: 50,
  experienceMin: 0,
  experienceMax: 50,
  summary: 2000,
  locations: 10,
  location: 80,
} as const
