import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const errors = [];
const fail = (message) => errors.push(message);

function readJson(name) {
  const file = path.join(here, name);
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    fail(`${name}: cannot be read as JSON (${error.message})`);
    return null;
  }
}

const profiles = readJson('profiles.json');
const jobs = readJson('jobs.json');
const relevance = readJson('relevance.json');
const reasons = readJson('reasons.json');

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isNonEmptyString = (value) => typeof value === 'string' && value.trim().length > 0;
const isTrimmed = (value) => typeof value === 'string' && value === value.trim();
const sameKeys = (actual, expected) =>
  [...actual].sort().join(',') === [...expected].sort().join(',');

const JOB_TYPES = new Set(['FULL_TIME', 'PART_TIME', 'INTERNSHIP', 'CONTRACT']);
const REASON_KINDS = new Set(['fit', 'other-words', 'look-alike', 'too-senior']);
const NUMBER_WORDS = {
  'a couple of': 2, 'a few': 3, several: 3,
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6,
  seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12
};

// Real, well-known employers that must not appear in the invented company names.
const REAL_COMPANY_NAMES = [
  'TCS', 'Tata Consultancy Services', 'Infosys', 'Wipro', 'HCL', 'Tech Mahindra',
  'Accenture', 'Cognizant', 'Capgemini', 'IBM', 'Microsoft', 'Google', 'Alphabet',
  'Amazon', 'Apple', 'Meta', 'Facebook', 'Netflix', 'Adobe', 'Oracle', 'Salesforce',
  'SAP', 'Deloitte', 'PwC', 'EY', 'KPMG', 'Flipkart', 'Swiggy', 'Zomato', 'Paytm',
  'PhonePe', 'Razorpay', 'CRED', 'Nykaa', 'Meesho', 'Ola', 'Uber', 'Zoho',
  'Freshworks', 'Dream11', 'Byju', 'Unacademy', 'Vedantu', 'Reliance', 'Tata',
  'Mahindra', 'Maruti', 'Hyundai', 'Hero', 'Bajaj', 'TVS', 'Ashok Leyland', 'Bosch',
  'Siemens', 'ABB', 'Larsen', 'Honeywell', 'Dell', 'HP', 'Lenovo', 'Cisco', 'Intel',
  'Nvidia', 'Goldman Sachs', 'JPMorgan', 'Citibank', 'ICICI', 'HDFC', 'SBI', 'Axis',
  'Kotak', 'Airtel', 'Jio', 'Vodafone', 'Acko', 'PolicyBazaar', 'Zerodha', 'Groww',
  'Rapido', 'Delhivery', 'Blue Dart', 'DTDC', 'FedEx', 'DHL', 'MakeMyTrip', 'Yatra',
  'IRCTC', 'IndiGo', 'Air India', 'SpiceJet', 'Vistara', 'Akasa', 'ITC',
  'Hindustan Unilever', 'Nestle', 'Britannia', 'Amul', 'Dabur', 'Marico',
  'Asian Paints', 'UltraTech', 'JSW', 'Vedanta', 'ONGC', 'IOC', 'BPCL', 'NTPC',
  'BHEL', 'GAIL', 'Coal India', 'WNS', 'Genpact', 'Mphasis', 'LTIMindtree'
];

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// ---------- profiles.json ----------
let profileList = [];
const profileById = new Map();
if (!Array.isArray(profiles)) {
  fail('profiles.json: top level must be an array');
} else {
  profileList = profiles;
  if (profiles.length !== 10) fail(`profiles.json: expected 10 profiles, found ${profiles.length}`);
  for (const [index, profile] of profiles.entries()) {
    const label = `profiles[${index}]`;
    if (!isObject(profile)) {
      fail(`${label}: must be an object`);
      continue;
    }
    if (!sameKeys(Object.keys(profile), ['id', 'description', 'preferences'])) {
      fail(`${label}: must have exactly id, description, preferences`);
    }
    if (!isNonEmptyString(profile.id) || !/^P\d{2}$/.test(profile.id)) {
      fail(`${label}: id must look like P01`);
    } else if (profileById.has(profile.id)) {
      fail(`${label}: duplicate profile id ${profile.id}`);
    } else {
      profileById.set(profile.id, profile);
    }
    if (!isNonEmptyString(profile.description)) fail(`${label}: description must be a non-empty string`);

    const pref = profile.preferences;
    if (!isObject(pref)) {
      fail(`${label}: preferences must be an object`);
      continue;
    }
    if (!sameKeys(Object.keys(pref), ['roles', 'skills', 'experienceYears', 'summary', 'locations', 'jobTypes'])) {
      fail(`${label}: preferences must have exactly roles, skills, experienceYears, summary, locations, jobTypes (and no updatedAt)`);
    }

    const checkStringList = (field, maxItems, maxLength) => {
      const value = pref[field];
      if (!Array.isArray(value)) {
        fail(`${label}: preferences.${field} must be an array`);
        return;
      }
      if (value.length > maxItems) fail(`${label}: preferences.${field} has ${value.length} items (max ${maxItems})`);
      const seen = new Set();
      for (const item of value) {
        if (!isNonEmptyString(item)) {
          fail(`${label}: preferences.${field} items must be non-empty strings`);
          continue;
        }
        if (!isTrimmed(item)) fail(`${label}: preferences.${field} item "${item}" is not trimmed`);
        if (item.length > maxLength) fail(`${label}: preferences.${field} item "${item}" is longer than ${maxLength}`);
        const lower = item.toLowerCase();
        if (seen.has(lower)) fail(`${label}: preferences.${field} has duplicate "${item}" (case-insensitive)`);
        seen.add(lower);
      }
    };
    checkStringList('roles', 10, 80);
    checkStringList('skills', 50, 50);
    checkStringList('locations', 10, 80);

    const exp = pref.experienceYears;
    if (exp !== null) {
      if (typeof exp !== 'number' || !Number.isFinite(exp) || exp < 0 || exp > 50) {
        fail(`${label}: preferences.experienceYears must be null or a number from 0 to 50`);
      } else if (Math.abs(exp * 10 - Math.round(exp * 10)) > 1e-9) {
        fail(`${label}: preferences.experienceYears must have at most one decimal`);
      }
    }

    const summary = pref.summary;
    if (summary !== null) {
      if (typeof summary !== 'string') fail(`${label}: preferences.summary must be null or a string`);
      else if (summary.length > 2000) fail(`${label}: preferences.summary is longer than 2000 characters`);
      else if (summary.trim() === '') fail(`${label}: preferences.summary should be null instead of an empty string`);
      else if (!isTrimmed(summary)) fail(`${label}: preferences.summary is not trimmed`);
    }

    const types = pref.jobTypes;
    if (!Array.isArray(types)) {
      fail(`${label}: preferences.jobTypes must be an array`);
    } else {
      const seenTypes = new Set();
      for (const type of types) {
        if (!JOB_TYPES.has(type)) fail(`${label}: preferences.jobTypes has invalid value ${JSON.stringify(type)}`);
        if (seenTypes.has(type)) fail(`${label}: preferences.jobTypes repeats ${type}`);
        seenTypes.add(type);
      }
    }

    const roleOrSkillCount = (Array.isArray(pref.roles) ? pref.roles.length : 0) + (Array.isArray(pref.skills) ? pref.skills.length : 0);
    if (roleOrSkillCount < 1) fail(`${label}: at least one role or skill is required`);
  }

  if (profiles.length === 10) {
    const withNullExp = profiles.filter((p) => p?.preferences?.experienceYears === null).length;
    const withNullSummary = profiles.filter((p) => p?.preferences?.summary === null).length;
    const withNoSkills = profiles.filter((p) => Array.isArray(p?.preferences?.skills) && p.preferences.skills.length === 0).length;
    const withLongSkills = profiles.filter((p) => Array.isArray(p?.preferences?.skills) && p.preferences.skills.length >= 10).length;
    const vague = profiles.filter((p) => {
      const pref = p?.preferences;
      return pref && Array.isArray(pref.roles) && pref.roles.length === 2 &&
        Array.isArray(pref.skills) && pref.skills.length === 0 &&
        pref.summary === null && pref.experienceYears === null;
    }).length;
    if (withNullExp < 1) fail('profiles.json: expected at least one profile with experienceYears null');
    if (withNullSummary < 1) fail('profiles.json: expected at least one profile with summary null');
    if (withNoSkills < 1) fail('profiles.json: expected one vague profile with no skills');
    if (withLongSkills < 1) fail('profiles.json: expected at least one profile with a long skill list');
    if (vague < 1) fail('profiles.json: expected a vague profile with exactly two roles, no skills, no summary and null experienceYears');
  }
}

// ---------- jobs.json ----------
const jobList = Array.isArray(jobs) ? jobs : [];
const jobById = new Map();
const jobFields = ['id', 'title', 'company', 'description', 'location', 'employmentType', 'experience', 'salary', 'internshipDuration', 'skills'];
const bannedPatterns = REAL_COMPANY_NAMES.map((name) => new RegExp(`(^|[^A-Za-z0-9])${escapeRegExp(name)}([^A-Za-z0-9]|$)`, 'i'));
const contactPattern = /https?:\/\/|www\.|@[a-z0-9.-]+\.[a-z]{2,}|\b[6-9]\d{9}\b/i;

if (!Array.isArray(jobs)) {
  fail('jobs.json: top level must be an array');
} else {
  if (jobs.length !== 310) fail(`jobs.json: expected 310 jobs, found ${jobs.length}`);
  for (const [index, job] of jobs.entries()) {
    const label = `jobs[${index}]${job && typeof job.id === 'string' ? ` (${job.id})` : ''}`;
    if (!isObject(job)) {
      fail(`${label}: must be an object`);
      continue;
    }
    if (!sameKeys(Object.keys(job), jobFields)) {
      fail(`${label}: must have exactly fields ${jobFields.join(', ')}`);
    }
    if (!isNonEmptyString(job.id) || !/^J\d{3}$/.test(job.id)) {
      fail(`${label}: id must look like J001`);
    } else if (jobById.has(job.id)) {
      fail(`${label}: duplicate job id ${job.id}`);
    } else {
      jobById.set(job.id, job);
    }
    if (!isNonEmptyString(job.title)) fail(`${label}: title must be a non-empty string`);
    if (!isNonEmptyString(job.company)) fail(`${label}: company must be a non-empty string`);
    if (!isNonEmptyString(job.description)) fail(`${label}: description must be a non-empty string`);
    else if (job.description.length > 3000) fail(`${label}: description is longer than 3000 characters`);
    if (job.location !== null && !isNonEmptyString(job.location)) fail(`${label}: location must be null or a non-empty string`);
    if (job.employmentType !== null && !JOB_TYPES.has(job.employmentType)) {
      fail(`${label}: employmentType must be null or one of ${[...JOB_TYPES].join(', ')}`);
    }
    if (job.experience !== null && !isNonEmptyString(job.experience)) fail(`${label}: experience must be null or a non-empty string`);
    if (job.salary !== null && !isNonEmptyString(job.salary)) fail(`${label}: salary must be null or a non-empty string`);
    if (job.internshipDuration !== null && !isNonEmptyString(job.internshipDuration)) {
      fail(`${label}: internshipDuration must be null or a non-empty string`);
    }
    if (job.internshipDuration !== null && job.employmentType !== 'INTERNSHIP') {
      fail(`${label}: internshipDuration is set but employmentType is not INTERNSHIP`);
    }
    if (job.employmentType === 'INTERNSHIP' && job.internshipDuration === null) {
      fail(`${label}: INTERNSHIP posting has null internshipDuration`);
    }
    if (!Array.isArray(job.skills)) {
      fail(`${label}: skills must be an array`);
    } else {
      const seen = new Set();
      for (const skill of job.skills) {
        if (!isNonEmptyString(skill)) {
          fail(`${label}: skills must contain non-empty strings`);
          continue;
        }
        if (skill.length > 80) fail(`${label}: skill "${skill}" is longer than 80 characters`);
        const lower = skill.toLowerCase();
        if (seen.has(lower)) fail(`${label}: duplicate skill "${skill}"`);
        seen.add(lower);
      }
    }

    const company = typeof job.company === 'string' ? job.company : '';
    for (const pattern of bannedPatterns) {
      if (pattern.test(company)) fail(`${label}: company "${company}" matches a real company name`);
    }
    for (const field of ['title', 'company', 'description']) {
      if (typeof job[field] === 'string' && contactPattern.test(job[field])) {
        fail(`${label}: ${field} contains a link, e-mail address or phone number`);
      }
    }
  }

  const expectedIds = Array.from({ length: 310 }, (_, i) => `J${String(i + 1).padStart(3, '0')}`);
  for (const id of expectedIds) {
    if (!jobById.has(id)) fail(`jobs.json: missing job id ${id}`);
  }

  const descriptions = jobs.map((job) => (typeof job?.description === 'string' ? job.description : ''));
  const lengths = descriptions.map((text) => text.length);
  if (lengths.length) {
    if (Math.min(...lengths) > 130) fail('jobs.json: expected at least one one-line description (<= 130 characters)');
    if (Math.max(...lengths) < 2200) fail('jobs.json: expected at least one long description around 2500 characters (>= 2200)');
    if (Math.max(...lengths) > 2800) fail('jobs.json: longest description is well above 2500 characters (> 2800)');
  }
  const emptySkillJobs = jobs.filter((job) => Array.isArray(job.skills) && job.skills.length === 0).length;
  const nullExpJobs = jobs.filter((job) => job.experience === null).length;
  const nullSalaryJobs = jobs.filter((job) => job.salary === null).length;
  const nullLocationJobs = jobs.filter((job) => job.location === null).length;
  const internships = jobs.filter((job) => job.employmentType === 'INTERNSHIP').length;
  if (emptySkillJobs < 5) fail('jobs.json: expected several postings with empty skills');
  if (nullExpJobs < 1) fail('jobs.json: expected some postings with null experience');
  if (nullSalaryJobs < 1) fail('jobs.json: expected some postings with null salary');
  if (nullLocationJobs < 1) fail('jobs.json: expected at least one posting with null location');
  if (internships < 5) fail('jobs.json: expected several internship postings');

  const sloppy = descriptions.filter((text) => /!!!/.test(text) || /^[a-z]/.test(text) || /\.\s+[a-z]/.test(text)).length;
  if (sloppy < 1) fail('jobs.json: expected a few badly written or mixed-case descriptions');

  // Near-duplicate check: shared 5-word shingles over the shorter description.
  const tokenize = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(/\s+/).filter(Boolean);
  const shingleSets = descriptions.map((text) => {
    const words = tokenize(text);
    const set = new Set();
    for (let i = 0; i + 5 <= words.length; i += 1) set.add(words.slice(i, i + 5).join(' '));
    return set;
  });
  for (let i = 0; i < jobs.length; i += 1) {
    const setA = shingleSets[i];
    if (setA.size === 0) continue;
    for (let j = i + 1; j < jobs.length; j += 1) {
      const setB = shingleSets[j];
      if (setB.size === 0) continue;
      const [small, large] = setA.size <= setB.size ? [setA, setB] : [setB, setA];
      let shared = 0;
      for (const shingle of small) if (large.has(shingle)) shared += 1;
      const fraction = shared / small.size;
      if (fraction > 0.6) {
        fail(`jobs.json: descriptions of ${jobs[i].id} and ${jobs[j].id} share ${(fraction * 100).toFixed(0)}% of 5-word sequences`);
      }
    }
  }
}

// ---------- relevance.json ----------
const grade3ByProfile = new Map();
const gradeCounts = new Map();
if (!isObject(relevance)) {
  fail('relevance.json: top level must be an object');
} else {
  const relKeys = Object.keys(relevance);
  for (const profileId of relKeys) {
    if (!profileById.has(profileId)) fail(`relevance.json: unknown profile id ${profileId}`);
  }
  for (const profileId of profileById.keys()) {
    if (!(profileId in relevance)) fail(`relevance.json: missing profile ${profileId}`);
  }
  for (const [profileId, entries] of Object.entries(relevance)) {
    if (!isObject(entries)) {
      fail(`relevance.json[${profileId}]: must be an object of jobId -> grade`);
      continue;
    }
    const grades = { 1: 0, 2: 0, 3: 0 };
    const grade3 = new Set();
    for (const [jobId, grade] of Object.entries(entries)) {
      if (!jobById.has(jobId)) fail(`relevance.json[${profileId}]: unknown job id ${jobId}`);
      if (!Number.isInteger(grade) || grade < 1 || grade > 3) {
        fail(`relevance.json[${profileId}][${jobId}]: grade must be an integer from 1 to 3 (omit grade 0 pairs)`);
        continue;
      }
      grades[grade] += 1;
      if (grade === 3) grade3.add(jobId);
    }
    gradeCounts.set(profileId, grades);
    grade3ByProfile.set(profileId, grade3);
    if (grade3.size < 6 || grade3.size > 18) {
      fail(`relevance.json[${profileId}]: has ${grade3.size} grade-3 jobs, expected between 6 and 18`);
    }

    // Experience cap: more than 2 years short of a stated minimum never gets above 1.
    const profileExp = profileById.get(profileId)?.preferences?.experienceYears;
    if (typeof profileExp === 'number') {
      for (const [jobId, grade] of Object.entries(entries)) {
        if (grade <= 1) continue;
        const job = jobById.get(jobId);
        const minimum = jobMinimumYears(job);
        if (minimum !== null && minimum - profileExp > 2) {
          fail(`relevance.json[${profileId}][${jobId}]: grade ${grade} but posting asks for ${minimum} years while profile has ${profileExp} (more than 2 years short)`);
        }
      }
    }
  }
}

const DESCRIPTION_STATES_EXPERIENCE = /\b(?:experience|experienced|years?|yrs?|freshers?|fresh graduates?|recent graduates?|entry[- ]level|mid[- ]level)\b/i;

function parseMinimumYears(experience, description) {
  if (typeof experience === 'string') {
    const text = experience.toLowerCase();
    if (text.includes('fresher')) return 0;
    const match = text.match(/(\d+(?:\.\d+)?)/);
    if (match) return Number(match[1]);
  }
  if (experience === null && typeof description === 'string') {
    const text = description.toLowerCase();
    if (/\b(?:freshers?|fresh graduates?|recent graduates?|entry[- ]level)\b/i.test(text)) return 0;
    const num = '(a couple of|a few|several|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\\d+(?:\\.\\d+)?)';
    const tailNumber = '(?:one|two|three|four|five|six|seven|eight|nine|ten|\\d+(?:\\.\\d+)?)';
    const range = `(?:\\s*(?:or|to|-|–)\\s*${tailNumber})?`;
    const re = new RegExp(`\\b${num}${range}\\s*\\+?\\s*(?:years?|yrs?)\\b`, 'i');
    const match = text.match(re);
    if (match) {
      const key = match[1].toLowerCase();
      return NUMBER_WORDS[key] ?? Number(key);
    }
  }
  return null;
}

function jobMinimumYears(job) {
  return parseMinimumYears(job?.experience ?? null, job?.description ?? '');
}

// ---------- reasons.json ----------
const lookupGrade = (profileId, jobId) => {
  const entries = relevance && isObject(relevance[profileId]) ? relevance[profileId] : null;
  return entries && Object.prototype.hasOwnProperty.call(entries, jobId) ? entries[jobId] : 0;
};
const reasonsByProfile = new Map();
if (!isObject(reasons)) {
  fail('reasons.json: top level must be an object');
} else {
  for (const profileId of Object.keys(reasons)) {
    if (!profileById.has(profileId)) fail(`reasons.json: unknown profile id ${profileId}`);
  }
  for (const profileId of profileById.keys()) {
    if (!(profileId in reasons)) fail(`reasons.json: missing profile ${profileId}`);
  }
  for (const [profileId, entries] of Object.entries(reasons)) {
    if (!isObject(entries)) {
      fail(`reasons.json[${profileId}]: must be an object of jobId -> { kind, reason }`);
      continue;
    }
    reasonsByProfile.set(profileId, entries);
    for (const [jobId, entry] of Object.entries(entries)) {
      if (!jobById.has(jobId)) fail(`reasons.json[${profileId}]: unknown job id ${jobId}`);
      if (!isObject(entry) || !sameKeys(Object.keys(entry), ['kind', 'reason'])) {
        fail(`reasons.json[${profileId}][${jobId}]: must have exactly kind and reason`);
        continue;
      }
      if (!REASON_KINDS.has(entry.kind)) {
        fail(`reasons.json[${profileId}][${jobId}]: kind must be one of ${[...REASON_KINDS].join(', ')}`);
      }
      if (!isNonEmptyString(entry.reason)) {
        fail(`reasons.json[${profileId}][${jobId}]: reason must be a non-empty sentence`);
      } else if (entry.reason.length > 240) {
        fail(`reasons.json[${profileId}][${jobId}]: reason is longer than 240 characters`);
      }
      const grade = lookupGrade(profileId, jobId);
      if (grade === 3 && !['fit', 'other-words'].includes(entry.kind)) {
        fail(`reasons.json[${profileId}][${jobId}]: grade-3 pair has kind ${entry.kind}, expected fit or other-words`);
      }
      if (entry.kind === 'fit' && grade !== 3) {
        fail(`reasons.json[${profileId}][${jobId}]: kind fit is only allowed for grade-3 pairs (grade is ${grade})`);
      }
      if (entry.kind === 'other-words' && grade !== 3) {
        fail(`reasons.json[${profileId}][${jobId}]: kind other-words must be a grade-3 pair (grade is ${grade})`);
      }
      if (entry.kind === 'look-alike' && grade > 1) {
        fail(`reasons.json[${profileId}][${jobId}]: look-alike pair has grade ${grade}, expected 0 or 1`);
      }
      if (entry.kind === 'too-senior' && grade > 1) {
        fail(`reasons.json[${profileId}][${jobId}]: too-senior pair has grade ${grade}, expected 0 or 1`);
      }
    }
  }
  // Every grade-3 pair needs a reason.
  if (isObject(relevance)) {
    for (const [profileId, entries] of Object.entries(relevance)) {
      if (!isObject(entries)) continue;
      for (const [jobId, grade] of Object.entries(entries)) {
        if (grade !== 3) continue;
        const entry = reasons[profileId]?.[jobId];
        if (!entry || !['fit', 'other-words'].includes(entry.kind)) {
          fail(`reasons.json[${profileId}]: missing reason for grade-3 pair ${jobId}`);
        }
      }
    }
  }
}

// ---------- per-profile minimums and summary ----------
const fancyTitlePattern = /software engineer i\b|software engineer 1\b|graduate trainee|graduate engineer trainee|management trainee|member of technical staff|analyst i\b|software engineering intern|test engineer i\b|sdet i\b|associate software|trainee/i;
const lookAlikeCategories = [
  { name: 'same-words-other-meaning', regex: /means|different meaning|has nothing to do|no sql|no model|no software|not software|not a |not cloud|not mechanical|not tally|document-control/i },
  { name: 'nice-to-have-or-not-used', regex: /not used|does not use|does not|nice-to-have|explicitly not used/i },
  { name: 'recruiter', regex: /recruit/i },
  { name: 'sales', regex: /sales|selling|pre-sales/i }
];

// ---------- verbatim skill counting ----------
function escapeRegExpPart(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function phraseRegex(phrase) {
  const parts = String(phrase).trim().split(/\s+/).map(escapeRegExpPart);
  return new RegExp(`(?<![A-Za-z0-9])${parts.join('\\s+')}(?![A-Za-z0-9])`, 'i');
}

function jobText(job) {
  return [job?.title ?? '', ...(Array.isArray(job?.skills) ? job.skills : []), job?.description ?? ''].join(' ');
}

function statedSkills(profile, job) {
  const text = jobText(job);
  const skills = Array.isArray(profile?.preferences?.skills) ? profile.preferences.skills : [];
  return skills.filter((skill) => phraseRegex(skill).test(text));
}

function rolesInTitle(profile, job) {
  const title = job?.title ?? '';
  const roles = Array.isArray(profile?.preferences?.roles) ? profile.preferences.roles : [];
  return roles.filter((role) => phraseRegex(role).test(title));
}

function roleWordsInTitle(profile, job) {
  const titleWords = new Set(String(job?.title ?? '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean));
  const roleWords = new Set((profile?.preferences?.roles ?? []).flatMap((role) => String(role).toLowerCase().split(/[^a-z0-9]+/)).filter(Boolean));
  return [...roleWords].filter((word) => titleWords.has(word));
}

function roleWordsInText(profile, job) {
  const text = jobText(job);
  const roleWords = new Set((profile?.preferences?.roles ?? []).flatMap((role) => String(role).toLowerCase().split(/[^a-z0-9]+/)).filter(Boolean));
  return [...roleWords].filter((word) => new RegExp(`(?<![A-Za-z0-9])${escapeRegExpPart(word)}(?![A-Za-z0-9])`, 'i').test(text));
}

const summaryRows = [];
for (const profile of profileList) {
  if (!profile || !profile.id) continue;
  const profileId = profile.id;
  const grade3 = grade3ByProfile.get(profileId) ?? new Set();
  const counts = gradeCounts.get(profileId) ?? { 1: 0, 2: 0, 3: 0 };
  const entries = reasonsByProfile.get(profileId) ?? {};
  const reasonEntries = Object.entries(entries);

  const otherWords = reasonEntries.filter(([, e]) => e?.kind === 'other-words').length;
  if (otherWords < 2) fail(`reasons.json[${profileId}]: ${otherWords} other-words grade-3 jobs, expected at least 2`);

  const emptySkillGrade3 = [...grade3].filter((jobId) => jobById.get(jobId)?.skills?.length === 0).length;
  if (emptySkillGrade3 < 1) fail(`relevance.json[${profileId}]: expected at least one grade-3 job with empty skills stated only in the description`);

  const fancyTitleGrade3 = [...grade3].filter((jobId) => fancyTitlePattern.test(jobById.get(jobId)?.title ?? '')).length;
  if (fancyTitleGrade3 < 1) fail(`relevance.json[${profileId}]: expected at least one grade-3 job with an unusual or generic title`);

  const lookAlikes = reasonEntries.filter(([, e]) => e?.kind === 'look-alike');
  if (lookAlikes.length < 4) fail(`reasons.json[${profileId}]: ${lookAlikes.length} look-alike jobs, expected at least 4`);
  for (const category of lookAlikeCategories) {
    const covered = lookAlikes.some(([jobId, e]) => {
      const text = `${e?.reason ?? ''} ${jobById.get(jobId)?.description ?? ''}`;
      return category.regex.test(text);
    });
    if (!covered) fail(`reasons.json[${profileId}]: look-alikes do not cover the ${category.name} type`);
  }

  const effectiveExp = typeof profile.preferences?.experienceYears === 'number' ? profile.preferences.experienceYears : 0;
  const tooSenior = reasonEntries.filter(([jobId, e]) => {
    if (e?.kind !== 'too-senior') return false;
    const minimum = jobMinimumYears(jobById.get(jobId));
    return minimum !== null && minimum - effectiveExp > 2;
  });
  if (tooSenior.length < 3) fail(`reasons.json[${profileId}]: ${tooSenior.length} too-senior jobs asking far more experience, expected at least 3`);

  // New harder good matches: at least 4 new grade-3 other-words jobs, each with <= 1 verbatim skill
  // and no profile role in the title (for P10, no title word shared with its roles).
  const newOtherWords = reasonEntries.filter(([jobId, e]) => jobId > 'J240' && e?.kind === 'other-words');
  let qualifyingNewOtherWords = 0;
  for (const [jobId] of newOtherWords) {
    const job = jobById.get(jobId);
    if (!job) continue;
    const matched = statedSkills(profile, job);
    const roleHits = rolesInTitle(profile, job);
    const titleOverlap = profileId === 'P10' ? roleWordsInTitle(profile, job) : [];
    if (matched.length > 1) {
      fail(`reasons.json[${profileId}][${jobId}]: new other-words job states ${matched.length} profile skills word for word (${matched.join(', ')}); expected at most 1`);
    }
    if (roleHits.length > 0) {
      fail(`reasons.json[${profileId}][${jobId}]: new other-words title "${job.title}" contains profile role "${roleHits[0]}"`);
    }
    if (titleOverlap.length > 0) {
      fail(`reasons.json[${profileId}][${jobId}]: new P10 other-words title "${job.title}" shares a word with its roles (${titleOverlap.join(', ')})`);
    }
    if (matched.length <= 1 && roleHits.length === 0 && titleOverlap.length === 0) qualifyingNewOtherWords += 1;
  }
  if (qualifyingNewOtherWords < 4) {
    fail(`reasons.json[${profileId}]: only ${qualifyingNewOtherWords} new other-words grade-3 jobs with at most one verbatim skill, expected at least 4`);
  }

  // New harder traps: at least 3 new look-alike jobs that repeat enough of the profile's skills
  // (or, for P10, all of its role words) but are not a fit.
  const newLookAlikes = reasonEntries.filter(([jobId, e]) => jobId > 'J240' && e?.kind === 'look-alike');
  const roleWordCount = new Set((profile.preferences?.roles ?? []).flatMap((role) => String(role).toLowerCase().split(/[^a-z0-9]+/)).filter(Boolean)).size;
  const requiredNewLookAlikeMatches = profileId === 'P10' ? roleWordCount : (profileId === 'P09' ? 3 : 4);
  let qualifyingNewLookAlikes = 0;
  for (const [jobId] of newLookAlikes) {
    const job = jobById.get(jobId);
    if (!job) continue;
    const matchCount = profileId === 'P10' ? roleWordsInText(profile, job).length : statedSkills(profile, job).length;
    if (matchCount < requiredNewLookAlikeMatches) {
      fail(`reasons.json[${profileId}][${jobId}]: new look-alike repeats only ${matchCount} of the required ${requiredNewLookAlikeMatches} profile skills/role words word for word`);
    } else {
      qualifyingNewLookAlikes += 1;
    }
  }
  if (qualifyingNewLookAlikes < 3) {
    fail(`reasons.json[${profileId}]: only ${qualifyingNewLookAlikes} new look-alike jobs repeat enough profile skills/role words, expected at least 3`);
  }

  const skillCounts = [...grade3].map((jobId) => statedSkills(profile, jobById.get(jobId)).length).sort((a, b) => a - b);
  let medianSkills = 0;
  if (skillCounts.length > 0) {
    const mid = Math.floor(skillCounts.length / 2);
    medianSkills = skillCounts.length % 2 === 1 ? skillCounts[mid] : (skillCounts[mid - 1] + skillCounts[mid]) / 2;
  }
  const atMostOneSkill = skillCounts.filter((count) => count <= 1).length;

  summaryRows.push({
    Profile: profileId,
    Grade3: counts[3],
    Grade2: counts[2],
    Grade1: counts[1],
    'OtherWords(g3)': otherWords,
    'EmptySkills(g3)': emptySkillGrade3,
    'GenericTitle(g3)': fancyTitleGrade3,
    LookAlike: lookAlikes.length,
    TooSenior: tooSenior.length,
    'MedianSkills(g3)': medianSkills,
    'Grade3<=1Skill': atMostOneSkill
  });
}

// ---------- realistic gaps in the original 240 jobs (J001-J240) ----------
if (jobList.length > 0) {
  const existingJobs = jobList.filter((job) => typeof job?.id === 'string' && job.id <= 'J240');
  const nullExpJobs = existingJobs.filter((job) => job.experience === null);
  const statedExpJobs = nullExpJobs.filter((job) => typeof job.description === 'string' && DESCRIPTION_STATES_EXPERIENCE.test(job.description));
  const nowhereExpCount = nullExpJobs.length - statedExpJobs.length;
  if (nullExpJobs.length < 85 || nullExpJobs.length > 95) {
    fail(`jobs.json: existing 240 jobs have ${nullExpJobs.length} postings with null experience, expected about 90 (85-95)`);
  }
  if (statedExpJobs.length < 55 || statedExpJobs.length > 65) {
    fail(`jobs.json: ${statedExpJobs.length} of the null-experience postings state experience in the description, expected about two thirds (55-65)`);
  }
  if (nowhereExpCount < 25 || nowhereExpCount > 35) {
    fail(`jobs.json: ${nowhereExpCount} of the null-experience postings state no experience anywhere, expected roughly the remaining third (25-35)`);
  }
  const emptySkillsExisting = existingJobs.filter((job) => Array.isArray(job.skills) && job.skills.length === 0);
  if (emptySkillsExisting.length < 75 || emptySkillsExisting.length > 85) {
    fail(`jobs.json: existing 240 jobs have ${emptySkillsExisting.length} postings with empty skills, expected about 80 (75-85)`);
  }

  // The gaps must be spread over grade-3 jobs and too-senior jobs, not only easy negatives.
  let grade3NullExp = 0;
  let grade3EmptySkills = 0;
  for (const entries of Object.values(relevance ?? {})) {
    if (!isObject(entries)) continue;
    for (const [jobId, grade] of Object.entries(entries)) {
      if (grade !== 3) continue;
      const job = jobById.get(jobId);
      if (!job) continue;
      if (job.experience === null) grade3NullExp += 1;
      if (Array.isArray(job.skills) && job.skills.length === 0) grade3EmptySkills += 1;
    }
  }
  let tooSeniorNullExp = 0;
  let tooSeniorEmptySkills = 0;
  for (const entries of Object.values(reasons ?? {})) {
    if (!isObject(entries)) continue;
    for (const [jobId, entry] of Object.entries(entries)) {
      if (entry?.kind !== 'too-senior') continue;
      const job = jobById.get(jobId);
      if (!job) continue;
      if (job.experience === null) tooSeniorNullExp += 1;
      if (Array.isArray(job.skills) && job.skills.length === 0) tooSeniorEmptySkills += 1;
    }
  }
  if (grade3NullExp < 1) fail('jobs.json: expected some grade-3 pairs on postings with null experience');
  if (grade3EmptySkills < 1) fail('jobs.json: expected some grade-3 pairs on postings with empty skills');
  if (tooSeniorNullExp < 1) fail('jobs.json: expected some too-senior postings with null experience');
  if (tooSeniorEmptySkills < 1) fail('jobs.json: expected some too-senior postings with empty skills');
}

// At least 120 jobs must not be a grade-3 fit for any profile.
if (jobList.length === 310) {
  const anyGrade3 = new Set();
  for (const set of grade3ByProfile.values()) for (const jobId of set) anyGrade3.add(jobId);
  const nobodyFitsWell = jobList.length - anyGrade3.size;
  if (nobodyFitsWell < 120) {
    fail(`relevance.json: only ${nobodyFitsWell} jobs fit no profile well (expected at least 120)`);
  }
}

// ---------- print summary ----------
const columns = ['Profile', 'Grade3', 'Grade2', 'Grade1', 'OtherWords(g3)', 'EmptySkills(g3)', 'GenericTitle(g3)', 'LookAlike', 'TooSenior', 'MedianSkills(g3)', 'Grade3<=1Skill'];
const widths = columns.map((column) => Math.max(column.length, ...summaryRows.map((row) => String(row[column]).length)));
const formatRow = (row) => columns.map((column, i) => String(row[column]).padEnd(widths[i])).join('  ');
if (summaryRows.length) {
  console.log(formatRow(Object.fromEntries(columns.map((c) => [c, c]))));
  console.log(widths.map((w) => '-'.repeat(w)).join('  '));
  for (const row of summaryRows) console.log(formatRow(row));
  console.log('');
}

if (errors.length) {
  console.error(`FAILED: ${errors.length} problem(s)`);
  for (const message of errors) console.error(`- ${message}`);
  process.exit(1);
} else {
  console.log('All checks passed.');
  process.exit(0);
}
