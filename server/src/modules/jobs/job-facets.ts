export const WORK_MODES = ['REMOTE', 'HYBRID', 'ONSITE'] as const;
export type WorkMode = (typeof WORK_MODES)[number];

export const JOB_TYPES = ['FULL_TIME', 'PART_TIME', 'INTERNSHIP', 'CONTRACT'] as const;
export type JobType = (typeof JOB_TYPES)[number];

/**
 * Values derived from a job's free-text facts on every write, kept only to filter and count
 * Explore (docs/DECISIONS.md AE). Never returned by any endpoint.
 */
export interface JobFacets {
  workModes: WorkMode[];
  cities: string[];
  experienceMin: number | null;
  experienceMax: number | null;
  jobTypes: JobType[];
  salaryMin: number | null;
  salaryMax: number | null;
  stipendMin: number | null;
  stipendMax: number | null;
  durationMin: number | null;
  durationMax: number | null;
  skillKeys: string[];
}

/** The free-text fields a job's facets are derived from. */
export interface JobFacetSource {
  title?: string | null;
  location?: string | null;
  employmentType?: string | null;
  experience?: string | null;
  salary?: string | null;
  internshipDuration?: string | null;
  skills?: readonly string[] | null;
}

export function emptyJobFacets(): JobFacets {
  return {
    workModes: [],
    cities: [],
    experienceMin: null,
    experienceMax: null,
    jobTypes: [],
    salaryMin: null,
    salaryMax: null,
    stipendMin: null,
    stipendMax: null,
    durationMin: null,
    durationMax: null,
    skillKeys: [],
  };
}

function normalized(text: string | null | undefined): string {
  return (text ?? '').replace(/[\u2010-\u2015\u2212]/g, '-').replace(/~\s*/g, '').trim();
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

// --- work modes -------------------------------------------------------------------------------

const REMOTE_MODE = /\bremote\b|\bwork\s+from\s+home\b|\bwfh\b|\banywhere\b/i;
const HYBRID_MODE = /\bhybrid\b/i;
const ONSITE_MODE = /\bon\s*-?\s*site\b|\bin[\s-]+office\b|\bwork\s+from\s+office\b/i;

export function parseWorkModes(...texts: readonly (string | null | undefined)[]): WorkMode[] {
  const text = texts.map(normalized).join(' ; ');
  const modes = new Set<WorkMode>();
  if (REMOTE_MODE.test(text)) {
    modes.add('REMOTE');
  }
  if (HYBRID_MODE.test(text)) {
    modes.add('HYBRID');
  }
  if (ONSITE_MODE.test(text)) {
    modes.add('ONSITE');
  }
  return WORK_MODES.filter((mode) => modes.has(mode));
}

// --- cities -----------------------------------------------------------------------------------

const CITY_ALIASES: Record<string, string> = {
  bangalore: 'Bengaluru',
  bengalooru: 'Bengaluru',
  bengaluru: 'Bengaluru',
  gurgaon: 'Gurugram',
  gurugram: 'Gurugram',
  bombay: 'Mumbai',
  mumbai: 'Mumbai',
  madras: 'Chennai',
  chennai: 'Chennai',
  calcutta: 'Kolkata',
  kolkata: 'Kolkata',
  'new delhi': 'Delhi',
  delhi: 'Delhi',
  cochin: 'Kochi',
  kochi: 'Kochi',
  trivandrum: 'Thiruvananthapuram',
  thiruvananthapuram: 'Thiruvananthapuram',
};

/** Words about how the work is done, which are not part of a place name ("Hybrid Pune"). */
const WORK_MODE_WORDS =
  /\b(?:remote|work\s+from\s+home|wfh|anywhere(?:\s+in\s+the\s+world)?|hybrid|on\s*-?\s*site|in[\s-]+office|work\s+from\s+office)\b/gi;

/** States, union territories and countries: dropped when a city remains, kept if nothing else is. */
const REGIONS: Record<string, string> = {
  // Indian states and union territories (Delhi and Goa are left as places of their own).
  'andhra pradesh': 'Andhra Pradesh',
  'arunachal pradesh': 'Arunachal Pradesh',
  assam: 'Assam',
  bihar: 'Bihar',
  chhattisgarh: 'Chhattisgarh',
  gujarat: 'Gujarat',
  haryana: 'Haryana',
  'himachal pradesh': 'Himachal Pradesh',
  jharkhand: 'Jharkhand',
  karnataka: 'Karnataka',
  kerala: 'Kerala',
  'madhya pradesh': 'Madhya Pradesh',
  maharashtra: 'Maharashtra',
  manipur: 'Manipur',
  meghalaya: 'Meghalaya',
  mizoram: 'Mizoram',
  nagaland: 'Nagaland',
  odisha: 'Odisha',
  orissa: 'Orissa',
  punjab: 'Punjab',
  rajasthan: 'Rajasthan',
  sikkim: 'Sikkim',
  'tamil nadu': 'Tamil Nadu',
  telangana: 'Telangana',
  tripura: 'Tripura',
  'uttar pradesh': 'Uttar Pradesh',
  uttarakhand: 'Uttarakhand',
  'west bengal': 'West Bengal',
  ladakh: 'Ladakh',
  lakshadweep: 'Lakshadweep',
  puducherry: 'Puducherry',
  pondicherry: 'Pondicherry',
  'andaman and nicobar islands': 'Andaman and Nicobar Islands',
  'dadra and nagar haveli': 'Dadra and Nagar Haveli',
  'daman and diu': 'Daman and Diu',
  'jammu and kashmir': 'Jammu and Kashmir',

  // Countries (Singapore is left as a city).
  india: 'India',
  'united states': 'United States',
  'united states of america': 'United States',
  usa: 'USA',
  'united kingdom': 'United Kingdom',
  uk: 'UK',
  canada: 'Canada',
  australia: 'Australia',
  germany: 'Germany',
  france: 'France',
  spain: 'Spain',
  italy: 'Italy',
  netherlands: 'Netherlands',
  ireland: 'Ireland',
  'new zealand': 'New Zealand',
  'united arab emirates': 'United Arab Emirates',
  uae: 'UAE',
  'saudi arabia': 'Saudi Arabia',
  qatar: 'Qatar',
  japan: 'Japan',
  china: 'China',
  'south korea': 'South Korea',
  brazil: 'Brazil',
  mexico: 'Mexico',
  'south africa': 'South Africa',
  malaysia: 'Malaysia',
  philippines: 'Philippines',
  indonesia: 'Indonesia',
  vietnam: 'Vietnam',
  pakistan: 'Pakistan',
  bangladesh: 'Bangladesh',
  'sri lanka': 'Sri Lanka',
  nepal: 'Nepal',
  poland: 'Poland',
  sweden: 'Sweden',
  switzerland: 'Switzerland',
  portugal: 'Portugal',

  // US states (names that are also major cities are left to the city parser).
  alabama: 'Alabama',
  alaska: 'Alaska',
  arizona: 'Arizona',
  arkansas: 'Arkansas',
  california: 'California',
  colorado: 'Colorado',
  connecticut: 'Connecticut',
  delaware: 'Delaware',
  florida: 'Florida',
  georgia: 'Georgia',
  hawaii: 'Hawaii',
  idaho: 'Idaho',
  illinois: 'Illinois',
  indiana: 'Indiana',
  iowa: 'Iowa',
  kansas: 'Kansas',
  kentucky: 'Kentucky',
  louisiana: 'Louisiana',
  maine: 'Maine',
  maryland: 'Maryland',
  massachusetts: 'Massachusetts',
  michigan: 'Michigan',
  minnesota: 'Minnesota',
  mississippi: 'Mississippi',
  missouri: 'Missouri',
  montana: 'Montana',
  nebraska: 'Nebraska',
  nevada: 'Nevada',
  'new hampshire': 'New Hampshire',
  'new jersey': 'New Jersey',
  'new mexico': 'New Mexico',
  'north carolina': 'North Carolina',
  'north dakota': 'North Dakota',
  ohio: 'Ohio',
  oklahoma: 'Oklahoma',
  oregon: 'Oregon',
  pennsylvania: 'Pennsylvania',
  'rhode island': 'Rhode Island',
  'south carolina': 'South Carolina',
  'south dakota': 'South Dakota',
  tennessee: 'Tennessee',
  texas: 'Texas',
  utah: 'Utah',
  vermont: 'Vermont',
  virginia: 'Virginia',
  'west virginia': 'West Virginia',
  wisconsin: 'Wisconsin',
  wyoming: 'Wyoming',
  al: 'AL',
  ak: 'AK',
  az: 'AZ',
  ar: 'AR',
  ca: 'CA',
  co: 'CO',
  ct: 'CT',
  de: 'DE',
  fl: 'FL',
  ga: 'GA',
  hi: 'HI',
  id: 'ID',
  il: 'IL',
  in: 'IN',
  ia: 'IA',
  ks: 'KS',
  ky: 'KY',
  la: 'LA',
  me: 'ME',
  md: 'MD',
  ma: 'MA',
  mi: 'MI',
  mn: 'MN',
  ms: 'MS',
  mo: 'MO',
  mt: 'MT',
  ne: 'NE',
  nv: 'NV',
  nh: 'NH',
  nj: 'NJ',
  nm: 'NM',
  ny: 'NY',
  nc: 'NC',
  nd: 'ND',
  ok: 'OK',
  or: 'OR',
  pa: 'PA',
  ri: 'RI',
  sc: 'SC',
  sd: 'SD',
  tn: 'TN',
  tx: 'TX',
  ut: 'UT',
  vt: 'VT',
  va: 'VA',
  wa: 'WA',
  wv: 'WV',
  wi: 'WI',
  wy: 'WY',
  dc: 'DC',

  // Canadian provinces and Australian states.
  alberta: 'Alberta',
  'british columbia': 'British Columbia',
  manitoba: 'Manitoba',
  'new brunswick': 'New Brunswick',
  'newfoundland and labrador': 'Newfoundland and Labrador',
  'nova scotia': 'Nova Scotia',
  ontario: 'Ontario',
  'prince edward island': 'Prince Edward Island',
  quebec: 'Quebec',
  saskatchewan: 'Saskatchewan',
  yukon: 'Yukon',
  'northwest territories': 'Northwest Territories',
  nunavut: 'Nunavut',
  ab: 'AB',
  bc: 'BC',
  mb: 'MB',
  nb: 'NB',
  nl: 'NL',
  ns: 'NS',
  nt: 'NT',
  nu: 'NU',
  on: 'ON',
  pe: 'PE',
  qc: 'QC',
  sk: 'SK',
  yt: 'YT',
  'new south wales': 'New South Wales',
  victoria: 'Victoria',
  queensland: 'Queensland',
  'western australia': 'Western Australia',
  'south australia': 'South Australia',
  tasmania: 'Tasmania',
  nsw: 'NSW',
  vic: 'VIC',
  qld: 'QLD',
  tas: 'TAS',
  act: 'ACT',
  // A few common country codes that do not double as a state or province code.
  us: 'US',
  gb: 'GB',
  pt: 'PT',
  fr: 'FR',
  au: 'AU',
  ae: 'AE',
  ie: 'IE',
  nz: 'NZ',
  ch: 'CH',
  se: 'SE',
  es: 'ES',
  it: 'IT',
  br: 'BR',
  mx: 'MX',
  jp: 'JP',
  cn: 'CN',
  za: 'ZA',
};

const CITY_SEPARATORS = /[,;/|()\][\n\r\t]|\s+-\s+/;

function splitLocation(location: string): string[] {
  return normalized(location)
    .split(CITY_SEPARATORS)
    .map((part) =>
      part
        .replace(WORK_MODE_WORDS, ' ')
        .replace(/\s+/g, ' ')
        .replace(/^[\s-]+|[\s-]+$/g, ''),
    )
    .filter((part) => part !== '');
}

function cityKey(part: string): string {
  return part.toLowerCase().replace(/\s+/g, ' ').trim();
}

function canonicalCity(part: string): string {
  const key = cityKey(part);
  // hasOwn: the text is a person's own, and "constructor" is a key of every object.
  return Object.hasOwn(CITY_ALIASES, key) ? (CITY_ALIASES[key] ?? part) : part;
}

export function parseCities(location: string | null | undefined): string[] {
  if (!location) {
    return [];
  }
  const cities: string[] = [];
  const regions: string[] = [];
  const seen = new Set<string>();
  const push = (target: string[], value: string): void => {
    const key = value.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      target.push(value);
    }
  };

  for (const rawPart of splitLocation(location)) {
    const key = cityKey(rawPart);
    if (Object.hasOwn(REGIONS, key)) {
      push(regions, REGIONS[key] ?? rawPart);
    } else {
      push(cities, canonicalCity(rawPart));
    }
  }
  return cities.length > 0 ? cities : regions;
}

// --- experience -------------------------------------------------------------------------------

const EXPERIENCE_NUMBER = '(\\d+(?:\\.\\d+)?)';
const EXPERIENCE_UNIT = '(?:years?|yrs?|months?|mos?)';
const EXPERIENCE_PATTERN = new RegExp(
  [
    String.raw`\b(?:freshers?|entry[\s-]?level)\b`,
    String.raw`\b(?:up\s+to|at\s+most|no\s+more\s+than|less\s+than|under)\s+${EXPERIENCE_NUMBER}\s*(${EXPERIENCE_UNIT})\b`,
    String.raw`\b${EXPERIENCE_NUMBER}\s*(${EXPERIENCE_UNIT})?\s*(?:-|to|through)\s*${EXPERIENCE_NUMBER}\s*(\+)?\s*(${EXPERIENCE_UNIT})\b`,
    String.raw`\b${EXPERIENCE_NUMBER}\s*(?:\+|plus)?\s*(${EXPERIENCE_UNIT})\b`,
  ].join('|'),
  'gi',
);

function toYears(value: number, unit: string): number {
  return /^month|^mo/i.test(unit) ? round2(value / 12) : round2(value);
}

export interface ExperienceRange {
  min: number;
  max: number | null;
}

export function parseExperience(text: string | null | undefined): ExperienceRange | null {
  if (!text) {
    return null;
  }
  const normalizedText = normalized(text);
  const statements = new Map<string, ExperienceRange>();
  EXPERIENCE_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = EXPERIENCE_PATTERN.exec(normalizedText)) !== null) {
    const token = match[0];
    if (/^(?:fresher|entry)/i.test(token)) {
      statements.set('0:1', { min: 0, max: 1 });
      continue;
    }
    if (match[1] !== undefined && match[2] !== undefined) {
      const max = toYears(Number(match[1]), match[2]);
      statements.set(`0:${max}`, { min: 0, max });
      continue;
    }
    if (match[3] !== undefined && match[5] !== undefined && match[7] !== undefined) {
      const min = toYears(Number(match[3]), match[4] ?? match[7]);
      const upper = toYears(Number(match[5]), match[7]);
      if (min > upper) {
        return null;
      }
      // "5-7+ years": 5 is enough and there is no upper end.
      const max = match[6] === undefined ? upper : null;
      statements.set(`${min}:${max}`, { min, max });
      continue;
    }
    if (match[8] !== undefined && match[9] !== undefined) {
      const min = toYears(Number(match[8]), match[9]);
      // A plain "0 years" means the same as "Fresher"; "0+ years" has no upper end.
      const max = min === 0 && !/\+|plus/i.test(token) ? 1 : null;
      statements.set(`${min}:${max}`, { min, max });
    }
  }
  // "Freshers / 0-2 years" says one thing: the numbers are the more exact way of saying it.
  if (statements.size === 2 && [...statements.values()].every((range) => range.min === 0)) {
    statements.delete('0:1');
  }
  if (statements.size !== 1) {
    return null;
  }
  return [...statements.values()][0] ?? null;
}

// --- duration ---------------------------------------------------------------------------------

const DURATION_UNIT = '(?:months?|mos?|weeks?|wks?|years?|yrs?)';
const DURATION_PATTERN = new RegExp(
  [
    String.raw`\b(\d+(?:\.\d+)?)\s*(${DURATION_UNIT})?\s*(?:-|to|through)\s*(\d+(?:\.\d+)?)\s*[+-]?\s*(${DURATION_UNIT})\b`,
    String.raw`\b(\d+(?:\.\d+)?)\s*[+-]?\s*(${DURATION_UNIT})\b`,
  ].join('|'),
  'gi',
);

function toMonths(value: number, unit: string): number {
  const lower = unit.toLowerCase();
  if (/^year|^yr/.test(lower)) {
    return round2(value * 12);
  }
  if (/^week|^wk/.test(lower)) {
    // Whole months, because the filter offers whole months: 10 weeks is found under 3.
    return Math.max(1, Math.round(value / 4));
  }
  return round2(value);
}

export function parseDuration(text: string | null | undefined): ExperienceRange | null {
  if (!text) {
    return null;
  }
  const normalizedText = normalized(text);
  const statements = new Map<string, ExperienceRange>();
  DURATION_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = DURATION_PATTERN.exec(normalizedText)) !== null) {
    if (match[1] !== undefined && match[3] !== undefined && match[4] !== undefined) {
      const firstUnit = match[2] ?? match[4];
      const min = toMonths(Number(match[1]), firstUnit);
      const max = toMonths(Number(match[3]), match[4]);
      if (min > max) {
        return null;
      }
      statements.set(`${min}:${max}`, { min, max });
      continue;
    }
    if (match[5] !== undefined && match[6] !== undefined) {
      const value = toMonths(Number(match[5]), match[6]);
      statements.set(`${value}:${value}`, { min: value, max: value });
    }
  }
  if (statements.size !== 1) {
    return null;
  }
  return [...statements.values()][0] ?? null;
}

// --- job types and internship -----------------------------------------------------------------

const INTERN_WORD = /\bintern(?:ship)?s?\b/i;

export function parseJobTypes(
  employmentType: string | null | undefined,
  title: string | null | undefined,
  duration: ExperienceRange | null,
): JobType[] {
  const text = normalized(employmentType).toLowerCase().replace(/[_-]+/g, ' ');
  const types = new Set<JobType>();
  if (/\bfull\s*time\b|\bpermanent\b|\bvollzeit\b/.test(text)) {
    types.add('FULL_TIME');
  }
  if (/\bpart\s*time\b/.test(text)) {
    types.add('PART_TIME');
  }
  if (INTERN_WORD.test(text)) {
    types.add('INTERNSHIP');
  }
  if (/\bcontract(?:or|s)?\b|\bfreelanc(?:e|er|ers)?\b|\btemporary\b/.test(text)) {
    types.add('CONTRACT');
  }
  if (INTERN_WORD.test(normalized(title)) || duration !== null) {
    types.add('INTERNSHIP');
  }
  return JOB_TYPES.filter((type) => types.has(type));
}

// --- pay --------------------------------------------------------------------------------------

const FOREIGN_CURRENCY =
  /[$£€¥₩₽₺₫₴₦₱฿]|\b(?:usd|gbp|eur|aud|cad|sgd|aed|sar|qar|jpy|cny|rmb|chf|nzd|zar|myr|php|idr|vnd|pkr|bdt|lkr|npr|krw|hkd|twd|thb|try|rub|brl|mxn|ars|clp|cop|pen|sek|nok|dkk|pln|czk|huf|ils|egp|ngn|kes|dollars?|pounds?|euros?|yen|yuan)\b/i;
const RUPEE_MARKER = /₹|\brs\b\.?|\binr\b|\brupees?\b|\b(?:lpa|lakhs?|lacs?|crores?|cr)\b/i;
const HOURLY_OR_DAILY_OR_WEEKLY =
  /\bper\s*hour\b|\bhourly\b|\/\s*(?:hour|hr|h)\b|\ban?\s+hour\b|\bper\s*day\b|\bdaily\b|\/\s*(?:day|d)\b|\ban?\s+day\b|\bper\s*week\b|\bweekly\b|\/\s*(?:week|wk|w)\b|\ban?\s+week\b/i;
const ANNUAL_PERIOD =
  /\bper\s*(?:year|annum|yr)\b|\byearly\b|\bannually\b|\bannual(?:ly)?\b|\/\s*(?:year|yr|y|annum)\b|\blpa\b|\bpa\b|\bp\.?\s*a\.?(?![a-z])/i;
const MONTHLY_PERIOD =
  /\bper\s*month\b|\bmonthly\b|\/\s*(?:month|mo|mth)\b|\ba\s+month\b|\bpm\b/i;
const PAY_NUMBER = /\d+(?:,\d{2,3})*(?:\.\d+)?/g;

type ParsedPay =
  | { kind: 'unpaid' }
  | { kind: 'paid'; period: 'ANNUAL' | 'MONTHLY'; min: number; max: number };

function scaleAfter(text: string, end: number): number | null {
  const rest = text.slice(end, end + 16);
  const match = /^\s*(lpa|lakhs?|lacs?|crores?|cr|l|k)\b/i.exec(rest);
  if (!match?.[1]) {
    return null;
  }
  const unit = match[1].toLowerCase();
  if (/^(?:crores?|cr)$/.test(unit)) {
    return 10_000_000;
  }
  if (/^(?:lpa|lakhs?|lacs?|l)$/.test(unit)) {
    return 100_000;
  }
  return 1_000;
}

function parsePay(raw: string | null | undefined): ParsedPay | null {
  if (!raw) {
    return null;
  }
  const text = normalized(raw);
  const lower = text.toLowerCase();
  if (/\bunpaid\b/.test(lower)) {
    return { kind: 'unpaid' };
  }
  if (FOREIGN_CURRENCY.test(text)) {
    return null;
  }
  if (HOURLY_OR_DAILY_OR_WEEKLY.test(text)) {
    return null;
  }
  if (!RUPEE_MARKER.test(text)) {
    return null;
  }
  const annual = ANNUAL_PERIOD.test(text);
  const monthly = MONTHLY_PERIOD.test(text);
  if (annual && monthly) {
    return null;
  }

  const matches: { value: number; end: number; scale: number | null }[] = [];
  PAY_NUMBER.lastIndex = 0;
  let numberMatch: RegExpExecArray | null;
  while ((numberMatch = PAY_NUMBER.exec(text)) !== null) {
    const token = numberMatch[0];
    const value = Number(token.replace(/,/g, ''));
    if (!Number.isFinite(value)) {
      return null;
    }
    matches.push({ value, end: numberMatch.index + token.length, scale: scaleAfter(text, numberMatch.index + token.length) });
  }
  if (matches.length === 0 || matches.length > 2) {
    return null;
  }

  const knownScales = [...new Set(matches.map((match) => match.scale).filter((scale): scale is number => scale !== null))];
  const fallbackScale = knownScales.length === 1 ? (knownScales[0] ?? null) : null;
  const amounts = matches.map((match) => {
    // "8-12 LPA" lends its unit to the 8; "8 LPA + 10,000 bonus" must not lend it to the 10,000.
    const scale = match.scale ?? (match.value < 1_000 ? fallbackScale : null);
    return scale === null ? match.value : Math.round(match.value * scale);
  });
  const [min, max] = amounts.length === 1 ? [amounts[0]!, amounts[0]!] : [amounts[0]!, amounts[1]!];
  if (min === undefined || max === undefined || min > max) {
    return null;
  }

  if (!annual && !monthly) {
    const impliedAnnual = matches.some((match) => match.scale !== null && match.scale !== 1_000);
    if (!impliedAnnual) {
      return null;
    }
    return { kind: 'paid', period: 'ANNUAL', min, max };
  }
  if (monthly) {
    return { kind: 'paid', period: 'MONTHLY', min, max };
  }
  return { kind: 'paid', period: 'ANNUAL', min, max };
}

// --- derive -----------------------------------------------------------------------------------

export function deriveJobFacets(job: JobFacetSource): JobFacets {
  const facets = emptyJobFacets();
  facets.workModes = parseWorkModes(job.location, job.employmentType);
  facets.cities = parseCities(job.location);

  const experience = parseExperience(job.experience);
  facets.experienceMin = experience?.min ?? null;
  facets.experienceMax = experience?.max ?? null;

  const duration = parseDuration(job.internshipDuration);
  facets.durationMin = duration?.min ?? null;
  facets.durationMax = duration?.max ?? null;

  facets.jobTypes = parseJobTypes(job.employmentType, job.title, duration);
  const isInternship = facets.jobTypes.includes('INTERNSHIP');

  const pay = parsePay(job.salary);
  if (pay?.kind === 'unpaid') {
    facets.stipendMin = 0;
    facets.stipendMax = 0;
  } else if (pay?.kind === 'paid') {
    if (isInternship) {
      facets.stipendMin = pay.period === 'MONTHLY' ? pay.min : Math.round(pay.min / 12);
      facets.stipendMax = pay.period === 'MONTHLY' ? pay.max : Math.round(pay.max / 12);
    } else {
      facets.salaryMin = pay.period === 'ANNUAL' ? pay.min : pay.min * 12;
      facets.salaryMax = pay.period === 'ANNUAL' ? pay.max : pay.max * 12;
    }
  }

  const seen = new Set<string>();
  for (const skill of job.skills ?? []) {
    const key = skill.trim().toLowerCase();
    if (key !== '' && !seen.has(key)) {
      seen.add(key);
      facets.skillKeys.push(key);
    }
  }
  return facets;
}
