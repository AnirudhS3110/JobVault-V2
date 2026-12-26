import { describe, expect, it } from 'vitest';
import {
  createJobSchema,
  deleteJobQuerySchema,
  exploreJobsQuerySchema,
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
      department: null,
      contactEmails: [],
      contactPhones: [],
    });
  });

  describe('contact fields', () => {
    it('accepts valid emails and phones, trims them and removes duplicates', () => {
      const parsed = createJobSchema.parse({
        ...minimal,
        contactEmails: [' HR@Acme.example ', 'hr@acme.example', 'jobs@acme.example'],
        contactPhones: [
          ' +91 98765   43210 ',
          '+91 98765 43210',
          '(044) 4567-8901',
          '044.4567.8901',
        ],
      });

      expect(parsed.contactEmails).toEqual(['hr@acme.example', 'jobs@acme.example']);
      expect(parsed.contactPhones).toEqual(['+91 98765 43210', '(044) 4567-8901']);
    });

    it('accepts empty lists and enforces at most five emails and five phones', () => {
      const empty = createJobSchema.parse({ ...minimal, contactEmails: [], contactPhones: [] });
      expect(empty.contactEmails).toEqual([]);
      expect(empty.contactPhones).toEqual([]);

      const fiveEmails = Array.from({ length: 5 }, (_item, index) => `hr${index}@acme.example`);
      const fivePhones = Array.from({ length: 5 }, (_item, index) => `987654321${index}`);
      expect(createJobSchema.safeParse({ ...minimal, contactEmails: fiveEmails, contactPhones: fivePhones }).success).toBe(true);

      const sixEmails = Array.from({ length: 6 }, (_item, index) => `hr${index}@acme.example`);
      const sixPhones = Array.from({ length: 6 }, (_item, index) => `987654321${index}`);
      expect(createJobSchema.safeParse({ ...minimal, contactEmails: sixEmails }).success).toBe(false);
      expect(createJobSchema.safeParse({ ...minimal, contactPhones: sixPhones }).success).toBe(false);
    });

    it.each(['', '   ', 'not-an-email', 'a@', '@acme.example', 'hr@acme', 'hr @acme.example', `${'a'.repeat(250)}@acme.example`])(
      'rejects the invalid email %j',
      (email) => {
        expect(createJobSchema.safeParse({ ...minimal, contactEmails: [email] }).success).toBe(false);
      },
    );

    it('accepts an email of 254 characters and rejects one longer', () => {
      const domain = `@${'a'.repeat(60)}.example`;
      const local254 = 'a'.repeat(254 - domain.length);
      const tooLong = 'a'.repeat(255 - domain.length);

      expect(createJobSchema.safeParse({ ...minimal, contactEmails: [`${local254}${domain}`] }).success).toBe(true);
      expect(createJobSchema.safeParse({ ...minimal, contactEmails: [`${tooLong}${domain}`] }).success).toBe(false);
    });

    it.each([
      '123456',
      '1234567890123456',
      '98765abc10',
      '98765/43210',
      '91+98765 43210',
      '+91+98765 43210',
      '98765_43210',
      `${'123456789012345'}${'.'.repeat(16)}`,
    ])('rejects the invalid phone %j', (phone) => {
      expect(createJobSchema.safeParse({ ...minimal, contactPhones: [phone] }).success).toBe(false);
    });

    it('collapses inner whitespace and accepts a phone of exactly 30 characters', () => {
      const phone = `+91\t98765\u00a0 43210`;
      expect(createJobSchema.parse({ ...minimal, contactPhones: [phone] }).contactPhones).toEqual(['+91 98765 43210']);

      const thirty = `+1 ${'1234567890'}${' '.repeat(30 - 3 - 10)}`;
      expect(thirty).toHaveLength(30);
      expect(createJobSchema.safeParse({ ...minimal, contactPhones: [thirty] }).success).toBe(true);
    });

    it('replaces the whole list on update and allows clearing with an empty list', () => {
      expect(updateJobSchema.parse({ contactEmails: ['hr@acme.example'], contactPhones: [] })).toEqual({
        contactEmails: ['hr@acme.example'],
        contactPhones: [],
      });
      expect(updateJobSchema.parse({ title: 'New title' }).contactEmails).toBeUndefined();
      expect(updateJobSchema.safeParse({ contactEmails: ['bad'] }).success).toBe(false);
      expect(updateJobSchema.safeParse({ contactPhones: ['123'] }).success).toBe(false);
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

  it('accepts a department code, null or empty string and rejects an unknown one', () => {
    expect(createJobSchema.parse({ ...minimal, department: 'DESIGN' }).department).toBe('DESIGN');
    expect(createJobSchema.parse({ ...minimal, department: null }).department).toBeNull();
    expect(createJobSchema.parse({ ...minimal, department: '' }).department).toBeNull();
    expect(createJobSchema.safeParse({ ...minimal, department: 'ENGINEERING' }).success).toBe(false);
  });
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

  it('accepts and clears department', () => {
    expect(updateJobSchema.parse({ department: 'DATA_AI' })).toEqual({ department: 'DATA_AI' });
    expect(updateJobSchema.parse({ department: null })).toEqual({ department: null });
    expect(updateJobSchema.parse({ department: '' })).toEqual({ department: null });
    expect(updateJobSchema.safeParse({ department: 'DATA' }).success).toBe(false);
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

describe('exploreJobsQuerySchema', () => {
  it('applies defaults', () => {
    expect(exploreJobsQuerySchema.parse({})).toEqual({
      q: undefined,
      page: 1,
      limit: 20,
      openOnly: false,
      sort: 'newest',
    });
  });

  it('accepts repeated values, single values and deduplicates them', () => {
    const parsed = exploreJobsQuerySchema.parse({
      department: ['DESIGN', 'SALES', 'DESIGN'],
      workMode: 'REMOTE',
      location: ['Pune', 'pune'],
      skill: ['React', 'react', 'C++'],
      duration: ['6', '6', '12'],
      experience: '3',
      postedWithin: '7',
      openOnly: 'true',
      sort: 'closing',
      salary: ['3-6', '6-10'],
      stipend: ['UNPAID'],
      jobType: ['FULL_TIME'],
      site: ['NAUKRI', 'INDEED', 'NAUKRI'],
    });

    expect(parsed).toMatchObject({
      department: ['DESIGN', 'SALES'],
      workMode: ['REMOTE'],
      location: ['Pune'],
      skill: ['React', 'C++'],
      duration: [6, 12],
      experience: 3,
      postedWithin: 7,
      openOnly: true,
      sort: 'closing',
      salary: ['3-6', '6-10'],
      stipend: ['UNPAID'],
      jobType: ['FULL_TIME'],
      site: ['NAUKRI', 'INDEED'],
    });
  });

  it.each([
    { department: 'ENGINEERING' },
    { department: 'design' },
    { workMode: 'ONSITE ' },
    { workMode: 'ON_SITE' },
    { location: '' },
    { location: 'x'.repeat(81) },
    { skill: '' },
    { skill: 'x'.repeat(51) },
    { jobType: 'FREELANCE' },
    { salary: '2-5' },
    { stipend: '0-5' },
    { duration: '0' },
    { duration: '13' },
    { duration: '6.5' },
    { experience: '51' },
    { experience: '-1' },
    { experience: '1.5' },
    { postedWithin: '3' },
    { openOnly: 'TRUE' },
    { sort: 'oldest' },
    { site: 'FRIENDS' },
    { site: 'naukri' },
    { site: '' },
  ])('rejects invalid values %j', (query) => {
    expect(exploreJobsQuerySchema.safeParse(query).success).toBe(false);
  });

  it('accepts one site or a repeated list of sites', () => {
    expect(exploreJobsQuerySchema.parse({ site: 'LINKEDIN' }).site).toEqual(['LINKEDIN']);
    expect(exploreJobsQuerySchema.parse({ site: ['INDEED', 'OTHER'] }).site).toEqual(['INDEED', 'OTHER']);
  });

  it('rejects more than 20 values in one list and repeated single parameters', () => {
    expect(
      exploreJobsQuerySchema.safeParse({
        department: Array.from({ length: 21 }, () => 'DESIGN'),
      }).success,
    ).toBe(false);
    expect(exploreJobsQuerySchema.safeParse({ skill: Array.from({ length: 20 }, () => 'React') }).success).toBe(true);
    expect(
      exploreJobsQuerySchema.safeParse({ site: Array.from({ length: 21 }, () => 'NAUKRI') }).success,
    ).toBe(false);
    expect(exploreJobsQuerySchema.safeParse({ experience: ['1', '2'] }).success).toBe(false);
    expect(exploreJobsQuerySchema.safeParse({ postedWithin: ['1', '7'] }).success).toBe(false);
    expect(exploreJobsQuerySchema.safeParse({ openOnly: ['true', 'false'] }).success).toBe(false);
    expect(exploreJobsQuerySchema.safeParse({ sort: ['newest', 'closing'] }).success).toBe(false);
  });

  it('ignores unknown keys', () => {
    expect(exploreJobsQuerySchema.parse({ visibility: 'PRIVATE', foo: 'bar' })).toMatchObject({
      page: 1,
      limit: 20,
    });
  });
});
