import { Types } from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { deriveJobFacets } from '../src/modules/jobs/job-facets.js';
import { Job } from '../src/modules/jobs/job.model.js';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from '../src/test/database.js';
import { backfillJobFacets } from './backfill-job-facets.js';

const userId = new Types.ObjectId();
const oldDate = new Date('2025-01-02T03:04:05.000Z');

beforeAll(async () => {
  await startTestDatabase();
  await Promise.all([Job.init()]);
});
afterAll(stopTestDatabase);
beforeEach(clearTestDatabase);

describe('backfillJobFacets', () => {
  it('adds facets to every job, leaves updatedAt and everything else alone, and can run twice', async () => {
    const firstId = new Types.ObjectId();
    const secondId = new Types.ObjectId();
    await Job.collection.insertMany([
      {
        _id: firstId,
        title: 'Software Engineer Intern',
        company: 'Acme',
        sourceUrl: 'https://example.com/1',
        location: 'Remote (India)',
        employmentType: 'Internship',
        experience: '0-2 years',
        salary: '₹45,000/month',
        internshipDuration: '6 months',
        skills: ['React', 'Node.js'],
        visibility: 'PUBLIC',
        createdBy: userId,
        createdAt: oldDate,
        updatedAt: oldDate,
      },
      {
        _id: secondId,
        title: 'Data Analyst',
        company: 'Globex',
        sourceUrl: 'https://example.com/2',
        location: 'Pune, Maharashtra, India',
        employmentType: 'Full-time',
        experience: '3+ years',
        salary: '8-12 LPA',
        internshipDuration: null,
        skills: ['SQL'],
        visibility: 'PRIVATE',
        createdBy: userId,
        createdAt: oldDate,
        updatedAt: oldDate,
      },
    ]);
    const before = await Job.collection.findOne({ _id: firstId });

    const first = await backfillJobFacets();

    expect(first).toEqual({ scanned: 2, updated: 2 });
    const firstAfter = await Job.collection.findOne({ _id: firstId });
    const secondAfter = await Job.collection.findOne({ _id: secondId });
    expect(firstAfter?.facets).toEqual(
      deriveJobFacets({
        title: 'Software Engineer Intern',
        location: 'Remote (India)',
        employmentType: 'Internship',
        experience: '0-2 years',
        salary: '₹45,000/month',
        internshipDuration: '6 months',
        skills: ['React', 'Node.js'],
      }),
    );
    expect(firstAfter?.updatedAt).toEqual(oldDate);
    expect(firstAfter?.createdAt).toEqual(before?.createdAt);
    expect(firstAfter?.title).toBe(before?.title);
    expect(firstAfter?.skills).toEqual(before?.skills);
    expect(secondAfter?.facets).toEqual(
      deriveJobFacets({
        title: 'Data Analyst',
        location: 'Pune, Maharashtra, India',
        employmentType: 'Full-time',
        experience: '3+ years',
        salary: '8-12 LPA',
        internshipDuration: null,
        skills: ['SQL'],
      }),
    );
    expect(secondAfter?.updatedAt).toEqual(oldDate);

    const second = await backfillJobFacets();

    expect(second).toEqual({ scanned: 2, updated: 0 });
    const afterSecondRun = await Job.collection.findOne({ _id: firstId });
    expect(afterSecondRun?.facets).toEqual(firstAfter?.facets);
    expect(afterSecondRun?.updatedAt).toEqual(oldDate);
  });

  it('replaces stale facets and keeps an unchanged document updatedAt', async () => {
    const id = new Types.ObjectId();
    await Job.collection.insertOne({
      _id: id,
      title: 'Backend Intern',
      company: 'Acme',
      sourceUrl: 'https://example.com/1',
      location: 'Bengaluru',
      employmentType: null,
      experience: null,
      salary: null,
      internshipDuration: null,
      skills: [],
      visibility: 'PUBLIC',
      createdBy: userId,
      facets: { workModes: ['REMOTE'], cities: ['Nowhere'] },
      createdAt: oldDate,
      updatedAt: oldDate,
    });

    const result = await backfillJobFacets();

    expect(result).toEqual({ scanned: 1, updated: 1 });
    const stored = await Job.collection.findOne({ _id: id });
    expect(stored?.facets).toEqual(
      deriveJobFacets({
        title: 'Backend Intern',
        location: 'Bengaluru',
        employmentType: null,
        experience: null,
        salary: null,
        internshipDuration: null,
        skills: [],
      }),
    );
    expect(stored?.updatedAt).toEqual(oldDate);
  });
});
