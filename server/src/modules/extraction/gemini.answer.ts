import { z } from 'zod';
import { departmentSchema, type DepartmentCode } from '../departments.js';
import { extractedJobDataSchema, type ExtractedJobData } from './extraction.data.js';
import { isDateStated, isStated } from './gemini.grounding.js';
import { addressesIn, toWebAddress, withoutLinkLines } from './page-links.js';

/**
 * What Gemini is asked to return, and the check of every value it does return. The check is done
 * value by value: one bad value is dropped and the others stay.
 */

const PAGE_KINDS = ['ONE_JOB', 'JOB_LIST', 'NO_JOB'] as const;
export type PageKind = (typeof PAGE_KINDS)[number];

export type CheckedFields = Pick<
  ExtractedJobData,
  | 'title'
  | 'company'
  | 'location'
  | 'employmentType'
  | 'experience'
  | 'salary'
  | 'internshipDuration'
  | 'department'
  | 'applicationUrl'
  | 'skills'
  | 'closingDate'
>;

export interface JobReading {
  pageKind: PageKind;
  /** Values that passed the check. */
  fields: CheckedFields;
  /** The first and last lines of the page content that hold the description. Not yet copied. */
  description: { firstLine: number; lastLine: number } | null;
  model: string;
  /** Names of the fields whose value was dropped. */
  dropped: string[];
}

const nullableText = z.string().nullable();

/** The answer Gemini is asked for. There is deliberately no description and no URL. */
const requestedAnswer = z.object({
  pageKind: z.enum(PAGE_KINDS),
  title: nullableText,
  company: nullableText,
  locations: z.array(z.string()),
  employmentType: nullableText,
  department: departmentSchema.nullable(),
  experience: nullableText,
  salary: nullableText,
  internshipDuration: nullableText,
  skills: z.array(z.string()),
  closingDate: z.iso.date().nullable(),
  applicationUrl: nullableText,
  descriptionFirstLine: z.number().int().nullable(),
  descriptionLastLine: z.number().int().nullable(),
});
type AnswerField = keyof z.infer<typeof requestedAnswer>;

/**
 * Accepts any object that says what the page shows, so a small mistake does not void the answer. Its
 * JSON schema, which is what Gemini sees, still asks for everything.
 */
export const answerSchema: z.ZodType<{ pageKind: PageKind } & Partial<Record<AnswerField, unknown>>> = z
  .looseObject({ pageKind: z.enum(PAGE_KINDS) })
  .meta(z.toJSONSchema(requestedAnswer));

const LIMITS = extractedJobDataSchema.shape;
const MAX_SKILLS = 30;

/** Null, missing or empty: the model says that the page does not state it. */
function isBlank(value: unknown): boolean {
  return value === null || value === undefined || (typeof value === 'string' && value.trim() === '');
}

/**
 * Keeps the values that fit their field and that the page states (gemini.grounding.ts). This is what
 * stops the model from inventing a company or a salary: it can only point at what is there. Throws
 * when `raw` is not an object or has no valid `pageKind`.
 */
export function checkAnswer(raw: unknown, content: string): Omit<JobReading, 'model'> {
  const answer = answerSchema.parse(raw);
  const dropped = new Set<string>();
  const statedText = withoutLinkLines(content);

  /** The value, when it is good. Otherwise null, and `field` is noted as dropped unless it was blank. */
  function check(
    field: string,
    limit: z.ZodType<string | null>,
    value: unknown,
    isOnPage: (value: string, content: string) => boolean = isStated,
  ): string | null {
    if (isBlank(value)) {
      return null;
    }
    const fitting = limit.safeParse(value);
    if (fitting.success && fitting.data !== null && isOnPage(fitting.data, statedText)) {
      return fitting.data;
    }
    dropped.add(field);
    return null;
  }

  function checkList(field: string, limit: z.ZodType<string | null>, values: unknown): string[] {
    if (!Array.isArray(values)) {
      if (!isBlank(values)) {
        dropped.add(field);
      }
      return [];
    }
    const good = values.map((value) => check(field, limit, value)).filter((value) => value !== null);
    return good.filter((value, index) => good.findIndex((other) => other.toLowerCase() === value.toLowerCase()) === index);
  }

  function joinPlaces(places: readonly string[]): string | null {
    let joined = '';
    for (const place of places) {
      const longer = joined === '' ? place : `${joined}; ${place}`;
      if (!LIMITS.location.safeParse(longer).success) {
        dropped.add('location');
        break;
      }
      joined = longer;
    }
    return joined === '' ? null : joined;
  }

  function firstSkills(skills: string[]): string[] {
    if (skills.length > MAX_SKILLS) {
      dropped.add('skills');
    }
    return skills.slice(0, MAX_SKILLS);
  }

  function checkDepartment(value: unknown): DepartmentCode | null {
    if (isBlank(value)) {
      return null;
    }
    const fitting = departmentSchema.safeParse(value);
    if (fitting.success) {
      return fitting.data;
    }
    dropped.add('department');
    return null;
  }

  /** The full address, only when the page has exactly that one: a changed address leads elsewhere. */
  function checkApplicationUrl(value: unknown): string | null {
    if (isBlank(value)) {
      return null;
    }
    const address = typeof value === 'string' ? toWebAddress(value) : null;
    if (address !== null && LIMITS.applicationUrl.safeParse(address).success && addressesIn(content).has(address)) {
      return address;
    }
    dropped.add('applicationUrl');
    return null;
  }

  const fields: CheckedFields = {
    title: check('title', LIMITS.title, answer.title),
    company: check('company', LIMITS.company, answer.company),
    location: joinPlaces(checkList('location', LIMITS.location, answer.locations)),
    employmentType: check('employmentType', LIMITS.employmentType, answer.employmentType),
    // The one field chosen by judgement: it is not copied from the page, but must be a known code.
    department: checkDepartment(answer.department),
    experience: check('experience', LIMITS.experience, answer.experience),
    salary: check('salary', LIMITS.salary, answer.salary),
    internshipDuration: check('internshipDuration', LIMITS.internshipDuration, answer.internshipDuration),
    skills: firstSkills(checkList('skills', LIMITS.skills.element, answer.skills)),
    closingDate: check('closingDate', LIMITS.closingDate, answer.closingDate, isDateStated),
    applicationUrl: checkApplicationUrl(answer.applicationUrl),
  };

  const first = answer.descriptionFirstLine;
  const last = answer.descriptionLastLine;
  let description: { firstLine: number; lastLine: number } | null = null;
  if (!isBlank(first) || !isBlank(last)) {
    const lastContentLine = content.split('\n').length;
    if (
      typeof first === 'number' &&
      typeof last === 'number' &&
      Number.isInteger(first) &&
      Number.isInteger(last) &&
      first >= 1 &&
      first <= last &&
      last <= lastContentLine
    ) {
      description = { firstLine: first, lastLine: last };
    } else {
      dropped.add('description');
    }
  }
  return { pageKind: answer.pageKind, fields, description, dropped: [...dropped] };
}
