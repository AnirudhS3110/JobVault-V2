import { describe, expect, it } from 'vitest';
import {
  createJobSchema,
  deleteJobQuerySchema,
  exploreQuerySchema,
  jobIdParamsSchema,
  myJobsQuerySchema,
  updateJobSchema,
} from './jobs.validation.js';

const minimal = {
  title: 'Backend Engineer',
  company: 'Acme',
  sourceUrl: 'https://example.com/jobs/1',
};

describe('createJobSchema', () => {
  it('accepts a minimal job and applies defaults (private, nulls, no skills)', () => {
    expect(createJobSchema.parse(minimal)).toEqual({
      ...minimal,
      communityIds: [],
      description: null,
      applicationUrl: null,
      location: null,
      employmentType: null,
      experience: null,
      salary: null,
      internshipDuration: null,
      skills: [],
      closingDate: null,
      visibility: 'PRIVATE',
    });
  });

  it('accepts a full job', () => {
    const parsed = createJobSchema.parse({
      ...minimal,
      description: 'Build APIs',
      applicationUrl: 'https://example.com/apply',
      location: 'Remote',
      employmentType: 'Full-time',
      experience: '2+ years',
      salary: '$100k',
      internshipDuration: '6 months',
      skills: ['Node.js', 'MongoDB'],
      closingDate: '2027-01-31',
      visibility: 'PUBLIC',
    });

    expect(parsed.visibility).toBe('PUBLIC');
    expect(parsed.skills).toEqual(['Node.js', 'MongoDB']);
    expect(parsed.closingDate).toEqual(new Date('2027-01-31T00:00:00.000Z'));
  });

  it('trims text and turns empty optional strings into null', () => {
    const parsed = createJobSchema.parse({
      ...minimal,
      title: '  Backend Engineer  ',
      location: '   ',
      description: '',
      applicationUrl: '',
    });

    expect(parsed.title).toBe('Backend Engineer');
    expect(parsed.location).toBeNull();
    expect(parsed.description).toBeNull();
    expect(parsed.applicationUrl).toBeNull();
  });

  it('de-duplicates skills case-insensitively and trims them', () => {
    const parsed = createJobSchema.parse({ ...minimal, skills: [' React ', 'react', 'Node'] });

    expect(parsed.skills).toEqual(['React', 'Node']);
  });

  it('rejects too many or invalid skills', () => {
    const many = Array.from({ length: 31 }, (_, i) => `skill-${i}`);

    expect(createJobSchema.safeParse({ ...minimal, skills: many }).success).toBe(false);
    expect(createJobSchema.safeParse({ ...minimal, skills: [''] }).success).toBe(false);
    expect(createJobSchema.safeParse({ ...minimal, skills: ['x'.repeat(51)] }).success).toBe(false);
  });

  it.each([
    'javascript:alert(1)',
    'ftp://example.com/job',
    'file:///etc/passwd',
    'https://user:pass@example.com/job',
    'not a url',
    `https://example.com/${'a'.repeat(2048)}`,
  ])('rejects the source URL %s', (sourceUrl) => {
    expect(createJobSchema.safeParse({ ...minimal, sourceUrl }).success).toBe(false);
  });

  it('rejects an invalid application URL', () => {
    expect(createJobSchema.safeParse({ ...minimal, applicationUrl: 'javascript:1' }).success).toBe(
      false,
    );
  });

  it('requires title, company and source URL, and rejects blank ones', () => {
    expect(createJobSchema.safeParse({ company: 'Acme', sourceUrl: minimal.sourceUrl }).success).toBe(
      false,
    );
    expect(createJobSchema.safeParse({ ...minimal, company: '   ' }).success).toBe(false);
    expect(createJobSchema.safeParse({ title: 'x', company: 'y' }).success).toBe(false);
  });

  it('rejects over-long fields', () => {
    expect(createJobSchema.safeParse({ ...minimal, title: 'x'.repeat(201) }).success).toBe(false);
    expect(createJobSchema.safeParse({ ...minimal, description: 'x'.repeat(20001) }).success).toBe(
      false,
    );
    expect(createJobSchema.safeParse({ ...minimal, employmentType: 'x'.repeat(101) }).success).toBe(
      false,
    );
  });

  it('rejects an unknown visibility', () => {
    expect(createJobSchema.safeParse({ ...minimal, visibility: 'FRIENDS' }).success).toBe(false);
  });

  it('accepts ISO datetimes and rejects malformed or impossible dates', () => {
    const parsed = createJobSchema.parse({ ...minimal, closingDate: '2027-01-31T10:00:00+02:00' });

    expect(parsed.closingDate).toEqual(new Date('2027-01-31T08:00:00.000Z'));
    expect(createJobSchema.safeParse({ ...minimal, closingDate: 'tomorrow' }).success).toBe(false);
    expect(createJobSchema.safeParse({ ...minimal, closingDate: '2027-02-30' }).success).toBe(false);
    expect(createJobSchema.parse({ ...minimal, closingDate: null }).closingDate).toBeNull();
  });

  it.each(['createdBy', 'deletedAt', 'id', '_id', 'createdAt', 'status'])(
    'rejects the server-controlled or unknown field %s',
    (field) => {
      expect(createJobSchema.safeParse({ ...minimal, [field]: 'x' }).success).toBe(false);
    },
  );
});

describe('updateJobSchema', () => {
  it('accepts a partial update and leaves absent fields undefined', () => {
    const parsed = updateJobSchema.parse({ title: 'New title' });

    expect(parsed).toEqual({ title: 'New title' });
  });

  it('allows clearing optional fields with null or an empty string', () => {
    const parsed = updateJobSchema.parse({ location: '', applicationUrl: null, closingDate: null });

    expect(parsed).toEqual({ location: null, applicationUrl: null, closingDate: null });
  });

  it('allows changing visibility', () => {
    expect(updateJobSchema.parse({ visibility: 'PUBLIC' })).toEqual({ visibility: 'PUBLIC' });
  });

  it('rejects an empty update', () => {
    expect(updateJobSchema.safeParse({}).success).toBe(false);
  });

  it('does not allow required fields to be cleared', () => {
    expect(updateJobSchema.safeParse({ title: null }).success).toBe(false);
    expect(updateJobSchema.safeParse({ title: '  ' }).success).toBe(false);
    expect(updateJobSchema.safeParse({ sourceUrl: null }).success).toBe(false);
    expect(updateJobSchema.safeParse({ visibility: null }).success).toBe(false);
  });

  it('rejects server-controlled fields', () => {
    expect(updateJobSchema.safeParse({ createdBy: '665f1c2e9b1e8a0012345678' }).success).toBe(false);
    expect(updateJobSchema.safeParse({ deletedAt: null }).success).toBe(false);
  });
});

describe('deleteJobQuerySchema', () => {
  it('defaults to REMOVED_BY_CREATOR', () => {
    expect(deleteJobQuerySchema.parse({}).reason).toBe('REMOVED_BY_CREATOR');
  });

  it.each(['FAKE_OR_MISLEADING', 'REMOVED_BY_CREATOR'])('accepts %s', (reason) => {
    expect(deleteJobQuerySchema.parse({ reason }).reason).toBe(reason);
  });

  it.each(['', 'fake', 'NO_LONGER_PUBLIC', 'PRIVATE'])('rejects %j', (reason) => {
    expect(deleteJobQuerySchema.safeParse({ reason }).success).toBe(false);
  });
});

describe('jobIdParamsSchema', () => {
  it('accepts a 24-character hex id and rejects anything else', () => {
    expect(jobIdParamsSchema.safeParse({ id: '665f1c2e9b1e8a0012345678' }).success).toBe(true);
    expect(jobIdParamsSchema.safeParse({ id: 'mine' }).success).toBe(false);
    expect(jobIdParamsSchema.safeParse({ id: '665f1c2e9b1e8a001234567' }).success).toBe(false);
  });
});

describe('list query schemas', () => {
  it('applies defaults', () => {
    expect(exploreQuerySchema.parse({})).toEqual({ q: undefined, page: 1, limit: 20 });
  });

  it('coerces numeric strings and trims the search term', () => {
    expect(exploreQuerySchema.parse({ q: '  react  ', page: '2', limit: '10' })).toEqual({
      q: 'react',
      page: 2,
      limit: 10,
    });
  });

  it('treats an empty search term as no search', () => {
    expect(exploreQuerySchema.parse({ q: '   ' }).q).toBeUndefined();
  });

  it('enforces bounds', () => {
    expect(exploreQuerySchema.safeParse({ limit: '51' }).success).toBe(false);
    expect(exploreQuerySchema.safeParse({ limit: '0' }).success).toBe(false);
    expect(exploreQuerySchema.safeParse({ page: '0' }).success).toBe(false);
    expect(exploreQuerySchema.safeParse({ page: '1.5' }).success).toBe(false);
    expect(exploreQuerySchema.safeParse({ page: 'abc' }).success).toBe(false);
    expect(exploreQuerySchema.safeParse({ q: 'x'.repeat(101) }).success).toBe(false);
  });

  it('ignores unknown query keys, including visibility on explore', () => {
    expect(exploreQuerySchema.parse({ visibility: 'PRIVATE', foo: 'bar' })).toEqual({
      q: undefined,
      page: 1,
      limit: 20,
    });
  });

  it('accepts a visibility filter on my jobs and rejects an unknown one', () => {
    expect(myJobsQuerySchema.parse({ visibility: 'PRIVATE' }).visibility).toBe('PRIVATE');
    expect(myJobsQuerySchema.safeParse({ visibility: 'FRIENDS' }).success).toBe(false);
  });
});
