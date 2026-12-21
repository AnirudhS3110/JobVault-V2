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
| 4b | Ranking every job by meaning; experience limit; hardening | Done, ranking formula replaced by 4c |
| 4c | Meaning first, then a quick read by Gemini | In progress |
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
   -> ranked by meaning (embeddings); clearly too senior jobs go to the end
   -> quick read: Gemini skims the first 100 and rates each job from 0 to 3
   -> Gemini checks the best 20 of those in detail, five at a time
   -> our code computes the %, limited by missing experience
```

**Embeddings** (`server/src/modules/embeddings/`)

- A small open model runs inside the worker process: `Snowflake/snowflake-arctic-embed-s` (Apache 2.0, the maker's own ONNX files), 8-bit, 384 numbers per text, through `@huggingface/transformers`. No key, no cost per use, and no text leaves the server. Measured on the development laptop: about 1 s to load, about 0.1 s per job, about 140 MB of memory, 34 MB on disk; comparing one person with 20,000 jobs takes about 20 ms.
- Model files are read from `EMBEDDING_MODEL_DIR` (default `./.models`, ignored by git), at a pinned revision. `npm run model:download` fetches them; a production image runs it at build time. The worker downloads them itself only outside production.
- Each job is embedded once, when it is created or its text changes, and each set of preferences when saved. The API stores the text to embed in a `SearchVector` and queues its id; the worker embeds it, stores the vector and removes the text. So the worker still never reads Jobs (J3).
- A missing vector repairs itself: the API queues the ones that are missing when it starts and when a run starts. A job without a vector is ranked by keywords alone meanwhile. If the model cannot be loaded, the worker's other work goes on.
- Text of a job: title, skills, employment type, location, then the start of the description; of preferences: roles, skills, locations, job types, then the summary; both cut to 2000 characters. The hash covers the model id, so changing the model re-embeds everything.

**Ranking** (`matching.ranking.ts`, a pure function)

- Candidates are read with a cursor, one at a time, without a limit on their number.
- The order is by similarity alone. Keyword points (stage 4) are used only for jobs that have no vector yet, and for all jobs when the preferences have none: those are ordered by their points, and a job without a vector is placed among the others at the position its points give it in the keyword order. Mixing keywords into the order of the others was measured and made it worse (see "What was measured").
- A job whose similarity is below a floor (0.65) is left out. The floor only removes the clearly unrelated; the quick read decides the rest.
- Experience: when the job's experience text clearly states a minimum more than 2 years above the person's years, the job goes behind all others. It is not dropped, because such text is easy to misread.
- When the preferences have no vector yet, the start of a run waits up to 5 seconds for it, then ranks by keywords alone.
- Only PUBLIC and COMMUNITY jobs have a vector; it is removed when a job becomes PRIVATE or is deleted.
- Ranking uses the server's own processor, so starting a run has its own limit of 20 requests in 15 minutes per user, on top of the 5 runs in 24 hours.

**Quick read** (worker, `matching.quick-read.ts`)

- The API copies the first 100 jobs without a current match into the run. The worker asks Gemini about them in two requests of 50, before the detailed check, with the same limits per request as a batch. Each job is shown as a short card: label, title, company, location, job type, experience, at most 15 skills and the first 600 characters of the description.
- Gemini gives each job one number: 3 the person should clearly apply, 2 a reasonable application, 1 related but a poor fit (wrong level or a neighbouring field), 0 not for them. The prompt says to judge by meaning and not by shared words, that a job about teaching, selling, documenting or recruiting for a skill is not a job using it, and that more than 2 years short of the required experience is at most 1.
- The best 20 with at least 1 go on to the detailed check, higher rating first, then in the order of the ranking. The run then keeps only their text.
- A job rated 0 is remembered as not suitable for these preferences and this job text, so the next run goes on to other jobs. It is never shown. A job rated 1 or more that was not among the 20 is considered again next time.
- A job missing from the answer counts as unrated and comes after the rated ones, in the order of the ranking. When a request fails for another reason than a refused key or a used-up limit, its 50 jobs count as unrated, so a run never fails because of the quick read alone. When both fail, the first 20 of the ranking are checked in detail.
- Only when every job is rated 0 is the run complete with nothing to score. A failing Gemini must never look like "no suitable jobs".

**What was measured** (made-up set, 310 jobs, 10 profiles, 121 best jobs; share of the best jobs among the first 20 / 50 / 100)

| Order | 20 | 50 | 100 |
|---|---|---|---|
| Keywords alone | 58% | | |
| Keywords and meaning fused equally | 67% | 84% | 98% |
| Meaning alone | 75% | 97% | 99% |
| Meaning, too senior jobs last | 77% | 97% | 99% |

Five small models and other ways of writing the texts gave at most the same. So ranking by meaning loses almost nothing among the first 100 but cannot pick the best 20 itself; that needs reading, which is what the quick read is for.

With the quick read, 98% (119 of 121) of the best jobs were among the 20 chosen. DeepSeek V4.1 Flash stood in for Gemini, rating the exact prompts without seeing the grades; the real Gemini has not been measured on this set. No best job was rated 0. One of the two missed was not among the first 100, the other had too many equally rated jobs before it and comes back in the next run.

**Experience limit** (in `matching.score.ts`)

- Gemini also marks which requirements ask for years of experience and gives the stated minimum. Our code compares it with the person's years and can only lower the result: at most 1 year short is partly met, more is missing. When the person has the years, Gemini's reading stays, because it may be about years with a skill they do not have.
- A must-have that is short this way limits the score: more than 1 year short, at most 59; up to 1 year short, at most 79. When the person has not entered their years, nothing is limited.
- The match says when its score was limited, so the page can explain it.

**Hardening of stage 4** (found in review)

- **Many users at once.** Runs mostly wait for Gemini, each on its own key, so the worker handles 5 runs and 3 resumes at the same time instead of 1. A run being processed times out after 10 minutes *without progress*, not 10 minutes after it was created, so waiting behind others does not fail it. A run that is still waiting after 30 minutes times out too, because then no worker is running.
- **Deleted preferences.** After creating a run the API checks once more that the preferences still exist, and cancels the run if not. Otherwise a deletion at the same moment could leave a run, and later matches, behind.
- **Cheap polling.** `GET /api/matches` loads job descriptions only for jobs changed since shortly before they were scored; the rest cannot be out of date.
- **Clean-up.** A match is removed 90 days after it was scored.
- **Fairer judging.** The prompt says that well-known equivalents count as the same skill ("K8s" and "Kubernetes", "Express" for "Node.js web framework"), that a closely related but different skill is `PARTLY`, and that location, salary and job type are requirements only when the posting makes them a condition. The output limit is 16,384 tokens, because the model's own reasoning counts towards it.

**Evaluation** (`server/evaluation/matching/`)

- A made-up set of job postings and profiles with a relevance grade for every pair, written without looking at the ranking code. It contains synonyms, skills named only in the description, look-alikes that do not fit, and too senior jobs.
- `npm run evaluate:matching` reports how many of the best jobs are among the first 20, 50 and 100 of the ranking, and, when `GEMINI_API_KEY` is set, among the 20 chosen by the quick read. **Target: at least 95% of the best jobs among the 20 chosen.**
- `holdout/` is a second set by another author. It is never used to adjust anything, only to measure once at the end.
- Stage 6 repeats this with real jobs and profiles.

**Growth.** Vectors are compared in the API's memory. That is exact and fast to some tens of thousands of jobs. Beyond that, the vector lookup moves to MongoDB Atlas Vector Search behind the same function.

**Deployment.** The model runs where the worker runs. The worker already needs a host that can run Chromium for link reading, so a long-running container or server, not a serverless platform; Vercel only serves the frontend. The base image must be Debian or Ubuntu based, as for Playwright.

## Stage 5: "For you"

- Route `/for-you`, page title "For you", navigation item after "Explore". Client feature `client/src/features/matches/`.
- Groups in this order: "Strong match" (80 and over), "Good match" (60 to 79), "Weaker matches" (below 60, closed behind a "Show weaker matches" button), "Not enough details" (no score). Best first inside a group.
- Each row: the %, title, company, the usual job facts, what is met, partly met and missing (must-haves first, nice-to-haves marked as such), and the usual save button. The band is always words as well as colour.
- One line says what the % means: how well the preferences meet what the posting asks for, not the chance of being called.
- States: no preferences, no key, key refused, never run, running (with "scored X of Y" and the matches so far), nothing suitable found, incomplete, failed, out of date (preferences or job changed since), limit reached, unavailable, load error.
