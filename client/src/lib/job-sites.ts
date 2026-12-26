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
] as const
export type JobSite = (typeof JOB_SITES)[number]

export const SITE_LABELS: Record<JobSite, string> = {
  LINKEDIN: 'LinkedIn',
  NAUKRI: 'Naukri',
  INDEED: 'Indeed',
  INTERNSHALA: 'Internshala',
  UNSTOP: 'Unstop',
  FOUNDIT: 'Foundit',
  GLASSDOOR: 'Glassdoor',
  WELLFOUND: 'Wellfound',
  INSTAHYRE: 'Instahyre',
  CUTSHORT: 'Cutshort',
  HIRIST: 'Hirist',
  OTHER: 'Others',
}

export function isJobSite(value: unknown): value is JobSite {
  return typeof value === 'string' && (JOB_SITES as readonly string[]).includes(value)
}

export function normalizeJobSite(value: unknown): JobSite {
  return isJobSite(value) ? value : 'OTHER'
}
