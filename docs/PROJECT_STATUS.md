# JobVault — Project Status (Handoff)

Last verified: 2026-12-15. Verified by reading the source, `package.json` files, configuration and `git log`, and by running typecheck, lint, build and the test suite in `server/` and lint and build in `client/`, on branch `main` at HEAD `3f7e90e docs: document dashboard`, plus two uncommitted test-only files (section 2). **Updated 2026-12-16 after the frontend Stages 2 and 3: HEAD is `242b86a` (clean when it was made; the status-wording edits made afterwards are uncommitted until the user asks), and the verification in section 13 was run on the tree that `1252081` committed; the server suite has not been re-run since 2026-12-15.**

> **BACKEND FREEZE (user decision, 2026-12-15).** Backend development is paused so the frontend can start. Do not add backend modules, change backend behaviour, refactor, add rate limiting, investigate or fix the intermittent Vitest failures, or start Atlas work unless a genuine frontend-integration blocker requires it (and then ask first). The remaining backend testing stages are deferred to final integration and deployment (`docs/DECISIONS.md` L1). **The next milestone is the frontend: follow `docs/FRONTEND_ROADMAP.md`, Stage 1 first, with approval before each stage.**

Read this together with `CLAUDE.md`, `docs/PRD.md`, `docs/ARCHITECTURE.md`, `docs/DATABASE.md`, `docs/API.md`, `docs/DECISIONS.md`, `docs/KNOWN_ISSUES.md` and `docs/FRONTEND_ROADMAP.md`. `CLAUDE.md` and the four product documents remain the source of truth; this file records what is actually built and how well it was verified.

**Honesty rule used throughout:** "tested" means an automated test or a run that is described here; "verified" is used only for something observed running. Nothing in the backend has ever been run against MongoDB Atlas, against real Google sign-in, or on a deployed host. Several extraction parts were exercised against real Redis, Chromium and Gemini on the user's Windows machine during the extraction milestone (section 13), and not re-run since.

## 1. Project overview and milestones

JobVault is a community-powered job opportunity organizer and application tracker. Users submit job opportunities, review and publish them publicly or keep them private, explore public jobs, bookmark them and track their own applications. See `docs/PRD.md`.

Backend-first development order (from `CLAUDE.md`, "Current Development Priority"):

| # | Milestone | State | Commits |
|---|---|---|---|
| 1 | Project foundation | **Done, committed.** Foundation smoke-tested once in production mode before auth existed | `64bc4d0`, `ffafe34` |
| 2 | Google authentication | **Done in code and tests, committed. Real Google sign-in has never been run** | `7685d6d`, `e574ca9` |
| 3 | Job management | **Done in code and tests, committed.** Never run against Atlas or after a real sign-in | `3e9fb1b`, `b79d738` |
| 4 | Bookmarks and application tracking | **Done in code and tests, committed.** Never run against Atlas or after a real sign-in | `9eb7bde`, `7dcbc6a` |
| 5 | Background extraction worker (URL extraction) | **Done, committed.** Default suite green; opt-in integration runs against real Redis, Chromium and Gemini were made once on 2026-12-15 (19 passed, 1 failed on Google-side availability, 4 skipped placeholders). Not re-run since; never run on a deployed host, in Docker for the worker, or against Atlas | `a63f312`, `6fc1b00` |
| 6 | Dashboard and testing | **Partially complete.** Dashboard: done, committed (`0d1857a`, `3f7e90e`). Testing: three coverage-gap tests written and committed (`ca33fcd`, stage B, part 1); coverage tool **not installed**; start-up/shutdown tests (stage C) and flaky-test investigation (stage D) **deferred** (section 3.7) | `0d1857a`, `3f7e90e` |
| 7 | Frontend implementation | **In progress.** Stage 1 (foundation) committed (`84f2378`, `a00629b`). Stages 2 (authentication) and 3 (application shell and design system) implemented 2026-12-16, verified against MSW mocks and a throwaway stub only, committed (`1252081`, `242b86a`); real Google sign-in not run. Stage 4 (dashboard) committed (`b783cd7`). Stage 5 (Explore Jobs) implemented 2026-12-16 and committed (`6bb4831`), verified against MSW mocks and a throwaway stub only. Stages 6-10 not started (section 14); plan in `docs/FRONTEND_ROADMAP.md` | `84f2378`, `a00629b`, `1252081`, `242b86a`, `b783cd7`, `6bb4831` |

Working rules from `CLAUDE.md`: explain a plan before significant changes, implement incrementally, wait for approval before each major feature, add tests, report verification honestly, do not modify unrelated files, use conventional commits, never claim something works unless it was verified.

### 1.1 What is completed, partial, deferred and unverified

| Category | Items |
|---|---|
| **Completed and committed** | Foundation; authentication (code and tests); Jobs; Applications; URL extraction (API, queue, worker, Chromium, Gemini); Dashboard; their documentation |
| **Partially completed** | Testing improvements: three coverage-gap tests exist and are committed (`ca33fcd`); the coverage tool is not installed. The extraction milestone's integration suites ran once and not since |
| **Deferred (frozen)** | Coverage tool and coverage baseline; start-up and shutdown tests and the small `server.ts` refactor; flaky-test investigation; global rate limiting; worker deployment configuration; Atlas, production-mode and real-Google verification; purge/restore of soft-deleted jobs; status history; profile editing; CI |
| **Unverified** | Real Google sign-in; MongoDB Atlas; production cookie behaviour (`secure`, `trust proxy`); graceful shutdown of the API and the worker; start-up against an unreachable MongoDB; the worker in Docker or on Linux; HTTPS through the guarded proxy beyond one real page; load; every endpoint after a real sign-in. Full list: `docs/KNOWN_ISSUES.md` |

## 2. Git status

Branch `main`, HEAD `6bb4831` (the docs commit that records it follows). Commits, oldest first (`git log` on 2026-12-15, plus the frontend and test commits of 2026-12-16). Nothing has been pushed; local `main` is 21 commits ahead of `origin/main` before the docs commit:

```
d497706 initial
c614766 docs: add project instructions and product, architecture and database docs
64bc4d0 chore: scaffold Express and TypeScript backend foundation
ffafe34 docs: document API response envelope and health endpoint
7685d6d feat: implement Google authentication
e574ca9 docs: document authentication implementation
3e9fb1b feat: implement jobs module
b79d738 docs: document jobs module
9eb7bde feat: implement applications module
7dcbc6a docs: document applications module
a63f312 feat: implement URL extraction
6fc1b00 docs: document extraction
0d1857a feat: implement dashboard statistics
3f7e90e docs: document dashboard
84f2378 feat: add frontend foundation
a00629b docs: record frontend stage 1
ca33fcd test: close coverage gaps in error handling and auth
18ae628 docs: correct API and database documentation
1252081 feat: add authentication and application shell
242b86a docs: record frontend stages 2 and 3
b783cd7 feat: add dashboard page (frontend stage 4)
6bb4831 feat: add explore jobs and job detail pages (frontend stage 5)
1252081 feat: add authentication and application shell
242b86a docs: record frontend stages 2 and 3
```

- `7685d6d`: the authentication module and its supporting changes. `3e9fb1b`: Jobs. `9eb7bde`: Applications (and the additive Jobs changes: `deletionReason`, `DELETE ?reason=`, the `application` summary, `resolveTrackedJobs`). `a63f312`: extraction (the module, the worker, `docker-compose.yml`, worker/env config, test helpers, edits to `app.ts`, `server.ts`, `jobs.service.ts`, `env.ts`, `package.json`). `0d1857a`: the dashboard module and its mount in `app.ts`. Every `docs:` commit carries the documentation for the feature before it.
- Commits from `7685d6d` onward have no `Co-Authored-By` trailer, at the user's request (`c614766`, `64bc4d0`, `ffafe34` do).
- **Nothing has been pushed.** `origin` is the user's GitHub repository (`AnirudhS3110/JobVault`), still at `d497706`; local `main` is 19 commits ahead of it (13 backend and documentation commits, the two frontend Stage 1 commits, and the four commits of 2026-12-16 listed above). The assistant has never pushed; pushing is the user's decision.
- **Nothing but the status-wording documentation edits is uncommitted (2026-12-16, HEAD `242b86a`).** The frontend Stages 2 and 3 went in as `1252081` (code, 76 files) and `242b86a` (documentation), the two backend test files as `ca33fcd`, and the API and database documentation corrections as `18ae628` (`docs/DECISIONS.md` O18).
- **Uncommitted at the time of the backend freeze (since committed, in `ca33fcd`, `18ae628` and the Stage 2 and 3 documentation commit):**
  - `server/src/modules/auth/auth.flow.test.ts` (modified): two tests added, the 409 email conflict through the HTTP callback and a session holding a malformed user id.
  - `server/src/modules/jobs/jobs.routes.test.ts` (modified): one test added, a JSON body over 1 MB returns 413 `PAYLOAD_TOO_LARGE`.
  - Documentation edits made in this task (`docs/*.md`, new `docs/FRONTEND_ROADMAP.md`).
  - No backend source (non-test) file is modified. Each of the three new tests was mutation-checked (the guarded code line was broken, the test failed, the line was restored byte for byte).
- `server/.env` exists on the user's machine (they created it and put the Gemini key in it) and is git-ignored together with `server/dist`, `server/node_modules` and `server/coverage` (`server/.gitignore`). The assistant has never created, edited or read it, and never prints it. There is no `.gitattributes`: Git prints LF-to-CRLF warnings on Windows; harmless.
- The repository lives at `C:\Users\HP\OneDrive\Desktop\JobVault`, inside OneDrive's synced Desktop folder, which is a hypothesis (only) for the intermittent test failures in `docs/KNOWN_ISSUES.md` §2.1.

## 3. What was built

### 3.1 Backend foundation (`64bc4d0`, extended by `7685d6d`)
- Express 5 + TypeScript (strict) + ESM (`"type": "module"`, `NodeNext`; relative imports end in `.js`).
- `server/src/app.ts` builds the app with `createApp()`; `server/src/server.ts` connects to MongoDB, awaits `Job.init()`, `Application.init()` and `ExtractionTask.init()` (index builds), creates the BullMQ producer when `REDIS_URL` is set, then listens, with graceful SIGINT/SIGTERM shutdown (10 s force exit; untested, section 1.1).
- Environment validation with Zod (`config/env.ts`): throws an error listing invalid variables when first imported.
- Centralized error handling and 404 handler, morgan request logging, `helmet`, CORS limited to `CLIENT_URL` with credentials, 1 MB JSON body limit (413 `PAYLOAD_TOO_LARGE`, now covered by a test), `x-powered-by` disabled.
- `GET /api/health`. ESLint (type-aware `typescript-eslint`, errors on `any`, floating and misused promises, inconsistent type imports; plus a rule that forbids the worker files from importing Jobs or Applications). Vitest + Supertest tests.

### 3.2 Google authentication (`7685d6d`)
Sign-in with Google OpenID Connect (`passport-openidconnect`), server-side sessions in MongoDB, `GET /api/auth/me`, `POST /api/auth/logout`. Covered by automated tests with a fake strategy standing in for Google. **The real Google round trip has never been exercised.** Flow in section 8, sessions in section 9.

### 3.3 Jobs module (`3e9fb1b`)
Manual job management in `server/src/modules/jobs/`: create, get, edit (including visibility), soft delete, Explore (PUBLIC, newest first, keyword search, page/limit pagination) and My Contributions. Visibility and ownership are enforced in the service layer; the creator always comes from the session. Reasons in `docs/DECISIONS.md` section H.

### 3.4 Applications module (`9eb7bde`)
Bookmarking and tracking in `server/src/modules/applications/`. Lifecycle and statuses in section 6; withdrawal behaviour in section 7; reasons in `docs/DECISIONS.md` section I. It also changed Jobs additively: `Job.deletionReason`, `DELETE /api/jobs/:id?reason=` and an `application` summary on job objects.

### 3.5 URL extraction (priority 5; `a63f312`)

Decisions: `docs/DECISIONS.md` section J. Contract: `docs/API.md` "Extraction". The API and the worker are separate processes that talk only through BullMQ and Redis.

**Flow**
1. `POST /api/extractions { url }` (API, `extraction.service.ts`): the URL guard checks scheme, ports 80/443, embedded credentials, literal private/loopback/link-local addresses, local-looking host names and the restricted-domain list (LinkedIn and `lnkd.in` built in, extras from `EXTRACTION_BLOCKED_DOMAINS`). A restricted site is `422 SITE_RESTRICTED` and no task is created; a bad URL is `400`. With no queue (no `REDIS_URL`) the answer is `503 EXTRACTION_UNAVAILABLE`. Unfinished tasks older than 5 minutes are first marked `FAILED TASK_TIMEOUT`. An unfinished task for the same canonical URL (fragment removed) is returned with `200`. Limits: at most 2 unfinished tasks and 50 tasks per user per 24 h (`429 EXTRACTION_LIMIT_REACHED`). Otherwise an `ExtractionTask` (`QUEUED`, `expiresAt` = now + 24 h) is created and `{ taskId }` is queued (`202`); if queueing fails within 3 s the task becomes `FAILED QUEUE_UNAVAILABLE` and the answer is `503`.
2. The **worker** (`workers/extraction.worker.ts`) receives the job, claims the task atomically (only `QUEUED`/`PROCESSING` and unexpired; sets `PROCESSING`), then moves through the stages `URL_VALIDATED` (same checks again, DNS resolution where every address must be public, `robots.txt` check), `OPENING_PAGE` (Chromium through a per-task guarded proxy; main-frame redirects followed by our own code with every hop authorized first; images, media and fonts never loaded; downloads, popups and service workers off), `EXTRACTING_METADATA` (schema.org JSON-LD `JobPosting`, headings, `og:`/meta tags, visible text; CAPTCHA and login-wall detection) and `NORMALIZING` (optional Gemini gap-filling, Zod validation). It then stores `extractedData` and sets `COMPLETED`, or sets `FAILED` with an error code and a fixed user-safe message. There is no percentage progress.
3. The frontend polls `GET /api/extractions/:id`, the user reviews and edits, then `POST /api/extractions/:id/confirm` creates the Job **through the existing Jobs service** (`createJob`, with a pre-claimed id, so the call is idempotent: first call `201`, repeat `200`). `title`, `company` and `visibility` are required on confirm; `sourceUrl` always comes from the task.

**Process and database boundary (J3).** The worker may write only `ExtractionTask` lifecycle fields (`status`, `stage`, `finalUrl`, `extractedData`, `errorCode`, `errorMessage`); it never writes `userId`, `jobId` or `expiresAt` and never reads, creates or changes a Job or Application. ESLint forbids the worker files from importing those modules and a test asserts that processing leaves `jobs` and `applications` empty.

**Worker lifecycle.** Start with `npm run dev:worker` (development) or `npm run start:worker` after `npm run build`. The entry reads its own configuration (`config/worker-env.ts`: `MONGODB_URI`, `REDIS_URL`, extraction and Gemini settings; never Google, session or CORS variables), connects to MongoDB, builds the indexes of `ExtractionTask`, creates the Playwright fetcher, the `robots.txt` checker and, when configured, the Gemini extractor, and starts the BullMQ worker. It logs only task ids, stages, host names and outcomes, never URLs, page text or secrets (`utils/redact.ts` masks any known secret). On SIGINT/SIGTERM it stops taking jobs, lets running tasks finish, closes the browser and MongoDB and exits 0; a 30 s timer forces exit 1. **Unverified:** that shutdown path on any OS (on Windows the smoke test killed the process abruptly), and running the worker in Docker or on Linux. A worker that crashes mid-task leaves the task `PROCESSING`; the API reports it as `FAILED TASK_TIMEOUT` when it is next read after 5 minutes.

**Crawl4AI (added 2026-12-18, removed 2026-12-22; `docs/DECISIONS.md` Y9: the worker's own Chromium does the same).** What follows is history. `crawl4ai-fetcher.ts` and `linkedin-extractor.ts`, switched by `CRAWL4AI_ENABLED` and `LINKEDIN_EXTRACTION_ENABLED`. Design: `docs/ARCHITECTURE.md` section 5; decisions and risks: `docs/DECISIONS.md` Y.

**BullMQ and Redis configuration.** Queue name `extraction`; payload `{ taskId }` only; job id = task id (so double submission cannot enqueue twice). Job options (`extraction.queue.ts`): 2 attempts, exponential backoff starting at 5 s, completed jobs kept 1 h (at most 1000), failed jobs 24 h (at most 1000). Retries are for transient faults only (a crashed browser); deterministic failures end the task without throwing, and the last failed attempt ends it as `FAILED WORKER_ERROR`. A malformed payload is an `UnrecoverableError`. The worker runs `EXTRACTION_CONCURRENCY` tasks at once (default 2, 1 to 4) with a limiter of 10 job starts per minute. The API's connection fails fast (`enableOfflineQueue: false`, one retry per request); the worker's has no retry limit. Redis for development: `docker-compose.yml` runs `redis:7-alpine` as `jobvault-redis` with append-only persistence, `maxmemory-policy noeviction` (BullMQ requires it), a 256 MB cap, a named volume, a health check and the port bound to `127.0.0.1:6379`. Local URL `redis://localhost:6379`. Without `REDIS_URL` the API runs and only the extraction endpoints answer `503`. Redis is not installed natively on Windows.

**Changed 2026-12-21 (`docs/DECISIONS.md` AA):** there is no shared key any more. Each user saves their own; the worker builds one extractor per task with the owner's key, and a refused key is marked `REJECTED` instead of pausing AI for 15 minutes. The model chain below is unchanged; what it says about `GEMINI_API_KEY` is history.

**Gemini configuration and fallback (worker only; J7, J10).** AI is optional and enabled only when `GEMINI_API_KEY` is set and `GEMINI_MODEL_PRIMARY` is set. The user's values at the time of writing (in `server/.env.example`, not in code): primary `gemini-3.8-flash`, fallback `gemini-3.5-flash-lite`. The key lives only in `server/.env`; a placeholder key or a key without a primary model is a startup error; an empty key disables AI. Chain: primary, then fallback once, then page data only. A `401`/`403`/invalid-key response disables AI for 15 minutes without trying the fallback; a `429` retries once after a short delay or probes the fallback once (a second `429` stops the chain); `5xx` and network errors back off (about 1 s then 2 s) with at most 2 attempts per model; a timeout moves straight to the next model; an unknown model (`404`), a safety block or output that fails Zod moves to the next model. Bounds: 4 calls and 30 s per task, 15 s per call. AI problems never fail a task. Only up to about 20,000 characters of page text leave the system (no URL, no user data); each returned value must occur in that text, otherwise it becomes `null`; JSON-LD wins over AI; AI never writes the description. Model availability was unreliable on 2026-12-15 (the primary returned `503` and timeouts in bursts; the fallback always answered) and quotas were never checked.

Limits and open points: `docs/KNOWN_ISSUES.md` §3 "Extraction". **Not done:** no worker deployment configuration (Dockerfile, process manager); no metrics or queue admin view.

### 3.6 Dashboard (priority 6, stage A; `0d1857a`, `3f7e90e`)

`GET /api/dashboard` (session): the caller's `counts` and `applicationsByStatus`. Contract: `docs/API.md` "Dashboard"; decisions: `docs/DECISIONS.md` K1-K3.

| Metric | Definition (user's choice) |
|---|---|
| `saved` | applications whose status is `SAVED` |
| `applications` | every application except `SAVED` (`APPLIED`, `ASSESSMENT`, `INTERVIEW`, `OFFER`, `REJECTED`, `WITHDRAWN`) |
| `interviews` | applications whose status is `INTERVIEW` now (no status history exists, so a card that moved on to `OFFER` or `REJECTED` leaves the count) |
| `jobsContributed` | the caller's non-deleted jobs, `PUBLIC` and `PRIVATE` |
| `applicationsByStatus` | all seven statuses, zero-filled |

Applications whose job was hidden (`HIDDEN_BY_POSTER`) or removed (`REMOVED`) still count, so the dashboard always agrees with the tracker. Implementation: `modules/dashboard/dashboard.service.ts` runs one `$group` aggregation on the caller's applications (the `userId` is cast to an `ObjectId` by hand because `aggregate()` does not cast) and one `Job.countDocuments`, in parallel; a thin controller takes the user from `req.user`; routes sit behind `requireAuth`; mounted at `/api/dashboard` in `app.ts`. No new collection or index; nothing is stored or cached. Tests: `dashboard.service.test.ts` 9 and `dashboard.routes.test.ts` 9. Mutation checks: dropping the `userId` match made 4 tests fail; dropping `deletedAt: null` from the contributed count made 2 fail; the file was restored byte for byte. **The dashboard has "recent activity" nowhere in its API**; the frontend roadmap must not assume it.

### 3.7 Testing improvements (priority 6, "testing"): partly done, rest deferred

- **Done, committed as `ca33fcd`:** three tests closing documented coverage gaps (`docs/KNOWN_ISSUES.md` §2.3): the 413 `PAYLOAD_TOO_LARGE` branch through the real app (`jobs.routes.test.ts`); a session holding a malformed user id is treated as signed out (`auth.flow.test.ts`); the 409 email conflict through the HTTP callback redirects to `/login?error=auth_failed` with no session and no new user (`auth.flow.test.ts`). Each was mutation-checked. No defect was found.
- **Not done: coverage reporting.** `@vitest/coverage-v8@5.1.2` (peer dependency exactly `vitest 5.1.2`) was proposed with a `test:coverage` script and a `coverage` block, and was **never installed** because backend work was frozen before approval. `server/package.json` and `server/vitest.config.ts` are unchanged. No coverage baseline exists.
- **Deferred:** stage C (start-up and shutdown tests with a small `server.ts` refactor; approved in principle, not started) and stage D (flaky-test investigation; not started). `docs/DECISIONS.md` K4 and L1.
- **A new intermittent failure** was seen during this documentation task: a dashboard service test returned a wrong count once in three consecutive runs. It is not one of the three known modes. Logged in `docs/KNOWN_ISSUES.md` §2.1 as "mode D". Not investigated, because of the freeze.

## 4. Current backend directory structure

Excluding `node_modules/`, `dist/` and `coverage/`. Verified against the file system on 2026-12-15 (`find server/src`). Test counts are the number of tests in each default-suite file; the four `*.integration.test.ts` files are opt-in and listed separately.

```
server/
  .env.example                 variable names with placeholder values (committed); the real server/.env is git-ignored
  .gitignore                   node_modules, dist, coverage, *.log, .env, .env.*, !.env.example
  eslint.config.js             flat config; type-aware rules on src/**/*.ts; forbids the worker files from importing Jobs/Applications
  package.json / package-lock.json
  tsconfig.json                strict, NodeNext, ES2023, rootDir src, outDir dist
  tsconfig.build.json          excludes src/**/*.test.ts and src/test
  vitest.config.ts             default suite: excludes **/*.integration.test.ts; setupFiles ./src/test/setup-env.ts; hookTimeout 120000
  vitest.integration.config.ts opt-in suite: only **/*.integration.test.ts; testTimeout 60000; files run one at a time
  src/
    app.ts                     createApp(options): middleware order and route mounting
    server.ts                  entry point: connect DB, build indexes, create the queue producer, listen, graceful shutdown
    app.test.ts                5 tests: health 200; 404 envelope; malformed JSON 400; AppError mapping; no leaked internals on 500
    config/
      env.ts                   Zod-validated, frozen `env` for the API
      env-fields.ts            shared Zod field for EXTRACTION_BLOCKED_DOMAINS
      worker-env.ts            loadWorkerConfig(): the worker's own settings (no Google/session variables)
      database.ts              connectDatabase(uri) / disconnectDatabase()
      session.ts               express-session + connect-mongo; SESSION_COOKIE_NAME / SESSION_COOKIE_OPTIONS
      env.test.ts 13, worker-env.test.ts 10
    middlewares/
      error.middleware.ts      notFoundHandler, errorHandler
      request-logger.middleware.ts   morgan ('combined' in production, 'dev' otherwise, skipped in test)
      require-auth.middleware.ts     requireAuth (401 UNAUTHORIZED)
    modules/
      health/                  health.routes.ts, health.controller.ts
      auth/                    user.model.ts, auth.validation.ts, auth.service.ts, auth.passport.ts, auth.controller.ts, auth.routes.ts
                               tests: auth.service 10, auth.routes 5, auth.flow 8
      jobs/                    job.model.ts, jobs.validation.ts, jobs.service.ts, jobs.controller.ts, jobs.routes.ts
                               tests: job.model 10, jobs.validation 42, jobs.service 41, jobs.routes 27
      applications/            application.model.ts, applications.validation.ts, applications.service.ts, applications.controller.ts, applications.routes.ts
                               tests: application.model 14, applications.validation 48, applications.service 37, applications.routes 21
      dashboard/               dashboard.service.ts, dashboard.controller.ts, dashboard.routes.ts (no validation file: no input)
                               tests: dashboard.service 9, dashboard.routes 9
      extraction/              extraction.model.ts (ExtractionTask), extraction.validation.ts, extraction.data.ts (Zod schema of the draft),
                               extraction.messages.ts (fixed failure sentences), extraction.service.ts, extraction.controller.ts,
                               extraction.routes.ts, extraction.queue.ts (BullMQ producer), extraction.processor.ts (worker-side task processing),
                               extractors.ts (JSON-LD, meta, text), page-fetcher.ts (Playwright), url-guard.ts, ip-address.ts, guarded-dns.ts,
                               guarded-http.ts, guarded-proxy.ts, robots.parser.ts, robots.service.ts, redis-connection.ts,
                               gemini.config.ts, gemini.transport.ts, gemini.client.ts
                               tests: extraction.model 34, extraction.validation 11, extraction.routes 57, extraction.processor 41,
                               extraction.queue 1, redis-connection 7, extractors 22, gemini.client 32, gemini.config 5, gemini.transport 6,
                               ip-address 80, url-guard 112, guarded-dns 20, guarded-http 25, guarded-proxy 17, robots.parser 27, robots.service 52
                               opt-in: extraction.queue.integration, gemini.integration, page-fetcher.integration
    workers/
      extraction.worker.ts     process entry (separate from the API)
      extraction.runtime.ts    BullMQ Worker: concurrency, 10 jobs/minute limiter, invalid payloads not retried
      extraction.e2e.integration.test.ts   opt-in: API, queue, worker, Chromium, fixture site, MongoDB, confirm
    test/
      auth.ts                  fake Google strategy (registerFakeGoogleStrategy) + loginAgent(app, claims): a supertest agent with a real session
      setup-env.ts             sets non-secret test env values before app code loads
      database.ts              startTestDatabase / stopTestDatabase / clearTestDatabase (in-memory MongoDB)
      fixture-server.ts        local HTTP(S) fixture site for the integration tests
      service-available.ts     lets the integration suites skip themselves when Redis/Chromium/Gemini is missing
    types/
      express.d.ts             augments Express.User with PublicUser
    utils/
      app-error.ts             AppError(statusCode, code, message, details?)
      redact.ts                masks known secrets in log text; redact.test.ts 3
```

Totals: 34 default-suite test files with **861** tests (verified, section 13) and 4 opt-in integration test files, 38 test files in all. Repository root also has `docker-compose.yml` (Redis for development), `CLAUDE.md`, `docs/`, `client/` and a git-ignored `.claude/`. There is no repository layer: the Jobs and Applications services query their models directly (`docs/DECISIONS.md` H9).

## 5. Implemented API endpoints

Full contracts (bodies, queries, errors) are in `docs/API.md`. All JSON responses use the envelope: success `{ "success": true, "data": ... }`, error `{ "success": false, "error": { "code", "message", "details?" } }`.

| Method | Path | Auth | Behavior |
|---|---|---|---|
| GET | `/api/health` | public | 200 `{ status: "ok", uptime, timestamp }`. Does not check the database |
| GET | `/api/auth/google` | public | 302 to Google (`response_type=code`, `scope=openid profile email`, `state`, `nonce`). Must be a full browser navigation |
| GET | `/api/auth/google/callback` | public | Success: creates or finds the user, starts a session, 302 to `CLIENT_URL`. Any failure (denied, bad state, invalid token, unverified email, email conflict): 302 to `CLIENT_URL/login?error=auth_failed`. Not JSON |
| GET | `/api/auth/me` | session | 200 `{ user }`; 401 without a valid session |
| POST | `/api/auth/logout` | public, idempotent | Destroys the stored session, clears the cookie, 200 `{ loggedOut: true }` |
| POST | `/api/jobs` | session | Create a job owned by the caller; `visibility` defaults to `PRIVATE`. 201 `{ job }` |
| GET | `/api/jobs` | session | Explore: PUBLIC, non-deleted, newest first. Query `q`, `page`, `limit`. Items omit `description` |
| GET | `/api/jobs/mine` | session | The caller's non-deleted jobs, both visibilities. Query `q`, `visibility`, `page`, `limit` |
| GET | `/api/jobs/:id` | session | Full job. 404 if missing, deleted, or private to someone else |
| PATCH | `/api/jobs/:id` | creator | Partial update, may change visibility. 403 for a non-creator on a PUBLIC job, 404 on a hidden one |
| DELETE | `/api/jobs/:id` | creator | Soft delete. Optional `?reason=FAKE_OR_MISLEADING\|REMOVED_BY_CREATOR` (default `REMOVED_BY_CREATOR`). 200 `{ deleted: true }` |
| POST | `/api/applications` | session | Bookmark `{ jobId }`: status `SAVED`. 201 on create, 200 with the existing record if already tracked. 404 if the job is missing, deleted or private to someone else |
| GET | `/api/applications` | session | The caller's tracker. Query `status`, `page`, `limit` (default 50, max 100); most recent status change first |
| GET | `/api/applications/:id` | owner | Own record with the full job when available. Someone else's or missing: 404 |
| PATCH | `/api/applications/:id` | owner | Any of `status`, `notes`, `appliedAt` |
| DELETE | `/api/applications/:id` | owner | Hard delete, any status. 200 `{ deleted: true }` |
| POST | `/api/extractions` | session | Body `{ url }`. 202 new task; 200 existing unfinished task for the same URL; 400 `VALIDATION_ERROR`/`URL_NOT_ALLOWED`; 422 `SITE_RESTRICTED` (LinkedIn etc., no task created); 429 `EXTRACTION_LIMIT_REACHED`; 503 `EXTRACTION_UNAVAILABLE` |
| GET | `/api/extractions/:id` | owner | The task (status, stage, draft, error). 404 if missing, expired or not yours |
| POST | `/api/extractions/:id/confirm` | owner | Reviewed fields with `title`, `company`, `visibility` required, no `sourceUrl`. 201 creates the Job; 200 repeat; 409 `EXTRACTION_NOT_COMPLETED` / `EXTRACTION_ALREADY_CONFIRMED` |
| GET | `/api/dashboard` | session | `{ counts: { saved, applications, interviews, jobsContributed }, applicationsByStatus }` derived from the caller's own records; hidden or removed tracked jobs still count |

Job objects carry `createdBy: { name, profilePicture }`, `isOwner` and `application: { id, status } | null` (the caller's own record); never `deletedAt`, `deletionReason`, the creator's id, email or Google id. Application objects never contain the user id.

Any other route returns 404 `NOT_FOUND`. Malformed JSON returns 400 `INVALID_JSON`; oversized body 413 `PAYLOAD_TOO_LARGE`; Zod errors 400 `VALIDATION_ERROR` with per-field `details`; unexpected errors 500 `INTERNAL_SERVER_ERROR` with a generic message (no stack or internals).

Public user object (`PublicUser`, `auth.service.ts`): `id`, `email`, `name`, `profilePicture` (string or null), `createdAt`. The Google account id is never returned.

## 6. Application lifecycle and supported statuses

An Application is one user's tracking record for one shared Job. The shared Job never holds a status.

**Statuses** (`APPLICATION_STATUSES` in `application.model.ts`): `SAVED`, `APPLIED`, `ASSESSMENT`, `INTERVIEW`, `OFFER`, `REJECTED`, `WITHDRAWN`.

**Lifecycle**
1. **Bookmark:** `POST /api/applications { jobId }`. The job must be visible to the caller under the Jobs rules (PUBLIC, or their own, even PRIVATE; never deleted), checked with `getJob`; otherwise 404. One atomic upsert creates the record with status `SAVED`, `savedAt` = `statusUpdatedAt` = now, `appliedAt` and `notes` null: 201. Saving again changes nothing and returns the existing record: 200. Eight simultaneous saves create one record (tested).
2. **Update:** `PATCH /api/applications/:id` with at least one of:
   - `status`: any status may change to any other (Kanban drag). `statusUpdatedAt` is set to now only when the value really changes. The first change to `APPLIED` while `appliedAt` is null and none is sent also sets `appliedAt` to now.
   - `appliedAt`: `YYYY-MM-DD` or ISO datetime with offset; `null` clears it; an explicit value always wins. Future dates are accepted.
   - `notes`: trimmed, at most 5000 characters, `""`/`null` clears it.
   `userId`, `jobId`, `savedAt`, `statusUpdatedAt`, ids and timestamps cannot be sent (400). Updates are allowed whatever the job's availability.
3. **Read:** `GET /api/applications` (own tracker, optional `status`, paginated) and `GET /api/applications/:id`. Each record includes `availability` and `job` (section 7).
4. **Remove:** `DELETE /api/applications/:id` hard-deletes the caller's own record at any status. It never touches the Job or other users' records and does not restore access to a PRIVATE job.

**Ownership:** every query filters on the session user; another user's record is 404, never 403. Request bodies never carry `userId`. Several users can track the same job independently (the unique `(userId, jobId)` index allows one record per pair).

## 7. Job visibility and withdrawal behavior

**Visibility** (unchanged by the Applications milestone): `PUBLIC` jobs are visible to every signed-in user; `PRIVATE` jobs only to their creator; soft-deleted jobs to nobody, including the creator. A job the caller may not see is 404, never 403; 403 appears only on `PATCH`/`DELETE` of a PUBLIC job the caller did not create. Holding an Application **never** makes a job visible.

**What a creator can do to withdraw a job, and what trackers then see** (`GET /api/applications` and `/:id`):

| Creator action | Effect on the Job | Tracker's application | `availability` | `job` |
|---|---|---|---|---|
| Nothing; job is PUBLIC (or the viewer is the creator) | n/a | kept | `{ state: AVAILABLE, reason: null }` | the job object |
| `PATCH { visibility: "PRIVATE" }` ("posted by mistake" / no longer public) | leaves Explore at once; only the creator can read it | kept, with status, notes and dates | `{ state: HIDDEN_BY_POSTER, reason: null }` | `null` |
| `DELETE /api/jobs/:id?reason=FAKE_OR_MISLEADING` | soft-deleted; `deletionReason` stored | kept | `{ state: REMOVED, reason: FAKE_OR_MISLEADING }` | `null` |
| `DELETE /api/jobs/:id` (no reason) | soft-deleted; `deletionReason = REMOVED_BY_CREATOR` | kept | `{ state: REMOVED, reason: REMOVED_BY_CREATOR }` | `null` |
| `PATCH { visibility: "PUBLIC" }` after hiding | back in Explore | kept | `AVAILABLE` again | the job object |

- No job content, not even the title, is returned for `HIDDEN_BY_POSTER` or `REMOVED`. A removed job never comes back (there is no restore). A new user cannot bookmark a hidden or removed job (404).
- The creator's own application for their own job stays `AVAILABLE` when they make it PRIVATE (the creator can always see it).
- The tracker keeps full control of their record in every state: they can still change its status and notes and delete it.
- `deletionReason` is the creator's own statement; V1 has no moderation. A snapshot of title and company was declined, so a hidden or removed card is recognisable only from the user's notes (`docs/KNOWN_ISSUES.md` §3).
- The alternative of letting existing trackers keep reading a PRIVATE job was considered and rejected (`docs/DECISIONS.md` I1).

## 8. Authentication flow

1. The frontend navigates the browser to `GET /api/auth/google`. `passport-openidconnect` stores `state` and a `nonce` in the session and redirects to Google.
2. Google redirects to `GOOGLE_CALLBACK_URL` (`/api/auth/google/callback`) with a code. The strategy checks `state`, exchanges the code for tokens at Google's token endpoint and validates the ID token's issuer, audience, expiry and nonce.
3. The verify callback has 5 arguments, so the userinfo endpoint is **not** called; it receives the ID token. `authenticateGoogleUser()` (`auth.passport.ts`) decodes the payload, validates it with Zod (`sub`, `email`, `email_verified`, optional `name`, `picture`) and calls `findOrCreateGoogleUser()`.
4. `findOrCreateGoogleUser()` (`auth.service.ts`) rejects `email_verified: false` (403 `EMAIL_NOT_VERIFIED`), looks the user up by `googleId`, otherwise creates it. A duplicate-key race re-reads by `googleId`; a duplicate email under a different `googleId` yields 409 `EMAIL_ALREADY_REGISTERED`.
5. The callback controller uses a custom `passport.authenticate` callback. On error or no user it logs a warning (message only) and redirects to `CLIENT_URL/login?error=auth_failed`. On success it calls `req.logIn(user)` (Passport 0.7 regenerates the session id) and redirects to `CLIENT_URL`.
6. On later requests `passport.session()` reads the user id from the session and `deserializeUser` loads the user from MongoDB on every request that carries a session. A missing user or malformed id makes the session unauthenticated.
7. Logout: `req.logout()`, then `req.session.destroy()`, then `res.clearCookie` with the same options used to set it.

Display name fallback: if Google supplies no `name`, the part of the email before `@` is used. Name, email and picture are **not** refreshed on later logins. Unverified: everything involving real Google (`docs/KNOWN_ISSUES.md` §1.1).

## 9. Session management

Implemented in `server/src/config/session.ts`:

- `express-session` with a `connect-mongo` store built on the existing Mongoose connection's driver client (`mongoose.connection.getClient()`), so `createApp()` needs an established connection. connect-mongo manages the `sessions` collection; there is no Mongoose model.
- Cookie `jobvault.sid`; `httpOnly: true`; `sameSite: 'lax'`; `secure: true` only when `NODE_ENV=production`; `maxAge` and store `ttl` 7 days; `resave: false`, `saveUninitialized: false`; signed with `SESSION_SECRET`.
- `trust proxy` is `1` in production only (`app.ts`).
- The session stores only the user id (`serializeUser`).
- Middleware order in `createApp()`: helmet, CORS, request logger, `express.json`, session, passport initialize, passport session, routes (`/api/health`, `/api/auth`, `/api/jobs`, `/api/applications`, `/api/dashboard`, `/api/extractions`; checked against `app.ts` lines 41-46 on 2026-12-15), 404 handler, error handler.

## 10. Database models and relationships

Four Mongoose models plus the connect-mongo `sessions` collection. The schemas, defaults and indexes are listed in `docs/DATABASE.md` §8 and were checked against the model files on 2026-12-15.

| Model (collection) | File | Indexes |
|---|---|---|
| User (`users`) | `modules/auth/user.model.ts` | unique `googleId`; unique `email` |
| Job (`jobs`) | `modules/jobs/job.model.ts` | `{ visibility, deletedAt, createdAt: -1, _id: -1 }` (Explore); `{ createdBy, deletedAt, createdAt: -1, _id: -1 }` (My Contributions) |
| Application (`applications`) | `modules/applications/application.model.ts` | **unique** `{ userId, jobId }`; `{ userId, statusUpdatedAt: -1, _id: -1 }` (tracker list) |
| ExtractionTask (`extractiontasks`) | `modules/extraction/extraction.model.ts` | TTL on `expiresAt` with `expireAfterSeconds: 0` (cleanup only; the application enforces expiry on every read); `{ userId, createdAt: -1 }` (active-task limit, daily cap, same-URL check) |
| `sessions` | none (connect-mongo) | TTL index on `expires`, created by connect-mongo; 7-day lifetime |

Relationships (references only, no cascades): `Job.createdBy` -> `User`; `Application.userId` -> `User`; `Application.jobId` -> `Job`; `ExtractionTask.userId` -> `User`; `ExtractionTask.jobId` -> `Job` (set when the draft is confirmed). A Job is never given a status. `Job.deletionReason` is the only field added to the documented design for Jobs; the second Application index and the `ExtractionTask` fields `finalUrl`, `errorCode` and `jobId` (and `expiresAt` always being set) are the additions beyond the original design. The dashboard has no collection: it is counted from `applications` and `jobs` on every request. The Job, Application and ExtractionTask indexes are built by `Model.init()` before the server listens (`server.ts`; the worker builds the ExtractionTask indexes too; no test starts `server.ts` or the worker entry). There is no text index; Explore search is a case-insensitive substring match (`docs/DECISIONS.md` H3).

## 11. Dependencies currently installed (`server/package.json`, verified)

Runtime:

| Package | Purpose |
|---|---|
| `express` ^5.3.0 | HTTP framework |
| `mongoose` ^9.13.5 | MongoDB ODM and connection |
| `zod` ^4.6.7 | Env and external-input validation |
| `dotenv` ^18.0.10 | Loads `server/.env` |
| `cors` ^2.8.6 | CORS limited to `CLIENT_URL`, credentials on |
| `helmet` ^9.0.0 | Security headers |
| `morgan` ^1.12.1 | HTTP request logging |
| `passport` ^0.7.0 | Authentication framework |
| `passport-openidconnect` ^0.1.2 | Google OpenID Connect strategy |
| `express-session` ^1.19.0 | Server-side sessions |
| `connect-mongo` ^6.0.0 | MongoDB session store |
| `bullmq` ^6.7.14, `ioredis` ^6.2.0 | Queue between the API and the worker (BullMQ needs `ioredis` installed and an already built client under ESM) |
| `playwright` ^1.66 | Chromium for the worker (browser binary stored in the user profile via `npx playwright install --no-shell chromium`) |
| `cheerio` ^1.2.0 | HTML parsing for the extractors |
| `@google/genai` ^3.9.0 | Gemini client, used only by the worker |

Dev: `typescript` ~6.0.3, `tsx` ^4.23.16, `vitest` ^5.1.2, `supertest` ^7.3.2, `mongodb-memory-server` ^12.0.0, `eslint` ^10.17.0, `@eslint/js`, `typescript-eslint` ^8.76.0, `globals`, and `@types/*` for node, express, cors, morgan, passport, passport-openidconnect, express-session and supertest.

Environment: Windows 11, Node v26.15.0, npm 11.21.3.

Dev additions: `selfsigned` (throw-away TLS certificates for tests). Deliberately **not** installed: any global rate limiter (frozen, not wanted yet) and `@vitest/coverage-v8` (proposed, not approved or installed). `client/` has its own `package.json` (section 14).

Scripts (`server/package.json`): `dev` (`tsx watch src/server.ts`), `build` (`tsc -p tsconfig.build.json`), `start` (`node dist/server.js`), `typecheck` (`tsc --noEmit`), `lint` (`eslint .`), `test` (`vitest run`; excludes `*.integration.test.ts`), `test:integration` (opt-in; real Redis, Chromium and Gemini), `dev:worker` (`tsx watch src/workers/extraction.worker.ts`), `start:worker` (`node dist/workers/extraction.worker.js`).

## 12. Environment variables required

Validated in `server/src/config/env.ts`. Names and defaults only; never commit real values. Copy `server/.env.example` to `server/.env`. The user has done this; the file is git-ignored and the assistant never reads it.

| Variable | Required | Default | Notes |
|---|---|---|---|
| `NODE_ENV` | no | `development` | `development`, `production` or `test` |
| `PORT` | no | `5000` | 1-65535 |
| `CLIENT_URL` | no | `http://localhost:5173` | CORS origin and post-login redirect base; a URL with no trailing slash |
| `MONGODB_URI` | **yes** | none | Atlas connection string; also hosts sessions |
| `SESSION_SECRET` | **yes** | none | at least 32 characters |
| `GOOGLE_CLIENT_ID` | **yes** | none | Google OAuth web client |
| `GOOGLE_CLIENT_SECRET` | **yes** | none | |
| `GOOGLE_CALLBACK_URL` | no | `http://localhost:5000/api/auth/google/callback` | must exactly match an authorized redirect URI in Google Cloud |

Added by the extraction milestone (all in `server/.env.example` with placeholders; the API reads the first four, the worker reads its own set in `config/worker-env.ts`):

| Variable | Read by | Required | Default / notes |
|---|---|---|---|
| `REDIS_URL` | API (optional), worker (**required**) | worker: yes | `redis://localhost:6379` for Docker Redis. Without it the API runs and extraction answers 503 |
| `EXTRACTION_BLOCKED_DOMAINS` | API, worker | no | extra restricted domains; cannot shorten the built-in list |
| `EXTRACTION_MAX_ACTIVE_PER_USER` | API | no | 2 (1-10) |
| `EXTRACTION_MAX_TASKS_PER_USER_PER_DAY` | API | no | 50 (1-200) |
| `AI_KEY_ENCRYPTION_SECRET` | API, worker (same value) | no | a secret of 64 hex characters; encrypts the users' own Gemini keys. Empty turns AI help off. `GEMINI_API_KEY` is no longer read by the application, only by the opt-in Gemini test |
| `GEMINI_MODEL_PRIMARY` | worker | if `AI_KEY_ENCRYPTION_SECRET` is set | model id, no default in code |
| `GEMINI_MODEL_FALLBACK` | worker | no | model id |
| `EXTRACTION_CONCURRENCY` | worker | no | 2 (1-4) |
| `EXTRACTION_JOBS_PER_MINUTE` | worker | no | 10 (1-600) |
| `EXTRACTION_NAV_TIMEOUT_MS` / `EXTRACTION_TASK_TIMEOUT_MS` | worker | no | 20000 / 60000 |
| `CHROME_READER_ENABLED` | worker | no | `false`; open pages as ordinary Chrome instead of as `JobVaultBot/1.0` |
| `LINKEDIN_EXTRACTION_ENABLED` | API, worker | no | `false`; the worker also needs `CHROME_READER_ENABLED=true` |

`npm run dev` and `npm run dev:worker` do not watch `.env`: restart both after changing it.

Tests set non-secret placeholder values themselves in `server/src/test/setup-env.ts`.

## 13. Test coverage and latest verification

### Users' own Gemini keys, 2026-12-21 (branch `feat/byo-gemini-key`)

| Check | Result |
|---|---|
| Server: `tsc`, `eslint .`, `npm test` | clean; 45 files, 1128 passed, 2 expected failures |
| Client: `tsc -b`, `eslint .`, `npm test` (two shards) | clean; 76 files, 815 passed |
| The key check against the real Google API | a made-up key was refused and recognised as `REJECTED` |

**Not verified:** a real key (accepted by the check, then used by the real worker), the new screens in a real browser, and the opt-in integration suites, two of which were edited (`gemini.integration`, `extraction.e2e.integration`).

### Earlier verification: frontend Stage 9b (code splitting, accessibility and responsive sweep, one motion), 2026-12-16 (HEAD `e3976c0` plus the uncommitted 9b files when run; **not committed, waiting for the user's approval**)

Nothing under `server/` was changed, no `.env` file was read, the backend was **not** started, no package was added, and the server suite was not re-run (frozen). **Environment:** the OneDrive copy failed in place (**47 of 67** test files, "Failed to resolve import"), so everything ran in the scratch copy `C:\Users\HP\jv-scratch9\client` (not committed). The suites ran with `--maxWorkers=3` because the machine was busy with the user's own programs.

| Check | Result |
|---|---|
| `tsc -b`, `eslint .` | exit 0 each, no warnings |
| `vite build` | exit 0; **41 JS files, the largest 311.8 kB (`framework`), no chunk over 500 kB and no warning** (before: one 887 kB file and the warning). Every visit downloads 692.1 kB raw (220.7 kB gzip) in 8 files; all JS 906.8 kB raw (302.3 kB gzip). A first visit to one page is 694 to 825 kB raw (measured in a browser) |
| `npm test` | exit 0 **twice in a row; 70 files, 740 tests passed** (before 9b: 67 files, 696 tests). New: `routes-lazy`, `accessibility-pages`, `tracker-landed`; extended: `crash-screen`, `tracker-board`, `tracker-remove`, `contributions-page` and the tests whose button names changed |
| A test that is flaky under load | `add-job-resume` "checks every 2 seconds..." fails in full runs under load **on the last commit too** (695 of 696 on an export of `HEAD`); it passed alone and in both final runs. Not changed |
| Mutation checks (code broken on purpose in the scratch copy) | lazy routes and the load screen **6 of 6 caught**; the moved-card ring **5 of 5 caught**; the accessibility tests **3 of 3** injected unnamed buttons caught. The lane heading, the visible-text-in-name rule, the page-level `h1`/`main` check and the focus return after cancelling Remove were each proved by a test that failed before the fix |
| Real browser (Chromium from the server's Playwright, against `vite preview` of the scratch build and a **throwaway API stub on port 5099**, not the backend; both stopped afterwards by process id; port 5000 was not touched) | sweep of **23 states x 3 widths x light and dark = 132 runs: no horizontal overflow**; axe with every rule including colour contrast clean in 130 runs, the other two are the open user menu at 1440 px (a Radix modal artefact, not a page defect). **Keyboard-only walkthrough 64 of 64** (on a clean stub; the first runs had failures that were script mistakes, except one real defect). **First load with a slow chunk, a missing chunk after a deploy, offline, and the moved-card ring (normal motion, reduced motion, dark, a refused move): 19 of 19** |
| Colour contrast (the O2 script, real tokens) | all of 9a's profile pairs pass in both themes; the 7 ring colours pass at 3:1 or more (lowest 4.67); the destructive button was fixed (dark 4.35 to 5.25 rest and 4.79 hover; light hover 4.30 to 5.09) |
| Screenshots **looked at** | a montage of each state at 390, 820 and 1440 px in light and dark for 12 of 23: tracker, tracker sheet, contributions, delete dialog, job page (owner), unavailable job, edit job, Add job review, dashboard, profile, Explore, phone drawer. **Taken but not looked at (11):** Add job start, progress and manual, Explore empty, error and no-match, another person's job, sign-in, not found, the sheet of an unavailable job, the open user menu |

Real defects the checks found and that were fixed (`docs/DECISIONS.md` V4): tracker lanes skipped heading levels; the visibility buttons' accessible names did not contain their visible text (real browser only); the destructive button's contrast in dark and on hover (a shadcn-generated file was edited); no `h1` on the unavailable job page and two edit-page states; and keyboard focus fell to the page body after cancelling "Remove from tracker" from a card menu (found by the keyboard walkthrough; jsdom had not caught it). One test of mine was timing-dependent (`route-titles`) and was fixed.

**Not verified (Stage 9b):** the real backend; screen readers; browsers other than Chromium; real devices and touch; the real network (no throttling, no Lighthouse); 11 screenshots (above); anything axe cannot judge. The first load is still large (V2).

### Earlier verification: frontend Stage 9a (profile and polish), 2026-12-16 (HEAD `3a81dc7` when run; committed afterwards, see `git log`)

Nothing under `server/` was changed, no `.env` file was read, the backend was **not** started, and the server suite was not re-run (frozen). One package was added with the user's approval: `axe-core` 4.14.1 (dev). **Environment:** the OneDrive copy failed in place (37 of 59 test files, "Failed to resolve import"), so everything ran in a scratch copy outside OneDrive (`C:\Users\HP\jv-scratch9\client`, not committed).

| Check | Result |
|---|---|
| `npm run typecheck`, `npm run lint` | exit 0 each, no warnings |
| `npm run build` | exit 0; JS **887 kB** (gzip 279 kB); the "chunks larger than 500 kB" warning remains (code splitting is 9b) |
| `npm test` | exit 0 twice in a row; **67 files, 696 tests passed** (before 9a: 59 files, 611 tests). New: `route-effects`, `route-titles`, `app-error-boundary`, `accessibility`, `error-boundary`, `crash-screen`, `user-avatar`, `profile-page`; extended: `auth-api` |
| Mutation checks (code broken on purpose in the scratch copy) | **17 of 17 caught**; the drawer focus rule was proved instead by its two tests failing before the fix |
| Real browser (Chromium from the server's Playwright, against `vite preview` of the scratch build and a **throwaway API stub on port 5099**, not the backend; both stopped afterwards; port 5000 was held by a process that is not ours and was left alone) | **81 of 81 scripted checks passed** (first run 80 of 81: focus after a drawer link, then fixed): no sideways scroll at 390, 820 and 1440 px in light and dark and with a very long name and email; titles; focus on first load, on a query change and on a path change; skip link and focus ring; Profile from the menu and from the phone drawer; hostile name and email as text and an http picture never requested; the crash screen at three widths (from a scratch-only build with a `?crash` hook), Try again, and leaving through the menu; the session error screen for a 500 and a malformed user; the sign-in banner landmark; head tags and favicon |
| Screenshots **looked at** | profile at 1440 (light), 390 (dark) and a long name at 390; the hostile values; the crash screen at 820 (dark); the drawer with the menu open; the session error screen; the favicon at three sizes on light and dark. **Taken but not looked at:** the other widths and schemes of the profile page, the 1440 and 390 crash screens, the 404 and sign-in shots |

Defects the checks found and that were fixed: focus returned to the menu button after Radix closed the user menu or the phone drawer, undoing the heading focus (found by a jsdom test for the menu and by the real browser for the drawer); the sign-in wordmark outside any landmark (axe); the user menu loaded any picture URL (no https check).

**Not verified (Stage 9a):** the real backend; a real Google picture loading with no referrer; screen readers (whether the focus move is announced well); other browsers and real devices; colour contrast of the new profile tab and panel (the contrast script was not re-run) and anything axe cannot judge in jsdom; a crash inside the providers; the other pages' accessibility (9b).

### Earlier verification: frontend Stage 8 (Add Job and Extraction), 2026-12-16 (HEAD `0bdd17c` plus the other chat's uncommitted Stage 9a files when run; committed afterwards as `8e0b44f` and `3a81dc7`)

Nothing under `server/` was changed, no `.env` file was read, the backend was **not** started, the server suite was not re-run (frozen), and no package was added. **Environment:** the OneDrive copy failed in place (25 of 44 test files, "Failed to resolve import"), so everything ran in a scratch copy outside OneDrive (`C:\Users\HP\jv-scratch8\client`, not committed); a throwaway API stub on port 5000 and a Vite dev server on port 5173 were used for the browser check and were stopped afterwards.

| Check | Result |
|---|---|
| `npx tsc -b` | exit 0 (on the mirror that also held Stage 9a's files; their new `axe-core` was installed in the scratch copy only) |
| `eslint .` | clean for every Stage 8 file; 2 errors in Stage 9a's own in-progress `route-effects.test.tsx` and `route-titles.test.tsx` at that moment (not part of this stage) |
| `vite build` | exit 0; JS 887 kB (gzip 279 kB); the "chunks larger than 500 kB" warning remains (code splitting is Stage 9b) |
| `npm test` (mirror with Stage 9a's files) | **67 files, 694 tests passed** |
| `npm test` (the committed tree only, exported from the git index with no Stage 9a files) | **59 files, 612 tests passed** and `tsc -b` exit 0, so the Stage 8 commit stands on its own |
| Extraction tests | 9 files, **98 tests**: happy path, the AI notice, a hostile title, all ten failure codes, resume from `?task=` in every state, 404 and malformed ids, polling cadence, backoff, stop at finish and on unmount, lost contact, a restricted link creating no task, visibility refusal, double submit, 400 / 404 / 409 on confirm, cache invalidation, the manual flow |
| Mutation checks (code broken on purpose in the scratch copy) | **24 of 24 caught** (the first run missed "the task is not put in the cache when the start returns"; a test was added and it is caught) |
| Real browser (Chromium from the server's Playwright, against the throwaway stub, never the real backend) | **69 of 69** scripted checks passed: no sideways scroll for 7 states at 390, 820 and 1440 px in light and dark; "Add job" current in the nav; one `h1`; the task id in the address; no progress bar or percentage; all five steps named; unchosen visibility refused; lands on the new job and Back does not return to the draft; reload mid-reading resumes; hostile text literal with no image created; the AI notice; the restricted flow (no task polled, link and sentence kept on reload, no sentence in a new tab); a server field error; manual create; the 503 text with "Try again"; reduced motion stops the spinner; Tab order and the focus ring |
| Screenshots **looked at** | link form (1440 light), progress with a very long link (390 light), a failure panel (820 dark), the review form with the AI notice and a hostile title (390 light), the restricted manual form (1440 dark), the limit notice (390 light). The other states and widths were taken, and only checked by the scripted overflow test |

Defects the checks found and that were fixed: the limit notice and the side door both offered "Enter it by hand" (the notice now leaves it out in the link view); a wrong claim that a reload drops the restricted-site sentence (the router state survives a reload in the same tab and not a new tab; the comment and the check were corrected).

**Open defect (not fixed, a shared file):** the review form shows the posting address as an editable required field, but the confirm request must not carry `sourceUrl`, so an edit there is silently dropped (`docs/DECISIONS.md` T5). It needs a small read-only option in `features/jobs/job-form.tsx`.

**Not verified (Stage 8):** the real worker, Redis, Chromium extraction and Gemini (so real stage timing, how long a read takes and the real limit numbers are unknown); confirm against Atlas; the real backend (every response comes from a fake or a stub that follows `docs/API.md`); a real restricted site such as LinkedIn (mocks use `restricted.example`); screen readers and a full automated accessibility check of this page (Stage 9b); other browsers and real devices; the contrast of the new notices beyond what was looked at.

### Earlier verification: frontend Stage 7 (My Contributions), 2026-12-16 (HEAD `0dfb3db` when run; committed afterwards, see `git log`)

Nothing under `server/` was changed (its job validation was read once to mirror the limits and see how field errors are named), no `.env` file was read, the backend was **not** started, the server suite was not re-run (frozen), and no package was added. **Environment:** the OneDrive copy failed in place again (38 of 38 test files, "Failed to resolve import"), so everything ran in a scratch copy outside OneDrive; the final gates ran on a fresh mirror of the repository's `client/src` after integration (it also contained the Stage 8 chat's uncommitted files).

| Check | Result |
|---|---|
| `npm run typecheck`, `npm run lint` | exit 0 each, no warnings (mirror of the repository) |
| `npm run build` | exit 0; JS **882 kB** (gzip 278 kB); the "chunks larger than 500 kB" warning remains (code splitting is Stage 9) |
| `npm test` | exit 0; **59 files, 611 tests passed** (before Stage 7: 38 files, 367 tests; the rest of the increase includes the Stage 8 chat's files). New for Stage 7: `tag-input`, `calendar-date`, `job-limits`, `job-form-schema`, `job-form-values`, `job-form-errors`, `job-form`, `contributions-page`, `contributions-actions`, `edit-job-page`, `job-page-owner`, `edit-back-target`; extended: `confirm-dialog`, the components gallery, `app-shell` |
| Mutation checks (code broken on purpose in the scratch copy) | **29 of 29 caught** after two gaps were closed: the title limit (the tests took the number from `JOB_LIMITS` itself, so `job-limits.test.ts` now pins the literal numbers of `docs/API.md`) and a success toast after a refused change (failure tests now assert it is not shown) |
| Real browser (Chromium from the server's Playwright, against `npx vite` and a **throwaway API stub on port 5017**, not the backend; both stopped afterwards) | **75 of 75 scripted checks passed**, no console errors or warnings: no horizontal overflow of the list or the edit page (30 skills) at 390, 820 and 1440 px in light and dark; filter and page in the URL and surviving a reload; tab order; both dialogs fit at 390 and 1440 px; Cancel and Escape send nothing and focus returns; `DELETE ?reason=REMOVED_BY_CREATOR` and the count drop; prefilled edit form; tag input; partial PATCH; a server field error inline without a toast; a refused save keeps the text; the discard guard; a non-owner gets "You can't edit this job"; reduced motion |
| Screenshots **looked at** | list at 1440 (light) and 390 (dark); delete dialog at 1440 and 390 (before and after choosing); edit page at 1440 (light) and 390 (dark, 30 skills); the visibility question; the job page on a phone. **Taken but not looked at:** the 820 px shots, and the error, discard and not-owner states |

Defects the checks found and that were fixed: the edit page sent `description` when only the title changed (saved text ended in a space and the form trims; `changedFields` now compares trimmed values); focus fell to `body` after cancelling the delete dialog opened from a menu (`ConfirmDialog.returnFocusRef`); the "no add link" assertion in the empty-state test broke when the Stage 8 "Add job" navigation arrived (the empty list now offers "Add a job").

**Not verified (Stage 7):** the real backend and Atlas (PATCH and DELETE follow `docs/API.md` and the server's validation source, but answer from a fake and a stub); what a second account actually sees after a job is made private or deleted (simulated); screen readers and any automated accessibility checker (Stage 9); other browsers and real devices (Chromium only); very long lists; that the Stage 8 page behind `/jobs/new` works (that chat's work; only the link target is tested); the contrast of the new colour combinations beyond what was looked at.

### Earlier verification: frontend Stage 6 (Bookmarks and Application Tracker), 2026-12-16 (HEAD `0822985` when run; committed afterwards as `b0e5970`)

Nothing under `server/` was changed (it was read once to check the shape of an application), no `.env` file was read, the backend was **not** started, the server suite was not re-run (frozen), and one package was added: `@dnd-kit/core` 6.3.1. **Environment:** run in place in the `OneDrive\Desktop` copy at the start of the session, **15 of 31** test files failed with "Failed to resolve import" (the 124 tests that ran passed), so everything below comes from the scratch copy outside the repository (`C:\Users\HP\jv-scratch`, `sync.ps1`; `docs/DECISIONS.md` R12). Its `src` was byte-identical to the repository's (`diff -rq`) for the final run, so "the repository passes" is inferred, not observed in place.

| Check | Result |
|---|---|
| `npm run typecheck`, `npm run lint` | exit 0 each, no warnings (scratch copy) |
| `npm run build` | exit 0 (scratch copy); JS **828 kB** (717 kB after Stage 5), gzip 263 kB; Vite's "chunks larger than 500 kB" warning remains |
| `npm test`, final full run | exit 0; **38 files, 367 tests passed** (Stage 5: 31 and 294). New: `application-cache`, `application-form-schema`, `application-labels`, `tracker-board`, `tracker-moves`, `tracker-sheet`, `tracker-remove`; changed: `save-job` (un-save always asks; the "Open in tracker" link), `job-detail-page` (back link), `app-shell` (nav lists `/tracker`) |
| Mutation checks (code broken on purpose in the scratch copy, tests run, source restored) | **18 of 18 caught** on the first pass: refused move not put back; put back at the top instead of its place; target lane keeps the card; Explore badge not restored; move does not change the Explore badge; move sends an extra field; no dashboard reload; lane asks for 50, not 100; lane not de-duplicated; notes limit 6000; form sends unchanged notes; fake/misleading shown as a plain removal; hidden job removal says it can be saved again; discard question never asked; un-save of a Saved job asks nothing; "Open in tracker" before the id is known; back link follows any address; remove treats a 404 as an error. (The board's drag settings were changed after this run, see below; no mutation targets them.) |
| Real browser (Chromium from the server's Playwright, against `npx vite` from the scratch copy and a **throwaway API stub on port 5000**, not the backend; both stopped afterwards) | **43 of 43 scripted checks passed** after five mistakes in the script were fixed (the stub refuses one card's move on purpose and the script picked it three times; a drop target off screen; an animation not waited for; a seed dependency). No page-level overflow at 390, 820 and 1440 px in light and dark (6) and the board scrolls inside itself; the phone lane is about 82% of the screen; seven lanes in order; the hidden, removed and fake placeholders show with no job title; a menu move shows before the 350 ms answer; a keyboard-only menu move; **a real mouse drag**; **drag near the edge scrolls the board and the card lands on the lane under the pointer**; a plain click opens the sheet; **keyboard drag (Space, Right, Space)**; a refused move shows, then goes back with a toast; the sheet opens from the address, saves notes and date, refuses 5001 characters, asks before discarding, removes (with the can-be-saved-again text and with the cannot-be-saved-again text for a hidden job); Explore has "Open in tracker", it opens the record, un-saving asks, Back to Explore keeps `?q=&page=`; on touch emulation the grip is hidden and a tap moves a card; no overflow in the phone sheet; the empty state. **One real defect was found and fixed** (the drop followed the card's overlap, not the pointer; `docs/DECISIONS.md` R12) |
| Screenshots **looked at** | tracker at 1440 and 390 px (light) and 1440 px (dark); sheet settled at 1440 (light) and 390; the remove question (dark); the sheet for a fake posting (dark); a drag in progress; the far drop. **Taken but not looked at:** the 820 px tracker (both themes) and the 390 px dark one, the full-page captures, the placeholders view, the open menu, the refused-move view, the notes-error view, the empty state, the phone menu and phone sheet, the other settled sheets, and the mid-animation sheet screenshot (not a fair view) |

**Not verified (Stage 6):** the real backend and Atlas (all responses follow `docs/API.md` but come from the stub and MSW); real Google sign-in; real touch devices (emulation only); screen readers and any automated accessibility checker (Stage 9), including how the drag announcements sound; other browsers (Chromium only); Safari and Firefox date inputs; a lane of several hundred cards; very slow networks; two tabs changing the same record.

### Earlier verification: frontend Stage 5 (Explore Jobs), 2026-12-16 (HEAD `b783cd7` when run; Stage 5 since committed as `6bb4831`)

Nothing under `server/` and no `.env` file was touched or read (the scratch copy deliberately excludes `.env` files); the server suite was **not** re-run (frozen); no package was added. **Environment:** run in place in the `OneDrive\Desktop` copy at the start of the session, 8 of 22 test files failed with "Failed to resolve import" (113 tests in the other 14 passed), so everything below comes from a scratch copy outside the repository (`C:\Users\HP\jv-scratch`, mirrored with `robocopy`; `docs/DECISIONS.md` Q11). Its `src` was byte-identical to the repository's (`diff -rq`) for the final run, so "the repository passes" is inferred, not observed in place. The Stage 4 commit `b783cd7` was made first.

| Check | Result |
|---|---|
| `npm run typecheck`, `npm run lint` | exit 0 each (scratch copy) |
| `npm run build` | exit 0 (scratch copy); JS **717 kB** (690 kB after Stage 4), gzip 226 kB; Vite's "chunks larger than 500 kB" warning remains. No gallery string in the bundle |
| `npm test`, final full run | exit 0; **31 files, 294 tests passed** (Stage 4: 22 and 198). New files: `jobs-api`, `explore-page`, `save-job`, `job-detail-page`, `job-cache` (75 tests together), `external-link`, `creator-badge`, `web-url`, `format-date`; changed: `app-shell` (nav now lists `/` and `/explore`), `dashboard-page` (the "Explore jobs" link, and its absence once the tracker has jobs), `components-gallery-page` |
| Mutation checks (code broken on purpose in the scratch copy, tests run, source restored) | **16 of 16 intended breakages caught**, after a first pass of 12 of 16: three misses were real test gaps (a failed save or un-save was undone by the refetch even without the rollback; the cached job page update had no direct test), now covered, and one mutation was invalid (my search text matched a code comment). Caught: no rollback after a failed save; no restore after a failed un-save; no `['dashboard']` invalidation; no `['applications']` invalidation; un-save 404 treated as an error; no confirmation past Saved; button usable while a save is unanswered; external link without `rel`; without `target`; any URL scheme becoming a link; `?page=0` accepted; the search keeping the old page; no debounce; every load error shown as "not available"; the cached job page not updated; the description rendered as HTML; no schema check on the list |
| Real browser (Chromium from the server's Playwright, against `npx vite` from the scratch copy and a **throwaway API stub on port 5000**, not the backend; both stopped afterwards) | **82 of 82 scripted checks passed**: no horizontal overflow of seven pages (Explore, a search, a saved job, a long title, a markup title without description, "not available", the dashboard) at 390, 820 and 1440 px in light and dark (42); at 1440 and at 390 px: 20 rows and "45 jobs", the save label flips within 300 ms while the stub takes 400 ms, the saved state survives a reload, Tab from a title reaches the save button which shows a focus indicator, Enter keeps focus on the same button, typing updates `?q=` after a pause and filters, "Clear search" empties the URL, Next goes to `?page=2`, a page past the end shows its empty state, un-saving an Interview job asks first and Escape keeps it, external links are `_blank` with `noopener noreferrer`, a title containing `<b>` is shown literally and creates no element, the dashboard's empty-state "Explore jobs" link opens Explore (40). The Stage 4 lanes: at 1280 px seven lanes in one row, lane 127 px, "Assessment" tab 103 px (fits); at 1279 they wrap. Console: only the browser's own log of the stub's 404 on the "not available" page, once per context (6 lines); no application error. About 60 screenshots were taken; **11 were looked at** (Explore at 1440 light and 390 light, job page at 1440 light, a long-title job at 390 dark, the confirm dialog at 1440 light (caught mid-fade, so retaken settled at 820 dark), "not available" and the empty dashboard at 820 dark, the dashboard with data at 1440 light, 820 light and 390 dark). Layout, hierarchy and contrast looked as intended and no visual defect was seen. The Query devtools button overlaps the email in the sidebar footer in every development screenshot (development only, as in Stage 3) |

**Not verified (Stage 5):** the real backend and Atlas (all responses follow `docs/API.md` but come from the stub and from MSW); real Google sign-in; how well the server's search ranks or matches real data; Google profile pictures (the stub has none, and the https-only rule is untested); screen readers and any automated accessibility checker (Stage 9); other browsers (Chromium only); real devices; the dark theme and the 820 px layout of Explore beyond the overflow check (not looked at); the search, no-match, markup and long-title screenshots (taken, not looked at); behaviour with hundreds of pages or very slow answers; that the dashboard shows the new counts after a save in a full flow (tests check the invalidation; the browser check only checks that the dashboard loads afterwards).

### Earlier verification: frontend Stage 4 (dashboard), 2026-12-16 (HEAD `242b86a`; committed as `b783cd7`)

Nothing under `server/` and no `.env` file was touched or read; the server suite was **not** re-run (frozen); no package was added. **Environment caveat:** in the `OneDrive\Desktop` working copy Vitest and `vite build` failed with "Failed to resolve import" for installed packages on every run for recently written or edited files (`docs/DECISIONS.md` P9, same family as `docs/KNOWN_ISSUES.md` 2.1). Every result below comes from a copy of `client/src` and `client/node_modules` outside OneDrive, mirrored with `robocopy` (the scratch copy, not in the repository). The OneDrive copy itself could **not** be run, so "the repository passes" is inferred from the identical mirrored sources, not observed there.

| Check | Result |
|---|---|
| `npm run typecheck`, `npm run lint` | exit 0 each (scratch copy) |
| `npm run build` | exit 0 (scratch copy); JS **690 kB** (671 kB after Stage 3), gzip 218 kB; Vite's "chunks larger than 500 kB" warning remains. No gallery or devtools string in the bundle; the dashboard's strings are in it |
| `npm test`, three consecutive full runs after the last change, plus a fourth run after the build | exit 0 each; **22 files, 198 tests passed** (Stage 3: 19 and 164). New: `dashboard-api` 12, `dashboard-page` 15, `status-board` 7 = 34 (164 + 34 = 198); three existing files changed (a dashboard handler, the "Dashboard" heading and nav name) with the same test counts. One earlier run (before the dashboard waits were widened from 1 s to 3 s) failed one test on a busy machine |
| Mutation checks (code broken on purpose in the scratch copy, tests run, source re-synced) | **12 of 12 caught**: Interviews reading `counts.applications`; board skipping empty lanes; lanes reversed; empty-tracker rule looking only at Saved; "jobs" never "job"; "Try again" doing nothing; Zod check bypassed; nav label back to "Home"; error not kept while retrying; a failed refresh replacing the numbers; the Applications caption replaced by the Saved text; counting notes open by default |
| Contrast script (WCAG 2.x, both themes, from the tokens in `index.css`) | all pass: foreground and muted text on the card >= 4.5:1; muted "None" on the dashed lane (card at 50 %) 6.48:1 light and 7.56:1 dark; the seven lane rules (status foot colours) >= 3:1 against both the card and the page; chevron and focus ring >= 3:1 |

**Update:** the browser check below was run later, in the Stage 5 session (see the Stage 5 block above). **Not verified at the time (Stage 4):** **no real-browser check was run**: no screenshot was taken or looked at, no width (390, 820, 1440) or lane layout (2, 4+3, 7 columns) was seen, no keyboard walk of the page, no look at the dark theme. The 2 / 4 / 7 column breakpoints, the "Assessment" tab fitting a lane at 1280 px, and the lane and panel look are therefore **unconfirmed by eye**. Also unverified: the real backend and Atlas (the response shape is checked only against `docs/API.md`), real Google sign-in, the dashboard going stale after a save or status change (no mutation exists before Stages 5-6; `['dashboard']` is exported for them to invalidate), screen readers, other browsers, real devices, and any automated accessibility checker (Stage 9).

### Earlier verification: frontend Stage 3 (application shell and design system), 2026-12-16 (HEAD `a00629b` when run; Stages 2 and 3 were then uncommitted and are now `1252081` and `242b86a`)

Run from `client/`. Nothing under `server/` and no `.env` file was touched or read; the server suite was **not** re-run (frozen). Added: `sonner`, two Fontsource fonts (Geist removed), six generated shadcn components.

| Check | Result |
|---|---|
| `npm run typecheck`, `npm run lint`, `npm run build` | exit 0 each. The build still prints Vite's "chunks larger than 500 kB" warning: JS is now **671 kB** (527 kB after Stage 2), gzip 213 kB |
| `npm test`, three consecutive full runs after the last change | exit 0 each; **19 files, 164 tests passed** (Stage 2 had 8 files, 96). New: `theme-provider` 8, `app-shell` 17 (desktop, phone and tablet drawer, resizing, user menu, theme, public frame), `confirm-dialog` 7, `error-state` 10, `status-badge` 9, `pagination` 6, `empty-state` 3, `page-header` 3, `loading-skeleton` 2, `visibility-badge` 2, gallery 1. Changed but same count: `auth-routes` 22 (logout tests rewritten for the menu; the Stage 2 entry below says 25, but its own total of 96 only adds up with 22, so that figure was a typo) and `routes` 3. 96 + 68 new = 164. A new test file failed the first 2-6 runs with "Vitest failed to find the runner" (failure mode A, `docs/KNOWN_ISSUES.md` 2.1) and then passed; the three full runs above were clean |
| Mutation checks (code broken on purpose, then restored byte for byte) | 7 of 8 caught: logout failure toast removed; `ConfirmDialog` pending guard removed; `ConfirmDialog` focus return removed; `ErrorState` always showing the server message; `Pagination` Previous below page 1; drawer staying open after the window grows; theme not saved. The 8th (removing `end` from the Home nav item) was **not** caught because it changes nothing today: React Router already matches `/` exactly; `end` only matters for future items |
| Contrast script (WCAG 2.x, both themes, 80 pairs) | all pass: text on paper, card, margin, sidebar and hover surfaces >= 4.5:1; muted text >= 4.5:1; primary button label and teal links >= 4.5:1; destructive text >= 4.5:1; the seven status badges' text >= 4.5:1 and foot >= 3:1 against both the card and the badge; focus ring and input borders >= 3:1. One failure on the first draft (light input border on paper, 2.87:1) was fixed before the CSS was written. The script is in the scratchpad, not in the repository |
| Production bundle | no gallery strings, no route path and no devtools code in `dist/assets/index-*.js` (searched) |
| Real browser (Chromium from the server's Playwright, against `vite` and a **throwaway API stub on port 5000**, not the backend) | 36 of 36 scripted checks passed: no horizontal overflow of home or gallery at 390, 820 and 1440 px in light and dark; h1 computed as Literata and body as Instrument Sans, both font files loaded; light background `rgb(242,245,243)`; system dark preference gives `.dark`, an explicit Light overrides it and survives a reload; menu button 44x44 and drawer row 44 px on a phone; **keyboard**: first Tab is the skip link, then Home, then the user menu, Enter opens it, arrows move, Escape closes and returns focus; on a phone Tab, Tab reaches "Open navigation", Enter opens the drawer, Tab stays inside it, Escape returns focus; the confirm dialog starts on Cancel, keeps Tab inside and returns focus to its trigger; **reduced motion**: drawer animation and transition 0.01 ms (0.2 s without the preference); sign out from the menu lands on `/login` and removes the cookie. About 60 screenshots (login, login error, home, drawer or menu, not-found, gallery, confirm dialog; three widths, two themes) were taken and eight were looked at: layout, hierarchy and contrast looked as intended. Console: only the browser's log of the expected 401 from `/me` while signed out, and React Router's "No `HydrateFallback`" warning when the dev-only lazy gallery route is opened directly. The Query and Vite devtools buttons appear in dev screenshots and overlap the user's email in the sidebar footer; they exist only in development |

**Not verified:** see `docs/DECISIONS.md` O16: real Google sign-in, Atlas, the real backend, screen readers, other browsers, real devices and touch, a real Google avatar, a first-paint theme flash, and anything beyond the pairs and elements listed. No automated accessibility checker has been run (Stage 9).

### Earlier verification: frontend Stage 2 (authentication), 2026-12-16 (HEAD `a00629b`, Stage 2 uncommitted then)

Run from `client/`. Nothing under `server/` and no `.env` file was touched or read; the server suite was **not** re-run (frozen). No package was added.

| Check | Result |
|---|---|
| `npm run typecheck`, `npm run lint`, `npm run build` | exit 0 each (the build prints Vite's "chunks larger than 500 kB" warning for the 527 kB JS bundle; the Stage 1 bundle size was not recorded, so whether that warning is new is unknown) |
| `npm test`, three consecutive runs after the last change | exit 0 each; **8 files, 96 tests passed** (Stage 1 had 55). New: `query-client` 23 (9 new, the 401 handler), `auth-api` 7, `session` 3, `auth-routes` 25 (guards, login, check failures, logout, rejected sessions, untrusted text), `routes` 3 (now behind a mocked session) |
| Mutation checks (code broken on purpose, then restored byte for byte) | 7 of 7 caught: the `UNAUTHORIZED` code check in the 401 handler; `/me` 401 mapped to `null`; `endSession` keeping other queries; `ProtectedRoute` letting a signed-out visitor through; a wrong Google link path; the logout button not disabled while pending; a failed session check treated as signed out |
| Real browser (Chromium from the server's Playwright, against `npx vite` and a **throwaway stub of the API on port 5000**, not the backend) | 9 of 9 behaviour checks passed: signed-out `/` ends on `/login`; the Google link is `/api/auth/google`; `?error=auth_failed` shows the alert; the redirect chain (proxy, then callback on port 5000, then the client) lands on `/` signed in with an HttpOnly `jobvault.sid` cookie on `localhost`; the session survives a reload; `/login` while signed in goes to `/`; logout lands on `/login`, removes the cookie and stays signed out after a reload. The only console output was the browser's own log of the expected 401 answers of `GET /api/auth/me` while signed out (4 lines for 4 signed-out checks); no application error. Stub and dev server were stopped afterwards |

**Not verified:** real Google sign-in (token exchange, claims, nonce, redirect URI), MongoDB Atlas, the real backend's cookie behaviour through the Vite proxy after a genuine Google redirect (the stub imitates the flow; it proves the client wiring, not the backend), production cookies and hosting, other browsers, accessibility beyond Testing Library role queries (no automated checker until Stage 9), real 7-day session expiry. The real sign-in is a separate step that needs the user's go-ahead because the backend then connects to their Atlas database (what it would write there: `docs/KNOWN_ISSUES.md` §5).

### Earlier verification: frontend Stage 1, 2026-12-16 (HEAD `3f7e90e`, then uncommitted; since committed as `84f2378` and `a00629b`)

Run from `client/`. Nothing under `server/` was changed and the server suite was **not** re-run (frozen).

| Check | Result |
|---|---|
| `npm run typecheck`, `npm run lint`, `npm run build` | exit 0 each |
| `npm test`, five consecutive runs | exit 0 each; **5 files, 55 tests passed** (env 12, `ApiError` 10, API client 16, query client 14, routes 3) |
| Mutation checks (code broken on purpose, then restored byte for byte) | 6 of 6 caught: unwrap returns the whole body; `withCredentials` false; timeout not mapped; 4xx retried; mutations retried; env accepts a protocol-relative URL |
| Strictness probe (file added then removed) | `tsc` rejected an index-access type error, a type mismatch and `.ts` imports; ESLint rejected `any`, an unsafe return, a floating promise and `.ts` imports |
| Production bundle | no devtools code in the JS; the CSS contains the Tailwind utilities used (`sr-only`, `text-3xl`, `min-h-svh`, `bg-primary`, ...) |
| Real browser (Chromium from the server's Playwright, against `npm run dev`) | title `JobVault`; `h1` 30 px / weight 600; Geist font; the shadcn button renders with its theme colour and radius; the not-found link navigates back to `/`; no console errors or warnings |
| Dev proxy | `GET /api/health` and a 404 forwarded to a **throwaway stub** on port 5000 (answers only `/api/health`); `Set-Cookie` passed through; `fetch('/api/health', { credentials: 'include' })` from the page worked. The stub and dev server were stopped afterwards |

**Not verified:** the real backend (needs `MONGODB_URI` and Google credentials in `server/.env`, which the assistant never reads; it was not started), real Google sign-in and the cookie behaviour behind the proxy, production hosting, other browsers or devices, accessibility beyond the skip link and the `main` landmark, and the effect of the machine's flaky-test history on the client suite beyond the five green runs.

### Earlier verification: handoff re-check, 2026-12-15 (HEAD `3f7e90e` plus the two uncommitted test files)

Run from `server/` and `client/` after the documentation was re-checked against the code (routes and mounts in `app.ts` and every `*.routes.ts`; model indexes against `docs/DATABASE.md`; `server.ts` start-up order). No backend source file was changed.

| Command | Result |
|---|---|
| `server`: `npm run typecheck`, `npm run lint`, `npm run build` | exit 0 each |
| `client`: `npm run lint`, `npm run build` | exit 0 each (unmodified Vite template) |
| `server`: `npm test`, three consecutive runs | run 1 **exit 0**, run 2 **exit 0** (34 files, **861 tests passed** each). Run 3 **exit 1**: 34 files, 861 passed, but `Errors  1 error`, one `MongoClientClosedError: Operation interrupted because client was closed` attributed to `src/app.test.ts` (**failure mode C**; logged in `docs/KNOWN_ISSUES.md` §2.1). Not investigated (backend freeze); nothing changed in response |
| `npm run test:integration` | **Not run** (needs Redis, Chromium and Gemini; deferred) |

### Earlier verification: backend freeze documentation task, 2026-12-15 (HEAD `3f7e90e` plus the two uncommitted test files)

Run from `server/` (and `client/` where stated). No backend source file was changed by this task.

| Command | Result |
|---|---|
| `npm run typecheck`, `npm run lint`, `npm run build` | exit 0 each |
| `npm test`, three consecutive runs | run 1 **exit 0**: 34 files, **861 tests passed**. Run 2 **exit 1**: 34 files, **860 passed, 1 failed** (`dashboard.service.test.ts`, "ignores other users' application records": the dashboard returned `applications: 0` where the test expected `1`; the failing test took 153 ms against about 20-60 ms normally; no startup or teardown error). Run 3 **exit 0**: 861 passed. New intermittent failure, **not one of the three known modes**; logged as mode D in `docs/KNOWN_ISSUES.md` §2.1; cause unknown; not investigated (backend freeze); nothing changed in response |
| `npm run test:integration` | **Not run in this task.** Last run on 2026-12-15 during the extraction milestone: 19 passed, 1 failed (the Gemini primary-model connectivity test, 20 s timeout; Google-side availability), 4 skipped placeholders. The opt-in suites have not been re-run since the dashboard and the new tests were added (none of those touch Redis, Chromium or Gemini) |
| `client/`: `npm run lint`, `npm run build` | exit 0 each, on the **unmodified Vite template** (`tsc -b && vite build`, 221 kB JS). This verifies only that the template builds; no JobVault frontend code exists |

Earlier the same day, after committing the dashboard (`0d1857a`, `3f7e90e`): typecheck, lint and build exit 0 and three consecutive `npm test` runs exit 0 with 34 files and 858 tests. Before that, within the dashboard stage, one `npm test` run of 858 tests exited 1 with failure mode C (logged). The three new tests added afterwards bring the total to 861.

Default suite by file (861 tests, 34 files): `app` 5; `config/env` 13; `config/worker-env` 10; `utils/redact` 3; auth: `auth.service` 10, `auth.routes` 5, `auth.flow` 8; jobs: `job.model` 10, `jobs.validation` 42, `jobs.service` 41, `jobs.routes` 27; applications: `application.model` 14, `applications.validation` 48, `applications.service` 37, `applications.routes` 21; dashboard: `dashboard.service` 9, `dashboard.routes` 9; extraction: `extraction.model` 34, `extraction.validation` 11, `extraction.routes` 57, `extraction.processor` 41, `extraction.queue` 1, `redis-connection` 7, `extractors` 22, `gemini.client` 32, `gemini.config` 5, `gemini.transport` 6, `ip-address` 80, `url-guard` 112, `guarded-dns` 20, `guarded-http` 25, `guarded-proxy` 17, `robots.parser` 27, `robots.service` 52. Opt-in integration files (not part of `npm test`): `extraction.queue.integration`, `gemini.integration`, `page-fetcher.integration`, `workers/extraction.e2e.integration`.

Tests use Vitest, Supertest and a real in-memory MongoDB (`mongodb-memory-server`); route tests use real sessions through a fake Google strategy standing in for Google. **No coverage tool is installed and no coverage number exists.** A single red run is not proof of a code defect and a green run is not proof the intermittent failures are gone (`docs/KNOWN_ISSUES.md` §2.1).

**Not verified:** see section 1.1 and `docs/KNOWN_ISSUES.md` §1 and §3.

### Earlier verification: priority 6 stage A (dashboard), 2026-12-15 (then uncommitted on top of HEAD `6fc1b00`; since committed as `0d1857a` and `3f7e90e`)

Run from `server/`:

| Command | Result |
|---|---|
| Start of session, before any change: `npm run typecheck`, `npm run lint`, `npm test` | exit 0 each; **32 files, 840 tests passed** (6.0 s) |
| After stage A: `npm run typecheck`, `npm run lint`, `npm run build` | all exit 0 |
| After stage A: `npm test`, three consecutive runs | run 1 **exit 1**: 34 files, **858 tests passed**, but `Errors  2 errors` (failure mode C, two `MongoClientClosedError` attributed to `src/app.test.ts`; logged in `docs/KNOWN_ISSUES.md` §2.1); runs 2 and 3 exit 0, 34 files, 858 tests. No code changed in response |
| `npm run test:integration` | **Not run in this stage.** Stage A touches neither Redis, Chromium nor Gemini; the opt-in suites have not been re-run since the extraction milestone. They will be run once at the end of the milestone |

The 18 new tests are the dashboard service (9) and route (9) tests. Nothing was run against Atlas, real Google sign-in or a real worker.

### Earlier verification: extraction milestone, 2026-12-15 (then uncommitted on top of HEAD `7dcbc6a`; since committed as `a63f312` and `6fc1b00`)

Run from `server/`:

| Command | Result |
|---|---|
| `npm run typecheck`, `npm run lint`, `npm run build` | all exit 0 |
| `npm test` (three consecutive full runs after the last code change) | exit 0 each time: **32 files, 840 tests passed** |
| `npm run test:integration` | **Not all green.** One run earlier in the session passed entirely (4 files, 20 tests, 4 skipped placeholders). The last two runs, after the final edits, gave **19 passed, 1 failed, 4 skipped**: the Gemini connectivity test for the primary model (`gemini-3.8-flash`) failed with a 20 s timeout (and with `503 UNAVAILABLE` / "high demand" in the very first runs), while the fallback model passed every time. That failure comes from the model service, not from our code, but it is a real, repeatable-in-bursts result. All other suites passed in the last run: the producer against real Redis (Docker, Redis 7.4), Playwright against a local fixture server (13 tests), and the whole pipeline end to end (3 tests). The "skipped" ones are placeholders that only run when a service is missing |

Other checks that were actually run: worker entry smoke test (starts, connects to MongoDB and Redis, logs "Gemini: enabled (primary, fallback), key present" and never the key); one real public job page through the real worker components (robots check, Chromium, Gemini primary model): the task completed with a draft that had location, salary, duration, a skills list and a description, with `usedAi: true`; mutation checks (removing the per-hop authorization made 4 integration tests fail; earlier, in steps 2-3, removing the all-addresses check, the redirect re-validation, fail-closed robots handling and the `lnkd.in` entry each made tests fail). The Gemini primary model has been unreliable on and off (503, timeouts); the fallback has not. The processor and the model chain are built for exactly that, and one real-page run with the primary model worked.

One integration run failed in the Redis producer suite ("job is locked by another worker"): a worker process that I had started for a smoke test on the real queue was still alive and took a test job, and its lock stayed behind after it died. The leftover test jobs (the only jobs that had ever been in the dev queue) were removed with BullMQ's `obliterate` and the suite then passed. Lesson recorded: stop any worker you start; on Windows, killing the `npx` shell does not stop the Node process under it.

Intermittent Vitest "failed to find the runner" (failure mode A) recurred many times on **newly created test files** during this milestone; each was logged in `docs/KNOWN_ISSUES.md` §2.1. It never affected the three full runs above.

Tests by file in the default suite (840): `app` 5; `config/env` 13, `config/worker-env` 10; `utils/redact` 3; auth 6+5+10; jobs 10+42+41+26; applications 14+48+37+21; extraction: `extraction.model` 34, `extraction.validation` 11, `extraction.routes` 57, `extraction.processor` 41, `extraction.queue` 1, `redis-connection` 7, `extractors` 22, `gemini.client` 32, `gemini.config` 5, `gemini.transport` 6, `ip-address` 80, `url-guard` 112, `guarded-dns` 20, `guarded-http` 25, `guarded-proxy` 17, `robots.parser` 27, `robots.service` 52.

**Not verified:** see `docs/KNOWN_ISSUES.md` §3 "Extraction" (HTTPS through the proxy beyond one real page, graceful shutdown on Windows, Linux/Docker hosting of the worker, load, Atlas, real Google sign-in followed by extraction).

### Earlier verification: final documentation audit, 2026-12-15, HEAD `7dcbc6a`

Run from `server/` with `dist` removed before the build and before the tests; no application source was modified during the audit:

| Command | Result |
|---|---|
| `npm run typecheck` | exit 0 |
| `npm run lint` | exit 0 |
| `npm run build` | exit 0 |
| `npm test`, run 1 | exit 0: 12 files, **265 tests passed**, 3.9 s |
| `npm test`, run 2 (5 s later) | **exit 1**: 12 files, 265 tests passed, but `Errors  2 errors`: two unhandled `MongoClientClosedError: Operation interrupted because client was closed`, both attributed to `src/app.test.ts` (new "failure mode C", `docs/KNOWN_ISSUES.md` §2.1) |
| `npm test`, run 3 | exit 0: 12 files, 265 tests passed, 3.5 s |

So the suite is **not reliably green on this machine**, and a passing summary can still exit 1. Three unexplained intermittent failure modes are documented, with a reproduction log, in `docs/KNOWN_ISSUES.md` §2.1: A (Vitest "failed to find the runner"), B (in-memory MongoDB did not start within 10 s) and C (above). None has been traced to application code and none has a verified fix. Do not treat a single red run as proof of a code defect, or a green run as proof they are fixed.

**Tests by file (265 total):** `app.test.ts` 5; auth: `auth.service.test.ts` 10, `auth.routes.test.ts` 5, `auth.flow.test.ts` 6; jobs: `job.model.test.ts` 10, `jobs.validation.test.ts` 42, `jobs.service.test.ts` 41, `jobs.routes.test.ts` 26; applications: `application.model.test.ts` 14, `applications.validation.test.ts` 48, `applications.service.test.ts` 37, `applications.routes.test.ts` 21. They use Vitest, Supertest and a real in-memory MongoDB (`mongodb-memory-server`); route tests use real sessions through a fake Google strategy.

What they cover:
- **App:** health 200; 404 envelope; malformed JSON 400; `AppError` mapping; no internals leaked on 500.
- **Auth:** user created on first login, no duplicates on re-login or concurrent first logins; unverified email rejected; null picture and name fallback; email reuse by another Google account rejected (409); `googleId` never returned; claim parsing; redirect to Google has the right client id, redirect URI, scope, state and nonce; denied access and a forged `state` redirect to the failure URL; `/me` 401 without a session; the fake-strategy flow (HttpOnly `SameSite=Lax` `jobvault.sid` cookie, one stored session, logout deletes it, deleting the user invalidates the session).
- **Jobs:** model defaults, required fields, visibility enum, no status field, both indexes, `deletionReason` default and enum; every field rule in validation; Explore returns only PUBLIC non-deleted jobs with stable pagination and search (case-insensitive, per field, multi-term AND, regex characters literal); My Contributions; get, update and soft-delete rules (403 vs 404); the delete reason (default, explicit, invalid, first reason kept); responses never expose `deletedAt`, the creator's id, email or Google id.
- **Applications:** model defaults, status enum, required fields, the unique index rejecting a duplicate and the list index; validation of every field and rejection of server-controlled fields; bookmarking (201 then 200, 8 concurrent saves create one record, own PRIVATE job allowed, someone else's PRIVATE / deleted / unknown job 404); two users tracking one job independently with no status ever stored on the job; list scoping, `status` filter, pagination without gaps; status transitions, `statusUpdatedAt`, automatic, explicit and cleared `appliedAt`; another user's record 404 for read, update and delete with the record left unchanged; the three availability states with no job content leaking, recovery when a hidden job is made PUBLIC again, both deletion reasons and the default, a job hidden then deleted; removal does not restore access; the `application` summary on Explore and job detail; 401 on every route; the user id never in a response.
- A mutation check was run once: removing the visibility condition from `resolveTrackedJobs` made 4 tests fail; the code was restored byte for byte.

**Not covered by any automated test and never run:** real Google token exchange; MongoDB Atlas (`connectDatabase` has only met `mongodb-memory-server`); production cookie behavior (`secure`, `trust proxy`); the graceful-shutdown path; startup with MongoDB unreachable; that `Job.init()` and `Application.init()` run at startup (`server.ts` is not imported by tests); search performance on large collections; the real `server.ts` start-up end to end. The only manual smoke test was made during the authentication milestone (built server, `node dist/server.js`, throwaway in-memory MongoDB, dummy Google credentials, development mode): health 200, a Google redirect with a session cookie, `/me` 401, logout 200. It has not been repeated since the Jobs and Applications modules were added, and the foundation's earlier production-mode smoke test predates authentication.


## 14. What has NOT been implemented, and the current frontend state

Backend (frozen; see the banner at the top):
- Deployment configuration for the API and the worker (Docker images, Vercel, a backend host, a worker process manager), CI, `.gitattributes`.
- Global rate limiting (explicitly not wanted for now); CSRF tokens (relies on `SameSite=Lax` and `POST` logout); notifications (since 2026-12-22 communities have new-job counts, `docs/DECISIONS.md` AF).
- Coverage reporting; start-up and shutdown tests; the flaky-test investigation.
- Application features beyond the V1 model: dates other than `appliedAt`, reminders, a history of status changes (so "interviews" is a snapshot).
- User profile editing (only `GET /api/auth/me` exists); account deletion; session listing; profile refresh from Google.
- Duplicate-job detection, job restore, purge of soft-deleted jobs, moderation or reporting.
- A dashboard "recent activity" feed (not in the API; do not assume it in the frontend).
- Redis or worker metrics, an admin view of the queue.

Frontend, Stage 9a: **profile and polish is built (`docs/DECISIONS.md` section U): a read-only `/profile` page from the user menu, an error boundary with two crash screens, document titles and focus on navigation done centrally, a validated session response, `axe-core` checks, the JobVault favicon and head, and real README files. Committed after this status was written; see `git log`.**

Frontend, phone app (2026-12-22): **built (`docs/DECISIONS.md` section AH): round buttons instead of the drawer below 1024 px, tracker cards below 768 px, installing, sharing a link from other Android apps, and "Paste link". Still to be checked on a real phone after an HTTPS deployment.**

Frontend, Stage 9b: **code splitting, the accessibility and responsive sweep and one motion are built and verified in a scratch copy, and are not committed (`docs/DECISIONS.md` section V; waiting for the user's approval).** Every page is a lazy route and a page chunk that cannot be fetched shows a "This page couldn't load" screen with a Reload button; the build has no chunk over 500 kB (first load still 692 kB raw); `axe-core` checks cover every page; a real-browser sweep of 23 states at three widths in both themes and a keyboard-only walkthrough found and fixed five real defects; the tracker card whose move the server has saved wears a short ring (not with reduced motion's fade). The suite is 70 files, 740 tests. Not verified: screen readers, other browsers, real devices, real network timing, and 11 of the 23 states' screenshots were not looked at. Stage 10 is not started.

Frontend, Stage 8: **Add job is built and committed (`8e0b44f`, `3a81dc7`; `docs/DECISIONS.md` section T; verification in section 13): `/jobs/new` with a link form and an always-visible "Enter it by hand" button; extraction progress as five named steps polled with backoff (no percentage); `?task=<id>` resumes a task in any state; every failure code leads to a next step; a restricted site opens the manual form with the link filled in and creates no task; the draft is reviewed in the shared `JobForm` with Public or Private chosen explicitly (also for manual entry); an AI-help notice and a note for missing fields; confirm and create send the server's exact payloads and then open the new job. Open: the review form's posting address looks editable but cannot be changed at confirm (T5, needs a small option in the shared `JobForm`). Not verified: the real worker, Redis, Chromium extraction, Gemini and the real backend (everything ran against a fake and a throwaway stub).**

Frontend, Stage 7: **My contributions is built (`docs/DECISIONS.md` section S): `/contributions` (index rows, search and an All/Public/Private filter in the URL), `/contributions/:id/edit` (partial saves, field errors inline, an unsaved-changes guard), a confirmation for every visibility change, a delete dialog with three choices and a preview of what trackers will see, and the creator's actions on the job page. The shared `JobForm`, `TagInput` and form kit are ready for Stage 8. Committed after this status was written; see `git log`.**

Frontend, tracker redesign (2026-12-17): **the kanban board was replaced by a table (`docs/DECISIONS.md` section W): `/tracker` is now one row per job with a stage bar of the seven statuses that filters it, search, sortable columns, and Manage selected (change status or remove several rows). Drag and drop is gone; statuses, the API and the backend are unchanged. The Stage 6 note below describes the board as first built.**

Frontend, Stage 6: **the tracker is built (`docs/DECISIONS.md` section R; its board was later replaced by a table, section W): `/tracker` with seven lanes (drag with `@dnd-kit/core` or the card menu), notes and applied date in a side sheet, removal with a warning, the hidden/removed placeholders, "Open in tracker" from Explore and the job page, and always-ask un-saving. Committed after this status was written; see `git log`.**

Frontend, Stages 4 and 5: **Stage 4 (dashboard) is committed (`b783cd7`; `docs/DECISIONS.md` section P). Stage 5 (Explore Jobs) is built and committed (`6bb4831`, section Q): `features/jobs/` and `features/applications/`, routes `/explore` (search and page in the URL, index rows, optimistic save and un-save) and `/jobs/:id` (full description, facts, links, save), `ExternalLink` and `CreatorBadge` in `components/shared/`, the "Explore" nav item, and the dashboard empty-state link.**

Frontend, Stages 1 to 3: **Stages 1, 2 and 3 are built and committed (2026-12-16; `docs/DECISIONS.md` sections M, N and O; commits `84f2378`, `a00629b`, `1252081`, `242b86a`).** `client/` now has Tailwind 4 wired through `@tailwindcss/vite`, the `@/` alias, shadcn/ui (Radix base, Nova preset, one `button` component), TanStack Query with a `createQueryClient()` factory, an Axios API client that unwraps the `{ success, data }` envelope and turns every failure into an `ApiError`, a Zod-validated `VITE_API_BASE_URL`, a Vite dev proxy (`/api` to the backend), a router with a root layout, a temporary home page and a not-found page, strict TypeScript and type-aware ESLint, and a Vitest + Testing Library + MSW test stack. **Stage 2 added** (`src/features/auth/`): the session as one TanStack Query on `GET /api/auth/me` exposed through `AuthProvider` and `useAuth()`, `ProtectedRoute` and `PublicOnlyRoute`, a login page with the `auth_failed` banner and a "Continue with Google" link to `/api/auth/google`, logout (clears every cached query), and a global 401 handler in the query client (`createQueryClient({ onUnauthorized })`) that ends the session. **Stage 3 added** (section O): the "Archive" visual identity (Literata titles, Instrument Sans UI, teal on cool paper, light and dark following the system, status badges drawn as folder tabs), the application shell (fixed sidebar from 1024 px, top bar and drawer below), the user menu (theme choice and Sign out; `LogoutButton` was replaced by `useLogout`), public and signed-in layout routes, the shared blocks (`PageHeader`, `EmptyState`, `ErrorState`, `LoadingSkeleton`, `ConfirmDialog`, `StatusBadge`, `VisibilityBadge`, `Pagination`, toasts through `sonner`), and a development-only component gallery at `/dev/components`. **Stage 4 added** (section P, uncommitted): `src/features/dashboard/` and the dashboard at `/` (four numbers in one ruled panel with always-visible definitions and a "How these numbers are counted" disclosure, the tracker by status as seven board lanes, skeleton, error with retry, empty state), the nav item is now "Dashboard", and the temporary Home page is deleted. **Not built:** the pages of Stages 5-9. Nothing was run against the real backend or real Google. The template demo (`App.tsx`, `App.css`, assets) was removed. Details and the staged plan: `docs/FRONTEND_ROADMAP.md`.

## 15. Next steps

**Frontend, with the backend frozen.** Stages 1, 2 and 3 are committed (`docs/DECISIONS.md` sections M, N and O; verification in section 13); only the status-wording documentation edits made after them are uncommitted, and nothing has been pushed. Because Stages 2 and 3 overlap in several files they were committed together as one frontend milestone (O18). Stage 4 (dashboard) is committed (`b783cd7`, section P). Stage 5 (Explore Jobs) is committed (`6bb4831`, section Q; verification in section 13, including the browser check Stage 4 still owed). Stage 6 (Bookmarks and Application Tracker) is implemented and committed (section R; verification in section 13). Do not start Stage 7 (My Contributions) without the user's approval: plan it first, as `docs/FRONTEND_ROADMAP.md` describes. Stage 6 inherits: `applications-api.ts` (create and delete only), `applicationKeys`, `useSaveJob`, the "Open in tracker" link to add next to the status tab in `SaveButton`, the lane look for the board, and the rule that every change invalidates `['jobs']`, `['applications']` and `['dashboard']`. The backend contract the frontend consumes is `docs/API.md`.

**Housekeeping that needs the user:**
1. ~~Review and commit the uncommitted test files and documentation~~ Done 2026-12-16 (`ca33fcd`, `18ae628`, `1252081`, `242b86a`). Nothing has been pushed; pushing is the user's decision (local `main` is 19 commits ahead of `origin/main`).
2. The Gemini key: the user decided on 2026-12-15 to leave it as it is (it was shown in the chat earlier that day). It lives only in the git-ignored `server/.env`, which the assistant never reads. **Since 2026-12-21 the application no longer reads it (AA); replacing it in Google AI Studio before deploying is still recommended.**
3. Running the backend locally for frontend work: `docker compose up -d redis` (repository root, only needed for extraction), then in `server/`: `npm run dev` (API) and `npm run dev:worker` (worker). Both need `server/.env` (see section 12). Real Google sign-in additionally needs the Google Cloud setup in `docs/KNOWN_ISSUES.md` §5. **As of 2026-12-16 the user reports that the Google OAuth client is created and that `MONGODB_URI`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `SESSION_SECRET` are in `server/.env`** (the assistant never read the file and did not start the backend, so none of it is verified). Real sign-in remains **unverified** until it is run once, with the user's go-ahead because the backend connects to their Atlas database.
4. Stages 2 (authentication) and 3 (shell and design system) are implemented and committed. Stage 4 is committed (`b783cd7`); Stage 5 is committed (`6bb4831`, section Q); Stage 6 is committed (section R); Stage 7 is built (section S); Stage 8 is committed (`8e0b44f`, section T; the posting-address field of the review form is an open item, T5). The real Google sign-in run is still pending and needs the user's go-ahead (it connects to their Atlas database); before it, the user should confirm that the consent screen is in testing mode with their Google account as a test user, that their IP is in the Atlas Network Access list, and that `GOOGLE_CALLBACK_URL` is unset or exactly `http://localhost:5000/api/auth/google/callback`. Stages 1, 2 and 3 are committed (`84f2378`, `a00629b`, `1252081`, `242b86a`) and so are the two server test files (`ca33fcd`); only the status-wording documentation edits made afterwards are uncommitted (section 2).

**Backend work intentionally deferred to final integration and deployment** (`docs/DECISIONS.md` L1): coverage tool and baseline; start-up and shutdown tests (with a small `server.ts` refactor); the flaky-test investigation (modes A-D); Atlas, production-mode and real-Google verification; re-running the opt-in integration suites; global rate limiting; the cross-site cookie decision (`docs/KNOWN_ISSUES.md` §3); worker hosting (needs Chromium, Redis and MongoDB access).
