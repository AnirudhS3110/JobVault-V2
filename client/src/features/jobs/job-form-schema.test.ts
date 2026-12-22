import { describe, expect, it } from 'vitest'
import { jobFormSchema, isPlainHttpUrl, type JobFormInput } from '@/features/jobs/job-form-schema'
import { JOB_LIMITS } from '@/features/jobs/job-limits'
import { emptyJobFormValues } from '@/features/jobs/job-form-values'

const valid: JobFormInput = {
  ...emptyJobFormValues(),
  title: 'Backend Engineer',
  company: 'Acme',
  sourceUrl: 'https://example.com/jobs/1',
  visibility: 'PRIVATE',
}

/** The message of the first problem found in one field, or null when the field is fine. */
function problem(field: keyof JobFormInput, value: unknown): string | null {
  const result = jobFormSchema.safeParse({ ...valid, [field]: value })
  if (result.success) return null
  return result.error.issues.find((issue) => issue.path[0] === field)?.message ?? null
}

describe('jobFormSchema', () => {
  it('accepts a job with only the required fields', () => {
    expect(jobFormSchema.safeParse(valid).success).toBe(true)
  })

  it('trims text before checking it', () => {
    const result = jobFormSchema.parse({ ...valid, title: '  Backend Engineer  ' })
    expect(result.title).toBe('Backend Engineer')
    expect(problem('title', '   ')).toBe('Job title is required')
  })

  it.each([
    ['title', JOB_LIMITS.title],
    ['company', JOB_LIMITS.company],
    ['location', JOB_LIMITS.location],
    ['experience', JOB_LIMITS.experience],
    ['salary', JOB_LIMITS.salary],
    ['employmentType', JOB_LIMITS.employmentType],
    ['internshipDuration', JOB_LIMITS.internshipDuration],
    ['description', JOB_LIMITS.description],
  ] as const)('%s allows exactly %i characters and refuses one more', (field, max) => {
    expect(problem(field, 'x'.repeat(max))).toBeNull()
    expect(problem(field, 'x'.repeat(max + 1))).toMatch(/must be at most/)
  })

  it('requires title, company and the posting address', () => {
    expect(problem('title', '')).toMatch(/required/)
    expect(problem('company', '')).toMatch(/required/)
    expect(problem('sourceUrl', '')).toMatch(/required/)
  })

  it('treats the apply link as optional', () => {
    expect(problem('applicationUrl', '')).toBeNull()
    expect(problem('applicationUrl', 'https://example.com/apply')).toBeNull()
    expect(problem('applicationUrl', 'example.com/apply')).toMatch(/http/)
  })

  it('limits addresses to 2048 characters', () => {
    const long = (length: number) => `https://example.com/${'a'.repeat(length - 'https://example.com/'.length)}`
    expect(problem('sourceUrl', long(JOB_LIMITS.url))).toBeNull()
    expect(problem('sourceUrl', long(JOB_LIMITS.url + 1))).toMatch(/at most 2048/)
  })

  it('limits skills to 30 of at most 50 characters', () => {
    expect(problem('skills', Array.from({ length: 30 }, (_, index) => `s${index}`))).toBeNull()
    expect(problem('skills', Array.from({ length: 31 }, (_, index) => `s${index}`))).toMatch(/up to 30/)
    expect(problem('skills', ['x'.repeat(50)])).toBeNull()
    expect(problem('skills', ['x'.repeat(51)])).toMatch(/at most 50/)
    expect(problem('skills', ['  '])).toMatch(/at most 50/)
  })

  it('accepts a real closing date, or none, and refuses the rest', () => {
    expect(problem('closingDate', '')).toBeNull()
    expect(problem('closingDate', '2020-01-01')).toBeNull()
    expect(problem('closingDate', '2027-02-30')).toBe('Enter a real date.')
    expect(problem('closingDate', 'next week')).toBe('Enter a real date.')
  })

  it('accepts no department or one of the known departments', () => {
    expect(problem('department', '')).toBeNull()
    expect(problem('department', 'SOFTWARE_ENGINEERING')).toBeNull()
    expect(problem('department', 'OTHER')).toBeNull()
    expect(problem('department', 'MARKETING')).toBeNull()
    expect(problem('department', 'SALES')).toBeNull()
    expect(problem('department', 'JANITOR')).not.toBeNull()
  })

  it('makes the person choose who can see the job', () => {
    expect(problem('visibility', '')).toBe('Choose who can see this job.')
    expect(problem('visibility', 'PUBLIC')).toBeNull()
    expect(problem('visibility', 'PRIVATE')).toBeNull()
    expect(problem('visibility', 'EVERYONE')).not.toBeNull()
  })
})

describe('isPlainHttpUrl', () => {
  it('accepts http and https', () => {
    expect(isPlainHttpUrl('http://example.com')).toBe(true)
    expect(isPlainHttpUrl('https://example.com/a?b=c#d')).toBe(true)
  })

  it('refuses other schemes, text, and addresses with a user name or password', () => {
    expect(isPlainHttpUrl('javascript:alert(1)')).toBe(false)
    expect(isPlainHttpUrl('ftp://example.com')).toBe(false)
    expect(isPlainHttpUrl('example.com')).toBe(false)
    expect(isPlainHttpUrl('https://user:pw@example.com')).toBe(false)
    expect(isPlainHttpUrl('https://user@example.com')).toBe(false)
  })
})
