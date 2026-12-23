import { describe, expect, it } from 'vitest';
import { EMPTY_EXTRACTED_DATA, extractedJobDataSchema } from './extraction.data.js';
import {
  confirmExtractionSchema,
  extractionIdParamsSchema,
  submitExtractionSchema,
} from './extraction.validation.js';

describe('submitExtractionSchema', () => {
  it('trims the url and accepts only that field', () => {
    expect(submitExtractionSchema.parse({ url: '  https://example.com/job  ' })).toEqual({
      url: 'https://example.com/job',
    });
    expect(submitExtractionSchema.safeParse({ url: 'https://example.com', userId: 'x' }).success).toBe(false);
  });

  it.each([{}, { url: '' }, { url: '   ' }, { url: 3 }, { url: 'x'.repeat(2049) }])('rejects %j', (body) => {
    expect(submitExtractionSchema.safeParse(body).success).toBe(false);
  });
});

describe('extractionIdParamsSchema', () => {
  it('accepts a 24-character hex id only', () => {
    expect(extractionIdParamsSchema.safeParse({ id: '665f1c2e9b1e8a0012340001' }).success).toBe(true);
    expect(extractionIdParamsSchema.safeParse({ id: 'nope' }).success).toBe(false);
    expect(extractionIdParamsSchema.safeParse({ id: '665f1c2e9b1e8a001234000g' }).success).toBe(false);
  });
});

describe('confirmExtractionSchema', () => {
  const valid = { title: 'Engineer', company: 'Acme', visibility: 'PRIVATE' };

  it('applies the same defaults as creating a job, except visibility', () => {
    expect(confirmExtractionSchema.parse(valid)).toMatchObject({
      description: null,
      skills: [],
      closingDate: null,
      visibility: 'PRIVATE',
    });
  });

  it('has no default visibility', () => {
    expect(confirmExtractionSchema.safeParse({ title: 'Engineer', company: 'Acme' }).success).toBe(false);
  });

  it('accepts an optional valid sourceUrl for a post that had no link, and still refuses unknown fields', () => {
    expect(confirmExtractionSchema.parse({ ...valid, sourceUrl: 'https://example.com/post' }).sourceUrl).toBe(
      'https://example.com/post',
    );
    expect(confirmExtractionSchema.parse(valid).sourceUrl).toBeUndefined();
    expect(confirmExtractionSchema.safeParse({ ...valid, sourceUrl: 'ftp://example.com/post' }).success).toBe(false);
    expect(confirmExtractionSchema.safeParse({ ...valid, createdBy: 'x' }).success).toBe(false);
  });

  it('rejects an unknown visibility and unknown fields', () => {
    expect(confirmExtractionSchema.safeParse({ ...valid, visibility: 'FRIENDS' }).success).toBe(false);
    expect(confirmExtractionSchema.safeParse({ ...valid, createdBy: 'x' }).success).toBe(false);
  });

  it('accepts a department code or null and rejects an unknown one', () => {
    expect(confirmExtractionSchema.parse({ ...valid, department: 'DESIGN' }).department).toBe('DESIGN');
    expect(confirmExtractionSchema.parse(valid).department).toBeNull();
    expect(confirmExtractionSchema.safeParse({ ...valid, department: 'ENGINEERING' }).success).toBe(false);
  });
});

describe('extractedJobDataSchema department', () => {
  const base = {
    title: 'Engineer',
    company: 'Acme',
    description: null,
    applicationUrl: null,
    location: null,
    employmentType: null,
    experience: null,
    salary: null,
    internshipDuration: null,
    skills: [],
    closingDate: null,
    usedAi: false,
    aiModel: null,
  };

  it('reads a stored draft saved before department existed as null', () => {
    expect(extractedJobDataSchema.parse(base).department).toBeNull();
    expect(EMPTY_EXTRACTED_DATA.department).toBeNull();
  });

  it('accepts a code and rejects an unknown one', () => {
    expect(extractedJobDataSchema.parse({ ...base, department: 'MARKETING' }).department).toBe('MARKETING');
    expect(extractedJobDataSchema.safeParse({ ...base, department: 'ENGINEERING' }).success).toBe(false);
  });
});

describe('extractedJobDataSchema contacts', () => {
  const base = {
    title: 'Engineer',
    company: 'Acme',
    description: null,
    applicationUrl: null,
    location: null,
    employmentType: null,
    experience: null,
    salary: null,
    internshipDuration: null,
    skills: [],
    closingDate: null,
    department: null,
    usedAi: false,
    aiModel: null,
  };

  it('reads a stored draft saved before contacts existed as empty lists', () => {
    const parsed = extractedJobDataSchema.parse(base);
    expect(parsed.contactEmails).toEqual([]);
    expect(parsed.contactPhones).toEqual([]);
    expect(EMPTY_EXTRACTED_DATA.contactEmails).toEqual([]);
    expect(EMPTY_EXTRACTED_DATA.contactPhones).toEqual([]);
  });

  it('accepts normalized contact lists and rejects invalid values', () => {
    const parsed = extractedJobDataSchema.parse({
      ...base,
      contactEmails: ['hr@acme.example'],
      contactPhones: ['+91 98765 43210'],
    });
    expect(parsed.contactEmails).toEqual(['hr@acme.example']);
    expect(parsed.contactPhones).toEqual(['+91 98765 43210']);
    expect(extractedJobDataSchema.safeParse({ ...base, contactEmails: ['bad'] }).success).toBe(false);
    expect(extractedJobDataSchema.safeParse({ ...base, contactPhones: ['123'] }).success).toBe(false);
  });
});

describe('confirmExtractionSchema contacts', () => {
  const valid = { title: 'Engineer', company: 'Acme', visibility: 'PRIVATE' };

  it('defaults contacts to empty lists and accepts reviewed contacts', () => {
    expect(confirmExtractionSchema.parse(valid)).toMatchObject({ contactEmails: [], contactPhones: [] });
    expect(
      confirmExtractionSchema.parse({
        ...valid,
        contactEmails: [' HR@Acme.example '],
        contactPhones: [' +91 98765  43210 '],
      }),
    ).toMatchObject({
      contactEmails: ['hr@acme.example'],
      contactPhones: ['+91 98765 43210'],
    });
  });

  it('rejects invalid contacts', () => {
    expect(confirmExtractionSchema.safeParse({ ...valid, contactEmails: ['bad'] }).success).toBe(false);
    expect(confirmExtractionSchema.safeParse({ ...valid, contactPhones: ['123'] }).success).toBe(false);
  });
});
