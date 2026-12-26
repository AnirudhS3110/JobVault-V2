import type { QueryFilter } from 'mongoose';

/** The website codes, in the order the filter shows them. Labels live on the client. */
export const JOB_SITES = [
  'LINKEDIN',
  'NAUKRI',
  'INDEED',
  'INTERNSHALA',
  'UNSTOP',
  'FOUNDIT',
  'GLASSDOOR',
  'WELLFOUND',
  'INSTAHYRE',
  'CUTSHORT',
  'HIRIST',
  'OTHER',
] as const;
export type JobSite = (typeof JOB_SITES)[number];
type KnownSite = Exclude<JobSite, 'OTHER'>;

const SITE_DOMAINS: Record<KnownSite, readonly string[]> = {
  LINKEDIN: ['linkedin.com', 'lnkd.in'],
  NAUKRI: ['naukri.com'],
  INDEED: ['indeed.com', 'indeed.co.in'],
  INTERNSHALA: ['internshala.com'],
  UNSTOP: ['unstop.com'],
  FOUNDIT: ['foundit.in', 'foundit.com', 'monsterindia.com'],
  GLASSDOOR: ['glassdoor.com', 'glassdoor.co.in'],
  WELLFOUND: ['wellfound.com', 'angel.co'],
  INSTAHYRE: ['instahyre.com'],
  CUTSHORT: ['cutshort.io'],
  HIRIST: ['hirist.com', 'hirist.tech'],
};

function anchoredDomainPattern(domain: string): RegExp {
  const escaped = domain.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`^https?://(?:[a-z0-9-]+\\.)*${escaped}(?::\\d+)?(?:[/?#]|$)`, 'i');
}

/**
 * The one set of patterns for both siteOf and the database condition: the host (or a
 * subdomain of it), optional port, then `/`, `?`, `#` or the end of the address.
 */
const SITE_PATTERNS: Record<KnownSite, readonly RegExp[]> = {
  LINKEDIN: SITE_DOMAINS.LINKEDIN.map(anchoredDomainPattern),
  NAUKRI: SITE_DOMAINS.NAUKRI.map(anchoredDomainPattern),
  INDEED: SITE_DOMAINS.INDEED.map(anchoredDomainPattern),
  INTERNSHALA: SITE_DOMAINS.INTERNSHALA.map(anchoredDomainPattern),
  UNSTOP: SITE_DOMAINS.UNSTOP.map(anchoredDomainPattern),
  FOUNDIT: SITE_DOMAINS.FOUNDIT.map(anchoredDomainPattern),
  GLASSDOOR: SITE_DOMAINS.GLASSDOOR.map(anchoredDomainPattern),
  WELLFOUND: SITE_DOMAINS.WELLFOUND.map(anchoredDomainPattern),
  INSTAHYRE: SITE_DOMAINS.INSTAHYRE.map(anchoredDomainPattern),
  CUTSHORT: SITE_DOMAINS.CUTSHORT.map(anchoredDomainPattern),
  HIRIST: SITE_DOMAINS.HIRIST.map(anchoredDomainPattern),
};

const KNOWN_SITE_REGEXES: readonly RegExp[] = JOB_SITES.flatMap((site) =>
  site === 'OTHER' ? [] : [...SITE_PATTERNS[site]],
);

/** The website of a job's source address; OTHER when none of the known sites match (or null). */
export function siteOf(sourceUrl: string | null): JobSite {
  if (typeof sourceUrl !== 'string') {
    return 'OTHER';
  }
  for (const site of JOB_SITES) {
    if (site === 'OTHER') {
      continue;
    }
    if (SITE_PATTERNS[site].some((pattern) => pattern.test(sourceUrl))) {
      return site;
    }
  }
  return 'OTHER';
}

/**
 * The Mongo condition on `sourceUrl` for one or more website codes. Uses the same patterns as
 * siteOf. OTHER is the absence of every known site, including a null or missing sourceUrl.
 */
export function buildSiteCondition<T extends { sourceUrl?: string | null } = { sourceUrl?: string | null }>(
  sites: readonly JobSite[],
): QueryFilter<T> {
  const chosen = new Set(sites);
  if (chosen.size === 0) {
    return {};
  }
  const parts: QueryFilter<T>[] = [];
  if (chosen.has('OTHER')) {
    parts.push({ $nor: KNOWN_SITE_REGEXES.map((regex) => ({ sourceUrl: regex })) });
  }
  for (const site of JOB_SITES) {
    if (site === 'OTHER' || !chosen.has(site)) {
      continue;
    }
    const patterns = SITE_PATTERNS[site];
    const condition =
      patterns.length === 1
        ? { sourceUrl: patterns[0]! }
        : { $or: patterns.map((regex) => ({ sourceUrl: regex })) };
    parts.push(condition);
  }
  return parts.length === 1 ? parts[0]! : { $or: parts };
}
