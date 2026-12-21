# Link reading test set

Real job pages with the right answers written down, a scorer, and a script that runs the reader on them. It exists so that a change to link reading is judged by numbers, not by how a few pages looked.

## What is here

- `postings.json`: 59 pages. For each: `name`, `url`, `set`, `kind`, `linkedIn` and `truth`. The links and the answers are in git.
- `pages/<name>.html`: the saved pages. They are other companies' content, so they are git-ignored and stay on this machine. Without them the script cannot run. To get them again, open each `url` with the project's own page fetcher (Playwright with the `robots.txt` check, user agent `JobPageReader/1.0`) and save the HTML under the `name`. A page that has changed or closed since then no longer matches its `truth`.
- `../../scripts/extraction-score.ts` (and its test): `scorePosting(truth, draft)`.
- `../../scripts/evaluate-extraction.ts`: runs the reader on the saved pages and prints the scores.

## The pages

| | Count |
|---|---|
| `ONE_JOB`: one job is the subject | 47 |
| `JOB_LIST`: several jobs, none is the subject | 6 |
| `NO_JOB`: closed, removed, a template, a blog | 6 |
| Of the 47 jobs: no JSON-LD `JobPosting` in the page | 20 |
| `tune` (use freely while building) | 37 jobs + 9 others |
| `final` (only for the last check) | 10 jobs + 3 others |

37 sites, at most 3 job pages from each (a closed page or a list of a site comes on top). No LinkedIn. Pages were opened on 2026-12-21 with the project's fetcher, which checks `robots.txt` and uses `JobPageReader/1.0`. Sites that answered 403 or 429 (Unstop, Workday on Adobe) or that `robots.txt` refused (Workday on NVIDIA) are not in the set.

Kinds of page: ATS boards (Greenhouse, Lever, Ashby, SmartRecruiters, Workday, Recruitee, Workable, Teamtailor, Personio, Zoho Recruit, Keka, Freshteam), company career pages with their own design (Amazon, Google, Stripe, Databricks, MongoDB, Coinbase, Airbnb, Cloudflare), India (Internshala, Instahyre, Cutshort, Wellfound, a startup's own page, Zoho, Zoho Recruit, Keka), remote boards (We Work Remotely, YC), a university (jobs.ac.uk), internships with a stipend, pages with several places, pages with no company in the heading, a German page, an agency posting, a page whose job data has a junk company name, and pages that show 20 other jobs beside the one job.

The 10 `final` jobs were chosen by site, not by how the old code did on them: sites that no `tune` page uses (Personio is the one exception, with one page in each set).

## How the answers were written

Each `truth` was typed by reading the page's visible text in order, not by copying any extractor's output. A value that only the JSON-LD states counts as stated. A field the page does not state is `null` (`[]` for skills).

Where a field can fairly be written in two ways, the truth gives the page's own words and the other way after a bar.

- `|` separates alternatives: `Gurugram|Gurgaon`, `Inside Sales - Internship|Inside Sales`. The draft is right if it matches any one.
- `;` separates the places of `location`. Every place must appear, each by any of its alternatives. The draft may have more places. `Remote` and `Hybrid` count as places when the page states them.
- `employmentType`, `experience`, `salary`, `internshipDuration` hold the shortest phrase that states it (`Full time`, `5+ years`, `$207K - $285K`), not the whole sentence.
- `experience` is a length or a level (`3-6 years`, `Entry-Level`, `mehrjährige Berufserfahrung`). A page that only names kinds of experience (`experience building backend software`) has `null`.
- `salary` is the pay or stipend. Several pay bands for several regions are alternatives. `Unpaid` counts as stated when the page says the internship is unpaid.
- `skills` are the tools, languages and named abilities the page asks for, 2 to 8 of the clearest, each as a short name. The page's own skill list is used when it has one. Pages with only vague duties have a short list or none.
- `closingDate` is `YYYY-MM-DD`, the calendar day as written. It is only filled when day, month and year are all stated.
- `company` is the employer the page names, in its fullest visible form. A recruiting agency that does not name its client is the company (`tt-hiire`).
- `title` is the main heading of the job. Where two headings differ, both are listed.

Judgment calls worth knowing:

- `instahyre-intern`: the title is "AD Sales Intern" but the description is about a "GTM Engineer". The truth follows the title and the heading.
- `cutshort`, `keka-swageazy`: the header and the body give different experience. Both are accepted.
- `wwr`: two salaries (`$100,000 or more USD` in the side panel and `$110 - $175 p/hr` in the text). Both are accepted.
- `sr-bosch`: the page lists seven cities in one region. The truth is the region.
- `wd-salesforce`: the JSON-LD names the company `100 Salesforce, Inc.`. The page's own word is `Salesforce`.
- `google`, `google-intern`: the page shows 20 other jobs beside the one job.
- `zr-indium`: marked "no longer accepting applications" but the whole job is shown, so it is a `ONE_JOB`.
- `gh-closed`: says "the job you are looking for is no longer open" and then lists 230 jobs. It is `NO_JOB`. A `JOB_LIST` answer is not a draft either, so it is not a failure.

## How the scorer compares

A result is `right`, `wrong`, `missed` (the page states it, the draft is empty), or `invented` (the page does not state it, the draft has a value). A field the page does not state and the draft leaves empty is `right` and is counted apart as "empty ok".

For every field, case, spacing and punctuation are ignored, a plural "s" is ignored, `$207K`, `₹55L` and `8-12 LPA` are read as numbers, thousands separators are ignored, `3-5` and `3 to 5` are the same range, and the words `per`, `a`, `an` and the currency names `USD`, `INR`, `GBP`, `EUR` are ignored. `C++` and `C#` are not `C`.

| Field | Right when |
|---|---|
| `title` | The whole title matches. An extra word is wrong. |
| `company` | One name is the other, or the shorter is the start of the longer (`Acme` and `Acme Software Private Limited`). |
| `location` | Every stated place appears in the draft's location. |
| `employmentType`, `experience`, `salary`, `internshipDuration` | The draft contains the stated phrase, as whole words. It may say more. It may not say less (`3 years` is not `3-5 years`). |
| `skills` | Every stated skill is in the draft's list, as a skill or inside a longer name (`React` in `React.js`). Extra skills are not penalised. A partial list is `wrong` and says how many were found. |
| `closingDate` | The same day. |

Not checked: the currency (`USD 100` and `EUR 100` are equal), and whether a skill is important. The description is not scored.

## Today's score

Today's code, without AI, on all 47 job pages. Date 2026-12-21, commit `d499a827` (the extraction code was unchanged at that commit). The unchanged extractors and their blocked check were run on the saved pages. A page that the blocked check rejects counts as "refused" and its fields as missed. A page that gave a 404 gets no draft.

| Field | right | wrong | missed | invented | empty ok |
|---|---:|---:|---:|---:|---:|
| title | 34 | 4 | 9 | 0 | 0 |
| company | 24 | 1 | 22 | 0 | 0 |
| location | 15 | 10 | 22 | 0 | 0 |
| employmentType | 24 | 0 | 14 | 0 | 9 |
| experience | 4 | 2 | 28 | 0 | 13 |
| salary | 9 | 0 | 9 | 0 | 29 |
| internshipDuration | 0 | 0 | 6 | 0 | 41 |
| skills | 3 | 0 | 44 | 0 | 0 |
| closingDate | 4 | 0 | 3 | 0 | 40 |
| **all** | **117** | **17** | **157** | **0** | **132** |

| Page kind | Pages | What happened |
|---|---:|---|
| `ONE_JOB` | 47 | 38 gave a draft, 9 were refused: `cloudflare-1`, `gh-gitlab`, `gh-groww`, `gh-razorpay`, `internshala-multi`, `sr-bosch`, `sr-servicenow`, `wwr`, `wwr-nogigiddy` |
| `JOB_LIST` | 6 | 4 became a draft (`hn-hiring`, `listing-frigga`, `listing-hiire`, `listing-zr`), 2 were refused |
| `NO_JOB` | 6 | 4 became a draft (`blog`, `gh-closed`, `jd-template`, `keka-medconverge`), 2 gave a 404 |

The titles that are wrong: `google` and `google-intern` ("job details"), `lever-meesho` ("&amp;"), `mongodb-gurugram` ("Account Development RepresentativeGurugram"). Nothing was invented, because without AI the code fills only what the page's JSON-LD or headings say. Most `location` errors are a missing "Hybrid" or "Remote", or a missing second place.

The `final` pages alone (10 jobs): 9 titles right, 1 wrong, none refused; 3 of the 3 non-job pages became drafts.

## Score with Gemini

2026-12-22, finished code, models `gemini-3.5-flash-lite` with `gemini-3.8-flash` as the second choice. "Now" is what a user gets: Gemini's checked values combined with the site's own job data. "Before" is the old code without AI on the same pages.

`tune`, 37 job pages:

| Field | before: right | now: right | wrong | missed | invented | not stated, left empty |
|---|---:|---:|---:|---:|---:|---:|
| title | 25 | 37 | 0 | 0 | 0 | 0 |
| company | 20 | 37 | 0 | 0 | 0 | 0 |
| location | 13 | 31 | 6 | 0 | 0 | 0 |
| employmentType | 21 | 30 | 0 | 0 | 1 | 6 |
| experience | 4 | 26 | 0 | 2 | 0 | 9 |
| salary | 8 | 17 | 0 | 0 | 0 | 20 |
| internshipDuration | 0 | 4 | 0 | 0 | 0 | 33 |
| skills (every one found) | 3 | 20 | 16 | 1 | 0 | 0 |
| closingDate | 3 | 6 | 0 | 0 | 0 | 31 |

Skills found: 135 of 166 stated. Readable pages refused: 0 (before: 9). Lists and non-job pages that became a draft: 0 of 9 (before: 5).

`final`, 10 job pages and 3 others, kept out of all tuning:

| Field | before: right | now: right | wrong | missed | invented | not stated, left empty |
|---|---:|---:|---:|---:|---:|---:|
| title | 9 | 10 | 0 | 0 | 0 | 0 |
| company | 4 | 10 | 0 | 0 | 0 | 0 |
| location | 2 | 10 | 0 | 0 | 0 | 0 |
| employmentType | 3 | 8 | 0 | 0 | 0 | 2 |
| experience | 0 | 6 | 0 | 0 | 1 | 3 |
| salary | 1 | 1 | 0 | 2 | 0 | 7 |
| internshipDuration | 0 | 2 | 0 | 0 | 0 | 8 |
| skills (every one found) | 0 | 6 | 4 | 0 | 0 | 0 |
| closingDate | 1 | 1 | 0 | 0 | 0 | 9 |

Skills found: 37 of 43 stated. Readable pages refused: 0. Lists and non-job pages that became a draft: 0 of 3 (before: 3).

How this was run, and how far to trust it:

- The `final` set was run twice: once on commit `07bd16b4`, and again after the last fixes, which came from live Naukri, Foundit, Unstop and Workday pages and not from this set. Titles, companies and places were 10 of 10 both times; one salary was found the first time and not the second.
- Gemini does not answer the same way every time. Between runs on the same pages the skills found varied from 130 to 140 of 166.
- The two "invented" values are words that are on the page but do not mean what the field says: "Job", a label on Internshala, and "Entry level" from a page title. No value was found that is not on the page.
- The last `tune` run was first made with 1 second between pages. Google then refused or timed out on 8 of 38 pages (`TEMPORARY`, `TIMEOUT`, rate limit). Those pages and the 8 not yet reached were run again with 8 seconds between pages, without a failure. In the runs at 1.5 to 4 seconds, 0 to 2 of 46 pages failed.
- Time for one page: 2.6 seconds in the middle, 6.7 at the 90th percentile.
- Descriptions on pages without site job data were checked by eye: 13 of 13 on `tune` and 6 of 6 on `final` are the whole job text without the apply form. With the first way of marking them (first and last words) it was 1 of 14.

The prompt was changed in three rounds, one rule each, kept because the total of right values rose. Two answers were corrected from the page's own words before that: the pay on `amazon` and on `wd-salesforce`.

What still goes wrong:

- **Skills:** about one in five is missed. Gemini prefers named tools and leaves out abilities written in sentences ("prospecting", "capacity planning").
- **Places:** when the site's own data names one city and the page several, the city wins (`ashby-cohere`, `wellfound-2`, `workable-hf`).
- **Strict check:** a correct value is dropped when the page writes it differently, such as "[5+] years" for "5+ years".

## Running it

```
cd server
npx vitest run scripts/extraction-score.test.ts
npx tsx --env-file=<path to a .env with the Gemini key and models> scripts/evaluate-extraction.ts --set tune --mode both
```

Options: `--set tune|final|all` (default `tune`), `--mode gemini|combined|both` (default `both`), `--only name,name`, `--pause-ms 4000`, `--save runs/<file>.json`, `--from runs/<file>.json`. `npm run evaluate:extraction -- <options>` does the same. The key is read from `GEMINI_API_KEY` and is never printed. The script asks Gemini once for each page and uses that answer for both modes. It stops with a message at a rate limit and prints what it has.

`--save <file>` writes each page's raw Gemini result, seconds, failure kind and call count after every page, and keeps pages already in that file (a page run again is replaced). A relative path is under `evaluation/extraction/`. `--from <file>` scores a saved run again without calling Gemini or needing a key. The script also prints the number of Gemini calls it made.

Run `--set final` only for the last check. Do not tune the prompt on the `final` pages. A link a user reports as wrong is added to `postings.json` as a `tune` page.
