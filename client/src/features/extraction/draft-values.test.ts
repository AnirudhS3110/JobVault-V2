import { describe, expect, it } from 'vitest'
import { draftToFormValues, missingRequiredLabels, usedAi } from '@/features/extraction/draft-values'
import { makeDraft, makeTask, PAGE_URL } from '@/test/extraction-handlers'

const completed = (data = makeDraft()) => makeTask({ status: 'COMPLETED', stage: 'COMPLETED', extractedData: data })

describe('draftToFormValues', () => {
  it('fills the form from what the page said and leaves the visibility unchosen', () => {
    const values = draftToFormValues(completed())
    expect(values).toMatchObject({
      title: 'Backend Engineer',
      company: 'Acme',
      sourceUrl: PAGE_URL,
      location: 'Remote',
      department: '',
      closingDate: '2027-01-31',
      skills: ['Node.js'],
      description: 'Build APIs.\nSecond line.',
      visibility: '',
      contactEmails: [],
      contactPhones: [],
    })
  })

  it('fills the extracted HR contacts, and treats an older task without them as empty', () => {
    const values = draftToFormValues(
      completed(makeDraft({ contactEmails: ['careers@acme.example'], contactPhones: ['+91 98765 43210'] })),
    )
    expect(values.contactEmails).toEqual(['careers@acme.example'])
    expect(values.contactPhones).toEqual(['+91 98765 43210'])

    const older = completed(makeDraft())
    delete older.extractedData?.contactEmails
    delete older.extractedData?.contactPhones
    expect(draftToFormValues(older)).toMatchObject({ contactEmails: [], contactPhones: [] })
  })

  it('leaves what the page did not state empty', () => {
    const values = draftToFormValues(
      completed(makeDraft({ company: null, department: null, location: null, closingDate: null, skills: null, description: null, applicationUrl: null })),
    )
    expect(values).toMatchObject({ company: '', department: '', location: '', closingDate: '', skills: [], description: '', applicationUrl: '' })
  })

  it('fills a department the page stated', () => {
    expect(draftToFormValues(completed(makeDraft({ department: 'DATA_AI' }))).department).toBe('DATA_AI')
  })

  it('drops blank and repeated skills', () => {
    const values = draftToFormValues(completed(makeDraft({ skills: ['Node.js', ' ', 'node.js', ' SQL '] })))
    expect(values.skills).toEqual(['Node.js', 'SQL'])
  })

  it('ignores a closing date that is not a date', () => {
    expect(draftToFormValues(completed(makeDraft({ closingDate: 'soon' }))).closingDate).toBe('')
  })

  it('gives an empty form with the address when the task carries no data', () => {
    expect(draftToFormValues(makeTask())).toMatchObject({ title: '', sourceUrl: PAGE_URL, visibility: '' })
  })

  it('keeps hostile text as plain text', () => {
    const values = draftToFormValues(completed(makeDraft({ title: '<img src=x onerror=alert(1)>' })))
    expect(values.title).toBe('<img src=x onerror=alert(1)>')
  })
})

describe('missingRequiredLabels', () => {
  it('names the required fields the page did not state', () => {
    expect(missingRequiredLabels(completed(makeDraft({ company: null })))).toEqual(['Company'])
    expect(missingRequiredLabels(completed(makeDraft({ title: ' ', company: null })))).toEqual(['Job title', 'Company'])
    expect(missingRequiredLabels(completed())).toEqual([])
  })
})

describe('usedAi', () => {
  it('is true only when the draft says an AI service helped', () => {
    expect(usedAi(completed(makeDraft({ usedAi: true })))).toBe(true)
    expect(usedAi(completed(makeDraft({ usedAi: false })))).toBe(false)
    expect(usedAi(makeTask())).toBe(false)
  })
})
