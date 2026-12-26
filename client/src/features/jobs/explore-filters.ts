import { isDepartment, JOB_DEPARTMENT_CODES, type Department } from '@/features/jobs/job-departments'
import { JOB_SITES, type JobSite } from '@/lib/job-sites'

export const WORK_MODE_VALUES = ['REMOTE', 'HYBRID', 'ONSITE'] as const
export type WorkMode = (typeof WORK_MODE_VALUES)[number]

export const JOB_TYPE_VALUES = ['FULL_TIME', 'PART_TIME', 'INTERNSHIP', 'CONTRACT'] as const
export type JobType = (typeof JOB_TYPE_VALUES)[number]

export const SALARY_BAND_VALUES = ['0-3', '3-6', '6-10', '10-15', '15-25', '25-50', '50+'] as const
export type SalaryBand = (typeof SALARY_BAND_VALUES)[number]

export const STIPEND_BAND_VALUES = ['UNPAID', '0-10', '10-20', '20-30', '30+'] as const
export type StipendBand = (typeof STIPEND_BAND_VALUES)[number]

export const POSTED_WITHIN_VALUES = ['1', '7', '30'] as const
export type PostedWithin = (typeof POSTED_WITHIN_VALUES)[number]

export const SORT_VALUES = ['newest', 'closing'] as const
export type SortOption = (typeof SORT_VALUES)[number]

export const EXPERIENCE_MIN = 0
export const EXPERIENCE_MAX = 20
/** The slider position after 20 years: "Any" (no experience filter). */
export const EXPERIENCE_ANY = EXPERIENCE_MAX + 1

export const DURATION_MIN = 1
export const DURATION_MAX = 12

export const FILTER_LIST_NAMES = ['department', 'workMode', 'site', 'location', 'jobType', 'salary', 'stipend', 'duration', 'skill'] as const
export type FilterListName = (typeof FILTER_LIST_NAMES)[number]

/** The filter values a list section can hold, by its API parameter name. */
export interface FilterListValues {
  department: Department[]
  workMode: WorkMode[]
  site: JobSite[]
  location: string[]
  jobType: JobType[]
  salary: SalaryBand[]
  stipend: StipendBand[]
  duration: number[]
  skill: string[]
}

/** The filters that narrow the list. Every field is left out when it is not set. */
export interface ExploreFilters {
  department?: readonly Department[]
  workMode?: readonly WorkMode[]
  site?: readonly JobSite[]
  location?: readonly string[]
  experience?: number
  jobType?: readonly JobType[]
  salary?: readonly SalaryBand[]
  stipend?: readonly StipendBand[]
  duration?: readonly number[]
  skill?: readonly string[]
  postedWithin?: PostedWithin
  openOnly?: true
  sort?: SortOption
}

/** Everything the Explore list query carries: the search and page, plus the active filters. */
export interface ExploreParams extends ExploreFilters {
  q: string
  page: number
}

/** The server refuses more values than this in one list. */
const MAX_LIST_VALUES = 20
const MAX_LOCATION_LENGTH = 80
const MAX_SKILL_LENGTH = 50

function isOneOf<T extends string>(values: readonly T[], value: string): value is T {
  return (values as readonly string[]).includes(value)
}

function uniqueStrings(values: readonly string[]): string[] {
  return [...new Set(values)]
}

function uniqueFold(values: readonly string[]): string[] {
  const seen = new Set<string>()
  return values.filter((value) => {
    const key = value.toLowerCase()
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

function parseList<T extends string>(params: URLSearchParams, name: string, allowed: readonly T[]): T[] | undefined {
  const values = uniqueStrings(params.getAll(name).filter((value) => isOneOf(allowed, value))) as T[]
  return values.length > 0 ? values : undefined
}

function parseDuration(params: URLSearchParams): number[] | undefined {
  const values: number[] = []
  for (const raw of params.getAll('duration')) {
    if (!/^\d+$/.test(raw)) continue
    const value = Number(raw)
    if (value < DURATION_MIN || value > DURATION_MAX || values.includes(value)) continue
    values.push(value)
  }
  return values.length > 0 ? values : undefined
}

function parseLocations(params: URLSearchParams): string[] | undefined {
  const values = uniqueFold(
    params
      .getAll('location')
      .map((value) => value.trim())
      .filter((value) => value.length > 0 && value.length <= MAX_LOCATION_LENGTH),
  )
  return values.length > 0 ? values : undefined
}

function parseSkills(params: URLSearchParams): string[] | undefined {
  const values = uniqueFold(
    params
      .getAll('skill')
      .filter((value) => value.trim().length > 0 && value.length <= MAX_SKILL_LENGTH),
  )
  return values.length > 0 ? values : undefined
}

function parseExperience(params: URLSearchParams): number | undefined {
  const raw = params.get('experience')
  if (raw === null || !/^\d+$/.test(raw)) return undefined
  const value = Number(raw)
  return value >= EXPERIENCE_MIN && value <= EXPERIENCE_MAX ? value : undefined
}

function parsePostedWithin(params: URLSearchParams): PostedWithin | undefined {
  const value = params.get('postedWithin')
  return value !== null && isOneOf(POSTED_WITHIN_VALUES, value) ? value : undefined
}

function parseSort(params: URLSearchParams): SortOption | undefined {
  const value = params.get('sort')
  return value === 'closing' ? 'closing' : undefined
}

/** The filters in the URL, under the API's names. Values this client does not know are left out, not sent. */
export function parseExploreFilters(params: URLSearchParams): ExploreFilters {
  const department = parseList(params, 'department', JOB_DEPARTMENT_CODES)?.filter(isDepartment)
  const workMode = parseList(params, 'workMode', WORK_MODE_VALUES)
  const site = parseList(params, 'site', JOB_SITES)
  const location = parseLocations(params)
  const experience = parseExperience(params)
  const jobType = parseList(params, 'jobType', JOB_TYPE_VALUES)
  const salary = parseList(params, 'salary', SALARY_BAND_VALUES)
  const stipend = parseList(params, 'stipend', STIPEND_BAND_VALUES)
  const duration = parseDuration(params)
  const skill = parseSkills(params)
  const postedWithin = parsePostedWithin(params)
  const openOnly = params.get('openOnly') === 'true' ? (true as const) : undefined
  const sort = parseSort(params)

  return {
    ...(department && department.length > 0 && { department }),
    ...(workMode && { workMode }),
    ...(site && { site }),
    ...(location && { location }),
    ...(experience !== undefined && { experience }),
    ...(jobType && { jobType }),
    ...(salary && { salary }),
    ...(stipend && { stipend }),
    ...(duration && { duration }),
    ...(skill && { skill }),
    ...(postedWithin && { postedWithin }),
    ...(openOnly && { openOnly }),
    ...(sort && { sort }),
  }
}

function appendList(target: URLSearchParams, name: string, values: readonly (string | number)[] | undefined): void {
  for (const value of (values ?? []).slice(0, MAX_LIST_VALUES)) target.append(name, String(value))
}

/** Adds the active filters to `target` as repeated keys without `[]`. */
export function appendExploreFilters(target: URLSearchParams, filters: ExploreFilters): void {
  appendList(target, 'department', filters.department)
  appendList(target, 'workMode', filters.workMode)
  appendList(target, 'site', filters.site)
  if (filters.experience !== undefined) target.set('experience', String(filters.experience))
  appendList(target, 'location', filters.location)
  appendList(target, 'jobType', filters.jobType)
  appendList(target, 'salary', filters.salary)
  appendList(target, 'stipend', filters.stipend)
  appendList(target, 'duration', filters.duration)
  appendList(target, 'skill', filters.skill)
  if (filters.postedWithin) target.set('postedWithin', filters.postedWithin)
  if (filters.openOnly) target.set('openOnly', 'true')
  if (filters.sort === 'closing') target.set('sort', 'closing')
}

/** How many choices the panel says are applied. Sorting is not a filter. */
export function activeFilterCount(filters: ExploreFilters): number {
  const lists = FILTER_LIST_NAMES.reduce((total, name) => total + (filters[name]?.length ?? 0), 0)
  return (
    lists +
    (filters.experience !== undefined ? 1 : 0) +
    (filters.postedWithin ? 1 : 0) +
    (filters.openOnly ? 1 : 0)
  )
}

/** Adds (or removes) one value in a list filter, keeping chosen options in their current order. */
export function withFilterValue<T extends string | number>(
  current: readonly T[] | undefined,
  value: T,
  selected: boolean,
): T[] | undefined {
  const isSame = (item: T) => String(item).toLowerCase() === String(value).toLowerCase()
  const list = current ?? []
  const next = selected ? (list.some(isSame) ? [...list] : [...list, value]) : list.filter((item) => !isSame(item))
  return next.length > 0 ? next : undefined
}
