/**
 * Scores a draft from link reading against the answers written down for a saved page. Scoring only:
 * it imports nothing from the extraction code, so the same yardstick measures any version of it.
 * The rules are in `evaluation/extraction/README.md`.
 */

export const FIELD_NAMES = [
  'title',
  'company',
  'location',
  'employmentType',
  'experience',
  'salary',
  'internshipDuration',
  'skills',
  'closingDate',
] as const;

export type FieldName = (typeof FIELD_NAMES)[number];

/**
 * - `right`: the draft has what the page states, or nothing where the page states nothing.
 * - `wrong`: the page states it and the draft has something else.
 * - `missed`: the page states it and the draft is empty.
 * - `invented`: the page does not state it and the draft has a value.
 */
export type FieldResult = 'right' | 'wrong' | 'missed' | 'invented';

export type PostingKind = 'ONE_JOB' | 'JOB_LIST' | 'NO_JOB';

/** What a careful reader types for a page. A value the page does not state is `null` (`[]` for skills). */
export interface PostingTruth {
  title: string | null;
  company: string | null;
  location: string | null;
  employmentType: string | null;
  experience: string | null;
  salary: string | null;
  internshipDuration: string | null;
  skills: string[];
  closingDate: string | null;
}

/** The fields of a draft that are scored. A draft from the extraction code has all of them. */
export interface DraftFields {
  title: string | null;
  company: string | null;
  location: string | null;
  employmentType: string | null;
  experience: string | null;
  salary: string | null;
  internshipDuration: string | null;
  skills: readonly string[];
  closingDate: string | null;
}

export interface Posting {
  name: string;
  url: string;
  set: 'tune' | 'final';
  kind: PostingKind;
  linkedIn: boolean;
  truth: PostingTruth | null;
}

export interface FieldScore {
  field: FieldName;
  result: FieldResult;
  /** Whether the page states a value. A `right` with `stated: false` is a field correctly left empty. */
  stated: boolean;
  expected: string | null;
  actual: string | null;
  /** Skills only: how many of the stated skills the draft has. */
  found?: number;
  total?: number;
}

export interface FieldTally {
  /** Stated and found. */
  right: number;
  wrong: number;
  missed: number;
  invented: number;
  /** Not stated and left empty. */
  emptyOk: number;
}

const ALTERNATIVE_SEPARATOR = '|';
const PLACE_SEPARATOR = ';';
/** Words that change nothing: "per month" and "/month" are the same, and so are "$" and "USD". */
const IGNORED_WORDS = new Set(['per', 'a', 'an', 'usd', 'inr', 'gbp', 'eur', 'rs']);
const WORD_ALIASES = new Map([
  ['yr', 'year'],
  ['yrs', 'year'],
  ['annum', 'year'],
  ['annual', 'year'],
  ['annually', 'year'],
  ['yearly', 'year'],
  ['monthly', 'month'],
  ['mo', 'month'],
  ['hourly', 'hour'],
  ['hr', 'hour'],
  ['weekly', 'week'],
]);

const AMOUNT_UNIT = '(k|l|lpa|lakhs?|lacs?)';
const NUMBER = '(\\d+(?:\\.\\d+)?)';

function multiplierOf(unit: string): number {
  return unit === 'k' ? 1_000 : 100_000;
}

/** "55L", "8-12 LPA" and "207K" become whole numbers, so "$207K" equals "USD 207000". */
function spellOutAmounts(text: string): string {
  return text
    .replace(new RegExp(`${NUMBER}\\s*(?:-|–|—|to)\\s*${NUMBER}\\s*${AMOUNT_UNIT}\\b`, 'g'), (_match, low: string, high: string, unit: string) =>
      `${String(Math.round(Number(low) * multiplierOf(unit)))}-${String(Math.round(Number(high) * multiplierOf(unit)))}`,
    )
    .replace(new RegExp(`${NUMBER}\\s*${AMOUNT_UNIT}\\b`, 'g'), (_match, amount: string, unit: string) =>
      String(Math.round(Number(amount) * multiplierOf(unit))),
    );
}

function stem(word: string): string {
  const aliased = WORD_ALIASES.get(word) ?? word;
  return aliased.length > 3 && aliased.endsWith('s') && !aliased.endsWith('ss') ? aliased.slice(0, -1) : aliased;
}

/**
 * Lower case, no punctuation, one space between words, no plural "s", no thousands separators,
 * amounts written out ("55L" is 5500000), and a range ("3-5", "3 to 5") written the same way.
 * `C++` and `C#` stay apart from `C`.
 */
export function normalize(text: string): string {
  const withoutCommas = text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/c\+\+/g, 'cpp')
    .replace(/c#/g, 'csharp')
    .replace(/[₹$£€]/g, '')
    .replace(/(\d),(?=\d)/g, '$1');
  return spellOutAmounts(withoutCommas)
    .replace(/(\d)\s*(?:-|–|—|to)\s*(?=\d)/g, '$1~')
    .replace(/[^\p{L}\p{N}~]+/gu, ' ')
    .split(' ')
    .filter((word) => word !== '')
    .map(stem)
    .filter((word) => !IGNORED_WORDS.has(word))
    .join(' ');
}

function containsPhrase(haystack: string, needle: string): boolean {
  return needle !== '' && ` ${haystack} `.includes(` ${needle} `);
}

function alternativesOf(truthValue: string): string[] {
  return truthValue
    .split(ALTERNATIVE_SEPARATOR)
    .map(normalize)
    .filter((alternative) => alternative !== '');
}

function sameWordsAtTheStart(a: string, b: string): boolean {
  const [shorter, longer] = a.length <= b.length ? [a, b] : [b, a];
  return shorter !== '' && (longer === shorter || longer.startsWith(`${shorter} `));
}

type Matcher = (truthValue: string, draftValue: string) => boolean;

const matchTitle: Matcher = (truthValue, draftValue) => {
  const actual = normalize(draftValue);
  return alternativesOf(truthValue).includes(actual);
};

const matchCompany: Matcher = (truthValue, draftValue) => {
  const actual = normalize(draftValue);
  return alternativesOf(truthValue).some((alternative) => sameWordsAtTheStart(alternative, actual));
};

/** The draft may say more than the page, never less. */
const matchPhrase: Matcher = (truthValue, draftValue) => {
  const actual = normalize(draftValue);
  return alternativesOf(truthValue).some((alternative) => containsPhrase(actual, alternative));
};

const matchLocation: Matcher = (truthValue, draftValue) => {
  const actual = normalize(draftValue);
  return truthValue
    .split(PLACE_SEPARATOR)
    .filter((place) => place.trim() !== '')
    .every((place) => alternativesOf(place).some((alternative) => containsPhrase(actual, alternative)));
};

const matchDate: Matcher = (truthValue, draftValue) => truthValue.trim() === draftValue.trim();

const MATCHERS: Record<Exclude<FieldName, 'skills'>, Matcher> = {
  title: matchTitle,
  company: matchCompany,
  location: matchLocation,
  employmentType: matchPhrase,
  experience: matchPhrase,
  salary: matchPhrase,
  internshipDuration: matchPhrase,
  closingDate: matchDate,
};

function isEmpty(value: string | null): boolean {
  return value === null || value.trim() === '';
}

function judge(stated: boolean, empty: boolean, matches: () => boolean): FieldResult {
  if (!stated) {
    return empty ? 'right' : 'invented';
  }
  if (empty) {
    return 'missed';
  }
  return matches() ? 'right' : 'wrong';
}

function scoreTextField(field: Exclude<FieldName, 'skills'>, expected: string | null, actual: string | null): FieldScore {
  const stated = !isEmpty(expected);
  const matcher = MATCHERS[field];
  const result = judge(stated, isEmpty(actual), () => matcher(expected ?? '', actual ?? ''));
  return { field, result, stated, expected: stated ? expected : null, actual: isEmpty(actual) ? null : actual };
}

function scoreSkills(expected: readonly string[], actual: readonly string[]): FieldScore {
  const wanted = expected.filter((skill) => skill.trim() !== '');
  const have = actual.map(normalize).filter((skill) => skill !== '');
  const found = wanted.filter((skill) =>
    alternativesOf(skill).some((alternative) => have.some((skillOfDraft) => containsPhrase(skillOfDraft, alternative))),
  ).length;
  const stated = wanted.length > 0;
  const result = judge(stated, have.length === 0, () => found === wanted.length);
  return {
    field: 'skills',
    result,
    stated,
    expected: stated ? wanted.join(', ') : null,
    actual: actual.length > 0 ? actual.join(', ') : null,
    found,
    total: wanted.length,
  };
}

/** One score for each field in `FIELD_NAMES`, in that order. */
export function scorePosting(truth: PostingTruth, draft: DraftFields): FieldScore[] {
  return FIELD_NAMES.map((field) =>
    field === 'skills'
      ? scoreSkills(truth.skills, draft.skills)
      : scoreTextField(field, truth[field], draft[field]),
  );
}

function emptyTally(): FieldTally {
  return { right: 0, wrong: 0, missed: 0, invented: 0, emptyOk: 0 };
}

export interface SkillsCoverage {
  /** Stated skills the drafts have. */
  found: number;
  /** Stated skills in all. */
  total: number;
}

/** Adds up the stated skills found across pages. Pages that state no skill add nothing. */
export function tallySkillsFound(scoresOfPages: readonly (readonly FieldScore[])[]): SkillsCoverage {
  let found = 0;
  let total = 0;
  for (const scores of scoresOfPages) {
    for (const score of scores) {
      if (score.field === 'skills' && score.stated) {
        found += score.found ?? 0;
        total += score.total ?? 0;
      }
    }
  }
  return { found, total };
}

/** Adds up the scores of many pages, field by field. */
export function tallyScores(scoresOfPages: readonly (readonly FieldScore[])[]): Record<FieldName, FieldTally> {
  const tally = Object.fromEntries(FIELD_NAMES.map((field) => [field, emptyTally()])) as Record<FieldName, FieldTally>;
  for (const scores of scoresOfPages) {
    for (const score of scores) {
      const counts = tally[score.field];
      if (score.result === 'right' && !score.stated) {
        counts.emptyOk += 1;
      } else {
        counts[score.result] += 1;
      }
    }
  }
  return tally;
}
