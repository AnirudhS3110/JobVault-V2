# Gemini Link Reading Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Read a job link with the user's own Gemini key, fill every field the page states, and send the user to the form with a plain message when the page can't be read.

**Architecture:** A pure function `readJobPage` turns fetched HTML into a draft or an error code: it collects the page's content, asks Gemini, checks each value against the page and combines it with the site's own job data. The worker's processor calls it after fetching; the evaluation script calls it on saved pages. The API refuses to start a read without a working key, and the client shows a key card or a message above the manual form.

**Tech Stack:** Node.js, Express 5, TypeScript 6, Mongoose, BullMQ, cheerio, Zod 4, Playwright, `@google/genai`, Vitest; React, TanStack Query, Vitest, MSW.

**Spec:** `docs/superpowers/specs/2026-12-21-gemini-link-reading-design.md`

## Global Constraints

- Work only in `C:\Users\HP\Downloads\JobVault-V2-link-reading` (branch `feat/gemini-link-reading`). Never edit, stage or run Git writes in `C:\Users\HP\Downloads\JobVault-V2`: it holds someone's uncommitted work.
- Read `CLAUDE.md` first. TypeScript without `any`; no silent errors; no new dependencies; conventional commit messages; focused commits.
- Never print, copy or commit a secret. The Gemini key is read only with `--env-file=C:/Users/HP/Downloads/JobVault-V2/server/.env`, only by the evaluation script and the opt-in Gemini test. Never create a `.env` in this working copy: the real one points at a live database.
- The worker never touches Job or Application (`docs/DECISIONS.md` J3; ESLint enforces it). Page text, URLs with queries and Gemini answers are never logged.
- Gemini never writes the description. A value that is not on the page never reaches a draft (`isStated`, `isDateStated` in `gemini.grounding.ts` stay as they are).
- LinkedIn, `robots.txt`, SSRF and Crawl4AI rules are unchanged.
- Limits: 20,000 characters of page content; 30 s per Gemini call; 60 s in total; 8,192 output tokens.
- Every message below is used verbatim:

| Code | Message |
|---|---|
| `SITE_RESTRICTED`, `ACCESS_RESTRICTED`, `URL_BLOCKED`, `UNSUPPORTED_CONTENT`, `PAGE_TIMEOUT`, `NAVIGATION_FAILED` | This website can't be read. Enter the job details yourself and post it. |
| `JOB_LIST` | This page lists several jobs. Open the one you want and paste its link, or enter the details yourself. |
| `NOTHING_EXTRACTED` | No job was found on this page. It may have closed. Enter the details yourself if you still want to add it. |
| `AI_KEY_REQUIRED` (409), `AI_KEY_MISSING`, `AI_KEY_REJECTED` | Reading links needs a working Gemini key. Add one, or enter the details yourself. |
| `RATE_LIMITED` | Your Gemini key has reached its limit. Try later, or enter the details yourself. |
| `AI_UNAVAILABLE` | The AI could not read this page just now. Try again, or enter the details yourself. |
| `TASK_TIMEOUT`, `WORKER_ERROR` | Reading the link did not finish. Try again, or enter the details yourself. |
| `QUEUE_UNAVAILABLE`, `EXTRACTION_UNAVAILABLE` (503) | Reading links is not available right now. Try again later, or enter the details yourself. |

- "Try again" is offered for `PAGE_TIMEOUT`, `NAVIGATION_FAILED`, `RATE_LIMITED`, `AI_UNAVAILABLE`, `TASK_TIMEOUT`, `WORKER_ERROR`, `QUEUE_UNAVAILABLE`, and for the key codes once a working key is saved. Not for the others.

## Review Focus

1. A page whose job data exists but names a different job (a "similar jobs" block): the draft must describe the page's job. Pinned in Task 2, step 1.
2. A page that tells Gemini what to answer, or closes the content block early: the value must not be used unless the page states it, and the block must stay closed. Pinned in Task 3, step 1.
3. Gemini failing after the page was read: a site with its own job data still gives a draft; any other gives a clear message, and the second reader is not started. Pinned in Task 3, step 4.
4. A key removed or refused between pasting the link and the worker starting: the user is asked for a key, not told the website can't be read. Pinned in Task 3, step 4, and Task 4, step 4.
5. A half-filled manual form while the page re-renders (a key is saved, a background refetch): what was typed stays. Pinned in Task 4, step 4.

## Roles

| Role | Tasks |
|---|---|
| Quality engineer | 1, 5 |
| Backend engineer | 2, 3 |
| Frontend engineer | 4 |
| Independent reviewer | whole branch, after Task 5 |
| Orchestrator (main session) | this plan, checks between tasks, 6 |

Tasks 1, 2 and 4 start together: they share no files. Commit only your own paths (`git add <paths>`, `git commit -m "..." -- <paths>`). If Git reports `index.lock`, wait and retry.

---

### Task 1: Test set, evaluation script and today's score

**Files:**
- Create: `server/evaluation/extraction/README.md`, `server/evaluation/extraction/postings.json`, `server/scripts/extraction-score.ts` (scoring only, imports nothing from Tasks 2 and 3), `server/scripts/extraction-score.test.ts`, `server/scripts/evaluate-extraction.ts`
- Modify: `server/package.json` (one script), `server/.gitignore`

**Interfaces:**
- Consumes (built in Tasks 2 and 3 at the same time; type-check against it once it lands): `extractFromHtml(html): PageExtraction`, `extractFromLinkedIn(html): PageExtraction | null`, `createGeminiExtractor(options): GeminiExtractor`, `buildDraft(page, reading): ExtractedJobData`, `readJobPage(input): Promise<PageReadOutcome>`. Signatures are in Tasks 2 and 3.
- Produces: `npm run evaluate:extraction -- [--set tune|final|all] [--mode gemini|combined|both] [--only name,name]`; `scorePosting(truth, draft): FieldScore[]`.

`postings.json` is an array of `{ name, url, set: 'tune' | 'final', kind: 'ONE_JOB' | 'JOB_LIST' | 'NO_JOB', linkedIn: boolean, truth: { title, company, location, employmentType, experience, salary, internshipDuration, skills, closingDate } | null }`. A field the page does not state is `null` (`[]` for skills). `truth` is `null` unless `kind` is `ONE_JOB`.

- [ ] **Step 1:** Collect at least 40 `ONE_JOB` pages and 10 others (closed job, job list, not a job). Start from the 34 saved pages the dispatch names. Get the rest from sites not in that set, with the project's own fetcher and `robots.txt` check and the generic user agent `JobPageReader/1.0`. At most 3 pages per site. No LinkedIn. Mark 10 `ONE_JOB` pages and 3 others `final`, mostly from sites that no `tune` page uses.
- [ ] **Step 2:** Save each page as `server/evaluation/extraction/pages/<name>.html` and add `evaluation/extraction/pages/` to `server/.gitignore`.
- [ ] **Step 3:** Write the truth by reading each page's visible text yourself, not by copying an extractor's output. For salary, dates and lists, use the page's own words.
- [ ] **Step 4:** Score today's code once, with the unchanged extractor in `C:\Users\HP\Downloads\JobVault-V2\server\src\modules\extraction` (read only), including its blocked check, without AI. Put the table in the README with the date and commit `d499a827`.
- [ ] **Step 5:** Test, then write `scorePosting`. Results are `right`, `wrong`, `missed` (stated, draft empty) or `invented` (not stated, draft filled). Comparison ignores case, spacing and punctuation. `location` is right when every stated place appears; `skills` counts right and missing items; `title` must match in full.

```ts
it('calls a filled field that the page does not state invented', () => {
  expect(resultFor('salary', { ...truth, salary: null }, { ...draft, salary: '₹5 LPA' })).toBe('invented');
});
it('calls an empty field that the page states missed', () => {
  expect(resultFor('company', { ...truth, company: 'Acme' }, { ...draft, company: null })).toBe('missed');
});
it('ignores case, spacing and punctuation, but not extra words in a title', () => {
  expect(resultFor('title', { ...truth, title: 'Backend Engineer' }, { ...draft, title: 'backend  engineer' })).toBe('right');
  expect(resultFor('title', { ...truth, title: 'Backend Engineer' }, { ...draft, title: 'Backend Engineer at Acme' })).toBe('wrong');
});
```

- [ ] **Step 6:** Write the script. It reads saved pages, uses `GEMINI_API_KEY`, `GEMINI_MODEL_PRIMARY` and `GEMINI_MODEL_FALLBACK` from the environment and prints per field: right, wrong, missed, invented; then the wrong and invented values by page name; then page kinds and failures. `gemini` mode is `buildDraft({ ...page, jobData: null }, reading)`; `combined` is `readJobPage`. One Gemini answer per page is reused for both modes. It pauses between calls and stops with a clear message at a rate limit. It never prints the key.
- [ ] **Step 7:** Run `npx vitest run scripts/extraction-score.test.ts` and `npx eslint scripts/extraction-score.ts scripts/extraction-score.test.ts`. The script itself type-checks only after Task 3; that is checked at the start of Task 5. Commit `test: add a set of real job pages and a score for link reading`.

---

### Task 2: Reading the page

**Files:**
- Create: `server/src/modules/extraction/job-data.ts`, `server/src/modules/extraction/job-data.test.ts`
- Modify: `server/src/modules/extraction/extractors.ts`, `extractors.test.ts`, `linkedin-extractor.ts`, `linkedin-extractor.test.ts`

**Interfaces:**
- Produces:

```ts
// job-data.ts: what the site publishes about the job in JSON-LD
export type SiteJobData = Omit<ExtractedJobData, 'applicationUrl' | 'usedAi' | 'aiModel'>;
export function findSiteJobData($: CheerioAPI, headings: readonly string[]): SiteJobData | null;

// extractors.ts
export interface PageExtraction {
  jobData: SiteJobData | null;
  /** What Gemini reads and what every value is checked against. At most MAX_PAGE_TEXT_CHARS. */
  content: string;
  /** The visible text alone: the description is cut from it. */
  visibleText: string;
}
export function extractFromHtml(html: string): PageExtraction;
export function looksLikeAccessBarrier(html: string, page: PageExtraction): boolean;
// linkedin-extractor.ts
export function extractFromLinkedIn(html: string): PageExtraction | null;
```

`content` is, in order: lines `Page title:`, `Site:`, `Heading:` (up to 10, `h1` first), then the site's job data as `Job data - <name>: <value>` lines, then the visible text. For a LinkedIn job, `jobData` holds what its class names give today; for a post it is `null`.

- [ ] **Step 1: Failing tests for job data.** Invented content only.

```ts
it.each([
  ['a raw line break in a string', '{"@type":"JobPosting","title":"Dev","description":"one\ntwo"}'],
  ['a trailing comma', '{"@type":"JobPosting","title":"Dev",}'],
  ['the type as a URL', '{"@type":"http://schema.org/JobPosting","title":"Dev"}'],
  ['mainEntity', '{"@type":"WebPage","mainEntity":{"@type":"JobPosting","title":"Dev"}}'],
])('reads job data with %s', (_name, raw) => expect(read(raw, [])?.title).toBe('Dev'));

it('decodes HTML codes', () => expect(read('{"@type":"JobPosting","title":"Risk &amp; Data"}', [])?.title).toBe('Risk & Data'));
it('takes the posting the page is about', () => expect(read(twoPostings, ['The Job Of This Page'])?.title).toBe('The Job Of This Page'));
it('ignores several postings when none matches', () => expect(read(twoPostings, ['Careers'])).toBeNull());

it.each([
  ['2027-03-31', '2027-03-31'],
  ['2027-03-31T00:00:00+05:30', '2027-03-31'],
  ['2027-03-31 00:00:00', '2027-03-31'],
  ['31/03/2027', '2027-03-31'],
  ['05/01/2027', null],
  ['soon', null],
])('reads the closing date %s as %s', (raw, expected) => expect(closingDate(raw)).toBe(expected));

it('has no salary when every amount is 0', () => expect(salary({ minValue: 0, maxValue: 0 })).toBeNull());
```

- [ ] **Step 2: Failing tests for the page text.** Neighbouring inline tags do not join (`<span>internship</span><span>Bangalore</span>` gives text in which `isStated('Bangalore', content)` is true), while a word split inside itself (`<b>J</b>ava`) stays whole; a `header` in `main` is kept and a site-wide one dropped; a `form` that wraps the page is kept and a small apply form dropped; hidden elements and cookie notices are dropped; `content` starts with the page title; `content` never exceeds 20,000 characters even with a long description; a description in the job data that the page also shows appears once.
- [ ] **Step 3: Failing tests for the blocked check.** Not blocked: a long page with a `g-recaptcha` box; a long page with a Cloudflare `challenge-platform` script; any page with job data. Blocked: a title "Just a moment..."; a CAPTCHA or password field with under 1,500 characters of visible text and no job data.
- [ ] **Step 4:** Implement until they pass. Drop `pickTitle` and the "first `h1`" rule. Several entries of the old tests describe the old rules: change those to the spec's, and say so in the report.
- [ ] **Step 5:** `npx vitest run src/modules/extraction/job-data.test.ts src/modules/extraction/extractors.test.ts src/modules/extraction/linkedin-extractor.test.ts`: all pass. The processor and Gemini client do not type-check until Task 3; that is expected. Commit `fix: read page text and job data that real job sites publish`.

---

### Task 3: Gemini reads the page, and a key is required

**Files:**
- Create: `server/src/modules/extraction/read-job-page.ts`, `read-job-page.test.ts`, `server/src/modules/ai-keys/working-key.ts`, `working-key.test.ts`
- Modify: in `server/src/modules/extraction/`: `gemini.client.ts`, `extraction.data.ts`, `extraction.model.ts`, `extraction.messages.ts`, `extraction.processor.ts`, `extraction.service.ts`, `extraction.routes.ts` and their tests; `server/src/modules/ai-keys/ai-key.resolver.ts`; `server/src/modules/resume/resume.service.ts` (use the shared key check); `server/src/workers/extraction.worker.ts`; `server/src/server.ts`; `server/src/security/*.test.ts`, `server/src/modules/communities/community-jobs.routes.test.ts` and `server/src/workers/extraction.e2e.integration.test.ts` where they start an extraction

**Interfaces:**
- Consumes: Task 2's `PageExtraction`, `SiteJobData`; `createGeminiRunner(options).run({ prompt, schema, maxOutputTokens, limits })`.
- Produces:

```ts
// gemini.client.ts
export type PageKind = 'ONE_JOB' | 'JOB_LIST' | 'NO_JOB';
export interface JobReading {
  pageKind: PageKind;
  /** Values that passed the check. */
  fields: { title; company; location; employmentType; experience; salary; internshipDuration: string | null; skills: string[]; closingDate: string | null };
  description: { start: string; end: string } | null;
  model: string;
  /** Names of the fields whose value was dropped. */
  dropped: string[];
}
export type JobReadResult = { ok: true; reading: JobReading } | { ok: false; reason: GeminiFailureReason };
export interface GeminiExtractor { extract(content: string): Promise<JobReadResult> }
export function buildPrompt(content: string): string;
export function checkAnswer(raw: unknown, content: string): Omit<JobReading, 'model'>;

// read-job-page.ts
export function buildDraft(page: PageExtraction, reading: JobReading | null): ExtractedJobData;
export type PageReadOutcome =
  | { ok: true; data: ExtractedJobData; dropped: readonly string[] }
  | { ok: false; code: ExtractionErrorCode };
export function readJobPage(input: { html: string; isLinkedIn: boolean; ai: GeminiExtractor }): Promise<PageReadOutcome>;

// ai-keys/working-key.ts
export type WorkingKeyCheck = (userId: string) => Promise<boolean>;
export function createWorkingKeyCheck(encryptionSecret: string | null): WorkingKeyCheck;
```

- [ ] **Step 1: Failing tests for the answer check.** `checkAnswer` keeps the good values when one skill has 60 characters, when there are 31 skills (the first 30 stay), when the date is `31 March 2027`, when a field is missing or has the wrong type, and names what it dropped. Each place in `locations` is checked alone and joined with `; `. A value the page does not state is dropped. An answer that is not an object, or has no valid `pageKind`, is a failed read. `buildPrompt` removes `<page_content>` and `</page_content>` found in the page.
- [ ] **Step 2:** Implement the prompt exactly as in the spec's "The prompt" section. The JSON schema sent to Gemini states the fields; the answer itself is parsed leniently and checked field by field. Use the limits from Global Constraints. Worker log on failure: `gemini: <event type> <kind>` and never a value.
- [ ] **Step 3: Failing tests for `buildDraft` and `readJobPage`.** Site job data wins for each field it states; Gemini fills the rest; `usedAi` and `aiModel` are set only when Gemini contributed. Description: the job data's; else the part of `visibleText` from `start` to `end`; else the whole visible text. `JOB_LIST` gives `JOB_LIST` and `NO_JOB` gives `NOTHING_EXTRACTED`, unless the job data has a title: then a draft. Empty content gives `NOTHING_EXTRACTED` without asking Gemini. A blocked page gives `ACCESS_RESTRICTED` without asking Gemini. When Gemini fails: a draft if the job data has a title; else `AUTH` gives `AI_KEY_REJECTED`, `RATE_LIMIT` gives `RATE_LIMITED`, anything else gives `AI_UNAVAILABLE`.
- [ ] **Step 4: Failing tests for the processor.** The key is looked up after the address check and before any page is opened: no key gives `AI_KEY_MISSING` and no fetch. `aiFor: null` gives `AI_UNAVAILABLE`. The fallback reader runs for `ACCESS_RESTRICTED`, `NAVIGATION_FAILED`, `PAGE_TIMEOUT` and `NOTHING_EXTRACTED` as before, and never for `JOB_LIST`, `RATE_LIMITED`, `AI_UNAVAILABLE` or a key code. No Job is ever created.
- [ ] **Step 5: Failing tests for the API.** `POST /api/extractions` without a working key: `409 AI_KEY_REQUIRED`, no task stored, nothing queued; the same for a `REJECTED` key and for one that cannot be decrypted. Without an encryption secret: `503 EXTRACTION_UNAVAILABLE`. The address checks still come first (a restricted site is `422` for everyone). Reading and confirming an existing task need no key. `createExtractionRouter` gets `encryptionSecret?: string | null`.
- [ ] **Step 6:** Implement until all pass. `matching.service.ts` has the same key check inline; leave it alone (it has uncommitted changes elsewhere) and name it in the report.
- [ ] **Step 7:** `npm run typecheck`, `npm run lint`, `npm test`: all pass. If a file fails with `Instance failed to start within 10000ms` or a time-out on a busy machine, run that file alone before calling it a failure. Commit in focused steps: `feat: let Gemini read the whole job page and check every value`, `feat: require a working Gemini key to read a link`.

---

### Task 4: The Add a job page

**Files:**
- Modify: `client/src/features/extraction/`: `add-job-page.tsx`, `task-step.tsx`, `manual-entry.tsx`, `review-draft.tsx`, `extraction-failures.ts`, `extraction-copy.ts`, `url-form.tsx` and tests; `client/src/features/ai-key/`: `ai-key-card.tsx`, `ai-key-copy.ts`, `ai-key.test.tsx`; `client/src/test/extraction-handlers.ts`; `client/src/app/accessibility-pages.test.tsx` when it needs a key
- Delete: `client/src/features/extraction/ai-retry-offer.tsx`, `extraction-failure.tsx` if nothing uses them

**Interfaces:**
- Consumes: the API of Task 3 (codes and messages in Global Constraints); `useAiKey()` with `{ available, key: { status } | null }`.
- Produces: nothing other tasks use.

- [ ] **Step 1: Failing tests for the link step.** No key or a `REJECTED` one: the key card and "Enter it by hand" show, the link box does not. An `ACTIVE` key: the link box shows, the card does not. Saving a key swaps them without a reload. `available: false`: the text "Reading links is not available on this server. Enter the job by hand." and the button. While the key state loads: a loading skeleton. If it cannot be loaded: the link box, because the server decides anyway. "Enter it by hand" works in every case.
- [ ] **Step 2:** Implement. Card title "Add your Gemini key to read job links", body "Reading a link uses your own Gemini API key. You can also enter the job yourself." The refused card keeps its title. Change every sentence that says links can be read without a key: search `client/src` for `works without it`, `still works` and "AI help is off".
- [ ] **Step 3: Failing tests for the messages.** A failed task shows the server's message as one notice with the manual form below it, on the same screen, with the link filled in; "Try again" as in Global Constraints. A `422 SITE_RESTRICTED` on submit opens the same form with its message. `409 AI_KEY_REQUIRED` on submit shows the key card, not an error, and keeps the typed link.
- [ ] **Step 4: Failing tests for the key codes and typed text.** A task that failed with `AI_KEY_MISSING` or `AI_KEY_REJECTED` shows the key card and the form; "Try again" appears after a key is saved. Text typed in the manual form is still there after a key is saved and after a background refetch.
- [ ] **Step 5:** Implement. Posting that form uses the existing `useCreateJob`. The review screen keeps its AI note and its missing-fields note and loses "Read again with AI".
- [ ] **Step 6:** `npm run typecheck`, `npm run lint`, `npx vitest run --maxWorkers=3`, `npm run build`: all pass. Follow the accessibility patterns already in the tests: the notice is announced and focus goes where it goes today. Commit in focused steps: `feat: ask for a Gemini key before reading a link`, `feat: show the form when a website can't be read`.

---

### Task 5: Score it and improve the prompt

**Files:**
- Modify: `server/evaluation/extraction/README.md`, `server/src/modules/extraction/gemini.client.ts` (prompt text and limits only), its tests when wording is asserted

**Interfaces:**
- Consumes: `npm run evaluate:extraction`; everything from Tasks 1 to 3.

- [ ] **Step 1:** Make `npm run typecheck` and `npm run lint` pass with the evaluation script in place. Run the `tune` set in both modes. Record the table.
- [ ] **Step 2:** For every wrong, missed or invented value, find out which part caused it: page content, prompt, value check, site job data or the written truth. Fix prompt causes here. Report code causes to the orchestrator with the page name and the exact text; do not fix them.
- [ ] **Step 3:** Change one thing at a time, run again, keep it only when the total improves. At most 5 rounds and 400 Gemini calls in the whole task.
- [ ] **Step 4:** Run the `final` set once. Record it. Do not change anything after seeing it.
- [ ] **Step 5:** README: both tables, today's score beside them, the models used, the date, what still goes wrong. Targets on `final`: at least 9 of 10 titles right, no readable page refused, no closed or list page turned into a draft, no invented value. Say plainly which are missed. Commit `test: score link reading with Gemini on real pages`.

---

### Task 6: Documentation

**Files:**
- Modify: `docs/DECISIONS.md` (new section AD; notes on AA2, AA5, AA6 and J7), `docs/PRD.md` (3.2), `docs/API.md` (Extraction, AI key), `docs/ARCHITECTURE.md` (sections 5 and 6), `docs/TEST_RESULTS.md`, `README.md` where it says AI is optional for links

- [ ] **Step 1:** Describe what was built, with the measured scores and what was not verified.
- [ ] **Step 2:** Search `docs` and `README.md` for sentences that say links can be read without a key; none may remain, except in dated history that points to section AD.
- [ ] **Step 3:** Commit `docs: describe link reading with the user's own Gemini key`.
