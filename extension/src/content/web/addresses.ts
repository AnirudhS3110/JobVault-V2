/** Web-page addresses: cleaning and recognising the address of one job. */

const ROUTE_HASH_RE = /^#!?\//
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const UUID_PATH_RE =
  /^\/[^/]+\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/?$/i

const TRACKING_PARAMS = new Set([
  'gclid',
  'fbclid',
  'src',
  'sid',
  'xp',
  'px',
  'ref',
  'refid',
  'trk',
  'trackingid',
  'gh_src',
  'lever-source',
  'source',
  'from',
  'tk',
  'vjs',
  'msclkid',
  'yclid',
  'igshid',
  'mc_cid',
  'mc_eid',
])

/** Who or where the jobs belong to: fine before the job's part (`/companies/acme/jobs/123`), a list after it. */
const GROUP_TOKENS = new Set([
  'category',
  'categories',
  'location',
  'locations',
  'team',
  'teams',
  'company',
  'companies',
  'department',
  'departments',
])

const EXCLUDED_TOKENS = new Set([
  'search',
  'page',
  'login',
  'signin',
  'saved',
  'alerts',
  'alert',
  'blog',
  'blogs',
  'article',
  'articles',
  'salary',
  'salaries',
  'interview',
  'interviews',
  'tag',
  'tags',
])

const JOB_TOKENS = new Set([
  'job',
  'jobs',
  'career',
  'careers',
  'vacancy',
  'vacancies',
  'position',
  'positions',
  'opening',
  'openings',
  'opportunity',
  'opportunities',
  'internship',
  'internships',
  'requisition',
  'requisitions',
  'jobdetail',
  'jobdetails',
  'viewjob',
])

const LISTING_END_TOKENS = new Set(['job', 'jobs'])

const QUERY_JOB_KEYS = new Set([
  'gh_jid',
  'jobid',
  'job_id',
  'jid',
  'reqid',
  'requisitionid',
  'vacancyid',
])

const INDEED_HOST_RE = /(?:^|\.)indeed\.[a-z.]+$/i
const GLASSDOOR_HOST_RE = /(?:^|\.)glassdoor\.[a-z.]+$/i
const FOUNDIT_HOST_RE = /(?:^|\.)foundit\.[a-z.]+$/i
const MONSTER_HOST_RE = /(?:^|\.)monster\.[a-z.]+$/i
const ZOHO_HOST_RE = /(?:^|\.)zohorecruit\.[a-z.]+$/i
const DARWINBOX_HOST_RE = /(?:^|\.)darwinbox\.[a-z.]+$/i
const GREENHOUSE_BOARD_HOST_RE = /^(?:boards|job-boards)(?:\.[a-z]{2})?\.greenhouse\.io$/i

function hostIs(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`)
}

function withoutApply(pathname: string): string {
  const stripped = pathname.replace(/\/+(?:apply|application)\/?$/i, '')
  return stripped.startsWith('/') ? stripped : pathname
}

/** Tracking parameters are dropped; every other parameter is kept (job ids live in some of them). */
export function cleanAddress(href: string, base: string | URL = location.href): string | null {
  let url: URL
  try {
    url = new URL(href, base)
  } catch {
    return null
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
  if (url.username || url.password) return null
  const kept = new URLSearchParams()
  for (const [key, value] of url.searchParams) {
    if (key.toLowerCase().startsWith('utm_')) continue
    if (TRACKING_PARAMS.has(key.toLowerCase())) continue
    kept.append(key, value)
  }
  const query = kept.toString()
  const hash = ROUTE_HASH_RE.test(url.hash) ? url.hash : ''
  return `${url.origin}${url.pathname}${query ? `?${query}` : ''}${hash}`
}

interface PreparedAddress {
  url: URL
  address: string
}

function prepareAddress(href: string, base: string | URL): PreparedAddress | null {
  const clean = cleanAddress(href, base)
  if (!clean) return null
  const url = new URL(clean)
  const path = withoutApply(url.pathname)
  if (path === url.pathname) return { url, address: clean }
  const address = `${url.origin}${path}${url.search}${url.hash}`
  return { url: new URL(address), address }
}

interface SiteRule {
  hosts: (host: string) => boolean
  address: (url: URL) => string | null
}

const SITE_RULES: SiteRule[] = [
  {
    hosts: (host) => hostIs(host, 'naukri.com'),
    address: (url) =>
      /^\/job-listings-(?:[^/]*-)?\d+\/?$/.test(url.pathname) ? `${url.origin}${url.pathname}` : null,
  },
  {
    hosts: (host) => INDEED_HOST_RE.test(host),
    address: (url) => {
      const jk = url.searchParams.get('jk')
      return jk ? `${url.origin}/viewjob?jk=${encodeURIComponent(jk)}` : null
    },
  },
  {
    hosts: (host) => hostIs(host, 'internshala.com'),
    address: (url) => (/^\/(?:job|internship)\/detail\/./.test(url.pathname) ? url.href : null),
  },
  {
    hosts: (host) => FOUNDIT_HOST_RE.test(host) || MONSTER_HOST_RE.test(host) || hostIs(host, 'monsterindia.com'),
    address: (url) => (/^\/job\/(?:[^/]+-)?\d+\/?$/.test(url.pathname) ? url.href : null),
  },
  {
    hosts: (host) => GLASSDOOR_HOST_RE.test(host),
    address: (url) => {
      if (!url.pathname.includes('/job-listing/')) return null
      const jl = url.searchParams.get('jl')
      const query = jl ? `?${new URLSearchParams({ jl }).toString()}` : ''
      return `${url.origin}${url.pathname}${query}`
    },
  },
  {
    hosts: (host) => hostIs(host, 'wellfound.com'),
    address: (url) => (/^\/jobs\/\d+-[^/]+\/?$/.test(url.pathname) ? url.href : null),
  },
  {
    hosts: (host) => hostIs(host, 'instahyre.com'),
    address: (url) => (/^\/job-\d+-[^/]*\/?$/.test(url.pathname) ? url.href : null),
  },
  {
    hosts: (host) => hostIs(host, 'hirist.tech') || hostIs(host, 'iimjobs.com'),
    address: (url) => (/^\/j\/(?:[^/]+-)?\d+\/?$/.test(url.pathname) ? url.href : null),
  },
  {
    hosts: (host) => hostIs(host, 'cutshort.io'),
    address: (url) => (/^\/job\/./.test(url.pathname) ? url.href : null),
  },
  {
    hosts: (host) => hostIs(host, 'unstop.com'),
    address: (url) => (/^\/(?:jobs|internships)\/(?:[^/]+-)?\d+\/?$/.test(url.pathname) ? url.href : null),
  },
  {
    hosts: (host) => GREENHOUSE_BOARD_HOST_RE.test(host),
    address: (url) => {
      if (/^\/[^/]+\/jobs\/\d+\/?$/.test(url.pathname)) return url.href
      if (/^\/embed\/job_app\/?$/.test(url.pathname) && url.searchParams.get('token')) return url.href
      return null
    },
  },
  {
    hosts: (host) => hostIs(host, 'jobs.lever.co'),
    address: (url) => (UUID_PATH_RE.test(url.pathname) ? url.href : null),
  },
  {
    hosts: (host) => hostIs(host, 'jobs.ashbyhq.com'),
    address: (url) => (UUID_PATH_RE.test(url.pathname) ? url.href : null),
  },
  {
    hosts: (host) => hostIs(host, 'apply.workable.com'),
    address: (url) => (/^\/[^/]+\/j\/[A-Za-z0-9][A-Za-z0-9_-]*\/?$/.test(url.pathname) ? url.href : null),
  },
  {
    hosts: (host) => host.endsWith('.myworkdayjobs.com'),
    address: (url) => (url.pathname.includes('/job/') ? url.href : null),
  },
  {
    hosts: (host) => hostIs(host, 'jobs.smartrecruiters.com'),
    address: (url) => (/^\/[^/]+\/\d+(?:-[^/]+)?\/?$/.test(url.pathname) ? url.href : null),
  },
  {
    hosts: (host) => host.endsWith('.recruitee.com'),
    address: (url) => (/^\/o\/[^/]+\/?$/.test(url.pathname) ? url.href : null),
  },
  {
    hosts: (host) => host.endsWith('.teamtailor.com'),
    address: (url) => (/^\/jobs\/\d+(?:-[^/]+)?\/?$/.test(url.pathname) ? url.href : null),
  },
  {
    hosts: (host) => host.endsWith('.bamboohr.com'),
    address: (url) => (/^\/careers\/\d+\/?$/.test(url.pathname) ? url.href : null),
  },
  {
    hosts: (host) => ZOHO_HOST_RE.test(host),
    address: (url) =>
      /^\/jobs\/Careers\/\d+(?:\/[^/]+)?\/?$/i.test(url.pathname) ? url.href : null,
  },
  {
    hosts: (host) => host.endsWith('.breezy.hr'),
    address: (url) => (/^\/p\/[^/]+\/?$/.test(url.pathname) ? url.href : null),
  },
  {
    hosts: (host) => host.endsWith('.keka.com') || DARWINBOX_HOST_RE.test(host),
    address: (url) =>
      /(?:^|\/)(?:jobdetails|job-details|jobs?)\/[^/]+\/?$/i.test(url.pathname) ? url.href : null,
  },
]

function tokensOf(segment: string): string[] {
  return segment.toLowerCase().split(/[^a-z0-9]+/).filter((token) => token.length > 0)
}

function isListingLike(tokens: string[]): boolean {
  if (tokens.length < 2) return false
  if (!tokens.some((token) => JOB_TOKENS.has(token))) return false
  if (tokens.includes('in')) return true
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index]
    if (!token || !LISTING_END_TOKENS.has(token)) continue
    if (tokens.slice(0, index).some((previous) => !JOB_TOKENS.has(previous))) return true
  }
  return false
}

interface GeneralMatch {
  slugOnly: boolean
  weak: boolean
}

function matchGeneral(url: URL): GeneralMatch | null {
  const rawSegments = url.pathname.split('/').filter((segment) => segment.length > 0)
  const segments = rawSegments.map((segment) => tokensOf(segment))

  for (const tokens of segments) {
    if (tokens.some((token) => EXCLUDED_TOKENS.has(token))) return null
    if (isListingLike(tokens)) return null
  }

  const hasQueryId = Array.from(url.searchParams.keys()).some((key) =>
    QUERY_JOB_KEYS.has(key.toLowerCase()),
  )

  let jobIndex = -1
  for (let index = 0; index < segments.length; index += 1) {
    const tokens = segments[index]
    if (tokens?.some((token) => JOB_TOKENS.has(token))) {
      jobIndex = index
      break
    }
  }
  if (jobIndex === -1) return hasQueryId ? { slugOnly: false, weak: false } : null
  if (segments.slice(jobIndex).some((tokens) => tokens.some((token) => GROUP_TOKENS.has(token)))) return null

  let numbered = false
  let slug = false
  let shortSlug = false
  for (let index = jobIndex + 1; index < rawSegments.length; index += 1) {
    const segment = rawSegments[index] ?? ''
    if (UUID_RE.test(segment) || /\d{3,}/.test(segment)) {
      numbered = true
    } else if ((segment.match(/-/g)?.length ?? 0) >= 2) {
      slug = true
    } else if (index === rawSegments.length - 1 && segment.includes('-')) {
      shortSlug = true
    }
  }
  if (hasQueryId || numbered) return { slugOnly: false, weak: false }
  if (slug) return { slugOnly: true, weak: false }
  if (shortSlug) return { slugOnly: true, weak: true }
  return null
}

export interface JobAddressMatch {
  address: string
  /** Matched only because the item is a slug with hyphens, not a number, UUID or query id. */
  slugOnly: boolean
  /** The slug is only two words (`/careers/product-designer`): a job only when its title names a role. */
  weak: boolean
}

export function jobAddressMatch(href: string, base: string | URL = location.href): JobAddressMatch | null {
  const prepared = prepareAddress(href, base)
  if (!prepared) return null
  const { url, address } = prepared
  const host = url.hostname.toLowerCase()
  let knownSite = false
  for (const rule of SITE_RULES) {
    if (!rule.hosts(host)) continue
    knownSite = true
    const siteAddress = rule.address(url)
    if (siteAddress) return { address: siteAddress, slugOnly: false, weak: false }
    break
  }
  const general = matchGeneral(url)
  // On a known job site, words alone are a category: `/internships/marketing-internship/`.
  if (!general || (knownSite && general.slugOnly)) return null
  return { address, slugOnly: general.slugOnly, weak: general.weak }
}

/** The address of one job, when the address alone says so. */
export function jobAddress(href: string, base: string | URL = location.href): string | null {
  const match = jobAddressMatch(href, base)
  return match && !match.weak ? match.address : null
}

const JOB_SYSTEM_DOMAINS = [
  'greenhouse.io',
  'lever.co',
  'ashbyhq.com',
  'workable.com',
  'smartrecruiters.com',
  'myworkdayjobs.com',
  'workday.com',
  'recruitee.com',
  'teamtailor.com',
  'bamboohr.com',
  'breezy.hr',
  'keka.com',
  'freshteam.com',
  'jobvite.com',
  'icims.com',
]

export function isJobSystem(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '')
  if (JOB_SYSTEM_DOMAINS.some((domain) => host === domain || host.endsWith(`.${domain}`))) return true
  return ZOHO_HOST_RE.test(host) || DARWINBOX_HOST_RE.test(host)
}
