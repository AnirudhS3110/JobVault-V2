import type { QueryFilter } from 'mongoose';
import { Job, type IJob } from './job.model.js';
import { JOB_TYPES, WORK_MODES } from './job-facets.js';
import { buildSiteCondition, JOB_SITES, siteOf, type JobSite } from './job-sites.js';
import {
  DURATION_MONTHS,
  SALARY_BANDS,
  STIPEND_BANDS,
  type ExploreJobsQuery,
  type SalaryBand,
  type StipendBand,
} from './jobs.validation.js';

const MAX_SEARCH_TERMS = 5;
const SEARCH_FIELDS = ['title', 'company', 'location', 'skills', 'description'] as const;
const DAY_MS = 24 * 60 * 60 * 1000;
const LAKH = 100_000;
const MAX_TEXT_OPTIONS = 50;

type JobFilter = QueryFilter<IJob>;
type Section =
  | 'department'
  | 'workMode'
  | 'site'
  | 'location'
  | 'experience'
  | 'jobType'
  | 'salary'
  | 'stipend'
  | 'duration'
  | 'skill'
  | 'postedWithin'
  | 'openOnly';

export interface FilterOption {
  value: string;
  count: number;
}

export interface JobFiltersResult {
  department: FilterOption[];
  workMode: FilterOption[];
  site: FilterOption[];
  location: FilterOption[];
  experience: { count: number };
  jobType: FilterOption[];
  salary: FilterOption[];
  stipend: FilterOption[];
  duration: FilterOption[];
  skill: FilterOption[];
  postedWithin: FilterOption[];
  openOnly: { count: number };
}

interface BuildFiltersOptions {
  now?: Date;
}

// --- search ------------------------------------------------------------------------------------

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Every term must appear (case-insensitive substring) in at least one searchable field. */
export function buildSearchFilter(q: string | undefined): JobFilter {
  const terms = (q ?? '').split(/\s+/).filter(Boolean).slice(0, MAX_SEARCH_TERMS);
  if (terms.length === 0) {
    return {};
  }

  return {
    $and: terms.map((term) => {
      const pattern = new RegExp(escapeRegExp(term), 'i');
      return { $or: SEARCH_FIELDS.map((field) => ({ [field]: pattern })) };
    }),
  };
}

// --- pay bands ---------------------------------------------------------------------------------

const SALARY_RANGES: Record<SalaryBand, readonly [number, number | null]> = {
  '0-3': [0, 3 * LAKH],
  '3-6': [3 * LAKH, 6 * LAKH],
  '6-10': [6 * LAKH, 10 * LAKH],
  '10-15': [10 * LAKH, 15 * LAKH],
  '15-25': [15 * LAKH, 25 * LAKH],
  '25-50': [25 * LAKH, 50 * LAKH],
  '50+': [50 * LAKH, null],
};

const STIPEND_RANGES: Record<Exclude<StipendBand, 'UNPAID'>, readonly [number, number | null]> = {
  '0-10': [0, 10_000],
  '10-20': [10_000, 20_000],
  '20-30': [20_000, 30_000],
  '30+': [30_000, null],
};

export function matchesSalaryBand(
  min: number | null | undefined,
  max: number | null | undefined,
  band: SalaryBand,
): boolean {
  if (typeof min !== 'number' || typeof max !== 'number') {
    return false;
  }
  const [low, high] = SALARY_RANGES[band];
  const belowHigh = high === null || min < high;
  const aboveLow = max > low || min >= low;
  return belowHigh && aboveLow;
}

export function matchesStipendBand(
  min: number | null | undefined,
  max: number | null | undefined,
  band: StipendBand,
): boolean {
  if (typeof min !== 'number' || typeof max !== 'number') {
    return false;
  }
  if (band === 'UNPAID') {
    return min === 0 && max === 0;
  }
  if (max <= 0) {
    return false;
  }
  const [low, high] = STIPEND_RANGES[band];
  const belowHigh = high === null || min < high;
  const aboveLow = max > low || min >= low;
  return belowHigh && aboveLow;
}

function salaryBandCondition(band: SalaryBand): JobFilter {
  const [low, high] = SALARY_RANGES[band];
  const conditions: JobFilter[] = [
    { 'facets.salaryMin': { $gte: 0 } },
    { 'facets.salaryMax': { $gte: 0 } },
    {
      $or: [
        { 'facets.salaryMax': { $gt: low } },
        { 'facets.salaryMin': { $gte: low } },
      ],
    },
  ];
  if (high !== null) {
    conditions.push({ 'facets.salaryMin': { $lt: high } });
  }
  return { $and: conditions };
}

function stipendBandCondition(band: StipendBand): JobFilter {
  if (band === 'UNPAID') {
    return {
      $and: [{ 'facets.stipendMin': 0 }, { 'facets.stipendMax': 0 }],
    };
  }
  const [low, high] = STIPEND_RANGES[band];
  const conditions: JobFilter[] = [
    { 'facets.stipendMin': { $gte: 0 } },
    { 'facets.stipendMax': { $gt: 0 } },
    {
      $or: [
        { 'facets.stipendMax': { $gt: low } },
        { 'facets.stipendMin': { $gte: low } },
      ],
    },
  ];
  if (high !== null) {
    conditions.push({ 'facets.stipendMin': { $lt: high } });
  }
  return { $and: conditions };
}

// --- query to Mongo filter --------------------------------------------------------------------

function startOfUtcDay(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

function openClosingFilter(now: Date): JobFilter {
  return {
    $or: [{ closingDate: null }, { closingDate: { $gte: startOfUtcDay(now) } }],
  };
}

function exactCaseInsensitive(value: string): RegExp {
  return new RegExp(`^${escapeRegExp(value)}$`, 'i');
}

function buildSectionConditions(
  query: ExploreJobsQuery,
  now: Date,
): Partial<Record<Section, JobFilter>> {
  const conditions: Partial<Record<Section, JobFilter>> = {};

  if (query.department?.length) {
    conditions.department = { department: { $in: query.department } };
  }
  if (query.workMode?.length) {
    conditions.workMode = { 'facets.workModes': { $in: query.workMode } };
  }
  if (query.site?.length) {
    conditions.site = buildSiteCondition(query.site);
  }
  if (query.location?.length) {
    conditions.location = {
      'facets.cities': { $in: query.location.map(exactCaseInsensitive) },
    };
  }
  if (query.experience !== undefined) {
    conditions.experience = {
      $and: [
        { 'facets.experienceMin': { $lte: query.experience } },
        {
          $or: [
            { 'facets.experienceMax': null },
            { 'facets.experienceMax': { $gte: query.experience } },
          ],
        },
      ],
    };
  }
  if (query.jobType?.length) {
    conditions.jobType = { 'facets.jobTypes': { $in: query.jobType } };
  }
  if (query.salary?.length) {
    conditions.salary = { $or: query.salary.map(salaryBandCondition) };
  }
  if (query.stipend?.length) {
    conditions.stipend = { $or: query.stipend.map(stipendBandCondition) };
  }
  if (query.duration?.length) {
    conditions.duration = {
      $or: query.duration.map((option) => ({
        $and: [
          { 'facets.durationMin': { $lte: option } },
          { 'facets.durationMax': { $gte: option } },
        ],
      })),
    };
  }
  if (query.skill?.length) {
    conditions.skill = {
      'facets.skillKeys': { $in: query.skill.map((skill) => skill.toLowerCase()) },
    };
  }
  if (query.postedWithin !== undefined) {
    conditions.postedWithin = {
      createdAt: { $gte: new Date(now.getTime() - query.postedWithin * DAY_MS) },
    };
  }
  if (query.openOnly) {
    conditions.openOnly = openClosingFilter(now);
  }
  return conditions;
}

function filterFor(query: ExploreJobsQuery, now: Date, omit?: Section): JobFilter {
  const conditions: JobFilter[] = [{ visibility: 'PUBLIC', deletedAt: null }];
  const search = buildSearchFilter(query.q);
  if (Object.keys(search).length > 0) {
    conditions.push(search);
  }
  const sectionConditions = buildSectionConditions(query, now);
  for (const [section, condition] of Object.entries(sectionConditions) as [Section, JobFilter][]) {
    if (section !== omit) {
      conditions.push(condition);
    }
  }
  return conditions.length === 1 ? conditions[0]! : { $and: conditions };
}

export function buildExploreJobFilter(query: ExploreJobsQuery, now: Date = new Date()): JobFilter {
  return filterFor(query, now);
}

// --- filter option counting -------------------------------------------------------------------

function compareOptions(a: FilterOption, b: FilterOption): number {
  return (
    b.count - a.count ||
    a.value.localeCompare(b.value, undefined, { sensitivity: 'base' }) ||
    a.value.localeCompare(b.value)
  );
}

function fixedOptions(
  counts: ReadonlyMap<string, number>,
  order: readonly string[],
  chosen: readonly string[],
): FilterOption[] {
  const chosenSet = new Set(chosen);
  return order
    .map((value) => ({ value, count: counts.get(value) ?? 0 }))
    .filter((option) => option.count > 0 || chosenSet.has(option.value));
}

function capWithChosen(options: FilterOption[], chosenLower: ReadonlySet<string>): FilterOption[] {
  if (options.length <= MAX_TEXT_OPTIONS) {
    return options;
  }
  const top = options.slice(0, MAX_TEXT_OPTIONS);
  const extras = options
    .slice(MAX_TEXT_OPTIONS)
    .filter((option) => chosenLower.has(option.value.toLowerCase()));
  return [...top, ...extras];
}

async function countUnwound(filter: JobFilter, field: string): Promise<Map<string, number>> {
  const rows = await Job.aggregate<{ _id: string; count: number }>([
    { $match: filter },
    { $unwind: `$${field}` },
    { $group: { _id: `$${field}`, count: { $sum: 1 } } },
  ]);
  return new Map(
    rows
      .filter((row) => row._id !== null && row._id !== undefined)
      .map((row) => [String(row._id), row.count]),
  );
}

async function countDepartments(filter: JobFilter): Promise<Map<string, number>> {
  const rows = await Job.aggregate<{ _id: string; count: number }>([
    { $match: filter },
    { $match: { department: { $type: 'string' } } },
    { $group: { _id: '$department', count: { $sum: 1 } } },
  ]);
  return new Map(rows.map((row) => [row._id, row.count]));
}

async function countSites(filter: JobFilter): Promise<Map<JobSite, number>> {
  const rows = await Job.find(filter, 'sourceUrl').lean<{ sourceUrl: string | null }[]>();
  const counts = new Map<JobSite, number>();
  for (const row of rows) {
    const site = siteOf(row.sourceUrl);
    counts.set(site, (counts.get(site) ?? 0) + 1);
  }
  return counts;
}

interface DurationFacetRow {
  facets?: { durationMin?: number | null; durationMax?: number | null };
}

async function countDurations(filter: JobFilter): Promise<Map<string, number>> {
  const rows = await Job.find(filter, 'facets.durationMin facets.durationMax').lean<DurationFacetRow[]>();
  const counts = new Map<string, number>();
  for (const row of rows) {
    const min = row.facets?.durationMin;
    const max = row.facets?.durationMax;
    if (typeof min !== 'number' || typeof max !== 'number') {
      continue;
    }
    for (let month = 1; month <= 12; month += 1) {
      if (min <= month && month <= max) {
        const key = String(month);
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    }
  }
  return counts;
}

interface PayFacetRow {
  facets?: {
    salaryMin?: number | null;
    salaryMax?: number | null;
    stipendMin?: number | null;
    stipendMax?: number | null;
  };
}

async function countSalaryBands(filter: JobFilter): Promise<Map<string, number>> {
  const rows = await Job.find(filter, 'facets.salaryMin facets.salaryMax').lean<PayFacetRow[]>();
  const counts = new Map<string, number>();
  for (const row of rows) {
    const min = row.facets?.salaryMin;
    const max = row.facets?.salaryMax;
    for (const band of SALARY_BANDS) {
      if (matchesSalaryBand(min, max, band)) {
        counts.set(band, (counts.get(band) ?? 0) + 1);
      }
    }
  }
  return counts;
}

async function countStipendBands(filter: JobFilter): Promise<Map<string, number>> {
  const rows = await Job.find(filter, 'facets.stipendMin facets.stipendMax').lean<PayFacetRow[]>();
  const counts = new Map<string, number>();
  for (const row of rows) {
    const min = row.facets?.stipendMin;
    const max = row.facets?.stipendMax;
    for (const band of STIPEND_BANDS) {
      if (matchesStipendBand(min, max, band)) {
        counts.set(band, (counts.get(band) ?? 0) + 1);
      }
    }
  }
  return counts;
}

function combineFilters(filter: JobFilter, condition: JobFilter): JobFilter {
  return { $and: [filter, condition] };
}

async function countExperience(filter: JobFilter): Promise<number> {
  return Job.countDocuments(combineFilters(filter, { 'facets.experienceMin': { $gte: 0 } }));
}

async function countPostedWithin(filter: JobFilter, now: Date): Promise<Map<string, number>> {
  const days = ['1', '7', '30'] as const;
  const entries = await Promise.all(
    days.map(async (day) => {
      const threshold = new Date(now.getTime() - Number(day) * DAY_MS);
      const count = await Job.countDocuments(
        combineFilters(filter, { createdAt: { $gte: threshold } }),
      );
      return [day, count] as const;
    }),
  );
  return new Map(entries);
}

async function countOpen(filter: JobFilter, now: Date): Promise<number> {
  return Job.countDocuments(combineFilters(filter, openClosingFilter(now)));
}

function chooseSkillDisplay(spellings: readonly string[]): string {
  const score = (value: string): number => {
    const hasLower = /[a-z]/.test(value);
    const hasUpper = /[A-Z]/.test(value);
    if (hasLower && hasUpper) {
      return 0;
    }
    return hasUpper ? 1 : 2;
  };
  return [...spellings].sort((a, b) => score(a) - score(b) || (a < b ? -1 : a > b ? 1 : 0))[0]!;
}

/** Original spellings for display, keyed by lower-cased skill. */
async function loadSkillDisplayNames(): Promise<Map<string, string>> {
  const rows = await Job.aggregate<{ _id: string; spellings: string[] }>([
    { $match: { visibility: 'PUBLIC', deletedAt: null } },
    { $unwind: '$skills' },
    { $group: { _id: { $toLower: '$skills' }, spellings: { $addToSet: '$skills' } } },
  ]);
  const display = new Map<string, string>();
  for (const row of rows) {
    const spellings = row.spellings.filter((value) => typeof value === 'string' && value.trim() !== '');
    if (spellings.length > 0) {
      display.set(row._id, chooseSkillDisplay(spellings));
    }
  }
  return display;
}

function locationOptions(counts: ReadonlyMap<string, number>, chosen: readonly string[]): FilterOption[] {
  const chosenLower = new Set(chosen.map((value) => value.toLowerCase()));
  const byLower = new Map<string, { value: string; count: number }>();
  for (const [value, count] of counts) {
    const key = value.toLowerCase();
    const existing = byLower.get(key);
    if (existing) {
      existing.count += count;
    } else {
      byLower.set(key, { value, count });
    }
  }
  for (const value of chosen) {
    const key = value.toLowerCase();
    if (!byLower.has(key)) {
      byLower.set(key, { value, count: 0 });
    }
  }
  const options = [...byLower.entries()]
    .filter(([key, item]) => item.count > 0 || chosenLower.has(key))
    .map(([, item]) => ({ value: item.value, count: item.count }))
    .sort(compareOptions);
  return capWithChosen(options, chosenLower);
}

function skillOptions(
  counts: ReadonlyMap<string, number>,
  display: ReadonlyMap<string, string>,
  chosen: readonly string[],
): FilterOption[] {
  const chosenByLower = new Map<string, string>();
  for (const value of chosen) {
    const key = value.toLowerCase();
    if (!chosenByLower.has(key)) {
      chosenByLower.set(key, value);
    }
  }
  const entries = new Map<string, FilterOption>();
  for (const [key, count] of counts) {
    entries.set(key, {
      value: display.get(key) ?? chosenByLower.get(key) ?? key,
      count,
    });
  }
  for (const [key, value] of chosenByLower) {
    if (!entries.has(key)) {
      entries.set(key, { value: display.get(key) ?? value, count: 0 });
    }
  }
  const options = [...entries.entries()]
    .filter(([key, option]) => option.count > 0 || chosenByLower.has(key))
    .map(([, option]) => option)
    .sort(compareOptions);
  return capWithChosen(options, new Set(chosenByLower.keys()));
}

function departmentOptions(counts: ReadonlyMap<string, number>, chosen: readonly string[]): FilterOption[] {
  const chosenSet = new Set(chosen);
  return [...new Set([...counts.keys(), ...chosen])]
    .map((value) => ({ value, count: counts.get(value) ?? 0 }))
    .filter((option) => option.count > 0 || chosenSet.has(option.value))
    .sort(compareOptions);
}

export async function buildJobFilters(
  query: ExploreJobsQuery,
  options: BuildFiltersOptions = {},
): Promise<JobFiltersResult> {
  const now = options.now ?? new Date();

  const [
    departmentCounts,
    workModeCounts,
    siteCounts,
    locationCounts,
    jobTypeCounts,
    durationCounts,
    experienceCount,
    salaryCounts,
    stipendCounts,
    skillCounts,
    skillDisplay,
    postedCounts,
    openCount,
  ] = await Promise.all([
    countDepartments(filterFor(query, now, 'department')),
    countUnwound(filterFor(query, now, 'workMode'), 'facets.workModes'),
    countSites(filterFor(query, now, 'site')),
    countUnwound(filterFor(query, now, 'location'), 'facets.cities'),
    countUnwound(filterFor(query, now, 'jobType'), 'facets.jobTypes'),
    countDurations(filterFor(query, now, 'duration')),
    countExperience(filterFor(query, now, 'experience')),
    countSalaryBands(filterFor(query, now, 'salary')),
    countStipendBands(filterFor(query, now, 'stipend')),
    countUnwound(filterFor(query, now, 'skill'), 'facets.skillKeys'),
    loadSkillDisplayNames(),
    countPostedWithin(filterFor(query, now, 'postedWithin'), now),
    countOpen(filterFor(query, now, 'openOnly'), now),
  ]);

  return {
    department: departmentOptions(departmentCounts, query.department ?? []),
    workMode: fixedOptions(workModeCounts, WORK_MODES, query.workMode ?? []),
    site: fixedOptions(siteCounts, JOB_SITES, query.site ?? []),
    location: locationOptions(locationCounts, query.location ?? []),
    experience: { count: experienceCount },
    jobType: fixedOptions(jobTypeCounts, JOB_TYPES, query.jobType ?? []),
    salary: fixedOptions(salaryCounts, SALARY_BANDS, query.salary ?? []),
    stipend: fixedOptions(stipendCounts, STIPEND_BANDS, query.stipend ?? []),
    duration: fixedOptions(durationCounts, DURATION_MONTHS, (query.duration ?? []).map(String)),
    skill: skillOptions(skillCounts, skillDisplay, query.skill ?? []),
    postedWithin: fixedOptions(
      postedCounts,
      ['1', '7', '30'] as const,
      query.postedWithin === undefined ? [] : [String(query.postedWithin)],
    ),
    openOnly: { count: openCount },
  };
}
