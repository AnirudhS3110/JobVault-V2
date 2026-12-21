# JobVault — Job matching plan ("For you")

Status: approved by the user on 2026-12-21. Requirements: `docs/PRD.md` 4.2. Decisions: `docs/DECISIONS.md` AC. Contracts move into `docs/API.md` and `docs/DATABASE.md` when a stage is built; until then this file is the source of truth for them.

## Goal

A person says what work they want, by form or resume, and sees the jobs they can see ranked by how well they meet each job's requirements. The % is **fit to the stated requirements**, never "the chance of a call": there are no hiring outcomes to learn from, and the interface must not suggest otherwise.

## Flow

1. The person fills in job preferences, or uploads a PDF resume and confirms the draft the worker made from it.
2. "Find matches" creates a `MatchRun`. The **API** shortlists up to 20 visible jobs and copies their text into the run, because the worker may not read Jobs (J3).
3. The **worker** asks Gemini, with the person's own key, five jobs per request, to list each job's requirements and mark them met, partly met or missing.
4. **Our code** computes the % and saves a `JobMatch` per job.
5. `GET /api/matches` checks visibility again and returns the ranked list.

## Stages

| Stage | Content | Status |
|---|---|---|
| 0 | Branch and documents | Done |
| 1 | Job preferences: collection, API, form in Profile | In progress |
| 2 | Shared Gemini code (`server/src/modules/ai/`), extraction behaviour unchanged | In progress |
| 3 | Resume upload, reading in the worker, review of the draft | Not started |
| 4 | Matching: shortlist, worker queue, scoring | Not started |
| 5 | "For you" page | Not started |
| 6 | Tune the bands on real resumes and jobs; full checks | Not started |

Each stage from 3 on starts only with the user's approval.

## Stage 1: job preferences

Contract: `docs/API.md` "Job preferences"; collection: `docs/DATABASE.md` "JobPreferences".

- Backend module `server/src/modules/job-preferences/`.
- Frontend feature `client/src/features/job-preferences/`, shown as a section of the Profile page.
- It works without a Gemini key and says nothing yet about matching being available.

## Stage 2: shared Gemini code

The retry, rate-limit, fallback and time-budget logic in `extraction/gemini.client.ts` becomes a generic runner that any feature can use with its own prompt and Zod schema.

- `modules/ai/gemini.types.ts`: `GeminiApiError`, `GeminiRequest`, `GeminiTransport`, `GeminiEvent`. `GeminiRequest` gains `jsonSchema: unknown`, `maxOutputTokens: number` and optional `file: { mimeType: string; data: Buffer }`.
- `modules/ai/gemini.transport.ts`: the real transport, no longer tied to the extraction schema.
- `modules/ai/gemini.runner.ts`: `createGeminiRunner(options): GeminiRunner` with `run<T>(input: { prompt: string; schema: z.ZodType<T>; maxOutputTokens: number; file?: GeminiFile; limits?: { maxCalls?; totalBudgetMs?; callTimeoutMs? } }): Promise<GeminiResult<T>>`, where `GeminiResult<T>` is `{ ok: true; value: T; model: string } | { ok: false; reason: 'NOT_CONFIGURED' | 'AUTH' | 'RATE_LIMIT' | 'FAILED' }`. It never throws.
- `modules/ai/gemini.config.ts`: `loadGeminiModels`, moved unchanged.
- `modules/extraction/gemini.client.ts` keeps the prompt, output schema, grounding, merge and `createGeminiExtractor`, whose signature and behaviour do not change; it is built on the runner.
- `modules/ai-keys/user-key.reader.ts`: `createUserKeyReader({ encryptionSecret, onEvent }): (userId) => Promise<{ apiKey: string; markRejected(): Promise<void> } | null>`. `createAiResolver` is built on it, with the same signature and behaviour.
- The lint rule that keeps Jobs and Applications out of the worker covers `src/modules/ai/**` too.

## Stage 3: resume

- `Resume`, one per user: the PDF encrypted with `utils/secret-box.ts`, size, status `QUEUED | PROCESSING | READY | FAILED`, `readId`, draft, error code. Never logged, never returned by the API.
- `POST /api/resume` (raw `application/pdf`, at most 5 MB, must start with `%PDF-`) replaces the previous one and answers `202`; `GET /api/resume` gives status and draft; `POST /api/resume/read` reads it again; `DELETE /api/resume`.
- The queue payload is an id only. The worker writes a result only if `readId` still matches, so a replaced or deleted resume is never overwritten.
- The draft has the fields of job preferences. Nothing is saved as preferences until the person confirms.
- Before the upload the page says that the file is stored encrypted and sent to Google under the person's own key.

## Stage 4: matching

- **Candidates:** not deleted, PUBLIC or in the person's communities, not their own private jobs, closing date not passed, not tracked by them.
- **Shortlist:** ordered by role and skill words found in title, skills and description, then location, job type and newest; the best 20. A job already scored with the same preferences and the same content is not scored again.
- **Score:** each requirement is a must-have (weight 2) or nice-to-have (weight 1); met = 1, partly = 0.5, missing = 0. `round(100 × earned / possible)`. Fewer than 3 requirements: no %, "Not enough details". Gemini never states a %.
- **Limits:** one unfinished run and 5 runs in a rolling 24 hours per user.
- **Failure part-way:** finished scores are kept and the run is marked incomplete.
- Job and preference text is untrusted input to the model.

## Stage 5: "For you"

- Route `/for-you` with a navigation item. Bands: 80 and over "Strong match", 60 to 79 "Good match", lower ones behind "Show weaker matches", then "Not enough details".
- Each row lists what is met and what is missing.
- States: no preferences, no key, key refused, running, nothing found, incomplete, out of date (preferences changed), error.
