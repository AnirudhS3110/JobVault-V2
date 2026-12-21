# Job matching hold-out evaluation set

This folder is a second, independent evaluation set for JobVault's job ranking. It is the hold-out or final exam set: it was written without opening the matching or embedding code, the matching plan, the decision log, or the data files of the first evaluation set, and without running any ranking or embedding tool. Only the job model field names, the "Job preferences" section of `docs/API.md`, the file-format description and the grading rule were used.

**This set must not be used to adjust the ranking.** Do not train on it, tune weights, prompts, thresholds or query logic against it, or use its postings or grades as examples while developing the ranker. Run it once at the end to see how the ranking performs on profiles and postings it was not fitted to. If it exposes weaknesses, report them and change the ranking for reasons that do not depend on these specific 220 jobs.

## What is here

- `profiles.json` — 8 invented profiles (`H01` to `H08`), each with `id`, a one-sentence `description` for humans and a `preferences` object (`roles`, `skills`, `experienceYears`, `summary`, `locations`, `jobTypes`, no `updatedAt`). The profiles cover a full-stack fresher, a career changer moving from operations into data after 3 years, a person listing three different IT roles, a system administrator with 2 years, a product/UX designer with 3 years, an electrical engineer with 2 years, an accounts executive with 1 year, and a very short profile with one role and two skills only. Spellings and habits vary as real form entries do (`ReactJS`, `MS-Excel`, careless lower-case text, a minimal profile).
- `jobs.json` — 220 invented postings (`K001` to `K220`) with `title`, `company`, `description`, `location`, `employmentType`, `experience`, `salary`, `internshipDuration` and `skills`. They mix short forwards, medium paragraphs and long posts with company introductions, headings, bullet lists and benefits; some have several roles in one post. `experience` is `null` in 99 of 220 (45%), `skills` is `[]` in 77 of 220 (35%), and some postings omit location or employment type. All companies, people, salaries and details are fictional; there are no links, e-mail addresses or phone numbers.
- `relevance.json` — `profile id -> { job id: grade }` for every pair with grade 1, 2 or 3; a missing pair is 0.
- `reasons.json` — `profile id -> { job id: { kind, reason } }` for every grade-3 pair and every look-alike or too-senior pair. `kind` is `fit`, `other-words`, `look-alike` or `too-senior`. Every profile has 9-14 grade-3 jobs (including at least 4 written with other words that contain at most one exact profile skill and no profile role in the title, and at most 4 stating more than half its skills verbatim), at least 5 look-alikes sharing at least 3 role or skill phrases, and at least 4 far-too-senior jobs of the right kind (at least 2 stating the minimum years only in the text).
- `check.mjs` — plain Node.js script with no dependencies. Run `node server/evaluation/matching/holdout/check.mjs` from the repository root. It checks fields, limits, ids, references, grade rules, word-for-word skill and role counts, near-duplicates, the gaps above and the per-profile minimums, prints a summary table and exits with 1 on any problem.

## Grading rule

Each of the 220 jobs was read for all 8 profiles: **3** = should clearly apply and could well be called; **2** = reasonable application; **1** = related but poor fit (wrong level or neighbouring field); **0** = not relevant. Grading follows what a sensible recruiter would say after reading the whole posting, not shared words. Someone more than 2 years short of a stated minimum never gets above 1, and a difference only in location or job type lowers a grade by at most 1. Look-alikes (trainers, pre-sales, technical writers, recruiters, other disciplines with the same tools) and far-too-senior roles are graded 0 or 1. At least 90 jobs belong to fields that fit nobody and are graded 0 for every profile.

Postings were written by hand in five parts and joined with a temporary script that was removed afterwards. After the files were written, 40 random profile-job pairs were read again against their grades; no grade was changed.

## Limits

- Everything is invented and loosely modelled on Indian job postings; company names were not checked against real companies beyond a short screening list and may accidentally match one.
- English only, with some Indian currency, city and qualification conventions.
- One author wrote the profiles, postings, grades and reasons, so borderline 1-versus-2 decisions and neighbouring-field calls are subjective. Another reviewer may disagree on some of them.
- Eight profiles and 220 jobs are small, and the other-words and look-alike cases are deliberately concentrated, so this set is good for checking whether ranking handles traps and proves nothing about real-world precision.
- Most descriptions are short or medium; only a handful are long, so long-posting handling is lightly tested.
