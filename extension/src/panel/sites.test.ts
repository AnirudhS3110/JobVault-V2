import { describe, expect, it } from 'vitest'
import type { StoredPost } from '../messages'
import { groupBySite, siteNameOf } from './sites'

let next = 0
function post(url: string | null, seenOn?: string): StoredPost {
  next += 1
  return {
    key: `k${next}`,
    kind: 'JOB',
    url,
    linkSource: 'element',
    text: '',
    cutOff: false,
    author: null,
    title: 'Engineer',
    company: null,
    location: null,
    audience: 'UNKNOWN',
    collectedAt: next,
    problem: null,
    ...(seenOn && { seenOn }),
  }
}

describe('siteNameOf', () => {
  it('names well-known websites, and others by their address', () => {
    expect(siteNameOf(post('https://in.linkedin.com/jobs/view/1'))).toBe('LinkedIn')
    expect(siteNameOf(post('https://www.naukri.com/job-listings-x-1'))).toBe('Naukri')
    expect(siteNameOf(post('https://www.acme.test/careers/1'))).toBe('acme.test')
    expect(siteNameOf(post('https://notnaukri.com/1'))).toBe('notnaukri.com')
  })

  it('names a post without a link after the page it was seen on', () => {
    expect(siteNameOf(post(null, 'www.reddit.com'))).toBe('Reddit')
    expect(siteNameOf(post(null, 'www.acme.test'))).toBe('acme.test')
    expect(siteNameOf(post(null))).toBe('LinkedIn')
  })
})

describe('groupBySite', () => {
  it('puts well-known websites first and the rest in the order they were found, whatever the list order', () => {
    const posts = [post('https://b.test/1'), post('https://naukri.com/1'), post('https://a.test/1'), post('https://b.test/2')]
    expect(groupBySite([...posts].reverse()).names).toEqual(['Naukri', 'b.test', 'a.test'])
  })

  it('gathers what is left under Others', () => {
    const posts = Array.from({ length: 8 }, (_, i) => post(`https://site${i}.test/1`))
    const { names, buttonOf } = groupBySite(posts)
    expect(names).toHaveLength(6)
    expect(names.at(-1)).toBe('Others')
    expect(buttonOf(posts[0]!)).toBe('site0.test')
    expect(buttonOf(posts[7]!)).toBe('Others')
  })
})
