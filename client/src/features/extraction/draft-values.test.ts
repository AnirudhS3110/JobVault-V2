import { describe, expect, it } from 'vitest'
import {
  audienceNotice,
  capturedToFormValues,
  draftToFormValues,
  limitedToPrivate,
  missingRequiredLabels,
  needsLink,
  usedAi,
  withTaskAudience,
} from '@/features/extraction/draft-values'
import { makeCaptured, makeDraft, makeTask, PAGE_URL } from '@/test/extraction-handlers'

const POST_URL = 'https://www.linkedin.com/feed/update/urn:li:activity:1'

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

describe('extension post values', () => {
  it('fills an empty posting field with the draft applicationUrl', () => {
    const task = completed(makeDraft({ applicationUrl: 'https://acme.example/apply' }))
    task.sourceUrl = null
    expect(draftToFormValues(task).sourceUrl).toBe('https://acme.example/apply')
    expect(needsLink(task)).toBe(true)
  })

  it('chooses Private for a LIMITED post and clears any community', () => {
    const task = makeTask({ origin: 'EXTENSION', audience: 'LIMITED' })
    expect(limitedToPrivate(task)).toBe(true)
    expect(draftToFormValues(completed()).visibility).toBe('')
    expect(draftToFormValues({ ...task, status: 'COMPLETED', extractedData: makeDraft() })).toMatchObject({
      visibility: 'PRIVATE',
      communityIds: [],
    })
    expect(withTaskAudience({ ...draftToFormValues(completed()), visibility: 'COMMUNITY', communityIds: ['c1'] }, task)).toMatchObject({
      visibility: 'PRIVATE',
      communityIds: [],
    })
  })

  it('explains LIMITED and an UNKNOWN POST, and says nothing for a LINK task', () => {
    const limited = makeTask({ origin: 'EXTENSION', audience: 'LIMITED', captured: makeCaptured() })
    const unknownPost = makeTask({ origin: 'EXTENSION', audience: 'UNKNOWN', captured: makeCaptured({ kind: 'POST' }) })
    const unknownJob = makeTask({ origin: 'EXTENSION', audience: 'UNKNOWN', captured: makeCaptured({ kind: 'JOB' }) })
    expect(audienceNotice(limited)).toBe('This post is not public on LinkedIn, so only you can keep it.')
    expect(audienceNotice(unknownPost)).toBe('Check that this post is public on LinkedIn before you share it.')
    expect(audienceNotice(unknownJob)).toBeNull()
    expect(audienceNotice(makeTask({ origin: 'LINK', audience: 'UNKNOWN' }))).toBeNull()
  })

  it('starts the manual form from the captured title, company, place and text', () => {
    const task = makeTask({
      origin: 'EXTENSION',
      sourceUrl: POST_URL,
      audience: 'PUBLIC',
      captured: makeCaptured({ title: 'Captured Role', company: 'Captured Co', location: 'Pune', text: 'Captured text.' }),
    })
    expect(capturedToFormValues(task)).toMatchObject({
      title: 'Captured Role',
      company: 'Captured Co',
      location: 'Pune',
      description: 'Captured text.',
      sourceUrl: POST_URL,
      visibility: '',
    })
  })
})
