import { describe, expect, it } from 'vitest'
import {
  emptyJobPreferencesFormValues,
  jobPreferencesFormSchema,
  toJobPreferencesFormValues,
  toJobPreferencesInput,
  type JobPreferencesFormInput,
} from '@/features/job-preferences/job-preferences-schema'
import { makeJobPreferences } from '@/test/job-preferences-handlers'

const valid: JobPreferencesFormInput = { ...emptyJobPreferencesFormValues(), roles: ['Backend developer'] }

function problem(field: keyof JobPreferencesFormInput, value: unknown): string | null {
  const result = jobPreferencesFormSchema.safeParse({ ...valid, [field]: value })
  if (result.success) return null
  return result.error.issues.find((issue) => issue.path[0] === field)?.message ?? null
}

describe('jobPreferencesFormSchema', () => {
  it('accepts preferences with only a role or only a skill', () => {
    expect(jobPreferencesFormSchema.safeParse(valid).success).toBe(true)
    expect(jobPreferencesFormSchema.safeParse({ ...emptyJobPreferencesFormValues(), skills: ['Node.js'] }).success).toBe(true)
  })

  it('requires a role or a skill and names Roles', () => {
    expect(problem('roles', [])).toBe('Add at least one role or skill.')
    expect(problem('skills', [])).toBeNull()
    expect(jobPreferencesFormSchema.safeParse(emptyJobPreferencesFormValues()).success).toBe(false)
  })

  it('enforces the API limits for roles, skills, locations and the summary', () => {
    expect(problem('roles', Array.from({ length: 10 }, (_, index) => `r${index}`))).toBeNull()
    expect(problem('roles', Array.from({ length: 11 }, (_, index) => `r${index}`))).toMatch(/up to 10 roles/)
    expect(problem('roles', ['x'.repeat(80)])).toBeNull()
    expect(problem('roles', ['x'.repeat(81)])).toMatch(/at most 80/)
    expect(problem('skills', Array.from({ length: 50 }, (_, index) => `s${index}`))).toBeNull()
    expect(problem('skills', Array.from({ length: 51 }, (_, index) => `s${index}`))).toMatch(/up to 50 skills/)
    expect(problem('skills', ['x'.repeat(50)])).toBeNull()
    expect(problem('skills', ['x'.repeat(51)])).toMatch(/at most 50/)
    expect(problem('locations', Array.from({ length: 10 }, (_, index) => `l${index}`))).toBeNull()
    expect(problem('locations', Array.from({ length: 11 }, (_, index) => `l${index}`))).toMatch(/up to 10 locations/)
    expect(problem('locations', ['x'.repeat(80)])).toBeNull()
    expect(problem('locations', ['x'.repeat(81)])).toMatch(/at most 80/)
    expect(problem('summary', 'x'.repeat(2000))).toBeNull()
    expect(problem('summary', 'x'.repeat(2001))).toMatch(/at most 2000/)
  })

  it('accepts 0 to 50 years with at most one decimal, or a blank box', () => {
    expect(problem('experienceYears', '')).toBeNull()
    expect(problem('experienceYears', '0')).toBeNull()
    expect(problem('experienceYears', '0.5')).toBeNull()
    expect(problem('experienceYears', '50.0')).toBeNull()
    expect(problem('experienceYears', '0.55')).toMatch(/at most one decimal/)
    expect(problem('experienceYears', '50.1')).toMatch(/from 0 to 50/)
    expect(problem('experienceYears', '-1')).not.toBeNull()
    expect(problem('experienceYears', 'many')).not.toBeNull()
  })
})

describe('conversions', () => {
  it('sends null for an empty years box and an empty summary', () => {
    const input = toJobPreferencesInput({ ...valid, roles: ['  Backend developer  '], experienceYears: '', summary: '   ' })
    expect(input).toEqual({
      roles: ['Backend developer'],
      skills: [],
      experienceYears: null,
      summary: null,
      locations: [],
      jobTypes: [],
    })
  })

  it('keeps a zero years value as zero', () => {
    expect(toJobPreferencesInput({ ...valid, experienceYears: '0' }).experienceYears).toBe(0)
  })

  it('fills the form from saved preferences without sharing its arrays', () => {
    const preferences = makeJobPreferences()
    const values = toJobPreferencesFormValues(preferences)
    expect(values).toMatchObject({ experienceYears: '0.5', summary: preferences.summary })
    values.roles.push('Data analyst')
    expect(preferences.roles).toEqual(['Backend developer'])
  })
})
