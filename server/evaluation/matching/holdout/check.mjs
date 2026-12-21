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

function phraseRegex(phrase) {
  const body = escapeRegExp(phrase.trim()).replace(/\s+/g, '\\s+');
  return new RegExp(`(?<![a-z0-9])${body}(?![a-z0-9])`, 'i');
}

function countPhraseInText(phrases, text) {
  let count = 0;
  for (const phrase of phrases) {
    if (phraseRegex(phrase).test(text)) count += 1;
  }
  return count;
}

function jobFullText(job) {
  return [
    job.title,
    job.company,
    job.description,
    job.location,
    job.employmentType,
    job.experience,
    job.salary,
    job.internshipDuration,
    ...(Array.isArray(job.skills) ? job.skills : [])
  ]
    .filter((part) => typeof part === 'string')
    .join('\n');
}

function parseMinimumYears(experience) {
  if (typeof experience !== 'string') return null;
  const text = experience.toLowerCase();
  if (text.includes('fresher')) return 0;
  const match = text.match(/(\d+(?:\.\d+)?)/);
  return match ? Number(match[1]) : null;
}

function textYearMentions(text) {
  if (typeof text !== 'string') return [];
  const values = [];
  const regex = /(?:at least|minimum(?: of)?|over)?\s*(\d+(?:\.\d+)?)\s*(?:\+|plus)?\s*(?:to\s*\d+\s*)?(?:years?|yrs?)\b/gi;
  let match;
  while ((match = regex.exec(text)) !== null) values.push(Number(match[1]));
  return values;
}

// ---------- profiles.json ----------
let profileList = [];
const profileById = new Map();
if (!Array.isArray(profiles)) {
  fail('profiles.json: top level must be an array');
} else {
  profileList = profiles;
  if (profiles.length !== 8) fail(`profiles.json: expected 8 profiles, found ${profiles.length}`);
  for (const [index, profile] of profiles.entries()) {
    const label = `profiles[${index}]`;
    if (!isObject(profile)) {
      fail(`${label}: must be an object`);
      continue;
    }
    if (!sameKeys(Object.keys(profile), ['id', 'description', 'preferences'])) {
      fail(`${label}: must have exactly id, description, preferences`);
    }
    if (!isNonEmptyString(profile.id) || !/^H\d{2}$/.test(profile.id)) {
      fail(`${label}: id must look like H01`);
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
      fail(`${label}: preferences must have exactly roles, skills, experienceYears, summary, locations, jobTypes`);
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

    const roleCount = Array.isArray(pref.roles) ? pref.roles.length : 0;
    const skillCount = Array.isArray(pref.skills) ? pref.skills.length : 0;
    if (roleCount + skillCount < 1) fail(`${label}: at least one role or skill is required`);
  }

  const expectedIds = Array.from({ length: 8 }, (_, i) => `H${String(i + 1).padStart(2, '0')}`);
  for (const id of expectedIds) if (!profileById.has(id)) fail(`profiles.json: missing profile id ${id}`);

  // Persona shape checks requested for this hold-out set.
  const getPref = (id) => profileById.get(id)?.preferences;
  if (getPref('H01')?.experienceYears !== 0) fail('profiles.json: H01 must be a fresher with experienceYears 0');
  const h02 = getPref('H02');
  if (!h02 || typeof h02.summary !== 'string' ||
      !/(3\s*years|three\s*years)/i.test(h02.summary) ||
      !/(switch|changing|career|transition|moving|change)/i.test(h02.summary)) {
    fail('profiles.json: H02 summary must say the person has 3 years in another job and is changing career');
  }
  if (!Array.isArray(getPref('H03')?.roles) || getPref('H03').roles.length < 3) {
    fail('profiles.json: H03 must list at least three quite different roles');
  }
  if (getPref('H04')?.experienceYears !== 2) fail('profiles.json: H04 must have experienceYears 2');
  if (getPref('H05')?.experienceYears !== 3) fail('profiles.json: H05 must have experienceYears 3');
  if (getPref('H06')?.experienceYears !== 2) fail('profiles.json: H06 must have experienceYears 2');
  if (getPref('H07')?.experienceYears !== 1) fail('profiles.json: H07 must have experienceYears 1');
  const h08 = getPref('H08');
  if (!h08 || !Array.isArray(h08.roles) || h08.roles.length !== 1 ||
      !Array.isArray(h08.skills) || h08.skills.length !== 2 ||
      h08.experienceYears !== null || h08.summary !== null ||
      !Array.isArray(h08.locations) || h08.locations.length !== 0 ||
      !Array.isArray(h08.jobTypes) || h08.jobTypes.length !== 0) {
    fail('profiles.json: H08 must have exactly one role, two skills, null experience, null summary, no locations and no job types');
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
  if (jobs.length !== 220) fail(`jobs.json: expected 220 jobs, found ${jobs.length}`);
  for (const [index, job] of jobs.entries()) {
    const label = `jobs[${index}]${job && typeof job.id === 'string' ? ` (${job.id})` : ''}`;
    if (!isObject(job)) {
      fail(`${label}: must be an object`);
      continue;
    }
    if (!sameKeys(Object.keys(job), jobFields)) {
      fail(`${label}: must have exactly fields ${jobFields.join(', ')}`);
    }
    if (!isNonEmptyString(job.id) || !/^K\d{3}$/.test(job.id)) {
      fail(`${label}: id must look like K001`);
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
      if (job.skills.length > 50) fail(`${label}: skills has more than 50 items`);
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
    for (const field of ['title', 'company', 'description', 'location', 'experience', 'salary', 'internshipDuration']) {
      if (typeof job[field] === 'string' && contactPattern.test(job[field])) {
        fail(`${label}: ${field} contains a link, e-mail address or phone number`);
      }
    }
    if (Array.isArray(job.skills)) {
      for (const skill of job.skills) {
        if (typeof skill === 'string' && contactPattern.test(skill)) {
          fail(`${label}: skills contain a link, e-mail address or phone number`);
        }
      }
    }
  }

  const expectedIds = Array.from({ length: 220 }, (_, i) => `K${String(i + 1).padStart(3, '0')}`);
  for (const id of expectedIds) {
    if (!jobById.has(id)) fail(`jobs.json: missing job id ${id}`);
  }

  const descriptions = jobs.map((job) => (typeof job?.description === 'string' ? job.description : ''));
  const lengths = descriptions.map((text) => text.length);
  if (lengths.length) {
    if (Math.min(...lengths) > 130) fail('jobs.json: expected at least one one-line description (<= 130 characters)');
    if (Math.max(...lengths) < 2500) fail('jobs.json: expected at least one long description around 2500-3000 characters (>= 2500)');
    if (Math.max(...lengths) > 3000) fail('jobs.json: longest description is above 3000 characters');
  }
  const emptySkillJobs = jobs.filter((job) => Array.isArray(job.skills) && job.skills.length === 0).length;
  const nullExpJobs = jobs.filter((job) => job.experience === null).length;
  const nullSalaryJobs = jobs.filter((job) => job.salary === null).length;
  const nullLocationJobs = jobs.filter((job) => job.location === null).length;
  const nullTypeJobs = jobs.filter((job) => job.employmentType === null).length;
  const internships = jobs.filter((job) => job.employmentType === 'INTERNSHIP').length;
  if (jobs.length === 220) {
    if (nullExpJobs < 88 || nullExpJobs > 110) fail(`jobs.json: experience is null in ${nullExpJobs} of 220 jobs (expected about 45%, 88-110)`);
    if (emptySkillJobs < 66 || emptySkillJobs > 88) fail(`jobs.json: skills is empty in ${emptySkillJobs} of 220 jobs (expected about 35%, 66-88)`);
  }
  if (nullSalaryJobs < 5) fail('jobs.json: expected several postings with null salary');
  if (nullLocationJobs < 5) fail('jobs.json: expected several postings with null location');
  if (nullTypeJobs < 5) fail('jobs.json: expected several postings with null employmentType');
  if (internships < 4) fail('jobs.json: expected several internship postings');

  const sloppy = descriptions.filter((text) => /!!!/.test(text) || /^[a-z]/.test(text) || /\.\s+[a-z]/.test(text)).length;
  if (sloppy < 2) fail('jobs.json: expected a few badly written or mixed-case descriptions');
  const multiRole = descriptions.filter((text) =>
    /hiring for (two|three|four|\d+|multiple) (positions|roles|openings)|multiple (openings|positions|roles)|two positions|three positions/i.test(text)
  ).length;
  if (multiRole < 3) fail(`jobs.json: expected a few multi-role postings (found ${multiRole})`);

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
const lookupGrade = (profileId, jobId) => {
  const entries = relevance && isObject(relevance[profileId]) ? relevance[profileId] : null;
  return entries && Object.prototype.hasOwnProperty.call(entries, jobId) ? entries[jobId] : 0;
};
const effectiveExperience = (profile) => {
  const exp = profile?.preferences?.experienceYears;
  return typeof exp === 'number' ? exp : 0;
};
const locationMatchesProfile = (profile, job) => {
  const locations = profile?.preferences?.locations;
  if (!Array.isArray(locations) || locations.length === 0) return true;
  if (job?.location === null || job?.location === undefined) return true;
  const actual = String(job.location).toLowerCase();
  return locations.some((loc) => actual.includes(loc.toLowerCase()));
};
const typeMatchesProfile = (profile, job) => {
  const types = profile?.preferences?.jobTypes;
  if (!Array.isArray(types) || types.length === 0) return true;
  if (job?.employmentType === null || job?.employmentType === undefined) return true;
  return types.includes(job.employmentType);
};

if (!isObject(relevance)) {
  fail('relevance.json: top level must be an object');
} else {
  for (const profileId of Object.keys(relevance)) {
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
    const profile = profileById.get(profileId);
    const grades = { 1: 0, 2: 0, 3: 0 };
    const grade3 = new Set();
    for (const [jobId, grade] of Object.entries(entries)) {
      if (!jobById.has(jobId)) fail(`relevance.json[${profileId}]: unknown job id ${jobId}`);
      if (!Number.isInteger(grade) || grade < 1 || grade > 3) {
        fail(`relevance.json[${profileId}][${jobId}]: grade must be an integer from 1 to 3 (omit grade 0 pairs)`);
        continue;
      }
      grades[grade] += 1;
      if (grade === 3) {
        grade3.add(jobId);
        const job = jobById.get(jobId);
        if (job && !locationMatchesProfile(profile, job)) {
          fail(`relevance.json[${profileId}][${jobId}]: grade 3 but location "${job.location}" is not in the profile locations`);
        }
        if (job && !typeMatchesProfile(profile, job)) {
          fail(`relevance.json[${profileId}][${jobId}]: grade 3 but employmentType "${job.employmentType}" is not in the profile jobTypes`);
        }
        if (!job?.skills?.length) {
          // Empty skills is allowed; just a per-profile minimum is enforced later.
        }
      }
    }
    gradeCounts.set(profileId, grades);
    grade3ByProfile.set(profileId, grade3);
    if (grade3.size < 9 || grade3.size > 14) {
      fail(`relevance.json[${profileId}]: has ${grade3.size} grade-3 jobs, expected between 9 and 14`);
    }

    // Experience cap: more than 2 years short of a stated minimum never gets above 1.
    if (typeof profile?.preferences?.experienceYears !== 'undefined') {
      const profileExp = effectiveExperience(profile);
      for (const [jobId, grade] of Object.entries(entries)) {
        if (grade <= 1) continue;
        const job = jobById.get(jobId);
        const minimum = parseMinimumYears(job?.experience);
        if (minimum !== null && minimum - profileExp > 2) {
          fail(`relevance.json[${profileId}][${jobId}]: grade ${grade} but posting asks for ${minimum} years while profile has ${profileExp} (more than 2 years short)`);
        }
        if (typeof job?.description === 'string') {
          const mentions = textYearMentions(job.description).filter((n) => n - profileExp > 2 && /at least|minimum/i.test(job.description));
          if (mentions.length > 0 && job?.experience === null) {
            // Only flag text-only seniority if the posting clearly states it as a requirement.
            const lower = job.description.toLowerCase();
            if (/at least \d+.*years?|minimum(?: of)? \d+.*years?/.test(lower)) {
              fail(`relevance.json[${profileId}][${jobId}]: grade ${grade} but posting text asks for ${Math.max(...mentions)} years while profile has ${profileExp} (more than 2 years short)`);
            }
          }
        }
      }
    }
  }
}

// ---------- reasons.json ----------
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
      if (!isNonEmptyString(entry.reason) || !isTrimmed(entry.reason)) {
        fail(`reasons.json[${profileId}][${jobId}]: reason must be a non-empty trimmed sentence`);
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

// ---------- per-profile word counts and reason checks ----------
const summaryRows = [];
for (const profile of profileList) {
  if (!profile || !profile.id) continue;
  const profileId = profile.id;
  const pref = profile.preferences ?? {};
  const roles = Array.isArray(pref.roles) ? pref.roles : [];
  const skills = Array.isArray(pref.skills) ? pref.skills : [];
  const grade3 = [...(grade3ByProfile.get(profileId) ?? new Set())];
  const counts = gradeCounts.get(profileId) ?? { 1: 0, 2: 0, 3: 0 };
  const entries = reasonsByProfile.get(profileId) ?? {};
  const reasonEntries = Object.entries(entries);

  let specialCount = 0;
  let heavyCount = 0;
  for (const jobId of grade3) {
    const job = jobById.get(jobId);
    if (!job) continue;
    const fullText = jobFullText(job);
    const skillHits = countPhraseInText(skills, fullText);
    const roleInTitle = countPhraseInText(roles, job.title) > 0;
    if (skillHits <= 1 && !roleInTitle) specialCount += 1;
    if (skills.length > 0 && skillHits > skills.length / 2) heavyCount += 1;
  }
  if (specialCount < 4) {
    fail(`relevance.json[${profileId}]: only ${specialCount} grade-3 jobs have at most one exact skill and no role in the title (expected at least 4)`);
  }
  if (heavyCount > 4) {
    fail(`relevance.json[${profileId}]: ${heavyCount} grade-3 jobs state more than half of the profile skills verbatim (expected at most 4)`);
  }

  const otherWordsEntries = reasonEntries.filter(([, e]) => e?.kind === 'other-words');
  if (otherWordsEntries.length < 4) {
    fail(`reasons.json[${profileId}]: ${otherWordsEntries.length} other-words grade-3 jobs, expected at least 4`);
  }
  for (const [jobId] of otherWordsEntries) {
    const job = jobById.get(jobId);
    if (!job) continue;
    const fullText = jobFullText(job);
    const skillHits = countPhraseInText(skills, fullText);
    const roleInTitle = countPhraseInText(roles, job.title) > 0;
    if (skillHits > 1) {
      fail(`reasons.json[${profileId}][${jobId}]: other-words job has ${skillHits} exact profile skills (max 1)`);
    }
    if (roleInTitle) {
      fail(`reasons.json[${profileId}][${jobId}]: other-words job has a profile role in the title`);
    }
  }

  const emptySkillGrade3 = grade3.filter((jobId) => jobById.get(jobId)?.skills?.length === 0).length;
  if (emptySkillGrade3 < 1) {
    fail(`relevance.json[${profileId}]: expected at least one grade-3 job with empty skills stated only in the description`);
  }

  const lookAlikes = reasonEntries.filter(([, e]) => e?.kind === 'look-alike');
  if (lookAlikes.length < 5) {
    fail(`reasons.json[${profileId}]: ${lookAlikes.length} look-alike jobs, expected at least 5`);
  }
  for (const [jobId, entry] of lookAlikes) {
    if (entry.kind !== 'look-alike') continue;
    const job = jobById.get(jobId);
    if (!job) continue;
    const fullText = jobFullText(job);
    const shared = countPhraseInText([...roles, ...skills], fullText);
    if (shared < 3) {
      fail(`reasons.json[${profileId}][${jobId}]: look-alike shares only ${shared} role or skill phrases with the profile (expected at least 3)`);
    }
    const grade = lookupGrade(profileId, jobId);
    if (grade > 1) {
      fail(`reasons.json[${profileId}][${jobId}]: look-alike grade is ${grade}, expected 0 or 1`);
    }
  }

  const profileExp = effectiveExperience(profile);
  const tooSenior = reasonEntries.filter(([, e]) => e?.kind === 'too-senior');
  if (tooSenior.length < 4) {
    fail(`reasons.json[${profileId}]: ${tooSenior.length} too-senior jobs, expected at least 4`);
  }
  let textOnlySenior = 0;
  for (const [jobId, entry] of tooSenior) {
    if (entry.kind !== 'too-senior') continue;
    const job = jobById.get(jobId);
    if (!job) continue;
    const grade = lookupGrade(profileId, jobId);
    if (grade > 1) fail(`reasons.json[${profileId}][${jobId}]: too-senior grade is ${grade}, expected 0 or 1`);
    const fullText = jobFullText(job);
    const shared = countPhraseInText([...roles, ...skills], fullText);
    if (shared < 1) fail(`reasons.json[${profileId}][${jobId}]: too-senior job is not of the right kind (shares no role or skill phrase)`);
    let minimum = parseMinimumYears(job.experience);
    let statedOnlyInText = false;
    if (minimum === null) {
      const mentions = textYearMentions(job.description);
      if (mentions.length > 0) {
        minimum = Math.max(...mentions);
        statedOnlyInText = true;
      }
    }
    if (minimum === null || minimum - profileExp <= 2) {
      fail(`reasons.json[${profileId}][${jobId}]: too-senior job does not ask for far more experience (minimum ${minimum}, profile ${profileExp})`);
    } else if (statedOnlyInText) {
      textOnlySenior += 1;
    }
  }
  if (textOnlySenior < 2) {
    fail(`reasons.json[${profileId}]: only ${textOnlySenior} too-senior jobs state the seniority only in the text (expected at least 2)`);
  }

  summaryRows.push({
    Profile: profileId,
    Grade3: counts[3],
    Grade2: counts[2],
    Grade1: counts[1],
    'OtherWords(g3)': otherWordsEntries.length,
    'AtMost1SkillNoRole(g3)': specialCount,
    'MoreThanHalfSkills(g3)': heavyCount,
    LookAlike: lookAlikes.length,
    TooSenior: tooSenior.length,
    'SeniorTextOnly': textOnlySenior
  });
}

// Jobs that belong to fields that fit nobody: grade 0 for every profile and not a
// look-alike or too-senior entry in reasons.json.
let nobodyJobs = 0;
if (Array.isArray(jobs) && isObject(reasons) && isObject(relevance)) {
  for (const job of jobs) {
    if (!job || typeof job.id !== 'string') continue;
    const anyGrade = Object.values(relevance).some((entries) => isObject(entries) && lookupGradeFor(entries, job.id) > 0);
    const anyReason = Object.values(reasons).some((entries) => isObject(entries) && Object.prototype.hasOwnProperty.call(entries, job.id));
    if (!anyGrade && !anyReason) nobodyJobs += 1;
  }
  if (nobodyJobs < 90) {
    fail(`relevance.json: only ${nobodyJobs} jobs belong to fields that fit nobody (expected at least 90)`);
  }
}
function lookupGradeFor(entries, jobId) {
  return Object.prototype.hasOwnProperty.call(entries, jobId) ? entries[jobId] : 0;
}

// ---------- print summary ----------
const columns = [
  'Profile', 'Grade3', 'Grade2', 'Grade1', 'OtherWords(g3)', 'AtMost1SkillNoRole(g3)',
  'MoreThanHalfSkills(g3)', 'LookAlike', 'TooSenior', 'SeniorTextOnly'
];
const widths = columns.map((column) => Math.max(column.length, ...summaryRows.map((row) => String(row[column]).length)));
const formatRow = (row) => columns.map((column, i) => String(row[column]).padEnd(widths[i])).join('  ');
if (summaryRows.length) {
  console.log(formatRow(Object.fromEntries(columns.map((c) => [c, c]))));
  console.log(widths.map((w) => '-'.repeat(w)).join('  '));
  for (const row of summaryRows) console.log(formatRow(row));
  console.log('');
}
if (Array.isArray(jobs)) {
  const total = jobs.length;
  const nullExp = jobs.filter((j) => j.experience === null).length;
  const emptySkills = jobs.filter((j) => Array.isArray(j.skills) && j.skills.length === 0).length;
  console.log(`Jobs: ${total} | experience null: ${nullExp} (${((nullExp / total) * 100).toFixed(0)}%) | skills []: ${emptySkills} (${((emptySkills / total) * 100).toFixed(0)}%) | fields fit nobody: ${nobodyJobs}`);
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
