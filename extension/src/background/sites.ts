import { appHostPermission, WEB_HOST_PERMISSIONS } from '../manifest'

const GOOGLE_SEARCH_TLDS = ['.com', '.co.in', '.co.uk', '.de', '.fr', '.ca', '.com.au', '.ae', '.com.sg'] as const

function httpAndHttps(hostAndPath: string): string[] {
  return [`https://${hostAndPath}`, `http://${hostAndPath}`]
}

/** Content-script match patterns the web script must never run on (design: Where it does not scan). */
export const WEB_EXCLUDED_MATCHES: readonly string[] = [
  ...httpAndHttps('www.linkedin.com/*'),
  appHostPermission(__JOBVAULT_URL__),
  ...httpAndHttps('mail.google.com/*'),
  ...httpAndHttps('docs.google.com/*'),
  ...httpAndHttps('drive.google.com/*'),
  ...httpAndHttps('outlook.live.com/*'),
  ...httpAndHttps('outlook.office.com/*'),
  ...httpAndHttps('outlook.office365.com/*'),
  ...httpAndHttps('mail.yahoo.com/*'),
  ...httpAndHttps('mail.proton.me/*'),
  ...httpAndHttps('web.whatsapp.com/*'),
  ...httpAndHttps('web.telegram.org/*'),
  ...httpAndHttps('www.messenger.com/*'),
  ...httpAndHttps('*.discord.com/*'),
  ...httpAndHttps('app.slack.com/*'),
  ...httpAndHttps('teams.microsoft.com/*'),
  ...httpAndHttps('teams.live.com/*'),
  ...GOOGLE_SEARCH_TLDS.flatMap((tld) => httpAndHttps(`www.google${tld}/search*`)),
  ...httpAndHttps('www.bing.com/search*'),
  ...httpAndHttps('*.duckduckgo.com/*'),
  ...httpAndHttps('chatgpt.com/*'),
  ...httpAndHttps('gemini.google.com/*'),
  ...httpAndHttps('claude.ai/*'),
]

interface CompiledPattern {
  scheme: '*' | 'http' | 'https'
  host: string
  path: RegExp
}

function compile(pattern: string): CompiledPattern {
  const match = /^(\*|https?):\/\/([^/]*)(\/.*)$/.exec(pattern)
  if (!match?.[1] || !match[2] || !match[3]) {
    throw new Error(`Invalid match pattern: ${pattern}`)
  }
  const scheme = match[1] as CompiledPattern['scheme']
  const path = match[3]
    .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*')
  return { scheme, host: match[2], path: new RegExp(`^${path}$`) }
}

function matchesPattern(url: URL, pattern: CompiledPattern): boolean {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false
  if (pattern.scheme !== '*' && url.protocol !== `${pattern.scheme}:`) return false
  const hostname = url.hostname.toLowerCase()
  if (pattern.host !== '*') {
    if (pattern.host.startsWith('*.')) {
      const base = pattern.host.slice(2).toLowerCase()
      if (hostname !== base && !hostname.endsWith(`.${base}`)) return false
    } else if (hostname !== pattern.host.toLowerCase()) {
      return false
    }
  }
  return pattern.path.test(`${url.pathname}${url.search}`)
}

const SCANNED_PATTERNS = WEB_HOST_PERMISSIONS.map((pattern) => compile(pattern))
const EXCLUDED_PATTERNS = WEB_EXCLUDED_MATCHES.map((pattern) => compile(pattern))

/** True when the web scanner content script should run on this address. */
export function isWebScanned(rawUrl: string): boolean {
  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    return false
  }
  return (
    SCANNED_PATTERNS.some((pattern) => matchesPattern(url, pattern)) &&
    !EXCLUDED_PATTERNS.some((pattern) => matchesPattern(url, pattern))
  )
}
