import type { StoredPost } from '../messages'

/** Well-known websites, in the order their buttons are shown. */
const KNOWN_SITES: readonly { name: string; domains: readonly string[] }[] = [
  { name: 'LinkedIn', domains: ['linkedin.com', 'lnkd.in'] },
  { name: 'Naukri', domains: ['naukri.com'] },
  { name: 'Indeed', domains: ['indeed.com', 'indeed.co.in'] },
  { name: 'Internshala', domains: ['internshala.com'] },
  { name: 'Unstop', domains: ['unstop.com'] },
  { name: 'Foundit', domains: ['foundit.in', 'foundit.com', 'monsterindia.com'] },
  { name: 'Glassdoor', domains: ['glassdoor.com', 'glassdoor.co.in'] },
  { name: 'Wellfound', domains: ['wellfound.com', 'angel.co'] },
  { name: 'Instahyre', domains: ['instahyre.com'] },
  { name: 'Cutshort', domains: ['cutshort.io'] },
  { name: 'Hirist', domains: ['hirist.com', 'hirist.tech'] },
  { name: 'X', domains: ['x.com', 'twitter.com'] },
  { name: 'Reddit', domains: ['reddit.com'] },
  { name: 'Facebook', domains: ['facebook.com'] },
]

export const OTHERS = 'Others'
/** Websites that are not well known get a button with their own address. The rest share Others. */
const MAX_OTHER_NAMES = 5

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '') || null
  } catch {
    return null
  }
}

/** The name of the website a post is from: "Naukri", or the address of a less known one. */
export function siteNameOf(post: StoredPost): string {
  const host = post.url ? hostOf(post.url) : post.seenOn
  // Posts stored before `seenOn` existed came from LinkedIn only.
  if (!host) return post.url ? OTHERS : 'LinkedIn'
  const known = KNOWN_SITES.find(({ domains }) =>
    domains.some((domain) => host === domain || host.endsWith(`.${domain}`)),
  )
  return known?.name ?? host.replace(/^www\./, '')
}

export interface SiteGroups {
  names: string[]
  /** The name of the button that a post belongs to. */
  buttonOf: (post: StoredPost) => string
}

/**
 * One button for each website in the list. New websites are added behind the ones already there, so
 * that a button does not move under the pointer while the scan goes on.
 */
export function groupBySite(posts: readonly StoredPost[]): SiteGroups {
  const oldestFirst = [...posts].sort((a, b) => a.collectedAt - b.collectedAt)
  const found = new Set(oldestFirst.map(siteNameOf))
  const known = KNOWN_SITES.map(({ name }) => name).filter((name) => found.has(name))
  const addresses = [...found].filter((name) => name !== OTHERS && !known.includes(name))
  const named = [...known, ...addresses.slice(0, MAX_OTHER_NAMES)]
  const hasOthers = found.size > named.length
  return {
    names: hasOthers ? [...named, OTHERS] : named,
    buttonOf: (post) => {
      const name = siteNameOf(post)
      return named.includes(name) ? name : OTHERS
    },
  }
}
