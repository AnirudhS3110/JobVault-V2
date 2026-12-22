import type { Department } from '@/features/jobs/job-departments'
import type { JobType, SalaryBand, SortOption, StipendBand, WorkMode } from '@/features/jobs/explore-filters'

// The words of the jobs pages, in one place so the pages and their tests cannot drift apart.
// The unit is "job". Saving a job puts it in the tracker with the status Saved.

export const EXPLORE_TITLE = 'Explore jobs'
export const EXPLORE_DESCRIPTION = 'Public jobs shared by the community. Save the ones you want to follow.'

export const SEARCH_LABEL = 'Search jobs'
export const SEARCH_PLACEHOLDER = 'Title, company, place or skill'
export const SEARCH_MAX_LENGTH = 100
export const SEARCH_TERM_LIMIT = 5
export const SEARCH_LIMIT_HINT = `Only the first ${SEARCH_TERM_LIMIT} words are used. A job must match every one of them.`
export const CLEAR_SEARCH = 'Clear search'
export const CLEAR_SEARCH_BOX = 'Clear the search box'

export const RESULTS_LABEL = 'Jobs'
export const LOADING_JOBS_LABEL = 'Loading jobs'
export const LOAD_JOBS_ERROR_TITLE = "Couldn't load jobs"

export const NO_JOBS_TITLE = 'No public jobs yet'
export const NO_JOBS_DESCRIPTION = 'Jobs that people share publicly will appear here.'
export const NO_MATCH_TITLE = 'No jobs match your search'
export const NO_MATCH_DESCRIPTION = 'Try fewer words, or check the spelling. Search looks at title, company, place, skills and description.'
export const PAGE_BEYOND_END_TITLE = 'No jobs on this page'
export const PAGE_BEYOND_END_DESCRIPTION = 'The list is shorter than this page number.'
export const FIRST_PAGE = 'Go to first page'

export const SAVE = 'Save'
export const UNSAVE = 'Unsave'
export const OPEN_IN_TRACKER = 'Open in tracker'

export const UNSAVE_CONFIRM_TITLE = 'Remove this job from your tracker?'
export const unsaveConfirmDescription = (statusLabel: string) =>
  `This job is marked ${statusLabel} in your tracker. Removing it deletes that status and any notes and dates you added. This can't be undone.`
export const UNSAVE_CONFIRM_ACTION = 'Remove from tracker'

export const BACK_TO_EXPLORE = 'Back to Explore'
export const BACK_TO_FOR_YOU = 'Back to For you'
export const BACK_TO_TRACKER = 'Back to Tracker'
export const BACK_TO_CONTRIBUTIONS = 'Back to My contributions'
export const BACK_TO_COMMUNITY = 'Back to the community'
export const BACK_TO_CONTACTS = 'Back to HR contacts'
export const sharedInLabel = (communities: readonly { name: string }[]) => `Shared in ${communities.map(({ name }) => name).join(', ')}`
export const LOADING_JOB_LABEL = 'Loading the job'
export const LOAD_JOB_ERROR_TITLE = "Couldn't load this job"
export const NOT_AVAILABLE_TITLE = "This job isn't available"
export const NOT_AVAILABLE_DESCRIPTION = 'It may have been removed, made private by the person who shared it, shared in a community you are not in, or never existed.'
export const NO_DESCRIPTION = 'No description was provided.'

export const resultsSummary = (total: number, query: string) => {
  const count = `${total} ${total === 1 ? 'job' : 'jobs'}`
  return query ? `${count} matching “${query}”` : count
}

/** "1 - 20 of 214 jobs" (with the search when there is one). */
export const resultsRange = (page: number, limit: number, total: number, query: string) => {
  const start = (page - 1) * limit + 1
  const end = Math.min(page * limit, total)
  const count = `${total} ${total === 1 ? 'job' : 'jobs'}`
  return `${start} - ${end} of ${count}${query ? ` matching “${query}”` : ''}`
}

export const JOB_DEPARTMENT_LABELS: Record<Department, string> = {
  SOFTWARE_ENGINEERING: 'Software Engineering',
  DATA_AI: 'Data & AI',
  IT_INFRASTRUCTURE: 'IT & Infrastructure',
  CYBER_SECURITY: 'Cyber Security',
  QUALITY_ASSURANCE: 'Quality Assurance & Testing',
  HARDWARE_CORE_ENGINEERING: 'Hardware & Core Engineering',
  PRODUCT_MANAGEMENT: 'Product Management',
  DESIGN: 'Design & Creative',
  MARKETING: 'Marketing & Communications',
  SALES: 'Sales & Business Development',
  CUSTOMER_SUPPORT: 'Customer Support',
  FINANCE: 'Finance & Accounting',
  HUMAN_RESOURCES: 'Human Resources',
  OPERATIONS: 'Operations & Supply Chain',
  CONSULTING: 'Consulting',
  LEGAL: 'Legal & Compliance',
  HEALTHCARE: 'Healthcare & Life Sciences',
  EDUCATION: 'Teaching & Training',
  OTHER: 'Other',
}

export const WORK_MODE_LABELS: Record<WorkMode, string> = {
  REMOTE: 'Remote',
  HYBRID: 'Hybrid',
  ONSITE: 'On-site',
}

export const JOB_TYPE_LABELS: Record<JobType, string> = {
  FULL_TIME: 'Full-time',
  PART_TIME: 'Part-time',
  INTERNSHIP: 'Internship',
  CONTRACT: 'Contract',
}

export const SALARY_BAND_LABELS: Record<SalaryBand, string> = {
  '0-3': '₹0-3 LPA',
  '3-6': '₹3-6 LPA',
  '6-10': '₹6-10 LPA',
  '10-15': '₹10-15 LPA',
  '15-25': '₹15-25 LPA',
  '25-50': '₹25-50 LPA',
  '50+': '₹50+ LPA',
}

export const STIPEND_BAND_LABELS: Record<StipendBand, string> = {
  UNPAID: 'Unpaid',
  '0-10': '₹0-10k a month',
  '10-20': '₹10-20k a month',
  '20-30': '₹20-30k a month',
  '30+': '₹30k+ a month',
}

export const POSTED_WITHIN_LABELS: Record<string, string> = {
  '1': 'Last 24 hours',
  '7': 'Last 7 days',
  '30': 'Last 30 days',
}

export function durationOptionLabel(value: string): string {
  const months = Number(value)
  if (!Number.isSafeInteger(months)) return value
  return `${months} ${months === 1 ? 'month' : 'months'}`
}

export const SORT_BY_LABEL = 'Sort by'
export const SORT_LABELS: Record<SortOption, string> = { newest: 'Newest', closing: 'Closing soon' }

export const FILTERS_HEADING = 'All Filters'
export const FILTERS_SHEET_TITLE = 'Filters'
export const FILTERS_SHEET_DESCRIPTION = 'Narrow the list of jobs by department, place, skills and more.'
export const filtersButton = (count: number) => `Filters (${count})`
export const appliedLabel = (count: number) => `Applied (${count})`
export const CLEAR_ALL = 'Clear all'
export const CLEAR_ALL_FILTERS = 'Clear all filters'
export const HIDE_CLOSED_JOBS = 'Hide closed jobs'
export const VIEW_MORE = 'View more'
export const VIEW_LESS = 'View less'
export const ANY_TIME = 'Any time'
export const EXPERIENCE_ANY = 'Any'
export const EXPERIENCE_ZERO = '0 Yrs'
export const FILTERS_LOADING = 'Loading filters'
export const LOAD_FILTERS_ERROR_TITLE = "Couldn't load filters"
export const NO_FILTERS_TITLE = 'No jobs match these filters'
export const NO_FILTERS_DESCRIPTION = 'Try removing a filter or choosing a different one.'
export const FILTER_OPTIONS_VISIBLE = 4

export const FILTER_SECTION_TITLES = {
  department: 'Department',
  workMode: 'Work mode',
  experience: 'Experience',
  location: 'Location',
  jobType: 'Job type',
  salary: 'Salary',
  stipend: 'Stipend',
  duration: 'Duration',
  skill: 'Skills',
  postedWithin: 'Date posted',
} as const

export const experienceBubble = (value: number | null) => (value === null ? EXPERIENCE_ANY : `${value} Yrs`)
export const experienceValueText = (value: number | null) =>
  value === null ? EXPERIENCE_ANY : `${value} ${value === 1 ? 'year' : 'years'}`
