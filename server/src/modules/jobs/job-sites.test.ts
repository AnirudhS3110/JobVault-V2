import { Types } from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from '../../test/database.js';
import { Job } from './job.model.js';
import { buildSiteCondition, JOB_SITES, siteOf, type JobSite } from './job-sites.js';

const CASES: readonly [string, JobSite][] = [
  ['https://www.linkedin.com/jobs/view/1', 'LINKEDIN'],
  ['https://linkedin.com/feed', 'LINKEDIN'],
  ['https://in.linkedin.com/jobs/view/1', 'LINKEDIN'],
  ['https://jobs.linkedin.com/jobs/view/1', 'LINKEDIN'],
  ['https://lnkd.in/abc123', 'LINKEDIN'],
  ['https://www.lnkd.in/abc123', 'LINKEDIN'],
  ['http://www.naukri.com/job/1', 'NAUKRI'],
  ['https://naukri.com', 'NAUKRI'],
  ['https://www.naukri.com?x=1', 'NAUKRI'],
  ['https://www.naukri.com#top', 'NAUKRI'],
  ['https://www.naukri.com:8443/job/1', 'NAUKRI'],
  ['HTTPS://WWW.NAUKRI.COM/job/1', 'NAUKRI'],
  ['https://jobs.naukri.com/job/1', 'NAUKRI'],
  ['https://www.indeed.com/viewjob?jk=1', 'INDEED'],
  ['https://indeed.com/viewjob?jk=1', 'INDEED'],
  ['https://in.indeed.co.in/job/1', 'INDEED'],
  ['https://www.indeed.co.in/job/1', 'INDEED'],
  ['https://www.internshala.com/internship/1', 'INTERNSHALA'],
  ['https://internshala.com', 'INTERNSHALA'],
  ['https://unstop.com/job/1', 'UNSTOP'],
  ['https://www.unstop.com/job/1', 'UNSTOP'],
  ['https://www.foundit.in/job/1', 'FOUNDIT'],
  ['https://www.foundit.com/job/1', 'FOUNDIT'],
  ['https://www.monsterindia.com/job/1', 'FOUNDIT'],
  ['https://www.glassdoor.com/job/1', 'GLASSDOOR'],
  ['https://www.glassdoor.co.in/job/1', 'GLASSDOOR'],
  ['https://wellfound.com/jobs/1', 'WELLFOUND'],
  ['https://angel.co/job/1', 'WELLFOUND'],
  ['https://www.angel.co/job/1', 'WELLFOUND'],
  ['https://www.instahyre.com/job/1', 'INSTAHYRE'],
  ['https://instahyre.com', 'INSTAHYRE'],
  ['https://cutshort.io/job/1', 'CUTSHORT'],
  ['https://www.cutshort.io/job/1', 'CUTSHORT'],
  ['https://www.hirist.com/job/1', 'HIRIST'],
  ['https://www.hirist.tech/job/1', 'HIRIST'],
  ['https://hirist.com', 'HIRIST'],
  ['https://notlinkedin.com/job', 'OTHER'],
  ['https://linkedin.com.evil.com/job', 'OTHER'],
  ['https://evil.com/?u=https://linkedin.com', 'OTHER'],
  ['https://evil.com\\.linkedin.com/job', 'OTHER'],
  ['https://evil.com/linkedin.com', 'OTHER'],
  ['https://notnaukri.com/job', 'OTHER'],
  ['https://naukri.com.evil.com/job', 'OTHER'],
  ['https://evil.com/?u=https://naukri.com', 'OTHER'],
  ['https://www.linkedin.com.evil.com/job', 'OTHER'],
  ['https://mylnkd.in/abc', 'OTHER'],
];

const userId = new Types.ObjectId();

async function seedUrls(urls: readonly (string | null)[]) {
  const docs = urls.map((sourceUrl, index) => ({
    _id: new Types.ObjectId(),
    title: `Job ${index}`,
    company: 'Acme',
    sourceUrl,
    visibility: 'PUBLIC',
    createdBy: userId,
    createdAt: new Date(),
    updatedAt: new Date(),
  }));
  await Job.collection.insertMany(docs);
  return docs.map((doc) => ({ id: doc._id.toString(), sourceUrl: doc.sourceUrl }));
}

async function idsMatching(codes: readonly JobSite[]): Promise<string[]> {
  const docs = await Job.find(buildSiteCondition(codes)).sort({ _id: 1 }).lean();
  return docs.map((doc) => doc._id.toString());
}

beforeAll(async () => {
  await startTestDatabase();
  await Promise.all([Job.init()]);
});
afterAll(stopTestDatabase);
beforeEach(clearTestDatabase);

describe('JOB_SITES', () => {
  it('lists the website codes in the agreed order', () => {
    expect([...JOB_SITES]).toEqual([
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
    ]);
  });
});

describe('siteOf', () => {
  it.each(CASES)('maps %s to %s', (url, site) => {
    expect(siteOf(url)).toBe(site);
  });

  it('maps null and an empty address to OTHER', () => {
    expect(siteOf(null)).toBe('OTHER');
    expect(siteOf('')).toBe('OTHER');
  });
});

describe('buildSiteCondition', () => {
  it('agrees with siteOf for every code on the same list of addresses', async () => {
    const urls: (string | null)[] = [null, ...CASES.map(([url]) => url)];
    // A second copy with a query and a port, including a null URL for OTHER.
    urls.push('http://www.naukri.com:8080/job/2?q=1', 'https://www.linkedin.com/jobs/view/2#x');
    const rows = await seedUrls(urls);

    for (const code of JOB_SITES) {
      const expected = rows
        .filter((row) => siteOf(row.sourceUrl) === code)
        .map((row) => row.id)
        .sort();
      const actual = (await idsMatching([code])).sort();
      expect(actual, code).toEqual(expected);
    }
  });

  it('ORs several codes, including OTHER', async () => {
    const rows = await seedUrls([
      'https://www.linkedin.com/jobs/view/1',
      'https://www.naukri.com/job/1',
      'https://www.indeed.com/job/1',
      'https://example.com/job/1',
      null,
    ]);

    for (const codes of [
      ['LINKEDIN', 'NAUKRI'],
      ['INDEED', 'OTHER'],
      ['OTHER'],
      ['NAUKRI', 'NAUKRI'],
    ] as JobSite[][]) {
      const expected = rows
        .filter((row) => codes.includes(siteOf(row.sourceUrl)))
        .map((row) => row.id)
        .sort();
      expect((await idsMatching(codes)).sort(), codes.join(',')).toEqual(expected);
    }
  });

  it('restricts nothing for an empty list', async () => {
    const rows = await seedUrls(['https://www.linkedin.com/jobs/view/1', 'https://example.com/job/1']);
    expect((await idsMatching([])).sort()).toEqual(rows.map((row) => row.id).sort());
  });
});
