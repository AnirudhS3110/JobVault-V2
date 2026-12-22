# Explore filters and folding sidebar: design and plan

Status: design approved by the user on 2026-12-22, who asked for DeepSeek subagents to build it. The API contract below is fixed: server and client are built at the same time against it.

**Goal:** Explore works like Naukri's results page (filters left, job cards right), and the main sidebar folds to icons.

**Why:** people can narrow a growing list to jobs that fit them without opening each one.

**Approach:** job facts stay as the free text people see. On every write the server also derives comparable values into an internal `facets` object and filters on those. Considered and not chosen: parsing at read time (cannot be filtered or counted in MongoDB), and replacing the free text with fixed values (loses what the page said, `DECISIONS.md` H4).

**Not included:** Role category, Education, Company type, Industry, ratings, logos, adverts, currency conversion, filters on community pages or `/jobs/mine`.

## Rules for both tasks

- Follow `CLAUDE.md`: TypeScript, no `any`, Zod for all external input, small functions, no unrelated edits, tests first.
- Never open, print or edit any `.env` file. Never connect to a real database, Redis or Gemini. Tests use the in-memory MongoDB and MSW already in place.
- No new dependencies. Do not commit, switch branch, stash or reset: the other agent works in the same checkout. Server agent edits `server/` and `docs/`; client agent edits `client/` only.
- `docs/superpowers/specs/2026-12-22-browser-fallback-design.md` is not ours; leave it.

## API contract

### Departments
`SOFTWARE_ENGINEERING` Software Engineering · `DATA_AI` Data & AI · `IT_INFRASTRUCTURE` IT & Infrastructure · `CYBER_SECURITY` Cyber Security · `QUALITY_ASSURANCE` Quality Assurance & Testing · `HARDWARE_CORE_ENGINEERING` Hardware & Core Engineering · `PRODUCT_MANAGEMENT` Product Management · `DESIGN` Design & Creative · `MARKETING` Marketing & Communications · `SALES` Sales & Business Development · `CUSTOMER_SUPPORT` Customer Support · `FINANCE` Finance & Accounting · `HUMAN_RESOURCES` Human Resources · `OPERATIONS` Operations & Supply Chain · `CONSULTING` Consulting · `LEGAL` Legal & Compliance · `HEALTHCARE` Healthcare & Life Sciences · `EDUCATION` Teaching & Training · `OTHER` Other

`department` (one of these, or null) is a new optional field of: the Job object, `POST /api/jobs`, `PATCH /api/jobs/:id`, the extraction confirm body, and `extractedData`. The server sends codes; the client owns the labels.

### `GET /api/jobs` query, besides `q`, `page`, `limit`
List parameters repeat the key (`department=DESIGN&department=SALES`), at most 20 values each, duplicates ignored. Invalid values: `400 VALIDATION_ERROR`.

| Parameter | Values |
|---|---|
| `department` (list) | codes above |
| `workMode` (list) | `REMOTE` `HYBRID` `ONSITE` |
| `location` (list) | city name as returned by `/filters`, 1-80 chars |
| `experience` (one) | whole years 0-50: the person's own experience |
| `jobType` (list) | `FULL_TIME` `PART_TIME` `INTERNSHIP` `CONTRACT` |
| `salary` (list) | `0-3` `3-6` `6-10` `10-15` `15-25` `25-50` `50+` (lakh rupees a year) |
| `stipend` (list) | `UNPAID` `0-10` `10-20` `20-30` `30+` (thousand rupees a month) |
| `duration` (list) | whole months 1-12 |
| `skill` (list) | skill name, 1-50 chars, case-insensitive |
| `postedWithin` (one) | `1` `7` `30` days |
| `openOnly` (one) | `true` or `false` (default) |
| `sort` (one) | `newest` (default) or `closing` |

Values in one list are OR; different parameters are AND. A job without the fact does not match while that filter is on. `openOnly=true` keeps jobs with no closing date or one today or later (UTC). `sort=closing`: upcoming closing dates soonest first, then jobs without one, then closed jobs; ties newest first, then `_id` descending.

### `GET /api/jobs/filters`
Session required; same query (`page`, `limit`, `sort` have no effect). PUBLIC, non-deleted jobs only.

```json
{ "success": true, "data": { "filters": {
  "department": [{ "value": "SOFTWARE_ENGINEERING", "count": 90 }],
  "workMode": [], "location": [{ "value": "Bengaluru", "count": 12 }],
  "experience": { "count": 34 },
  "jobType": [], "salary": [], "stipend": [], "duration": [{ "value": "6", "count": 3 }],
  "skill": [{ "value": "React", "count": 8 }], "postedWithin": [{ "value": "7", "count": 20 }],
  "openOnly": { "count": 80 }
} } }
```

- Each section's counts apply every other filter and `q`, but not the section's own choice.
- `value` is always a string. Options with count 0 are left out, except chosen ones, which are always returned (count 0 if need be).
- `department`, `location`, `skill`: highest count first, then by name; `location` and `skill` at most 50, plus chosen ones. The others: the order of the table above.
- `experience.count`: jobs that state experience. `openOnly.count`: jobs still open. `postedWithin` counts are cumulative.

## Task 1: server

**Files:** create in `server/src/modules/jobs/`: `job-departments.ts`, `job-facets.ts` (pure parsing, exports `deriveJobFacets(job): JobFacets`), `job-filters.ts` (query to Mongo filter, facet counts), each with tests; `server/scripts/backfill-job-facets.ts` with npm script `backfill:job-facets`. Modify `job.model.ts`, `jobs.validation.ts`, `jobs.service.ts`, `jobs.controller.ts`, `jobs.routes.ts` (register `/filters` before `/:id`), extraction data/answer/prompt and their tests, and the docs.

**`facets`** (internal, never returned by any endpoint): `workModes`, `cities`, `experienceMin/Max` (years), `jobTypes`, `salaryMin/Max` (rupees a year), `stipendMin/Max` (rupees a month), `durationMin/Max` (months), `skillKeys` (lower case). Missing or unclear means null or empty; never guess. Derived on create and on every update that changes a source field, from the job as it will be after the update.

Parsing (each line is a test case):
- Work mode, from location and employment type: "Remote", "Work from home", "WFH", "Anywhere" -> REMOTE; "Hybrid" -> HYBRID; "On-site", "Onsite", "In office", "Work from office" -> ONSITE. A city alone gives none.
- Cities: `Bengaluru; Mumbai` -> both. `Bangalore, Karnataka, India` -> Bengaluru. `Pune, Mumbai` -> both. `Austin, TX` -> Austin. `Remote (India)` -> India. `Remote` -> none. States and countries are dropped when a city remains. Aliases: Bangalore, Bengalooru -> Bengaluru; Gurgaon -> Gurugram; Bombay -> Mumbai; Madras -> Chennai; Calcutta -> Kolkata; New Delhi -> Delhi; Cochin -> Kochi; Trivandrum -> Thiruvananthapuram. Matching ignores letter case.
- Experience: `0-2 years`, `4 - 8 yrs`, `3–7 years` -> range; `3+ years`, `5 years` -> min, no max; `up to 2 years` -> 0-2; `Fresher`, `Entry level` -> 0-1; `6 months` -> 0.5, no max; two different statements or none -> null. Filter: `min <= x` and (no max or `max >= x`).
- Job type: `Full time`, `FULL_TIME`, `Permanent`, `Vollzeit` -> FULL_TIME; `Internship`, `Intern` -> INTERNSHIP; `Contract`, `Freelance`, `Temporary` -> CONTRACT; `Part-time` -> PART_TIME; several may apply. "International" is not an internship.
- Internship: job type INTERNSHIP, or an internship duration, or the word intern/internship in the title. Its pay goes to stipend, any other job's to salary.
- Pay, rupees only (`₹`, `Rs`, `INR`, or the words lakh, lac, LPA, crore): `₹3L - ₹7L / yr` -> 300000-700000; `8-12 LPA`; `₹ 2,40,000 - 3,00,000 /year`; `₹45,000/month` -> 540000 a year, or 45000 stipend; `10-20 Lacs PA`; `₹55L – ₹65L`; `1.2 Cr`; `₹15k/month`. One number gives min = max. `Unpaid` -> stipend 0. `$165K`, `£38,784`, "Not disclosed", "Competitive", or a rupee figure whose period is unclear and implausible -> null. An amount per hour, day or week -> null.
- Pay band match: `min < high` and (`max > low` or `min >= low`), so 3-6 LPA is in `3-6` and not in `6-10`. A stipend of 0 matches only `UNPAID`.
- Duration: `6 months` -> 6-6; `3–6 months`, `2 months to 6 months` -> range; `12 weeks` -> 3-3; `1 year` -> 12-12. An option matches when it is within the range.

**Gemini:** add `department` to the requested answer and the prompt. It is the one field chosen by judgement from the fixed list instead of copied, and null when unclear; say so in the prompt without weakening the other rules. It skips the on-page check but must be in the list, else it is dropped. Read a plain job when Gemini is not used: null. Tasks stored before this change must still be readable and confirmable.

**Community pages** keep the present `exploreQuerySchema` behaviour: give Explore its own schema. The matching prompt, embeddings and search text do not change.

**Backfill script:** goes through all jobs with a cursor, sets only `facets`, keeps `updatedAt`, can be run twice, prints counts only. Put the logic in a function tested with in-memory MongoDB. Do not run it.

**Also test:** PRIVATE, COMMUNITY and deleted jobs never appear in results or counts; `$`-operators and regex characters in values are harmless; AND/OR; own-section exclusion; chosen option with 0; skills differing in case are one option; update re-derives; clearing a field clears its facet; `facets` never in a response; a job without `facets` breaks nothing; `/filters` without a session is 401.

**Docs:** `API.md`, `DATABASE.md`, `PRD.md` (filtering moves from out of scope into V2), `DECISIONS.md` (new section AE, with the Gemini exception and the changed H4 cost).

**Done when:** `npm test`, `npm run typecheck`, `npm run lint` and `npm run build` pass in `server/`.

## Task 2: client

**Explore** (`features/jobs/`): route handle `wide: true`. All filters live in the URL under the API's names; unknown values in the URL are dropped, not sent. Any change of `q`, filter or sort returns to page 1; paging keeps them. "Clear all" keeps `q`. Lists are sent as repeated keys without `[]`. `fetchJobFilters` in `jobs-api.ts`, its key under `jobKeys.all`, response checked with Zod, previous data kept while loading.

- Panel (left, sticky, own scroll) when there is room, else a "Filters (n)" button opening the existing `Sheet`. Header "All Filters" with "Applied (n)" and "Clear all".
- Sections in order: Department, Work mode, Experience, Location, Job type, Salary, Stipend, Duration, Skills, Date posted. Each folds with a button (`aria-expanded`), is a `fieldset` or labelled group, and shows 4 options then "View more" / "View less"; chosen options are always visible. Checkboxes with label and `(count)`; Date posted is a radio group with "Any time". A section without options is hidden. "Hide closed jobs" is a labelled checkbox at the top.
- Experience: native `<input type="range">` styled to the theme, 0-20 and then "Any"; the URL changes when the person lets go or pauses, not at every step; `aria-valuetext` says "3 years" or "Any".
- Results: `1 - 20 of 214 jobs` (keep it `role="status"`) and "Sort by: Newest / Closing soon". Separate rounded cards: title, company, letter tile (first letter of the company, `aria-hidden`), experience, salary and place with icons, closing date and job type when stated, skills separated by dots, "3 days ago" (full date in `title`), poster, Save at the lower right. Keep the stretched title link, `aria-label` "Jobs" list and `renderActions`.
- When filters give nothing: an empty state with "Clear all filters". If the filters request fails, the list still works and the panel offers Retry.
- JobVault's own theme tokens, light and dark; do not copy Naukri's name, logo or colours. No page-wide sideways scroll at 390, 820, 1024, 1440 px.

**Department field:** optional select in `JobForm` ("Department", first option "Not stated"), wired through form schema, values, `changedFields`, payload, extraction draft, server error mapping and the job page's facts. A missing `department` in a response counts as null.

**Sidebar** (`layouts/`): on wide screens a button folds it from `w-60` to icons only (about `w-16`): "Collapse sidebar" / "Expand sidebar", with `aria-expanded`. Folded: links keep their accessible names, a label shows on hover and on keyboard focus without being clipped, the vault mark replaces the wordmark, the user menu shows the avatar and opens at a normal width. Saved under `jobvault.sidebar` in localStorage, tolerant of blocked storage as in `lib/theme.ts`. Respect reduced motion. The drawer below 1024 px stays as it is, never folded.

**Tests:** update the MSW helpers; URL round trip and invalid values; repeated keys sent; counts; view more; page reset; clear all; slider; sort; both empty states; filters request failing; drawer; department add, edit, clear and draft; sidebar fold, persistence, names, blocked storage; the existing axe checks cover the panel and the folded sidebar.

**Done when:** `npm test`, `npm run typecheck`, `npm run lint` and `npm run build` pass in `client/`.

## Task 3: check (orchestrator)

Review both diffs, rerun every check, run the client against the server's real response shapes, look at the pages in a browser at the widths above, then commit in focused commits.

## Review focus

1. A page number left over after filters shorten the list: page 1.
2. A shared link with a city that no longer has jobs: the choice stays visible and can be removed.
3. Skills with `+`, `#`, `&` or commas (C++, C#): exact match through the URL.
4. Foreign or unclear pay never lands in a lakh range.
5. Clearing or editing job text never leaves old derived values behind.
