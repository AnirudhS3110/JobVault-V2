import { Types } from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from '../../test/database.js';
import { Job, type IJob } from './job.model.js';
import { buildExploreJobFilter, buildJobFilters, matchesSalaryBand, matchesStipendBand } from './job-filters.js';
import { exploreJobsQuerySchema, type ExploreJobsQuery } from './jobs.validation.js';
import { deriveJobFacets } from './job-facets.js';
import { Job as JobModel } from './job.model.js';

const NOW = new Date('2026-12-22T12:00:00.000Z');
const userId = new Types.ObjectId();

function query(input: Record<string, unknown> = {}): ExploreJobsQuery {
  return exploreJobsQuerySchema.parse(input);
}

function jobFields(overrides: Partial<IJob> & Partial<Parameters<typeof deriveJobFacets>[0]> = {}): Partial<IJob> {
  const source = {
    title: overrides.title ?? 'Backend Engineer',
    location: overrides.location ?? null,
    employmentType: overrides.employmentType ?? null,
    experience: overrides.experience ?? null,
    salary: overrides.salary ?? null,
    internshipDuration: overrides.internshipDuration ?? null,
    skills: overrides.skills ?? [],
  };
  return {
    title: source.title,
    company: 'Acme',
    sourceUrl: 'https://example.com/job',
    visibility: 'PUBLIC',
    createdBy: userId,
    department: null,
    location: source.location,
    employmentType: source.employmentType,
    experience: source.experience,
    salary: source.salary,
    internshipDuration: source.internshipDuration,
    skills: source.skills,
    closingDate: null,
    deletedAt: null,
    ...overrides,
    facets: overrides.facets ?? deriveJobFacets(source),
  };
}

async function seed(overrides: Parameters<typeof jobFields>[0] = {}) {
  return Job.create(jobFields(overrides));
}

async function idsFor(input: Record<string, unknown>): Promise<string[]> {
  const docs = await Job.find(buildExploreJobFilter(query(input), NOW)).sort({ _id: 1 }).lean();
  return docs.map((doc) => doc._id.toString()).sort();
}

beforeAll(async () => {
  await startTestDatabase();
  await Promise.all([Job.init()]);
});
afterAll(stopTestDatabase);
beforeEach(clearTestDatabase);

describe('buildExploreJobFilter', () => {
  it('keeps only PUBLIC, non-deleted jobs', async () => {
    const pub = await seed({ title: 'pub' });
    await seed({ title: 'priv', visibility: 'PRIVATE' });
    await seed({ title: 'comm', visibility: 'COMMUNITY' });
    await seed({ title: 'gone', deletedAt: new Date() });

    expect(await idsFor({})).toEqual([pub.id]);
  });

  it('ORs values in one list and ANDs different parameters', async () => {
    const a = await seed({ department: 'DESIGN', location: 'Remote' });
    const b = await seed({ department: 'SALES', location: 'Remote' });
    await seed({ department: 'DESIGN', location: 'On-site' });
    await seed({ department: 'SALES', location: 'On-site' });

    expect(await idsFor({ department: ['DESIGN', 'SALES'], workMode: ['REMOTE'] })).toEqual(
      [a.id, b.id].sort(),
    );
  });

  it('filters location case-insensitively and matches regex characters literally', async () => {
    const pune = await seed({ location: 'Pune' });
    const puneWildcard = await seed({ location: 'Pune.*' });

    expect(await idsFor({ location: ['pune'] })).toEqual([pune.id]);
    expect(await idsFor({ location: ['Pune.*'] })).toEqual([puneWildcard.id]);
    expect(await idsFor({ location: ['.*'] })).toEqual([]);
  });

  it('does not match a job without the fact when that filter is on', async () => {
    await seed({ department: null, location: null });
    const design = await seed({ department: 'DESIGN' });

    expect(await idsFor({ department: ['DESIGN'] })).toEqual([design.id]);
  });

  it('filters by website in the listed order and includes OTHER for any other address', async () => {
    const linkedin = await seed({ sourceUrl: 'https://www.linkedin.com/jobs/view/1' });
    const naukri = await seed({ sourceUrl: 'https://www.naukri.com/job/1' });
    const other = await seed({ sourceUrl: 'https://example.com/job/1' });

    expect(await idsFor({ site: ['LINKEDIN'] })).toEqual([linkedin.id]);
    expect(await idsFor({ site: ['NAUKRI', 'OTHER'] })).toEqual([naukri.id, other.id].sort());
    expect(await idsFor({ site: ['INDEED'] })).toEqual([]);
  });

  it('matches experience where min <= x and max is null or >= x', async () => {
    const range = await seed({ experience: '2-4 years' });
    const minOnly = await seed({ experience: '3+ years' });
    await seed({ experience: null });

    expect(await idsFor({ experience: '1' })).toEqual([]);
    expect(await idsFor({ experience: '2' })).toEqual([range.id]);
    expect(await idsFor({ experience: '3' })).toEqual([range.id, minOnly.id].sort());
    expect(await idsFor({ experience: '4' })).toEqual([range.id, minOnly.id].sort());
    expect(await idsFor({ experience: '5' })).toEqual([minOnly.id]);
  });

  it('matches skills case-insensitively and job types by list OR', async () => {
    const a = await seed({ employmentType: 'Full-time', skills: ['React', 'C++'] });
    const b = await seed({ employmentType: 'Internship', skills: ['Node.js'] });
    await seed({ employmentType: 'Contract', skills: [] });

    expect(await idsFor({ skill: ['react'] })).toEqual([a.id]);
    expect(await idsFor({ skill: ['c++'] })).toEqual([a.id]);
    expect(await idsFor({ skill: ['missing'] })).toEqual([]);
    expect(await idsFor({ jobType: ['FULL_TIME', 'INTERNSHIP'] })).toEqual([a.id, b.id].sort());
  });

  it('filters by salary and stipend bands with the documented boundaries', async () => {
    const salary = await seed({ salary: '₹3L - ₹6L / yr' });
    await seed({ salary: '₹6L - ₹10L / yr' });
    const unpaid = await seed({ title: 'Intern', salary: 'Unpaid' });
    const paid = await seed({ title: 'Intern', salary: '₹15,000/month' });

    expect(await idsFor({ salary: ['3-6'] })).toEqual([salary.id]);
    expect(await idsFor({ salary: ['6-10'] })).toEqual([
      (await Job.findOne({ 'facets.salaryMin': 600000 }))!.id,
    ]);
    expect(await idsFor({ stipend: ['UNPAID'] })).toEqual([unpaid.id]);
    expect(await idsFor({ stipend: ['10-20'] })).toEqual([paid.id]);
    expect(await idsFor({ stipend: ['0-10'] })).toEqual([]);

    expect(matchesSalaryBand(300000, 600000, '3-6')).toBe(true);
    expect(matchesSalaryBand(300000, 600000, '6-10')).toBe(false);
    expect(matchesSalaryBand(300000, 600000, '0-3')).toBe(false);
    expect(matchesSalaryBand(4000000, 6000000, '50+')).toBe(true);
    expect(matchesSalaryBand(null, null, '3-6')).toBe(false);
    expect(matchesStipendBand(0, 0, 'UNPAID')).toBe(true);
    expect(matchesStipendBand(0, 0, '0-10')).toBe(false);
    expect(matchesStipendBand(15000, 15000, '10-20')).toBe(true);
    expect(matchesStipendBand(15000, 15000, '30+')).toBe(false);
  });

  it('matches a duration option within the job range', async () => {
    const six = await seed({ internshipDuration: '6 months' });
    const threeToSix = await seed({ internshipDuration: '3-6 months' });
    await seed({ internshipDuration: '1 year' });

    expect(await idsFor({ duration: ['6'] })).toEqual([six.id, threeToSix.id].sort());
    expect(await idsFor({ duration: ['3'] })).toEqual([threeToSix.id]);
    expect(await idsFor({ duration: ['12'] })).toEqual([
      (await Job.findOne({ 'facets.durationMin': 12 }))!.id,
    ]);
    expect(await idsFor({ duration: ['2'] })).toEqual([]);
  });

  it('filters by postedWithin and openOnly', async () => {
    const recent = await seed({ createdAt: new Date(NOW.getTime() - 2 * 3600_000) });
    const week = await seed({ createdAt: new Date(NOW.getTime() - 3 * 24 * 3600_000) });
    const month = await seed({
      createdAt: new Date(NOW.getTime() - 10 * 24 * 3600_000),
      closingDate: new Date('2026-12-20T00:00:00.000Z'),
    });
    const old = new Date(NOW.getTime() - 40 * 24 * 3600_000);
    const openFuture = await seed({ createdAt: old, closingDate: new Date('2026-12-25T00:00:00.000Z') });
    const openToday = await seed({ createdAt: old, closingDate: new Date('2026-12-22T00:00:00.000Z') });
    const noDate = await seed({ createdAt: old, closingDate: null });
    await seed({ createdAt: old, closingDate: new Date('2026-12-01T00:00:00.000Z') });

    expect(await idsFor({ postedWithin: '1' })).toEqual([recent.id]);
    expect(await idsFor({ postedWithin: '7' })).toEqual([recent.id, week.id].sort());
    expect(await idsFor({ postedWithin: '30' })).toEqual([recent.id, week.id, month.id].sort());

    expect(await idsFor({ openOnly: 'true' })).toEqual(
      [recent.id, week.id, openFuture.id, openToday.id, noDate.id].sort(),
    );
    expect(await idsFor({ openOnly: 'false' })).toContain(month.id);
  });

  it('treats regex characters in q literally', async () => {
    const cpp = await seed({ title: 'C++ Developer' });
    await seed({ title: 'Java Developer' });

    expect(await idsFor({ q: 'c++' })).toEqual([cpp.id]);
    expect(await idsFor({ q: '.*' })).toEqual([]);
  });
});

describe('buildJobFilters', () => {
  async function seedCountFixture() {
    const p1 = await seed({
      title: 'one',
      department: 'DESIGN',
      location: 'Remote, Bengaluru',
      employmentType: 'Full-time',
      experience: '0-2 years',
      salary: '₹6L / yr',
      skills: ['React', 'Node.js'],
      createdAt: new Date(NOW.getTime() - 3600_000),
      closingDate: new Date('2026-12-30T00:00:00.000Z'),
    });
    const p2 = await seed({
      title: 'two',
      department: 'SALES',
      location: 'Mumbai',
      employmentType: 'Internship',
      salary: '₹15,000/month',
      internshipDuration: '6 months',
      skills: ['react'],
      createdAt: new Date(NOW.getTime() - 10 * 24 * 3600_000),
      closingDate: null,
    });
    const p3 = await seed({
      title: 'three',
      department: 'DESIGN',
      location: 'Bengaluru',
      employmentType: 'Full-time, Hybrid',
      experience: '3+ years',
      createdAt: new Date(NOW.getTime() - 3 * 24 * 3600_000),
      closingDate: new Date('2026-12-20T00:00:00.000Z'),
    });
    await seed({
      title: 'private',
      visibility: 'PRIVATE',
      department: 'DESIGN',
      location: 'Bengaluru',
      employmentType: 'Full-time',
      skills: ['React'],
    });
    await seed({
      title: 'community',
      visibility: 'COMMUNITY',
      department: 'DESIGN',
      location: 'Bengaluru',
      employmentType: 'Full-time',
      skills: ['React'],
    });
    await seed({
      title: 'deleted',
      deletedAt: new Date(),
      department: 'DESIGN',
      location: 'Bengaluru',
      employmentType: 'Full-time',
      skills: ['React'],
    });
    return { p1, p2, p3 };
  }

  it('counts each section with every other filter and q but not its own choice', async () => {
    await seedCountFixture();

    const filters = await buildJobFilters(
      query({ department: ['DESIGN'], workMode: ['REMOTE'] }),
      { now: NOW },
    );

    expect(filters.department).toEqual([{ value: 'DESIGN', count: 1 }]);
    expect(filters.workMode).toEqual([
      { value: 'REMOTE', count: 1 },
      { value: 'HYBRID', count: 1 },
    ]);
    expect(filters.location).toEqual([{ value: 'Bengaluru', count: 1 }]);
    expect(filters.experience).toEqual({ count: 1 });
    expect(filters.jobType).toEqual([{ value: 'FULL_TIME', count: 1 }]);
    expect(filters.salary).toEqual([{ value: '6-10', count: 1 }]);
    expect(filters.stipend).toEqual([]);
    expect(filters.duration).toEqual([]);
    expect(filters.skill).toEqual([
      { value: 'Node.js', count: 1 },
      { value: 'React', count: 1 },
    ]);
    expect(filters.postedWithin).toEqual([
      { value: '1', count: 1 },
      { value: '7', count: 1 },
      { value: '30', count: 1 },
    ]);
    expect(filters.openOnly).toEqual({ count: 1 });
  });

  it('excludes PRIVATE, COMMUNITY and deleted jobs from every count', async () => {
    await seedCountFixture();

    const filters = await buildJobFilters(query(), { now: NOW });

    expect(filters.department).toEqual([
      { value: 'DESIGN', count: 2 },
      { value: 'SALES', count: 1 },
    ]);
    expect(filters.location).toEqual([
      { value: 'Bengaluru', count: 2 },
      { value: 'Mumbai', count: 1 },
    ]);
    expect(filters.skill).toEqual([
      { value: 'React', count: 2 },
      { value: 'Node.js', count: 1 },
    ]);
    expect(filters.openOnly).toEqual({ count: 2 });
  });

  it('returns chosen options with count 0 and leaves other zero options out', async () => {
    await seedCountFixture();

    const filters = await buildJobFilters(
      query({
        department: ['OTHER'],
        location: ['Nowhere'],
        skill: ['Missing'],
        salary: ['50+'],
        postedWithin: '30',
      }),
      { now: NOW },
    );

    expect(filters.department).toContainEqual({ value: 'OTHER', count: 0 });
    expect(filters.location).toContainEqual({ value: 'Nowhere', count: 0 });
    expect(filters.skill).toContainEqual({ value: 'Missing', count: 0 });
    expect(filters.salary).toContainEqual({ value: '50+', count: 0 });
    expect(filters.postedWithin).toEqual([{ value: '30', count: 0 }]);

    const workMode = await buildJobFilters(query({ workMode: ['ONSITE'] }), { now: NOW });
    expect(workMode.workMode).toEqual([
      { value: 'REMOTE', count: 1 },
      { value: 'HYBRID', count: 1 },
      { value: 'ONSITE', count: 0 },
    ]);
  });

  it('counts skills differing only in case as one option', async () => {
    await seed({ title: 'a', skills: ['React'] });
    await seed({ title: 'b', skills: ['react', 'Node.js'] });

    const filters = await buildJobFilters(query(), { now: NOW });

    expect(filters.skill).toContainEqual({ value: 'React', count: 2 });
    expect(filters.skill.filter((option) => option.value.toLowerCase() === 'react')).toHaveLength(1);
  });

  it('counts websites in order, applying other filters but not its own choice, and keeps a chosen one at 0', async () => {
    await seed({ sourceUrl: 'https://www.linkedin.com/jobs/view/1', department: 'DESIGN' });
    await seed({ sourceUrl: 'https://www.naukri.com/job/1', department: 'SALES' });
    await seed({ sourceUrl: 'https://example.com/job/1', department: 'DESIGN' });

    const all = await buildJobFilters(query(), { now: NOW });
    expect(all.site).toEqual([
      { value: 'LINKEDIN', count: 1 },
      { value: 'NAUKRI', count: 1 },
      { value: 'OTHER', count: 1 },
    ]);

    const design = await buildJobFilters(query({ department: ['DESIGN'] }), { now: NOW });
    expect(design.site).toEqual([
      { value: 'LINKEDIN', count: 1 },
      { value: 'OTHER', count: 1 },
    ]);

    const chosen = await buildJobFilters(query({ department: ['DESIGN'], site: ['INDEED'] }), { now: NOW });
    expect(chosen.site).toEqual([
      { value: 'LINKEDIN', count: 1 },
      { value: 'INDEED', count: 0 },
      { value: 'OTHER', count: 1 },
    ]);

    const naukriOnly = await buildJobFilters(query({ site: ['NAUKRI'] }), { now: NOW });
    expect(naukriOnly.department).toEqual([{ value: 'SALES', count: 1 }]);
    expect(naukriOnly.site).toEqual([
      { value: 'LINKEDIN', count: 1 },
      { value: 'NAUKRI', count: 1 },
      { value: 'OTHER', count: 1 },
    ]);
  });

  it('leaves a job without facets in the list without breaking counts', async () => {
    const old = await JobModel.collection.insertOne({
      title: 'Old job',
      company: 'Acme',
      sourceUrl: 'https://example.com/old',
      visibility: 'PUBLIC',
      createdBy: userId,
      skills: ['React'],
      createdAt: new Date(NOW.getTime() - 3600_000),
      updatedAt: new Date(NOW.getTime() - 3600_000),
    });

    expect(await idsFor({})).toEqual([old.insertedId.toString()]);
    expect(await idsFor({ skill: ['react'] })).toEqual([]);

    const filters = await buildJobFilters(query(), { now: NOW });
    expect(filters.department).toEqual([]);
    expect(filters.skill).toEqual([]);
    expect(filters.experience).toEqual({ count: 0 });
    expect(filters.openOnly).toEqual({ count: 1 });
  });
});
