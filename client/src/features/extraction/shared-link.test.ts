import { describe, expect, it } from 'vitest'
import {
  addJobLinkFromSearch,
  addJobLinkPath,
  findSharedLink,
  isUsableSharedLink,
  sharedLinkFromSearch,
} from '@/features/extraction/shared-link'
import { JOB_LIMITS } from '@/features/jobs/job-limits'

const LINKEDIN = 'https://www.linkedin.com/jobs/view/123?x=1&y=2'

describe('findSharedLink', () => {
  it('finds a link inside shared text and drops its trailing punctuation', () => {
    expect(findSharedLink({ text: `Check out this job at Acme: ${LINKEDIN}.` })).toBe(LINKEDIN)
    expect(findSharedLink({ text: `See (${LINKEDIN}), please` })).toBe(LINKEDIN)
  })

  it('uses a clean url field as-is, and searches text and title in order', () => {
    expect(findSharedLink({ url: LINKEDIN, text: 'https://other.example/job' })).toBe(LINKEDIN)
    expect(findSharedLink({ text: 'No link here', title: `Apply: ${LINKEDIN}` })).toBe(LINKEDIN)
    expect(findSharedLink({ url: 'Acme careers https://first.example/a', text: 'https://second.example/b' })).toBe('https://first.example/a')
  })

  it('ignores javascript, data and credential addresses', () => {
    expect(findSharedLink({ url: 'javascript:alert(1)' })).toBeNull()
    expect(findSharedLink({ text: 'javascript:alert(1)' })).toBeNull()
    expect(findSharedLink({ url: 'https://user:pass@example.com/job' })).toBeNull()
    expect(findSharedLink({ text: 'https://user:pass@example.com/job' })).toBeNull()
  })

  it('rejects addresses longer than the job URL limit', () => {
    const long = `https://example.com/${'a'.repeat(JOB_LIMITS.url)}`
    expect(isUsableSharedLink(long)).toBe(false)
    expect(findSharedLink({ url: long, text: `${LINKEDIN}.` })).toBe(LINKEDIN)
  })

  it('returns null when nothing usable was shared', () => {
    expect(findSharedLink({})).toBeNull()
    expect(findSharedLink({ text: 'hello' })).toBeNull()
    expect(sharedLinkFromSearch('?text=no%20links')).toBeNull()
  })

  it('reads the share fields from the query string', () => {
    const query = new URLSearchParams({ text: `Check out this job at Acme: ${LINKEDIN}.` }).toString()
    expect(sharedLinkFromSearch(`?${query}`)).toBe(LINKEDIN)
  })

  it('reads only a usable link parameter and encodes it for the Add job page', () => {
    expect(addJobLinkFromSearch(`?link=${encodeURIComponent(LINKEDIN)}`)).toBe(LINKEDIN)
    expect(addJobLinkFromSearch('?link=javascript%3Aalert(1)')).toBeNull()
    expect(addJobLinkFromSearch('?link=https%3A%2F%2Fuser%3Apass%40example.com%2Fjob')).toBeNull()
    expect(addJobLinkFromSearch('')).toBeNull()
    expect(new URLSearchParams(addJobLinkPath(LINKEDIN).split('?')[1]).get('link')).toBe(LINKEDIN)
  })
})
