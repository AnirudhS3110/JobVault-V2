import { isIP } from 'node:net';
import { isPublicIpAddress } from './ip-address.js';

/**
 * The first line of defence for URL extraction (docs/DECISIONS.md J1, J6): which URLs may be
 * submitted and, later, followed. It is pure: it does no DNS and no network access. The worker
 * adds DNS validation (`guarded-dns.ts`) on top of it.
 */

/**
 * Sites we do not extract from automatically (V1 decision J1). `EXTRACTION_BLOCKED_DOMAINS` can
 * only add to the list. The one exception is `allowLinkedIn` (decision Y), which admits LinkedIn
 * job and post pages, and links on `lnkd.in`, LinkedIn's short-link domain.
 */
export const BUILT_IN_RESTRICTED_DOMAINS = ['linkedin.com', 'lnkd.in'] as const;

const DEFAULT_ALLOWED_PORTS: ReadonlySet<string> = new Set(['80', '443']);

export type UrlRejectionReason =
  | 'INVALID_URL'
  | 'UNSAFE_SCHEME'
  | 'HAS_CREDENTIALS'
  | 'PORT_NOT_ALLOWED'
  | 'BLOCKED_HOSTNAME'
  | 'NON_PUBLIC_ADDRESS'
  | 'SITE_RESTRICTED';

export type UrlCheck =
  /**
   * `site` is set only for an admitted LinkedIn page or short link, whose `url` is then the
   * canonical one. A short link says nothing about where it leads: that has to be checked too.
   */
  | { ok: true; url: URL; hostname: string; site?: 'linkedin' | 'linkedin-short' }
  | { ok: false; reason: UrlRejectionReason };

export interface UrlGuardOptions {
  /** Domains to refuse in addition to the built-in list. Subdomains are included. */
  extraRestrictedDomains?: readonly string[];
  /** Ports that may be contacted. Defaults to 80 and 443; tests that use a local server widen it. */
  allowedPorts?: ReadonlySet<string>;
  /** Admit LinkedIn job and post pages, and lnkd.in links. Only the Chrome reader may open them. */
  allowLinkedIn?: boolean;
  /**
   * Let linkedin.com and its subdomains through the built-in list, whatever the path. Used by the
   * Chrome reader's proxy for a LinkedIn task. lnkd.in stays refused; extra domains still win.
   */
  allowLinkedInHosts?: boolean;
}

/** Lower-case host name without IPv6 brackets or a trailing dot. */
function normalizeHostname(hostname: string): string {
  const lower = hostname.toLowerCase();
  const unbracketed = lower.startsWith('[') && lower.endsWith(']') ? lower.slice(1, -1) : lower;
  return unbracketed.endsWith('.') ? unbracketed.slice(0, -1) : unbracketed;
}

function isWithinDomain(host: string, domains: readonly string[]): boolean {
  return domains.some((domain) => host === domain || host.endsWith(`.${domain}`));
}

/** True if the host is, or is a subdomain of, a built-in or configured restricted domain. */
export function isRestrictedDomain(hostname: string, extraDomains: readonly string[] = []): boolean {
  return isWithinDomain(normalizeHostname(hostname), [...BUILT_IN_RESTRICTED_DOMAINS, ...extraDomains]);
}

/** True for LinkedIn's own hosts (any subdomain) and its lnkd.in short links. */
export function isLinkedInHost(hostname: string): boolean {
  return isWithinDomain(normalizeHostname(hostname), ['linkedin.com', 'lnkd.in']);
}

/** LinkedIn serves the same pages on `www` and on two-letter country hosts such as `in`. */
const LINKEDIN_HOST = /^((www|[a-z]{2})\.)?linkedin\.com$/;
const LINKEDIN_JOB_PATH = /^\/jobs\/view\/(?:[^/]+-)?(\d+)\/?$/;
const LINKEDIN_JOB_LIST_PATH = /^\/jobs(\/(search|collections\/[^/]+))?\/?$/;
const LINKEDIN_POST_PATH = /^\/posts\/([^/]+)\/?$/;
const LINKEDIN_UPDATE_PATH =
  /^\/feed\/update\/urn(?::|%3A)li(?::|%3A)(activity|ugcPost|share)(?::|%3A)(\d+)\/?$/i;

/**
 * The canonical URL of a public LinkedIn job or post page, or null for anything else. Tracking
 * parameters and country hosts are dropped, so one page always has one URL.
 */
export function classifyLinkedInUrl(url: URL): URL | null {
  if (url.protocol !== 'https:' || url.port !== '' || !LINKEDIN_HOST.test(normalizeHostname(url.hostname))) {
    return null;
  }
  const selectedJob = LINKEDIN_JOB_LIST_PATH.test(url.pathname) ? url.searchParams.get('currentJobId') : null;
  const jobId = LINKEDIN_JOB_PATH.exec(url.pathname)?.[1] ?? (/^\d+$/.test(selectedJob ?? '') ? selectedJob : null);
  if (jobId) {
    return new URL(`https://www.linkedin.com/jobs/view/${jobId}`);
  }
  const postSlug = LINKEDIN_POST_PATH.exec(url.pathname)?.[1];
  if (postSlug) {
    return new URL(`https://www.linkedin.com/posts/${postSlug}`);
  }
  const updateMatch = LINKEDIN_UPDATE_PATH.exec(url.pathname);
  if (!updateMatch) {
    return null;
  }
  const [, rawKind = '', activityId = ''] = updateMatch;
  const kind = rawKind.toLowerCase() === 'ugcpost' ? 'ugcPost' : rawKind.toLowerCase();
  return new URL(`https://www.linkedin.com/feed/update/urn:li:${kind}:${activityId}`);
}

const SHORT_LINK_PATH = /^\/(?:p\/)?[\w-]+\/?$/;

/** The lnkd.in link without its query, or null for anything else. */
function classifyShortLink(url: URL, allowedPorts: ReadonlySet<string>): URL | null {
  const isShortLink =
    url.protocol === 'https:' &&
    (url.port === '' || allowedPorts.has(url.port)) &&
    normalizeHostname(url.hostname) === 'lnkd.in' &&
    SHORT_LINK_PATH.test(url.pathname);
  return isShortLink ? new URL(url.pathname, url.origin) : null;
}

/** Names that can only refer to this machine or a private network. */
function isBlockedHostname(host: string): boolean {
  return (
    !host.includes('.') || // a single label ("intranet", "db") is a local name
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  );
}

/**
 * Checks a submitted or redirected URL: scheme, credentials, restricted domains, port, and host
 * names or literal IP addresses that are never public. The WHATWG URL parser first turns
 * decimal, hex, octal and short IPv4 forms (such as `2130706433` or `127.1`) into dotted form,
 * so those are judged as the addresses they really are.
 */
export function checkUrl(rawUrl: string, options: UrlGuardOptions = {}): UrlCheck {
  let url: URL;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    return { ok: false, reason: 'INVALID_URL' };
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { ok: false, reason: 'UNSAFE_SCHEME' };
  }
  if (url.username !== '' || url.password !== '') {
    return { ok: false, reason: 'HAS_CREDENTIALS' };
  }

  const hostname = normalizeHostname(url.hostname);
  if (hostname === '') {
    return { ok: false, reason: 'INVALID_URL' };
  }
  const allowedPorts = options.allowedPorts ?? DEFAULT_ALLOWED_PORTS;
  // A domain the operator blocked stays blocked, LinkedIn included.
  if (options.allowLinkedIn && !isWithinDomain(hostname, options.extraRestrictedDomains ?? [])) {
    const linkedInUrl = classifyLinkedInUrl(url);
    if (linkedInUrl) {
      return { ok: true, url: linkedInUrl, hostname: linkedInUrl.hostname, site: 'linkedin' };
    }
    const shortLink = classifyShortLink(url, allowedPorts);
    if (shortLink) {
      return { ok: true, url: shortLink, hostname, site: 'linkedin-short' };
    }
  }
  const extraRestricted = isWithinDomain(hostname, options.extraRestrictedDomains ?? []);
  const linkedInHostAllowed = options.allowLinkedInHosts === true && isWithinDomain(hostname, ['linkedin.com']);
  if (extraRestricted || (isRestrictedDomain(hostname) && !linkedInHostAllowed)) {
    return { ok: false, reason: 'SITE_RESTRICTED' };
  }

  // An empty port means the scheme's default (80 or 443), which is allowed.
  if (url.port !== '' && !allowedPorts.has(url.port)) {
    return { ok: false, reason: 'PORT_NOT_ALLOWED' };
  }

  if (isIP(hostname) !== 0) {
    return isPublicIpAddress(hostname) ? { ok: true, url, hostname } : { ok: false, reason: 'NON_PUBLIC_ADDRESS' };
  }
  if (isBlockedHostname(hostname)) {
    return { ok: false, reason: 'BLOCKED_HOSTNAME' };
  }
  return { ok: true, url, hostname };
}

const DOMAIN_PATTERN = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

/**
 * Parses the comma-separated `EXTRACTION_BLOCKED_DOMAINS` value. Entries are lower-cased and a
 * leading `*.` or `.` and a trailing dot are removed. An invalid entry throws, because silently
 * dropping a restriction would weaken it.
 */
export function parseRestrictedDomainList(value: string | undefined): string[] {
  const domains = new Set<string>();
  for (const entry of (value ?? '').split(',')) {
    const cleaned = entry
      .trim()
      .toLowerCase()
      .replace(/^\*?\./, '')
      .replace(/\.$/, '');
    if (cleaned === '') {
      continue;
    }
    if (!DOMAIN_PATTERN.test(cleaned)) {
      throw new Error(`Invalid restricted domain in EXTRACTION_BLOCKED_DOMAINS: "${entry.trim()}"`);
    }
    domains.add(cleaned);
  }
  return [...domains];
}
