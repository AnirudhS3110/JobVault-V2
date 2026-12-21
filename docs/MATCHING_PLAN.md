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
| 2 | Shared Gemini code (`server/src/modules/ai/`), extraction behaviour unchanged | Done |
| 3 | Resume upload, reading in the worker, review of the draft | In progress |
| 4 | Matching: shortlist, worker queue, scoring | Not started |
| 5 | "For you" page | Not started |
| 6 | Tune the bands on real resumes and jobs; full checks | Not started |

Each stage from 4 on starts only with the user's approval.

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

Contract: `docs/API.md` "Resume"; collections: `docs/DATABASE.md` "Resume" and "ResumeRead".

**Server** (`server/src/modules/resume/`)

- The API checks the upload, encrypts and stores it, and queues a read on the BullMQ queue `resume`. The payload is `{ readId }` and nothing else, and `readId` is also the queue's job id. Two attempts, as for extraction.
- The same worker process runs a second queue consumer (`workers/resume.runtime.ts`), only when AI is configured. It finds the resume by `readId`, decrypts it, and asks Gemini with the owner's key (`user-key.reader.ts`, `gemini.runner.ts`, the PDF as `file`). Limits per read: 4 calls, 60 s per call, 90 s in total.
- Every worker write matches on `readId`, so a resume that was replaced, read again or deleted meanwhile is never changed. The worker never writes `JobPreferences`.
- `utils/secret-box.ts` gains `sealBytes` and `openBytes` for binary data. The context is `resume:<userId>`, so a sealed key and a sealed resume can never stand in for each other.
- **Draft rules.** Gemini is told to report only what the resume states, to leave out name, contact details and other personal data, and to ignore instructions inside the file. Code then cleans the answer to the rules of job preferences: values too long or beyond the item limit are dropped, not an error. `roles`: at most 5, from a stated target role or past job titles. `experienceYears`: from stated work dates, `0` when it shows no work, `null` when unclear. `locations` and `jobTypes`: only when stated as a wish. No role and no skill left: `NOTHING_FOUND`.
- Never logged or put in an error: the file, the draft, the key, the model's answer.

**Client** (`client/src/features/resume/`, inside the job preferences section)

- "Fill in from your resume": a PDF picker with a plain statement, shown before the upload, that the file is stored encrypted and sent to Google under the person's own key. Without a key it points to the AI help section on the same page. When `available` is false it is not shown.
- While reading, it polls every 2 seconds and says that the page can be left.
- A finished draft opens the preferences form with the draft's values. A field the draft leaves empty keeps its saved value. Nothing is saved until the person presses Save; the draft is then cleared. Discard clears it too.
- The stored resume shows its upload date with "Read again", "Replace" and "Remove".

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
