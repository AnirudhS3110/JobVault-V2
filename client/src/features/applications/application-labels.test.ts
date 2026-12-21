import { describe, expect, it } from 'vitest'
import { applicationName, toDateInput, unavailableNotice } from '@/features/applications/application-labels'
import type { TrackedApplication } from '@/features/applications/application-schemas'

const base = { id: 'x', job: null } as TrackedApplication
const withState = (state: TrackedApplication['availability']['state'], reason: string | null = null): TrackedApplication => ({
  ...base,
  availability: { state, reason },
})

describe('unavailableNotice', () => {
  it('has nothing to say for an available job', () => {
    expect(unavailableNotice(withState('AVAILABLE'))).toBeNull()
  })

  it('says a hidden job is no longer shared, without claiming why', () => {
    expect(unavailableNotice(withState('HIDDEN_BY_POSTER'))).toMatchObject({ kind: 'hidden', title: 'This job is no longer shared with you' })
  })

  it('says a removed job was removed, and warns when the poster called it fake', () => {
    expect(unavailableNotice(withState('REMOVED', 'REMOVED_BY_CREATOR'))).toMatchObject({ kind: 'removed', title: 'Removed by the poster' })
    expect(unavailableNotice(withState('REMOVED', 'FAKE_OR_MISLEADING'))).toMatchObject({
      kind: 'fake',
      title: 'The poster marked this posting as fake or misleading',
    })
  })

  it('treats a removal with an unknown reason as a plain removal', () => {
    expect(unavailableNotice(withState('REMOVED', 'SOMETHING_NEW'))?.kind).toBe('removed')
    expect(unavailableNotice(withState('REMOVED', null))?.kind).toBe('removed')
  })
})

describe('applicationName', () => {
  it('is the title of an available job and the notice otherwise, never the id', () => {
    expect(applicationName({ ...base, availability: { state: 'AVAILABLE', reason: null }, job: { title: 'Backend Engineer' } } as TrackedApplication)).toBe(
      'Backend Engineer',
    )
    expect(applicationName(withState('HIDDEN_BY_POSTER'))).toBe('This job is no longer shared with you')
  })
})

describe('toDateInput', () => {
  it('reads the day in UTC', () => {
    expect(toDateInput('2026-12-16T00:00:00.000Z')).toBe('2026-12-16')
    expect(toDateInput('2026-12-16T23:59:59.000Z')).toBe('2026-12-16')
  })

  it('is empty for none and for text that is not a date', () => {
    expect(toDateInput(null)).toBe('')
    expect(toDateInput(undefined)).toBe('')
    expect(toDateInput('soon')).toBe('')
  })
})
