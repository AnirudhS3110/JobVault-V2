import { describe, expect, it } from 'vitest'
import { changedFields, dedupeSkills, emptyJobFormValues, hasChanges, toFormValues } from '@/features/jobs/job-form-values'
import { makeJob } from '@/test/jobs-handlers'

const job = makeJob({ visibility: 'PUBLIC', closingDate: '2099-01-31T00:00:00.000Z', internshipDuration: null })

describe('toFormValues', () => {
  it('fills the form from a job, with empty text for what the job lacks', () => {
    const values = toFormValues(job)
    expect(values).toMatchObject({ title: 'Backend Engineer', company: 'Acme', visibility: 'PUBLIC', internshipDuration: '', department: '' })
    expect(values.closingDate).toBe('2099-01-31')
    expect(values.skills).toEqual(['Node.js', 'MongoDB'])
  })

  it('fills the department from the job, and leaves it empty when the job has none', () => {
    expect(toFormValues(makeJob({ department: 'DATA_AI' })).department).toBe('DATA_AI')
    expect(toFormValues(makeJob({ department: null })).department).toBe('')
  })

  it('does not share the skills array with the job', () => {
    const values = toFormValues(job)
    values.skills.push('Redis')
    expect(job.skills).toEqual(['Node.js', 'MongoDB'])
  })

  it('fills and copies the HR contacts, and they start empty on a job without any', () => {
    const withContacts = makeJob({ contactEmails: ['careers@acme.example'], contactPhones: ['+91 98765 43210'] })
    const values = toFormValues(withContacts)
    expect(values.contactEmails).toEqual(['careers@acme.example'])
    expect(values.contactPhones).toEqual(['+91 98765 43210'])
    values.contactEmails.push('hr@acme.example')
    values.contactPhones.push('+1 (415) 555-2671')
    expect(withContacts.contactEmails).toEqual(['careers@acme.example'])
    expect(withContacts.contactPhones).toEqual(['+91 98765 43210'])
    expect(toFormValues(job)).toMatchObject({ contactEmails: [], contactPhones: [] })
  })
})

/** What the form's check produces from the saved values: the same text, trimmed. */
const trimmed = (values: ReturnType<typeof toFormValues>) => ({
  ...values,
  title: values.title.trim(),
  salary: values.salary.trim(),
  description: values.description.trim(),
})

describe('changedFields', () => {
  it('is empty when nothing changed', () => {
    const changes = changedFields(toFormValues(job), job)
    expect(changes).toEqual({})
    expect(hasChanges(changes)).toBe(false)
  })

  it('sends only the fields that changed', () => {
    const changes = changedFields({ ...toFormValues(job), title: 'Staff Engineer', salary: '$120k' }, job)
    expect(changes).toEqual({ title: 'Staff Engineer', salary: '$120k' })
  })

  it('sends null for an optional field that was emptied, and never for a required one', () => {
    const changes = changedFields({ ...toFormValues(job), location: '', closingDate: '', description: '', applicationUrl: '' }, job)
    expect(changes).toEqual({ location: null, closingDate: null, description: null, applicationUrl: null })
  })

  it('sends the whole skills list when it changed, without repeats', () => {
    const changes = changedFields({ ...toFormValues(job), skills: ['Node.js', 'node.js', 'Redis'] }, job)
    expect(changes).toEqual({ skills: ['Node.js', 'Redis'] })
  })

  it('does not send skills when only the order is the same list', () => {
    expect(changedFields({ ...toFormValues(job), skills: ['Node.js', 'MongoDB'] }, job)).toEqual({})
  })

  it('sends a new closing date as YYYY-MM-DD', () => {
    expect(changedFields({ ...toFormValues(job), closingDate: '2099-03-01' }, job)).toEqual({ closingDate: '2099-03-01' })
  })

  it('does not count padding spaces in the saved text as a change', () => {
    const padded = makeJob({ title: 'Backend Engineer ', description: 'Build APIs\n ', salary: ' $100k' })
    expect(changedFields(trimmed(toFormValues(padded)), padded)).toEqual({})
    expect(changedFields({ ...trimmed(toFormValues(padded)), title: 'Other' }, padded)).toEqual({ title: 'Other' })
  })

  it('sends a new department and null when it is cleared', () => {
    const without = makeJob({ department: null })
    expect(changedFields({ ...toFormValues(without), department: 'DESIGN' }, without)).toEqual({ department: 'DESIGN' })
    const withDepartment = makeJob({ department: 'DESIGN' })
    expect(changedFields({ ...toFormValues(withDepartment), department: '' }, withDepartment)).toEqual({ department: null })
    expect(changedFields({ ...toFormValues(withDepartment), department: 'SALES' }, withDepartment)).toEqual({ department: 'SALES' })
    expect(changedFields(toFormValues(withDepartment), withDepartment)).toEqual({})
  })

  it('sends visibility only when it changed', () => {
    expect(changedFields({ ...toFormValues(job), visibility: 'PRIVATE' }, job)).toEqual({ visibility: 'PRIVATE' })
    expect(changedFields({ ...toFormValues(job), visibility: 'PUBLIC' }, job)).toEqual({})
  })

  it('never sends an unchosen visibility', () => {
    expect(changedFields({ ...toFormValues(job), visibility: '' }, job)).toEqual({})
  })

  it('sends the whole contact lists when one changed, including empty lists when they are emptied', () => {
    const withContacts = makeJob({ contactEmails: ['careers@acme.example'], contactPhones: ['+91 98765 43210'] })
    expect(changedFields({ ...toFormValues(withContacts), contactEmails: ['careers@acme.example', 'hr@acme.example'] }, withContacts)).toEqual({
      contactEmails: ['careers@acme.example', 'hr@acme.example'],
    })
    expect(changedFields({ ...toFormValues(withContacts), contactPhones: [] }, withContacts)).toEqual({ contactPhones: [] })
    expect(
      changedFields(
        { ...toFormValues(withContacts), contactEmails: [], contactPhones: ['+1 (415) 555-2671'] },
        withContacts,
      ),
    ).toEqual({ contactEmails: [], contactPhones: ['+1 (415) 555-2671'] })
    expect(changedFields(toFormValues(withContacts), withContacts)).toEqual({})
  })
})

describe('dedupeSkills', () => {
  it('keeps the first of each skill, ignoring letter case', () => {
    expect(dedupeSkills(['Go', 'go', 'GO', 'Rust'])).toEqual(['Go', 'Rust'])
  })
})

describe('emptyJobFormValues', () => {
  it('has no visibility chosen', () => {
    expect(emptyJobFormValues().visibility).toBe('')
  })
})
