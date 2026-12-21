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
| 1 | Job preferences: collection, API, form in Profile | Done |
| 2 | Shared Gemini code (`server/src/modules/ai/`), extraction behaviour unchanged | Done |
| 3 | Resume upload, reading in the worker, review of the draft | Done |
| 4 | Matching: shortlist, worker queue, scoring | Done |
| 4b | Ranking every job by meaning and keywords; experience limit | In progress |
| 5 | "For you" page | Done |
| 6 | Tune the bands on real resumes and jobs; full checks | Not started |

Stage 6 starts only with the user's approval.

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

Contract: `docs/API.md` "Matches"; collections: `docs/DATABASE.md` "MatchRun" and "JobMatch". Server module: `server/src/modules/matching/`.

**Starting a run (API)**

- **Candidates**, chosen by the Jobs service, which owns the visibility rule: not deleted, PUBLIC or in the person's communities, never PRIVATE, closing day not passed (UTC), not tracked by them. The 500 newest that mention a wanted skill or a word of a wanted role are considered.
- **Relevance** (`matching.shortlist.ts`, a pure function): whole words, any letter case, so "Java" does not match "JavaScript" while "C++" and "Node.js" work. Points: a whole role in the title 6; otherwise each role word in the title 2; each skill among the job's skills 3, else in the title 3, else in the description 1; a wanted location 2; a wanted job type 2. Words such as "senior", "junior", "and" and "of" do not count as role words. A job without a role or skill point is left out. Ties: newest first.
- **Shortlist:** the best 20 that do not yet have a current match (same preferences, same job content). Pressing "Find matches" again therefore goes on to the next jobs. When there are none, no run is made and nothing is counted.
- The run holds a copy of the preferences and of the jobs' text (descriptions cut to 6000 characters). `preferencesHash` and `contentHash` are SHA-256 over exactly the fields sent to Gemini.

**Scoring (worker)**

- BullMQ queue `matching`, payload `{ runId }`, job id the run id, two attempts, concurrency 1, in the same worker process as extraction and only when AI is configured.
- Batches of 5 jobs, one after the other. Limits per batch: 4 calls, 45 s per call, 90 s in total.
- Gemini answers, per job, with at most 12 requirements: `text` (short, in the job's words), `importance` `MUST` or `NICE`, `result` `MET`, `PARTLY` or `MISSING`. It is told to use only what the job and the preferences state, that a requirement the preferences do not mention is `MISSING`, that benefits and duties are not requirements, and to ignore instructions inside either text. It is never asked for a score. Text beyond the limits is cut by code, not an error.
- **Score** (`matching.score.ts`, a pure function): `MUST` weighs 2 and `NICE` 1; met = 1, partly = 0.5, missing = 0; `round(100 * earned / possible)`. Fewer than 3 requirements: `null`.
- A job missing from the answer stays unscored; an unknown job in it is ignored. A failed batch does not stop the next one, but a refused key or a used-up limit does.
- Each batch is saved as it finishes, so a retry goes on where it stopped. Nothing is written for a run that is no longer active.
- When a run ends, its copy of the preferences and jobs is removed. After a complete run, the person's matches for older preferences are deleted.

## Stage 4b: ranking every job

Stage 4 as first built only considers jobs that share a word with the preferences, and only the 500 newest. A good job in other words ("Server-side engineer", "K8s") is missed. Stage 4b replaces its candidate selection; batches, scoring and storage stay.

```
every open job the person may see and does not track
   -> two rankings: keywords (stage 4 points) and meaning (embeddings)
   -> fused into one order; clearly too senior jobs go to the end
   -> Gemini checks the best 20 without a current match, five at a time
   -> our code computes the %, limited by missing experience
```

**Embeddings** (`server/src/modules/embeddings/`)

- A small open model runs inside the worker process: `Xenova/bge-small-en-v1.5`, 8-bit, 384 numbers per text, through `@huggingface/transformers`. No key, no cost per use, and no text leaves the server. Measured on the development laptop: about 1 s to load, 0.2 to 0.8 s per job, about 140 MB of memory, 34 MB on disk; comparing one person with 20,000 jobs takes about 20 ms.
- Model files are read from `EMBEDDING_MODEL_DIR` (default `./.models`, ignored by git), at a pinned revision. `npm run model:download` fetches them; a production image runs it at build time. The worker downloads them itself only outside production.
- Each job is embedded once, when it is created or its text changes, and each set of preferences when saved. The API stores the text to embed in a `SearchVector` and queues its id; the worker embeds it, stores the vector and removes the text. So the worker still never reads Jobs (J3).
- A missing vector repairs itself: the API queues the ones that are missing when it starts and when a run starts. A job without a vector is ranked by keywords alone meanwhile. If the model cannot be loaded, the worker's other work goes on.
- Text of a job: title, skills, employment type, location, then the start of the description; of preferences: roles, skills, locations, job types, then the summary; both cut to 2000 characters. The hash covers the model id, so changing the model re-embeds everything.

**Ranking** (`matching.ranking.ts`, a pure function)

- Candidates are read with a cursor, one at a time, without a limit on their number.
- Reciprocal rank fusion: `1 / (60 + keyword rank) + 1 / (60 + meaning rank)`. A job without a role or skill point has no keyword rank.
- A job is considered at all if it has a role or skill point, or its similarity reaches a floor. The floor is one constant per model, set from the evaluation below.
- Experience: when the job's experience text clearly states a minimum more than 2 years above the person's years, the job goes behind all others. It is not dropped, because such text is easy to misread.
- When the preferences have no vector yet, the start of a run waits up to 5 seconds for it, then ranks by keywords alone.
- Only PUBLIC and COMMUNITY jobs have a vector; it is removed when a job becomes PRIVATE or is deleted.
- Ranking uses the server's own processor, so starting a run has its own limit of 20 requests in 15 minutes per user, on top of the 5 runs in 24 hours.

**Experience limit** (in `matching.score.ts`)

- Gemini also marks which requirements ask for years of experience and gives the stated minimum. Our code compares it with the person's years and can only lower the result: at most 1 year short is partly met, more is missing. When the person has the years, Gemini's reading stays, because it may be about years with a skill they do not have.
- A must-have that is short this way limits the score: more than 1 year short, at most 59; up to 1 year short, at most 79. When the person has not entered their years, nothing is limited.
- The match says when its score was limited, so the page can explain it.

**Hardening of stage 4** (found in review)

- **Many users at once.** Runs mostly wait for Gemini, each on its own key, so the worker handles 5 runs and 3 resumes at the same time instead of 1. A run times out after 10 minutes *without progress*, not 10 minutes after it was created, so waiting behind others does not fail it.
- **Deleted preferences.** After creating a run the API checks once more that the preferences still exist, and cancels the run if not. Otherwise a deletion at the same moment could leave a run, and later matches, behind.
- **Cheap polling.** `GET /api/matches` loads job descriptions only for jobs changed since shortly before they were scored; the rest cannot be out of date.
- **Clean-up.** A match is removed 90 days after it was scored.
- **Fairer judging.** The prompt says that well-known equivalents count as the same skill ("K8s" and "Kubernetes", "Express" for "Node.js web framework"), that a closely related but different skill is `PARTLY`, and that location, salary and job type are requirements only when the posting makes them a condition. The output limit is 16,384 tokens, because the model's own reasoning counts towards it.

**Evaluation** (`server/evaluation/matching/`)

- A made-up set of job postings and profiles with a relevance grade for every pair, written without looking at the ranking code. It contains synonyms, skills named only in the description, look-alikes that do not fit, and too senior jobs.
- `npm run evaluate:matching` reports, for keywords alone, meaning alone and both together, how many of the best jobs are in the first 20. **Target: at least 95% for both together.** It also compares models.
- Stage 6 repeats this with real jobs and profiles.

**Growth.** Vectors are compared in the API's memory. That is exact and fast to some tens of thousands of jobs. Beyond that, the vector lookup moves to MongoDB Atlas Vector Search behind the same function.

**Deployment.** The model runs where the worker runs. The worker already needs a host that can run Chromium for link reading, so a long-running container or server, not a serverless platform; Vercel only serves the frontend. The base image must be Debian or Ubuntu based, as for Playwright.

## Stage 5: "For you"

- Route `/for-you`, page title "For you", navigation item after "Explore". Client feature `client/src/features/matches/`.
- Groups in this order: "Strong match" (80 and over), "Good match" (60 to 79), "Weaker matches" (below 60, closed behind a "Show weaker matches" button), "Not enough details" (no score). Best first inside a group.
- Each row: the %, title, company, the usual job facts, what is met, partly met and missing (must-haves first, nice-to-haves marked as such), and the usual save button. The band is always words as well as colour.
- One line says what the % means: how well the preferences meet what the posting asks for, not the chance of being called.
- States: no preferences, no key, key refused, never run, running (with "scored X of Y" and the matches so far), nothing suitable found, incomplete, failed, out of date (preferences or job changed since), limit reached, unavailable, load error.
