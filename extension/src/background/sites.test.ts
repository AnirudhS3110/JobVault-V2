import { describe, expect, it } from 'vitest'
import { WEB_HOST_PERMISSIONS } from '../manifest'
import { isWebScanned, WEB_EXCLUDED_MATCHES } from './sites'

/** A small independent Chrome match-pattern matcher, to check isWebScanned against the patterns. */
function matchesPattern(rawUrl: string, pattern: string): boolean {
  const match = /^(\*|https?):\/\/([^/]*)(\/.*)$/.exec(pattern)
  if (!match) throw new Error(`Invalid pattern ${pattern}`)
  const [, scheme, host, path] = match
  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    return false
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false
  if (scheme !== '*' && url.protocol !== `${scheme}:`) return false
  const hostname = url.hostname.toLowerCase()
  if (host === '*') {
    // Any host.
  } else if (host?.startsWith('*.')) {
    const base = host.slice(2).toLowerCase()
    if (hostname !== base && !hostname.endsWith(`.${base}`)) return false
  } else if (hostname !== host?.toLowerCase()) {
    return false
  }
  if (!path) return false
  const escaped = path.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')
  return new RegExp(`^${escaped}$`).test(`${url.pathname}${url.search}`)
}

function agreesWithPatterns(rawUrl: string): boolean {
  const matched = WEB_HOST_PERMISSIONS.some((pattern) => matchesPattern(rawUrl, pattern))
  const excluded = WEB_EXCLUDED_MATCHES.some((pattern) => matchesPattern(rawUrl, pattern))
  return matched && !excluded
}

const URLS = [
  'https://www.linkedin.com/feed/',
  'https://www.linkedin.com/jobs/view/42',
  'http://localhost:5173/pending',
  'http://localhost/',
  'https://jobs.example.org/pending',
  'https://mail.google.com/mail/u/0/',
  'https://docs.google.com/document/d/1',
  'https://drive.google.com/drive/folders/1',
  'https://outlook.live.com/mail/',
  'https://outlook.office.com/mail/',
  'https://outlook.office365.com/mail/',
  'https://mail.yahoo.com/',
  'https://mail.proton.me/u/0/inbox',
  'https://web.whatsapp.com/',
  'https://web.telegram.org/a/',
  'https://www.messenger.com/t/1',
  'https://discord.com/channels/1',
  'https://discord.gg/abc',
  'https://app.slack.com/client/T1',
  'https://teams.microsoft.com/l/chat',
  'https://teams.live.com/v2/',
  'https://www.google.com/search?q=jobs',
  'http://www.google.com/search?q=jobs',
  'https://www.google.co.in/search?q=jobs',
  'https://www.google.co.uk/search?q=jobs',
  'https://www.google.de/search?q=jobs',
  'https://www.google.fr/search?q=jobs',
  'https://www.google.ca/search?q=jobs',
  'https://www.google.com.au/search?q=jobs',
  'https://www.google.ae/search?q=jobs',
  'https://www.google.com.sg/search?q=jobs',
  'http://mail.google.com/mail/u/0/',
  'https://www.google.com/maps/place/x',
  'https://www.bing.com/search?q=jobs',
  'https://www.bing.com/maps',
  'https://duckduckgo.com/?q=jobs',
  'https://html.duckduckgo.com/html/?q=jobs',
  'https://chatgpt.com/c/1',
  'https://gemini.google.com/app',
  'https://claude.ai/chat/1',
  'https://careers.google.com/jobs/results/',
  'https://www.naukri.com/job-listings-1',
  'https://example.com/careers',
  'http://example.com/careers',
  'https://www.linkedin.com.evil.example/jobs',
  'https://notlinkedin.com/jobs',
  'chrome://extensions',
  'not a url',
]

describe('web scan sites', () => {
  it('isWebScanned agrees with the Chrome match patterns for every sample address', () => {
    for (const url of URLS) {
      expect(isWebScanned(url), url).toBe(agreesWithPatterns(url))
    }
  })

  it('scans ordinary websites and skips LinkedIn, JobVault and the private and result pages', () => {
    for (const url of [
      'https://www.naukri.com/job-listings-1',
      'https://example.com/careers',
      'http://example.com/careers',
      'https://careers.google.com/jobs/results/',
      'https://www.google.com/maps/place/x',
      'https://www.linkedin.com.evil.example/jobs',
    ]) {
      expect(isWebScanned(url), url).toBe(true)
    }
    for (const url of [
      'https://www.linkedin.com/feed/',
      'http://localhost:5173/pending',
      'https://mail.google.com/mail/u/0/',
      'http://mail.google.com/mail/u/0/',
      'https://docs.google.com/document/d/1',
      'https://drive.google.com/drive/folders/1',
      'https://outlook.live.com/mail/',
      'https://outlook.office.com/mail/',
      'https://outlook.office365.com/mail/',
      'https://mail.yahoo.com/',
      'https://mail.proton.me/u/0/inbox',
      'https://web.whatsapp.com/',
      'https://web.telegram.org/a/',
      'https://www.messenger.com/t/1',
      'https://discord.com/channels/1',
      'https://app.slack.com/client/T1',
      'https://teams.microsoft.com/l/chat',
      'https://teams.live.com/v2/',
      'https://www.google.com/search?q=jobs',
      'https://www.google.co.in/search?q=jobs',
      'https://www.bing.com/search?q=jobs',
      'https://duckduckgo.com/?q=jobs',
      'https://chatgpt.com/c/1',
      'https://gemini.google.com/app',
      'https://claude.ai/chat/1',
      'chrome://extensions',
    ]) {
      expect(isWebScanned(url), url).toBe(false)
    }
  })

  it('uses the two host permissions and drops LinkedIn along with JobVault itself', () => {
    expect([...WEB_HOST_PERMISSIONS]).toEqual(['https://*/*', 'http://*/*'])
    expect(WEB_EXCLUDED_MATCHES).toContain('https://www.linkedin.com/*')
    expect(WEB_EXCLUDED_MATCHES).toContain('http://localhost/*')
  })
})
