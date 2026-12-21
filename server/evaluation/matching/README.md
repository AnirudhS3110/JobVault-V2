# Job matching evaluation set

This folder contains a blind evaluation set for JobVault's job ranking. It was written without looking at the matching or embedding code, the matching plan or the decision log, and without running any ranking or embedding tool. Only the job model field names and the "Job preferences" section of `docs/API.md` were used to get the shapes and limits right.

## What is here

- `profiles.json` — 10 invented job-seeker profiles. Each has an `id`, a one-sentence `description` for humans (not meant for the ranker) and a `preferences` object in the API format: `roles`, `skills`, `experienceYears`, `summary`, `locations`, `jobTypes` (no `updatedAt`).
- `jobs.json` — 310 invented job postings (`J001` to `J310`) with `title`, `company`, `description`, `location`, `employmentType`, `experience`, `salary`, `internshipDuration` and `skills`. Companies, people, salaries and details are all made up; there are no links, e-mail addresses or phone numbers.
- `relevance.json` — `profile id -> { job id: grade }` for every pair with a grade above 0. A pair that is missing is grade 0. Grades are whole numbers from 1 to 3.
- `reasons.json` — `profile id -> { job id: { kind, reason } }` with one short sentence for every grade-3 pair, every look-alike and every too-senior job. `kind` is `fit`, `other-words`, `look-alike` or `too-senior`.
- `check.mjs` — a plain Node.js script with no dependencies that validates the files and prints a per-profile summary table. Run it from the repository root with `node server/evaluation/matching/check.mjs`. It exits with 1 if anything is wrong.

## The profiles

The 10 profiles are:

- `P01` backend fresher, `P02` frontend intern, `P03` data analyst with 2 years, `P04` machine learning engineer with 4 years, `P05` DevOps engineer with 6 years, `P06` Android developer with 1.5 years, `P07` QA automation engineer with 3 years, `P08` mechanical design engineer with 1 year, `P09` fresh graduate looking at HR, digital marketing or finance roles, and `P10` a vague profile with only two roles, no skills, no summary and no stated experience.

They vary in length of skill list, whether a summary is present, and whether `experienceYears` is a number or `null`.

## How the postings were written

`J001` to `J240` were written first, in blocks of 15 per profile. Each block has 8 strong fits (including 2 other-words cases, 1 with `skills: []` where the skills appear only in the description, and 1 with an unusual or generic title), 4 look-alikes covering the four trap types, and 3 too-senior roles. The remaining 90 of that first set are cross-profile and neighbouring-field roles plus 60 jobs from other fields (sales, nursing, logistics, teaching, accounting, embedded, security, SAP, content, civil, electrical, chemical and so on).

Postings were written by hand, one at a time, in different lengths and styles: short one-line posts, medium paragraphs, long posts with company introductions, headings, bullet lists and benefits before the requirements, some without skills or experience, and a few sloppy or mixed-case posts.

`J241` to `J310` are the harder additions from the second pass. `J241`–`J280` are 40 new grade-3 `other-words` jobs, four per profile. Each one states at most one of that profile's skills word for word (many state none) anywhere in the title, skills or description, has none of its roles in the title, and for `P10` uses a title sharing no word with its roles. They rely on product and tool names, task descriptions, abbreviations, older or local job titles, and short LinkedIn-style wording. `J281`–`J310` are 30 new `look-alike` traps, three per profile. Each repeats at least four of the profile's skills word for word (at least three for `P09`; all of `P10`'s role words for `P10`) but is clearly not for that person: a trainer or lecturer, a pre-sales or account role, a technical writer, or a documentation role. All 70 new jobs were also read against all ten profiles and graded.

## What changed in the second pass and why

The first version was too easy. Nearly every grade-3 job repeated the profile's skills word for word, so a plain word search could rank well, and real scraped postings are far messier than the original set.

Three changes were made in the same folder and under the same blind rules:

1. Realistic gaps were added to the original 240 jobs. In 90 of them `experience` is now `null`; for 60 of those the description states the experience in ordinary words ("freshers are welcome", "a couple of years", "at least five years"), and for the other 30 it is stated nowhere. In 80 of the original 240 jobs `skills` is now `[]`. Both gaps are spread across strong fits, look-alikes, too-senior roles and other-field postings.
2. Forty new grade-3 `other-words` jobs were added, four per profile, so that even a search with the exact skill words fails on them while a human recruiter can still tell at once that they fit. `check.mjs` now counts the profile skills a job states word for word, in any letter case and not inside a longer word, and rejects any new `other-words` job that repeats more than one.
3. Thirty new look-alike traps were added, three per profile, repeating many of the profile's skills (or for `P10` its role words) in postings that are trainers, sales or pre-sales roles, or writing jobs. Their grade is 0 or 1.

All new jobs were graded for every profile, and `relevance.json` and `reasons.json` were updated. Re-reading the 240 edited jobs did not change any existing grade: the prose statements preserve the old experience level, and the jobs with experience stated nowhere were ones whose level or trap still holds from the rest of the posting. The only existing entry touched was the wording of `P09`'s reason for `J131`, because its sentence mentioning "4-6 years" was removed from the description when the gap was added; its grade stayed 1. `check.mjs` now also prints two extra summary columns: the median number of skills stated word for word over grade-3 jobs, and the number of grade-3 jobs with at most one such skill.

## Grading rule

Each of the 310 jobs was read for each of the 10 profiles. The grades are:

- **3** — the person should clearly apply and could well be called.
- **2** — a reasonable application.
- **1** — related, but a poor fit: wrong level, or a neighbouring field.
- **0** — not relevant.

A pair not listed in `relevance.json` is 0. Grading was based on what a sensible recruiter would say after reading the whole posting, not on shared words. Someone more than 2 years short of the stated minimum experience never gets above 1; when the `experience` field is missing, a minimum stated in the description is used for this rule. A difference only in location or job type lowers a grade by at most 1. A job written for one profile can also fit another; for example, the entry-level campus recruiter job written as a look-alike for the frontend intern is a genuine fit for the HR/marketing/finance profile.

Every profile has between 6 and 18 grade-3 jobs: 12 each for `P01`–`P08` and `P10`, and 13 for `P09`. A pair not listed is 0; 189 jobs are not a grade-3 fit for any profile, including all the other-field and new trap jobs.

## Limits

- Everything here is invented. The companies, salaries, locations, requirements and profiles are fictional and only loosely modelled on Indian job postings.
- It is English only, with some Indian currency and city conventions.
- One author wrote all the profiles, postings, grades and reasons, so the grades reflect one person's reading of "reasonable application". Another reviewer may disagree on borderline grade 1 versus 2 cases, or on whether a neighbouring technical field counts as a poor fit for the vague profile.
- There are only 10 profiles and 310 jobs, and the traps are deliberately concentrated: trainers, sales roles and writing roles recur as look-alike patterns, and the new hard jobs were written to a specific rule (at most one verbatim skill). That makes the set good for catching simple word-search rankers and checking obvious traps, not for estimating real-world precision.
- Company names were invented without checking whether a real company happens to share the name; `check.mjs` only screens against a short list of well-known employers.
