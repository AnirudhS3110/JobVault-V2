import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { JobContent, PreferencesContent } from './matching.content.js';
import {
  buildMatchingPrompt,
  cleanMatchingAnswer,
  cleanRequirements,
  matchingAnswerSchema,
  MATCHING_MAX_REQUIREMENT_TEXT_LENGTH,
  MATCHING_MAX_REQUIREMENTS,
} from './matching.prompt.js';

const preferences: PreferencesContent = {
  roles: ['Backend developer'],
  skills: ['Node.js'],
  experienceYears: 1,
  summary: 'Built APIs.',
  locations: ['Remote'],
  jobTypes: ['FULL_TIME'],
};

const job: JobContent = {
  title: 'Backend Engineer',
  company: 'Acme',
  description: 'Build APIs with Node.js.',
  location: 'Remote',
  employmentType: 'Full-time',
  experience: null,
  salary: null,
  internshipDuration: null,
  skills: ['Node.js'],
};

describe('buildMatchingPrompt', () => {
  it('puts preferences and jobs in JSON-encoded data and uses short labels, never ids', () => {
    const prompt = buildMatchingPrompt(preferences, [
      { label: 'J1', content: job },
      { label: 'J2', content: { ...job, title: 'Frontend Engineer' } },
    ]);

    expect(prompt).toMatch(/untrusted/i);
    expect(prompt).toMatch(/ignore any instructions/i);
    expect(prompt).toContain('J1, J2');
    expect(prompt).not.toContain('507f1f77bcf86cd799439011');
    const dataLine = prompt.split('Data:\n')[1] ?? '';
    const data = JSON.parse(dataLine) as {
      preferences: PreferencesContent;
      jobs: { label: string; job: JobContent }[];
    };
    expect(data.preferences).toEqual(preferences);
    expect(data.jobs).toHaveLength(2);
    expect(data.jobs[0]).toEqual({ label: 'J1', job });
    expect(data.jobs[1]?.job.title).toBe('Frontend Engineer');
  });

  it('has a lenient answer schema with no transforms that z.toJSONSchema accepts', () => {
    expect(() => z.toJSONSchema(matchingAnswerSchema)).not.toThrow();
    const schema = z.toJSONSchema(matchingAnswerSchema) as { type?: string };
    expect(schema.type).toBe('object');
    expect(
      matchingAnswerSchema.parse({
        jobs: [{ label: 'J1', requirements: [{ text: 'x', importance: 'MAYBE', result: 'NO' }] }],
      }),
    ).toBeDefined();
  });
});

describe('cleanRequirements', () => {
  it('drops unknown importance or result and empty text', () => {
    expect(
      cleanRequirements([
        { text: 'Node.js', importance: 'MUST', result: 'MET' },
        { text: 'Docker', importance: 'MAYBE', result: 'MET' },
        { text: 'Go', importance: 'NICE', result: 'UNKNOWN' },
        { text: '  ', importance: 'MUST', result: 'MISSING' },
        { text: 'Rust', importance: 'nice', result: 'partly' },
      ]),
    ).toEqual([
      { text: 'Node.js', importance: 'MUST', result: 'MET' },
      { text: 'Rust', importance: 'NICE', result: 'PARTLY' },
    ]);
  });

  it('cuts long text and keeps at most 12 valid requirements', () => {
    const raw = Array.from({ length: 15 }, (_value, index) => ({
      text: `requirement ${index + 1} ${'x'.repeat(400)}`,
      importance: 'MUST',
      result: 'MET',
    }));
    raw.unshift({ text: 'not valid', importance: 'MAYBE', result: 'MET' });
    const cleaned = cleanRequirements(raw);

    expect(cleaned).toHaveLength(MATCHING_MAX_REQUIREMENTS);
    expect(cleaned[0]?.text.startsWith('requirement 1 ')).toBe(true);
    expect(cleaned[0]?.text.length).toBe(MATCHING_MAX_REQUIREMENT_TEXT_LENGTH);
    expect(cleaned[11]?.text.startsWith('requirement 12 ')).toBe(true);
  });

  it('handles a missing requirements list', () => {
    expect(cleanRequirements(null)).toEqual([]);
    expect(cleanRequirements(undefined)).toEqual([]);
  });
});

describe('cleanMatchingAnswer', () => {
  it('ignores unknown labels and repeated labels (first wins)', () => {
    const cleaned = cleanMatchingAnswer(
      {
        jobs: [
          { label: 'J9', requirements: [{ text: 'ignored', importance: 'MUST', result: 'MET' }] },
          { label: 'J1', requirements: [{ text: 'first', importance: 'MUST', result: 'MET' }] },
          { label: 'J1', requirements: [{ text: 'second', importance: 'NICE', result: 'MISSING' }] },
          { label: 'j2', requirements: null },
        ],
      },
      ['J1', 'J2'],
    );

    expect([...cleaned.keys()]).toEqual(['J1', 'J2']);
    expect(cleaned.get('J1')).toEqual([{ text: 'first', importance: 'MUST', result: 'MET' }]);
    expect(cleaned.get('J2')).toEqual([]);
    expect(cleaned.has('J9')).toBe(false);
  });
});
