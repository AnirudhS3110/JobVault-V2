# JobVault — Decision Log

Records decisions made so far. Each entry notes **who decided / where it is recorded** and the **reason, where one is known**. If no reason was recorded, the entry says so rather than guessing.

Source legend:

- **Docs** — stated in `CLAUDE.md` or `docs/*.md` (the agreed source of truth).
- **User** — chosen by the user in conversation.
- **Assistant (approved)** — proposed by Claude and explicitly approved by the user.
- **Assistant** — an implementation detail chosen by Claude within the approved plan; not separately reviewed.

Per `CLAUDE.md`, changing a Docs-sourced decision requires explaining why and asking first.

---

## A. Stack and architecture

### A1. TypeScript stack: Node.js, Express, MongoDB/Mongoose, React
- **Source:** Docs (`CLAUDE.md` Technology Stack).
- **Detail:** Backend: Node.js, Express, TypeScript, MongoDB Atlas, Mongoose, Zod, Passport (Google OpenID Connect), Redis + BullMQ, Playwright, Gemini (optional), Vitest + Supertest. Frontend: React, Vite, TypeScript, Tailwind, shadcn/ui, TanStack Query, React Hook Form, Zod, Axios.
- **Reason:** not recorded in the docs.
- **Status (updated 2026-12-15):** the whole backend is implemented (foundation, authentication, jobs, applications, extraction, dashboard; `docs/PROJECT_STATUS.md`). The frontend has not been started: `client/` is the unmodified Vite template, and the TanStack Query and shadcn/ui parts of this stack are not installed yet.

### A2. Feature-oriented architecture with layered responsibilities
- **Source:** Docs (`CLAUDE.md`, `docs/ARCHITECTURE.md` §1, §3, §4).
- **Detail:** `server/src/modules/<feature>/` with routes → middleware → controller → service → (repository where useful) → Mongoose model; Zod validators per feature. Controllers stay thin; business logic lives in services. Repositories only where they add real value.
- **Reason (Docs):** separation of HTTP, validation, business logic and persistence; avoid unnecessary abstractions.
- **Applied (updated 2026-12-15):** every backend module follows it (`health`, `auth`, `jobs`, `applications`, `dashboard`, `extraction`). No repository layer was needed anywhere (H9).

### A3. Separate extraction worker, communicating via BullMQ/Redis; polling in V1
- **Source:** Docs (`CLAUDE.md`, `docs/ARCHITECTURE.md` §2, §5, §8).
- **Detail:** the worker runs as its own process (entry `src/workers/extraction.worker.ts`), never inside an API request. The frontend polls extraction status; no WebSockets in V1. A Job is never auto-published when extraction finishes; the user must confirm.
- **Reason (Docs):** user verification is required before an extracted job is published; WebSockets are out of V1 scope.
- **Status (updated 2026-12-15):** implemented (section J). Never run on a deployed host.
- **Superseded in part (2026-12-21):** progress is now pushed with Server-Sent Events and polling is the fallback (section Z). WebSockets are still not used.

### A4. Job data and application tracking kept separate
- **Source:** Docs (`CLAUDE.md`, `docs/DATABASE.md`, `docs/PRD.md`).
- **Detail:** a shared `Job` never stores an individual user's status; per-user tracking lives in `Application` with a unique `(userId, jobId)` index.
- **Status:** implemented in the Applications milestone (section I).

### A5. Visibility: PUBLIC and PRIVATE only in V1
- **Source:** Docs (`docs/PRD.md` §3.4, `docs/DATABASE.md` §6–§7).
- **Detail:** COMMUNITY visibility and Community collections are V2; do not implement in V1. Jobs use soft delete (`deletedAt`).

### A6. Backend-first, incremental delivery with approval gates
- **Source:** Docs (`CLAUDE.md` Development Workflow and Current Development Priority) and User.
- **Detail:** order is foundation → auth → jobs → bookmarks/applications → worker → dashboard/testing → frontend. For each feature: present a plan, wait for approval, implement in small steps, add tests, run checks, report honestly. The user explicitly requires approval before moving to the next major feature.

---

## B. Project setup

### B1. Backend directory is `server/` (lowercase)
- **Source:** User (asked to rename `Server/` to `server/`, consistent with docs).
- **Reason:** docs (`docs/ARCHITECTURE.md` §4) and the user's instructions say `server/`. The directory was originally created as `Server/`.
- **How:** renamed with `git mv` via a temporary name so Git recorded a rename on Windows.
- **Gotcha:** a stale Vitest cache (`server/node_modules/.vite`) still referred to the old path after the rename and made tests fail until deleted.

### B2. ESM with `NodeNext`
- **Source:** User (kept the `"type": "module"` they had set; chose ESM when asked).
- **Reason:** matches the user's existing `package.json` edit and the client, per the option presented. No further reason recorded.
- **Consequence:** relative imports end in `.js`; `tsx` runs dev, `tsc` builds to `dist/`, `node dist/server.js` runs production.

### B3. Strict TypeScript settings
- **Source:** Assistant (approved plan), following `CLAUDE.md` ("explicit types, avoid `any`").
- **Detail:** `strict`, `noUncheckedIndexedAccess`, `noImplicitOverride`, `noImplicitReturns`, `noUnusedLocals`, `noUnusedParameters`, `verbatimModuleSyntax`, `forceConsistentCasingInFileNames`, `types: ["node"]`. `tsconfig.build.json` excludes tests and `src/test`.

### B4. TypeScript pinned to `~6.0.3` (not 7.x)
- **Source:** Assistant, flagged to the user.
- **Reason:** `typescript-eslint` 8.76 declares a peer range of `>=4.8.4 <6.1.0`; `npm install` refused TypeScript 7.0.2 alongside it. The client already uses `~6.0.3`.
- **Revisit when:** typescript-eslint supports TypeScript 7.

### B5. Removed out-of-scope dependencies
- **Source:** User (chose "remove out-of-scope ones").
- **Detail:** removed `playwright`, `bcryptjs`, `jsonwebtoken`, `express-rate-limit`, `@types/jsonwebtoken`. Re-add when their module needs them (Playwright with extraction; a rate limiter if/when decided). `bcryptjs` has no use because V1 has no passwords (`docs/PRD.md` §3.1). (Update 2026-12-15: Playwright was re-added with extraction; a rate limiter has not been, and global rate limiting is frozen, L1.)

### B6. Request logging with morgan
- **Source:** User (chose morgan over pino).
- **Reason:** simple, small, matches "basic" request logging. Format `combined` in production, `dev` otherwise, off in tests. There is no structured/JSON logging yet.

### B7. ESLint with type-aware `typescript-eslint`
- **Source:** User asked for ESLint; configuration is Assistant.
- **Detail:** `server/eslint.config.js` applies `recommendedTypeChecked` to `src/**/*.ts` and additionally errors on `no-explicit-any`, `no-floating-promises`, `no-misused-promises`, `consistent-type-imports`. Reason for the extra rules: `CLAUDE.md` says to avoid `any` and not to silently ignore errors.

### B8. Environment configuration validated with Zod
- **Source:** Assistant (approved plan); requirement from `CLAUDE.md` (secrets in env vars, provide `.env.example`).
- **Detail:** `server/src/config/env.ts` parses `process.env`, throws an `Error` listing the invalid variables when first imported (the process then exits through the uncaught exception; there is no `process.exit` call), and exports a frozen `env`. Secrets are required with no defaults. `MONGODB_URI` was optional in the foundation step and became required once auth needed the database.

### B9. No empty placeholder folders
- **Source:** Assistant (approved plan).
- **Reason:** avoid over-engineering (`CLAUDE.md`); folders are added with their features.

### B10. Commits
- **Source:** Docs (`CLAUDE.md` Git Standards) and User.
- **Detail:** conventional commits (`feat:`, `fix:`, `refactor:`, `test:`, `docs:`, `chore:`), focused. Claude commits only when asked. The commit history is listed in `docs/PROJECT_STATUS.md` §2.
- **No `Co-Authored-By` trailer:** the user asked that commits not carry one. The first three commits (`c614766`, `64bc4d0`, `ffafe34`) were made before this request and do have it; `7685d6d` and later do not. Reason not recorded beyond the user's preference.
- **Split:** the user chose to keep authentication source and tests (`feat:`) separate from documentation (`docs:`), and to keep the already-committed foundation separate.

---

## C. API conventions

### C1. Response envelope
- **Source:** Assistant (approved) — proposed because `docs/API.md` was empty; the user accepted it and asked for it to be documented.
- **Detail:** success `{ "success": true, "data": ... }`; error `{ "success": false, "error": { "code", "message", "details?" } }`. Clients branch on `code`. Documented in `docs/API.md`.
- **Exception:** the Google callback returns browser redirects, not JSON.

### C2. Centralized error handling
- **Source:** Docs (`CLAUDE.md`); implementation Assistant (approved plan).
- **Detail:** `server/src/middlewares/error.middleware.ts` maps `AppError` to its status/code, `ZodError` to 400 `VALIDATION_ERROR`, bad JSON to 400 `INVALID_JSON`, oversized bodies to 413, and everything else to 500 `INTERNAL_SERVER_ERROR` with a generic message. Internal details are logged server-side and never returned. Express 5 forwards async errors, so no async wrapper exists.

### C3. REST, `/api` base path, health endpoint
- **Source:** Docs (REST communication) and User (`GET /api/health` required in the foundation step).

### C4. Security headers and CORS
- **Source:** Assistant (approved plan), from `docs/ARCHITECTURE.md` §9 ("restrict CORS to trusted origins").
- **Detail:** `helmet()`; CORS allows only `CLIENT_URL` with credentials; `x-powered-by` disabled; JSON body limit 1 MB (value chosen by the Assistant, no recorded reason beyond a conservative default).

---

## D. Authentication and sessions

### D1. Google sign-in only; no username/password
- **Source:** Docs (`docs/PRD.md` §3.1).

### D2. Passport.js with Google OpenID Connect via `passport-openidconnect`
- **Source:** Docs require Passport with Google OpenID Connect; the specific package was **User** (chose `passport-openidconnect` over `passport-google-oauth20`).
- **Reason (as presented when chosen):** real OIDC against Google's issuer, with state and nonce handled; matches the documented "OpenID Connect" wording. `passport-google-oauth20` is OAuth 2.0 and would deviate slightly from the wording.
- **Implementation choices (Assistant):**
  - Verify callback takes 5 arguments so the library skips the userinfo request and passes the ID token. The library checks issuer, audience, expiry, `state` and `nonce`; the application decodes the token payload and validates `sub`, `email`, `email_verified`, `name`, `picture` with Zod. The token's signature is not verified by the application because it is received directly from Google's token endpoint over TLS (the library documents that the signature checks are out of its scope).
  - `nonce` is enabled explicitly (it is opt-in in this library).
  - Scope `profile email`.

### D3. Server-side sessions: `express-session` + `connect-mongo`
- **Source:** User (chose it over a signed JWT cookie and over a Redis session store).
- **Reason (as presented when chosen):** server-side sessions let logout truly invalidate a session; the cookie holds only an opaque ID; fits Passport's standard session flow; no new infrastructure. A JWT cookie cannot revoke tokens before expiry without extra work. A Redis store would bring Redis in earlier than planned (`CLAUDE.md` schedules Redis with BullMQ).
- **Detail:** `server/src/config/session.ts`. Sessions live in the `sessions` collection in the same MongoDB database.

### D4. Cookie: HTTP-only, `SameSite=Lax`, `Secure` in production, 7 days
- **Source:** Docs require secure, HTTP-only cookies (`CLAUDE.md`); the specific attributes were **Assistant (approved plan)**.
- **Reason:** no reason was recorded for the specific attributes (`Lax`, 7 days); they were part of the plan the user approved. For context only (not a recorded rationale): `Lax` is the common default that still sends the cookie on top-level navigations such as the redirect back from Google, and `POST` logout (D5) relies on it for CSRF resistance.
- **Caveat:** `SameSite=Lax` may not work if the production frontend and API end up on different registrable domains; see `docs/KNOWN_ISSUES.md`.

### D5. Logout is `POST /api/auth/logout`, public and idempotent
- **Source:** Assistant (approved plan).
- **Reason:** `POST` prevents a cross-site link or image from logging a user out; idempotent so repeated or signed-out calls succeed.

### D6. Identity rules
- **Source:** Assistant (approved plan), supporting `docs/DATABASE.md` and `CLAUDE.md` security rules.
- **Detail:** users are identified by Google account ID (`sub` → `googleId`), not by email; unverified Google emails are rejected (403 `EMAIL_NOT_VERIFIED`); a different Google account with an already-registered email is rejected (409 `EMAIL_ALREADY_REGISTERED`); name, email and picture are not refreshed on later logins (kept minimal; no recorded product requirement).
- **`req.user`:** always derived from the session, never from client input (`CLAUDE.md`). Only the user ID is stored in the session; the user is reloaded from MongoDB on each request, so a deleted user's session becomes invalid.

### D7. Failed sign-in redirects instead of returning JSON
- **Source:** Assistant (approved plan).
- **Reason:** the callback is a browser navigation; the user is sent to `CLIENT_URL/login?error=auth_failed`. No `returnTo` handling: successful login always redirects to `CLIENT_URL`.

### D8. Server connects to MongoDB before listening
- **Source:** Assistant (approved plan).
- **Detail:** `server.ts` connects first and exits on failure; `createApp()` requires an established Mongoose connection because the session store uses its client. `/api/health` does not check the database.

### D9. Profile endpoint scope
- **Source:** Assistant (approved plan).
- **Detail:** only `GET /api/auth/me`; `docs/PRD.md` mentions a "basic user profile" without defining editing, so editing was deferred.

---

## E. Database

### E1. MongoDB Atlas with Mongoose
- **Source:** Docs (`CLAUDE.md`, `docs/DATABASE.md`).
- **Detail:** connection utility `server/src/config/database.ts`; connection string from `MONGODB_URI`. No Atlas cluster has been connected yet by the assistant; only the user can supply the URI.

### E2. User model
- **Source:** Docs (`docs/DATABASE.md` §1); additions Assistant.
- **Detail:** fields `googleId` (unique), `email` (unique, lowercased, trimmed), `name`, `profilePicture` (nullable), timestamps. See `docs/PROJECT_STATUS.md` §8.

### E3. Unique indexes rely on Mongoose index building
- **Source:** Assistant.
- **Detail:** unique indexes are declared in the schema. Tests call `User.init()` / `Job.init()` before relying on them; `server/src/server.ts` awaits `Job.init()` before listening (H10). `autoIndex` is left at Mongoose's default.

---

## F. Testing

### F1. Vitest + Supertest + `mongodb-memory-server`
- **Source:** Docs name Vitest and Supertest; `mongodb-memory-server` was **User** (chosen over mocking the model layer or a separate Atlas test database).
- **Reason (as presented when chosen):** tests exercise the real Mongoose schema, unique indexes and the real session store without network dependency on Atlas. Cost: a MongoDB binary (about 880 MB) is downloaded into `server/node_modules/.cache` on the first run.
- **Detail:** each test file starts its own in-memory server (`server/src/test/database.ts`); non-secret test env values are set in `server/src/test/setup-env.ts`; `hookTimeout` is 120 s for the first download.

### F2. A fake Passport strategy stands in for Google in flow tests
- **Source:** Assistant.
- **Reason:** the real Google round trip cannot be automated. The fake feeds an ID token into the real `authenticateGoogleUser()`, so claim validation, user creation, session login, `/me` and logout run for real. The real strategy is tested separately only for its outbound redirect and failure handling.

---

## G. Security rules carried forward (from `CLAUDE.md`)

Not yet exercised, but binding on upcoming work:

- Derive the authenticated user from the session; enforce ownership and visibility on every resource.
- Validate all external input with Zod.
- Validate URLs before passing them to Playwright; prevent SSRF (block localhost, private IP ranges, unsafe redirects); apply timeouts and resource limits; never bypass authentication barriers, CAPTCHAs or access restrictions.
- Never hardcode or log secrets; never expose API keys to the frontend.
- Missing or uncertain extracted information stays `null`; never invent it (`docs/PRD.md`, `docs/ARCHITECTURE.md` §6).
- Do not display fabricated percentage progress for extraction (`docs/ARCHITECTURE.md` §5).

---

## H. Jobs module

### H1. Scope: manual job management only
- **Source:** Docs (`CLAUDE.md` priority 3) and User (approved plan, 2026-12-15).
- **Detail:** create, read, edit, soft delete, Explore and My Contributions. No bookmarks/applications, extraction, dashboard or frontend. Manual entry stays available as the fallback required by `docs/PRD.md` §3.2.

### H2. Endpoints, pagination and response shape
- **Source:** Assistant (approved plan).
- **Detail:** `POST/GET /api/jobs`, `GET /api/jobs/mine`, `GET/PATCH/DELETE /api/jobs/:id` (contracts in `docs/API.md`). Lists use `page`/`limit` (default 20, max 50) and return `pagination { page, limit, total, totalPages }`; sort is `createdAt` desc then `_id` desc so pages are stable. List items omit `description`; the detail endpoint returns it.
- **Reason:** page/limit is the simplest for a V1 list UI and gives a total; the cursor alternative was not chosen. Omitting `description` keeps list payloads small (up to 20,000 characters each). The 20/50 numbers have no recorded reason beyond being conservative defaults.

### H3. Keyword search is a case-insensitive substring match, not a text index
- **Source:** User (chose it over a MongoDB `$text` index when asked).
- **Reason (as presented):** partial words ("eng" finds "Engineer") and terms like `C++` work, which suits a search box. `$text` is indexed but matches whole words only and tokenises punctuation away.
- **Cost:** no index can serve the regex, so a search scans the matching PUBLIC (or own) jobs. Acceptable for hundreds to low thousands of jobs; see `docs/KNOWN_ISSUES.md`.
- **Detail (Assistant):** the query is split on whitespace (first 5 terms); every term must match in at least one of `title`, `company`, `location`, `skills`, `description`; every term is regex-escaped, so user input is never interpreted as a pattern.

### H4. Free-form text for `employmentType`, `experience`, `salary`, `internshipDuration`
- **Source:** User (chose a free-form string over a fixed enum), consistent with `docs/DATABASE.md` §2.
- **Reason (as presented):** extracted page text is messy and values must never be invented; an enum would force mapping or dropping real values. Cost: no consistent values to filter on; advanced filtering is out of V1 scope.
- **Cost changed (section AE, 2026-12-22):** Explore filtering now derives internal `facets` from this free text on every write; the stored free text is still what users see and nothing is dropped or replaced. The earlier cost "no consistent values to filter on" no longer applies, though parsing can only read facts the text states (missing or unclear facts stay null).
- **Detail (Assistant):** trimmed, length-capped (see `docs/API.md`), empty string stored as `null`.

### H5. The creator may change `visibility` when editing
- **Source:** User.
- **Detail:** `PATCH` accepts `visibility`. Making a job PRIVATE, or deleting it, hides it from Explore and from everyone but the creator at once.
- **Resolved in the Applications milestone:** a user who already tracks that job keeps their record and sees "hidden by the poster", with no job content (I1).

### H6. Creator shown as name and picture, plus `isOwner`
- **Source:** User (chose name and picture over an `isOwner`-only response).
- **Detail:** `createdBy: { name, profilePicture }`, or `null` if the account no longer exists. Email, Google id, user id and `deletedAt` are never returned. `isOwner` lets the frontend decide whether to show Edit/Delete. Consequence: every signed-in user can see the Google display name and photo of anyone who publishes a PUBLIC job (also shown on that user's own PRIVATE jobs only to them).

### H7. Visibility and ownership rules
- **Source:** Docs (`docs/DATABASE.md` §6, `docs/PRD.md` §3.4); status codes Assistant (approved plan).
- **Detail:** enforced in `jobs.service.ts`; every query includes `deletedAt: null`. A job the caller may not see is `404`, never `403`, so private jobs do not reveal their existence. `403 FORBIDDEN` is used only on `PATCH`/`DELETE` when the job is PUBLIC (visible) but not the caller's. The write itself filters on `{ _id, createdBy, deletedAt: null }`, so a concurrent delete or ownership change cannot slip past the earlier check. Soft-deleted jobs are `404` even for their creator.
- **Authentication:** all job routes require a session (`docs/PRD.md` §3.4: PUBLIC means visible to authenticated users).
- **Unchanged by the Applications milestone:** holding an Application never makes a job visible (I1).

### H8. Input validation rules
- **Source:** Assistant (approved plan).
- **Detail:** request bodies are `strict` (unknown keys, including `createdBy` and `deletedAt`, are rejected: no mass assignment). `visibility` **defaults to PRIVATE** when omitted so nothing is published by accident. URLs must be `http`/`https`, at most 2048 characters, without embedded credentials; the check is syntactic only because nothing is fetched until extraction exists (SSRF protection belongs there). `closingDate` accepts `YYYY-MM-DD` or an ISO datetime and may be in the past. Skills are de-duplicated case-insensitively. A malformed `:id` is `400`. Length limits are listed in `docs/API.md`; they have no recorded reason beyond being generous defaults.

### H9. No repository layer for jobs
- **Source:** Assistant (approved plan).
- **Reason:** `docs/ARCHITECTURE.md` §3 says repositories only "where useful"; the queries are few and live next to the rules that use them, as in auth.

### H10. Indexes built at startup
- **Source:** Assistant (approved plan).
- **Detail:** `server.ts` awaits `Job.init()` after connecting and before listening, so the Explore and My Contributions indexes exist before traffic. This touches `server.ts`, which the plan called out.

### H11. Shared test sign-in helper
- **Source:** Assistant (approved plan).
- **Detail:** the fake Google strategy moved from `auth.flow.test.ts` to `server/src/test/auth.ts` (`registerFakeGoogleStrategy`, `loginAgent`) so the Jobs tests can hold real sessions for several users. Same constraint as before (`docs/KNOWN_ISSUES.md` §2.3): call it only from test files that do not exercise the real strategy.

### H12. `visibility` defaults to PRIVATE on create
- **Source:** Assistant (approved plan; part of the plan the user approved, not separately asked).
- **Reason:** `docs/PRD.md` §3.2 requires user verification before publishing, and `docs/PRD.md` §3.4 makes PRIVATE the restrictive option. If a client omits the field, the safe outcome is that nothing becomes public by accident. The field is still accepted as `PUBLIC` or `PRIVATE`.
- **Where:** `createJobSchema` in `server/src/modules/jobs/jobs.validation.ts`; tested in `jobs.validation.test.ts`, `jobs.service.test.ts` and `jobs.routes.test.ts`. `PATCH` has no default (absent means unchanged).
- **Consequence:** the future extraction-confirm step must send `visibility` explicitly if it wants a PUBLIC job.

### H13. Soft deletion via `deletedAt`
- **Source:** Docs (`docs/DATABASE.md` §2 field `deletedAt`, §6 "deleting or removing a job must not accidentally expose private data"); behavior Assistant (approved plan).
- **Detail:** `DELETE /api/jobs/:id` sets `deletedAt = now`; the document is kept. Every read and write query in `server/src/modules/jobs/jobs.service.ts` filters on `deletedAt: null`, so a deleted job is `404` for everyone, including its creator, and a second delete is also `404`. `deletedAt` is never serialized. There is no restore, purge or retention policy (`docs/KNOWN_ISSUES.md`). The filter is applied explicitly in each query rather than through Mongoose middleware, so it is visible where it matters.
- **Extended (I2):** `DELETE` now also stores a `deletionReason`.
- **Reason:** the docs specify `deletedAt` and the privacy rule above but record no further rationale. For context only (not a recorded reason): `Application` records will reference jobs by id (`docs/DATABASE.md` §3), and keeping the document avoids dangling references.

### H14. HTTP conventions for the jobs endpoints
- **Source:** Assistant (approved plan).
- **Detail:**
  - `PATCH` (partial update), not `PUT`: clients send only changed fields and an empty body is `400`.
  - `DELETE` responds `200 { data: { deleted: true } }` rather than `204`, matching the logout response and the always-JSON envelope (`docs/DECISIONS.md` C1).
  - `GET /api/jobs/mine` is a sub-path of `/api/jobs` and is registered before `/:id`; a test guards the ordering.
  - A malformed `:id` is `400 VALIDATION_ERROR`; a well-formed unknown id is `404`.
  - The caller is read from `req.user` by `currentUserId()` in `server/src/modules/jobs/jobs.controller.ts`; request bodies and URLs never carry a user id (`CLAUDE.md` security rules).
  - Controllers parse with Zod and call the service; the `ZodError` is mapped to `400` by the existing error handler. There is no separate validation middleware.

### H15. Jobs were delivered as two local commits, with no trailer
- **Source:** User.
- **Detail:** `3e9fb1b feat: implement jobs module` (code, tests, shared test helper, `app.ts`/`server.ts` integration) and `b79d738 docs: document jobs module`, following the same code/docs split as authentication (`docs/DECISIONS.md` B10). No `Co-Authored-By` trailer; nothing pushed.

---

## I. Applications module (bookmarks and tracking)

### I0. The Application is user-specific; the Job is shared
- **Source:** Docs (`CLAUDE.md` architecture principles, `docs/PRD.md` §3.6 and §7, `docs/DATABASE.md` §3 and §6); implementation Assistant (approved plan).
- **Detail:** per-user progress lives only in the `applications` collection (`server/src/modules/applications/application.model.ts`): `userId`, `jobId`, `status`, `savedAt`, `appliedAt`, `statusUpdatedAt`, `notes`, timestamps. A **unique compound index on `(userId, jobId)`** allows at most one record per user and job and lets many users track the same job independently. Bookmarking creates the record with status `SAVED` (the model default; `savedAt` and `statusUpdatedAt` start equal). The supported statuses are `SAVED`, `APPLIED`, `ASSESSMENT`, `INTERVIEW`, `OFFER`, `REJECTED`, `WITHDRAWN`. The `jobs` collection never stores a status, notes or any per-user data; a test checks this. The only per-user value in a Job response is the computed `application` summary (I4), which is not stored.
- **Not done on purpose:** no `Application` field for dates other than `appliedAt` and no status history, because `docs/DATABASE.md` §3 defines none.

### I1. A tracked job the creator withdraws: the record stays, the job content does not
- **Source:** User (planning discussion, 2026-12-15). The user first proposed letting existing trackers keep reading a job made PRIVATE, then chose **not** to amend the documented rule, so `docs/PRD.md` §3.4 and `docs/DATABASE.md` §6 ("PRIVATE is visible only to the creator") are unchanged.
- **There is no visibility exception.** The alternative the user first proposed (users who already track a job made PRIVATE keep reading its details, losing access when they un-bookmark) was considered and **rejected**: it would have changed the agreed rule in `docs/PRD.md` §3.4 and `docs/DATABASE.md` §6. The two creator actions the user described map to existing behavior instead: "posted by mistake or no longer public" is `PATCH visibility: PRIVATE` (the job leaves Explore at once and only the creator can see it; trackers get `HIDDEN_BY_POSTER`), and "fake or misleading" is `DELETE ?reason=FAKE_OR_MISLEADING` (soft delete; trackers get `REMOVED` with that reason). A soft-deleted job can never be read, bookmarked or reached by any user, including through a tracker's record.
- **Detail:** an Application is never deleted or hidden because its job was made PRIVATE or soft-deleted. Its owner keeps status, notes and dates and sees `availability`: `AVAILABLE`, `HIDDEN_BY_POSTER` (job is PRIVATE and not theirs) or `REMOVED` (soft-deleted, with the stored reason). For the last two `job` is `null`: no title, company or any other content. Holding an Application grants no access to a job; `getJob`, Explore and the creator rules are untouched. A hidden job becomes `AVAILABLE` again if its creator makes it PUBLIC; a removed job never does.
- **Reason:** the user wanted trackers to learn that the posting was withdrawn without exposing a job its creator hid, and to keep their application history. A snapshot of title and company was offered and declined because it would retain text the creator withdrew and add fields to the agreed schema.
- **Cost (accepted):** a card for a hidden or removed job cannot be recognised except from the user's own notes.

### I2. The creator states why a job is deleted
- **Source:** User (chose `DELETE ?reason=`); Assistant (approved plan) for the details.
- **Detail:** `DELETE /api/jobs/:id?reason=FAKE_OR_MISLEADING|REMOVED_BY_CREATOR`; omitting `reason` stores `REMOVED_BY_CREATOR`, so existing clients are unaffected. "Posted by mistake or no longer public" is the existing `PATCH visibility: PRIVATE`. The reason is stored in the new nullable `Job.deletionReason`, set with `deletedAt` and never changed. This is the only schema addition to Job; it is the creator's own claim and there is no moderation. Alternatives not chosen: a separate `POST /withdraw` endpoint, and making `reason` mandatory (a breaking change).

### I3. `/api/applications` resource; bookmarking is `POST /api/applications { jobId }`
- **Source:** User (chose it over `PUT /api/jobs/:id/bookmark`).
- **Detail:** list, read, update and delete live under `/api/applications`, keyed by application id, in `server/src/modules/applications/` (same layout as `modules/jobs`). Contracts are in `docs/API.md`.

### I4. Job views carry the caller's own `application` summary
- **Source:** User (chose the additive field over leaving Jobs untouched).
- **Detail:** every job object from the Jobs endpoints has `application: { id, status } | null`, loaded for the viewer in one indexed query per page. The stored Job still never holds a status; `docs/API.md` was reworded accordingly. Application-embedded jobs reuse the same view with the summary already in hand (no extra query).

### I5. Un-bookmarking is a hard delete, allowed at any status
- **Source:** User (chose it over "only while SAVED").
- **Detail:** `DELETE /api/applications/:id` removes the caller's own record whatever its status. Users who want history keep it by choosing `WITHDRAWN`. It does not restore access to a PRIVATE job, and a user can clear the card of a removed job.

### I6. Ownership: an application is private to its user
- **Source:** Docs (`CLAUDE.md` security rules, `docs/PRD.md` §7); status codes Assistant (approved plan).
- **Detail:** every query filters on the session user; another user's record is `404`, never `403`. Request bodies never carry `userId`; bodies are strict, so `userId`, `jobId` (on update), `savedAt` and timestamps are rejected. Bookmarking calls `getJob` first, so it cannot reveal or probe a job the user cannot see; it also means a deleted job can never be bookmarked again. Updates stay allowed whatever the job's availability.

### I7. Status, notes and date rules
- **Source:** Assistant (approved plan; not separately reviewed beyond the plan).
- **Detail:** any status may change to any other (a Kanban drag); `statusUpdatedAt` moves only on a real change; the first move to `APPLIED` with no `appliedAt` stamps it, an explicit `appliedAt` wins and `null` clears it, moving back to `SAVED` keeps it; no future-date check. Notes: trimmed, at most 5000 characters, empty stored as `null`. `appliedAt` is the only user date because `docs/DATABASE.md` §3 defines no other; interview or offer dates would need a schema change. The tracker list is sorted `statusUpdatedAt` desc then `_id`, 50 per page by default and 100 at most (a Kanban board wants more per page than Explore). The 5000, 50 and 100 have no recorded reason beyond being generous defaults.

### I8. Bookmarking is one atomic, idempotent upsert
- **Source:** Assistant (approved plan).
- **Detail:** `updateOne` with `$setOnInsert` and the unique `(userId, jobId)` index, so double clicks and concurrent requests create one record. Timestamps are written by hand so a repeat save does not change `updatedAt`. First save `201`, repeat `200` with the existing record unchanged. A save that races a creator making the job PRIVATE just leaves a record that shows `HIDDEN_BY_POSTER`; no content leaks, so no extra locking.

### I9. One index beyond `docs/DATABASE.md`
- **Source:** Assistant (approved plan).
- **Detail:** `(userId, statusUpdatedAt desc, _id desc)` for the tracker list, in addition to the required unique `(userId, jobId)`. Both are built by `Application.init()` before the server listens (`server.ts`).

### I10. Small refactors in Jobs
- **Source:** Assistant (approved plan).
- **Detail:** `jobs.service.ts` exports `resolveTrackedJobs` (one batched read of what a viewer sees for the jobs they track; it loads content only for jobs the viewer may see and only `deletedAt` and `deletionReason` for the rest), so the Applications service never builds job views itself. `jobs.validation.ts` exports the existing date schema (renamed `nullableDateField`) so `appliedAt` and `closingDate` share one rule. `jobs.service.ts` now imports the Application model (a model-only dependency; `applications.service.ts` imports `jobs.service.ts`, so there is no cycle).

---

## J. Extraction milestone (decided in planning, implemented 2026-12-15)

These decisions were agreed before any extraction code was written, so the implementation could be checked against them. They are now implemented; where building it changed how a decision is carried out, that is recorded under **J10** at the end of this section. `docs/PROJECT_STATUS.md` says exactly what was verified and how.

### J1. Restricted sites: LinkedIn is not extracted automatically in V1
- **Amended 2026-12-18 by section Y (User):** still the default, but `LINKEDIN_EXTRACTION_ENABLED` now admits LinkedIn job and post pages through Crawl4AI.
- **Source:** User (2026-12-15).
- **Detail:**
  - A URL on `linkedin.com` or any of its subdomains is rejected before anything is created: the API answers `422 SITE_RESTRICTED`, creates no `ExtractionTask`, queues nothing and never starts a browser. The message says automatic extraction is unavailable for that site and points the user to manual entry.
  - `lnkd.in` (LinkedIn's short-link domain) is in the built-in list as well. **That one is an Assistant addition**, not separately requested; remove it if unwanted.
  - The built-in list cannot be shortened by configuration. `EXTRACTION_BLOCKED_DOMAINS` can only add domains.
  - The denylist is checked at API submit, again when the worker starts the task, on every browser request (a main-frame request or redirect to a denylisted host fails the task `SITE_RESTRICTED`; a denylisted subresource is silently aborted) and on the final URL.
  - Manual entry is independent of extraction: `POST /api/jobs` accepts a LinkedIn `sourceUrl` because nothing is fetched from it.
- **Reason:** LinkedIn's `robots.txt` (first lines read on 2026-12-15) says automated access without LinkedIn's express permission is strictly prohibited. During planning, before this decision, two plain unauthenticated requests were made to the user-supplied job URL to learn whether it was public (the second returned an empty body, cause unknown), and `robots.txt` was read once. No cookies, no Playwright, no further requests. Which job fields could be extracted reliably was deliberately not established.
- **Rule:** do not weaken this to improve extraction coverage.

### J2. robots.txt is respected for every other site; failure to establish permission fails closed
- **Amended 2026-12-18 and 2026-12-22 by section Y (User):** this governs the polite reader, which opens pages only while `CHROME_READER_ENABLED` is off (Y9). With `CRAWL4AI_ENABLED`, a page robots.txt does not allow is read by the fallback instead, which also does not use the honest user agent.
- **Source:** User; mechanics Assistant (approved).
- **Detail:** before the worker opens a page it reads `robots.txt` for the page's origin, for the first URL and for every main-frame redirect hop (a disallowed iframe navigation is only aborted). Matching follows RFC 9309: `User-agent` groups with our token `JobVaultBot` (else `*`), `Allow`/`Disallow`, `*` and `$`, longest match wins, `Allow` wins a tie. Our own small parser, so the fail-closed rules stay under our control.
  - `200` and parsed: apply the rules.
  - `404` or `410`: no `robots.txt` exists, so no restriction (RFC 9309). **Treated as approved** by the user's instruction to keep the other proposed decisions unchanged; reopen if wanted.
  - **Everything else fails closed with `SITE_RESTRICTED`:** `401`/`403`, `429`/`5xx`, timeout, network error, oversize, an HTML or unparseable body, a failed address check on the `robots.txt` fetch itself.
  - Both `http` and `https` origins are supported identically: one shared pinned DNS lookup (all addresses must be public, connection only to the validated IP), the same redirect revalidation (at most 3 hops), 5 s timeout, 512 KiB cap, `text/*` only.
  - Successful parses are cached in memory per worker for 1 hour (at most 500 origins); failures are never cached.
  - The worker uses an honest user-agent (`JobVaultBot/1.0`); no spoofing, cookies, stealth tooling or CAPTCHA solving. `Crawl-delay` is not individually honoured (`docs/KNOWN_ISSUES.md`); one page load per task plus a global worker rate limit apply.

### J3. Process and database boundary between the API and the worker
- **Amended 2026-12-21 by section AA (User):** the worker may also read `AiKey` and set its `status`.
- **Amended 2026-12-21 by AC4:** the worker may also read `Resume` and write its `status`, `draft` and `errorCode`.
- **Amended 2026-12-21 by AC5:** the worker may also read `MatchRun`, write its progress, and write and delete `JobMatch`. It still never reads Jobs.
- **Amended 2026-12-21 by AC10:** the worker may also read `SearchVector`, write its `vector` and remove its `text`.
- **Amended 2026-12-22 by AG5:** the extraction module may import `jobs/job-contacts.ts`, which has no database access.
- **Source:** Docs (`docs/ARCHITECTURE.md` §2, §8); stated explicitly by the User.
- **Detail:** the API and the worker communicate **only through BullMQ and Redis**; the queue payload is `{ taskId }` and nothing else. The worker may access MongoDB for `ExtractionTask` lifecycle data only (`status`, `stage`, `finalUrl`, `extractedData`, `errorCode`, `errorMessage`; it never writes `userId`, `jobId` or `expiresAt`). **The worker must never create, read or modify Job or Application records.** A Job is created exclusively by the existing Jobs service (`createJob`), called from the confirm endpoint. Planned enforcement: an ESLint `no-restricted-imports` rule for the worker and processor files, a test that processing a task leaves `jobs` empty, and import review.

### J4. A dedicated, idempotent confirm endpoint
- **Source:** User (chose it over reusing `POST /api/jobs`); details Assistant (approved plan).
- **Detail:** `POST /api/extractions/:id/confirm` takes the reviewed fields with `title`, `company` and **`visibility` all required**. This keeps `docs/DECISIONS.md` H12 (nothing is published by accident) by making it impossible to omit the choice instead of defaulting it. `sourceUrl` comes from the task, never from the client. The task is claimed atomically by setting `jobId` to a pre-generated id (only while `jobId` is null), then `createJob` is called with that id (a small additive option on `createJob`; a duplicate key means the job already exists). First call `201`, repeat `200` with the same job; a retry after a crash between claim and creation creates the missing job. Manual `POST /api/jobs` is unchanged.
- **Reason:** confirmation must be idempotent, and the server can only know a task was already confirmed if it records the link.

### J5. Task expiry is enforced by the application, not by the MongoDB TTL index
- **Source:** User.
- **Detail:** every extraction query includes `expiresAt > now`: reads, the confirm claim, the active-task limit, the daily cap, same-URL de-duplication and the worker's claim. An expired task that MongoDB has not yet deleted is `404` and is never processed or confirmed. The TTL index only cleans up. `expiresAt` is always set (`createdAt + 24 h`, fixed), although `docs/DATABASE.md` §4 allows null. There is no delete endpoint (deleting would let a user reset the daily cap).

### J6. SSRF: a pinning proxy sits between Chromium and the network
- **Source:** User (approved after asking why it is needed); Assistant design.
- **Reason:** Playwright routing sees only URLs and host names. Chromium resolves DNS itself after the route handler approved a request, so a host name can pass the check with a public address and then resolve to `127.0.0.1` or `169.254.169.254` (DNS rebinding). Reading the connected address afterwards is too late, `--host-resolver-rules` is static per browser, and only a component in the path can resolve, validate and connect to the same address.
- **Detail:** one small function (a Node `http` server handling forwarding and `CONNECT`, about 150 lines) that reuses the same pinned lookup as the `robots.txt` fetch, applies the denylist per host and caps bytes per task. HTTPS stays end to end through `CONNECT`. `page.route` stays as a first layer. No further networking abstraction.

### J7. Gemini: two configurable models, bounded fallback, no quota assumptions
- **Amended 2026-12-22 by section AD:** for links, 30 s per call, 60 s per read and 8,192 output tokens; the answer is checked value by value instead of being refused as a whole; a Gemini failure can end the task.
- **Amended 2026-12-21 by section AA (User):** the key is each user's own, and a refused key is marked `REJECTED` instead of pausing AI for 15 minutes. The model chain is unchanged.
- **Source:** User (models and ordering); error handling Assistant (approved plan).
- **Detail:** primary `GEMINI_MODEL_PRIMARY` (the user's value: `gemini-3.8-flash`), fallback `GEMINI_MODEL_FALLBACK` (`gemini-3.5-flash-lite`), then deterministic extraction. The user states these IDs are verified against Google's current model documentation; the Assistant has not checked them. No model name appears in application code. AI is enabled only when the key and the primary model are both set.
  - `401`, `403`, or `400` with an invalid-key reason: account-wide; no fallback model, an in-process breaker disables AI for 15 minutes.
  - `429`: scope unknown. A retry delay of 5 s or less gets one retry on the same model; otherwise the model cools down for 5 minutes and **one** probe of the fallback is made (skipped if the error identifies a project or account quota); a second `429` stops the chain.
  - `500`/`503`/`504`/network/timeout: exponential backoff with jitter (about 1 s then 2 s, capped at 4 s), at most 2 attempts per model, then the next model once.
  - `404` (unknown model): next model. Other `400`, safety block or output failing Zod: next model once.
  - Bounds: 4 calls and 30 s per task, 15 s per call. AI problems never fail a task and never cause BullMQ retries.
  - Input is page text only (about 20,000 characters, no URL, no user data); output is Zod-validated and each string must occur in the page text, otherwise it becomes `null`; JSON-LD wins; AI never writes the description. The key lives only in the worker's environment, never in a queue payload, the database or a log.
- **Not assumed:** that either model has free-tier access, that the two have independent quotas, or that switching models resolves a `429`. The actual quotas and availability must be checked in the user's own Google AI Studio project.

### J8. Redis runs in Docker; the API works without it
- **Source:** User (Docker Desktop installed 2026-12-15).
- **Detail:** a committed `docker-compose.yml` runs `redis:7` with AOF persistence, `maxmemory-policy noeviction` (BullMQ requires it), a memory cap, a named volume and the port bound to `127.0.0.1:6379`. Local URL `redis://localhost:6379`. `REDIS_URL` is optional for the API (without it only the extraction endpoints answer `503 EXTRACTION_UNAVAILABLE`) and required for the worker. The producer connection must fail fast rather than queue commands while Redis is down. Redis is not installed on Windows.

### J9. Limits and task fields beyond `docs/DATABASE.md` §4
- **Source:** Assistant (approved plan); the User kept these when asked to leave the other decisions unchanged.
- **Detail:** at most 2 active tasks and 50 tasks per 24 hours per user (20 until 2026-12-22) (counted from the tasks themselves, enforced in the extraction service; there is still no global rate limiter, see `docs/KNOWN_ISSUES.md`). Additions to `ExtractionTask`: `finalUrl`, `errorCode`, `jobId`; `expiresAt` always set. `docs/DATABASE.md` is updated when the model is implemented. A task a worker never finished is reported `FAILED TASK_TIMEOUT` when it is next read after 5 minutes.

### J10. What building it changed or added (2026-12-15)
- **Redirects are followed by our own code, not by Chromium.** Playwright does not run `page.route` handlers for the redirect legs of a navigation (checked with a throw-away script: only the first request was routed, whether it was continued or fetched). The planned per-hop check would therefore have been silently skipped. The page fetcher now handles every main-frame navigation itself: it fetches with automatic redirects off, authorizes each `Location` (restricted domains, then `robots.txt`) **before** requesting it, and only then lets the browser load the last validated URL. Consequence: when a page redirects, the final URL is requested twice (once to learn it, once by the browser); a page that does not redirect is requested once. The pinning proxy still guards every connection, including the ones made by `route.fetch`. With the hop check removed, 4 integration tests fail.
- **A timeout is not retried on the same model.** The plan allowed two attempts per model for temporary errors; for a call that hung until its 15 s timeout, a second attempt would use up the whole 30 s budget before the fallback model is tried. Timeouts move straight to the next model; `5xx` and network errors keep the backoff and one retry. After a first `429` the fallback probe gets no short retry of its own: a second `429` ends the chain.
- **Placeholder and half-configured Gemini settings are startup errors** (key still `your-gemini-api-key`, or a key without `GEMINI_MODEL_PRIMARY`); an empty key just disables AI.
- **The stored `sourceUrl` is the canonical URL with the fragment removed** (a small deviation from "as submitted"), which is also what same-URL de-duplication compares.
- **Test-only knobs:** `allowedPorts` (API router and processor) and the proxy/robots DNS policy exist only so integration tests can use a local fixture server; production code never sets them. `selfsigned` is a dev dependency for throw-away test certificates.
- **Accepted small race:** the per-user active/daily limit check is not atomic with task creation, so two simultaneous submissions can exceed a limit by one.
- **Failure text:** every failed task carries one of a fixed set of sentences (`extraction.messages.ts`); raw errors, URLs and queue or driver messages are never stored or returned.

---

## K. Dashboard and testing milestone (priority 6)

### K1. Dashboard counts include applications whose job was hidden or removed
- **Source:** User (2026-12-15, planning; chosen over "count only available jobs" and "count all plus an unavailable figure").
- **Detail:** every application the caller owns is counted, whatever its job's `availability` (`HIDDEN_BY_POSTER`, `REMOVED`, even a job document that no longer exists). The dashboard therefore always agrees with the cards on the tracker (`GET /api/applications`, whose cards for those jobs stay with `job: null`).
- **Reason (as presented):** one query on the `applications` collection with no join to `jobs`, no job content is read, and the numbers cannot disagree with the board. Cost: a user who tracked a job its poster withdrew still sees it in their totals until they delete the card. This closes the open question in `docs/KNOWN_ISSUES.md` §3.

### K2. Definitions of the four PRD numbers
- **Source:** User (chose them over "active pipeline only" and "APPLIED status only"); response shape, endpoint and the contributed-jobs rule Assistant.
- **Detail:** `saved` = applications with status `SAVED`; `applications` = every status **except** `SAVED`; `interviews` = status `INTERVIEW` **now**; `jobsContributed` = the caller's non-deleted jobs, both visibilities (the My Contributions set; deleted jobs excluded). `saved + applications` = total records.
- **Known limit:** no status history exists (`docs/DATABASE.md` §3), so `interviews` is a snapshot, not "ever interviewed": a card moved on to `OFFER`, `REJECTED` or `WITHDRAWN` leaves the count. A real "interviews so far" figure needs a history of status changes, which V1 does not keep.

### K3. One endpoint, derived on every request
- **Source:** Assistant (approved plan).
- **Detail:** `GET /api/dashboard` returns `counts` plus the full per-status breakdown (`applicationsByStatus`, all seven statuses, zero-filled), taken from one `$group` aggregation on the caller's applications and one `countDocuments` on jobs, run in parallel. No parameters (the user comes from the session), nothing stored or cached, no new collection or index (the existing indexes start with `userId` / `createdBy`). The two reads are not one snapshot; a change between them can show for one request. The aggregation casts `userId` to an `ObjectId` by hand because `aggregate()` does not cast. Module: `server/src/modules/dashboard/` (service, controller, routes; no validation file because there is no input).
- **Reason:** `docs/PRD.md` §3.8 and `docs/DATABASE.md` §6 require counts from the actual records; the breakdown costs nothing extra and spares the frontend from fetching the whole tracker to draw a board header.

### K4. Testing scope of this milestone
- **Source:** User (2026-12-15).
- **Detail:** in scope: dashboard tests, start-up and shutdown checks (with a small `server.ts` refactor shown to the user before it is applied), the coverage gaps listed in `docs/KNOWN_ISSUES.md` §2.3 plus a coverage tool, and the investigation of the intermittent Vitest failures (§2.1). **Not** in scope: global rate limiting. Delivered stage by stage with approval between stages; the extraction work was committed first (`a63f312`, `6fc1b00`).

**Outcome of K4 (2026-12-15):** only part of the testing scope was delivered before the freeze: see L1 and L2. Dashboard tests and three coverage-gap tests exist; the coverage tool, the start-up and shutdown work and the flaky-test investigation are deferred.

---

## L. Backend freeze and the move to the frontend (2026-12-15)

### L1. Backend development is frozen; the frontend is now the primary focus
- **Source:** User (2026-12-15).
- **Detail:** no additional backend modules; no change of backend behaviour or refactoring "for cleanup"; no global rate limiting; no investigation or fix of the intermittent Vitest failures (`docs/KNOWN_ISSUES.md` §2.1, modes A-D); no Atlas work unless a genuine frontend-integration blocker requires it (then ask first). Existing tests and known issues are never removed. The remaining backend testing stages are **deferred to final integration and deployment**: the coverage tool and baseline, start-up and shutdown tests, the flaky-test investigation, re-running the opt-in integration suites, Atlas, production-mode and real-Google verification.
- **Reason:** the user wants to build the frontend next; the backend contract is complete for V1 (`docs/API.md`).
- **How to apply:** treat the backend API as a fixed contract. If a frontend need cannot be met by an existing endpoint, report it and ask; do not extend the backend on your own. A change that is genuinely required must be explained and approved first (`CLAUDE.md`: do not silently change agreed behaviour).

### L2. The coverage tool was proposed and not installed
- **Source:** Assistant (proposal); the user's freeze came before approval.
- **Detail:** `@vitest/coverage-v8@5.1.2` as an exact-pinned dev dependency (its peer dependency is exactly `vitest 5.1.2`; `server/package.json` allows `^5.1.2`, so a later Vitest upgrade has to move both together), a `test:coverage` script and a `coverage` block in `vitest.config.ts` (`provider: 'v8'`, `include: ['src/**/*.ts']`, exclude tests, `src/test` and `src/types`, reporters `text-summary`, `text`, `html`, no invented thresholds, entry points such as `server.ts` kept in the report so the number is honest). Not installed; `package.json` and `vitest.config.ts` are untouched.
- **Done instead of waiting:** three test-only coverage-gap tests (413 body limit, malformed session user id, 409 email conflict through the HTTP callback). They are written and passing; no source file was changed; none was added to `app.test.ts`, so the planned flaky-test baseline in that file is not disturbed.

### L3. The `server.ts` refactor stays approved in principle and unstarted
- **Source:** User (chose "small refactor, test the logic" over a child-process test and over start-up-only checks; asked to see the diff first).
- **Detail:** export `startServer()` and `shutdown(signal, exit)` from `server.ts`, keep the file a thin entry that wires `SIGINT`/`SIGTERM`, and test close order (HTTP server, queue producer, MongoDB), exit codes, and that the three `init()` calls run before listening. Deferred with the freeze (L1). Real signal delivery on Windows would stay unverified.

### L4. The Gemini key is left as it is
- **Amended 2026-12-21 by section AA (User):** the application no longer uses this key.
- **Source:** User (2026-12-15: "leave it").
- **Detail:** the earlier recommendation to rotate the key (it appeared in the chat on 2026-12-15 and never reached a commit) is not being acted on. The risk stays recorded in `docs/KNOWN_ISSUES.md` §5. The key lives only in the git-ignored `server/.env`, which the assistant never reads.

### L5. Frontend delivered by a staged roadmap, one stage at a time
- **Source:** User (asked for a staged plan and approval per stage); stage content Assistant (proposed, awaiting approval).
- **Detail:** `docs/FRONTEND_ROADMAP.md` is the plan. Each stage lists features, endpoints consumed, files, dependencies, tests and completion criteria, and is approved and executed separately. Choices that the roadmap marks as proposals (for example a Vite dev proxy versus direct cross-origin calls, and the test stack) are not decisions until the user approves Stage 1.

### L6. Commits for the dashboard, and what was left uncommitted (committed later: see O18)
- **Source:** User (asked for two conventional commits, explicit staging, no trailer, nothing amended or pushed).
- **Detail:** `0d1857a feat: implement dashboard statistics` and `3f7e90e docs: document dashboard`. The extraction work was committed first at the user's request as `a63f312 feat: implement URL extraction` and `6fc1b00 docs: document extraction` (files staged by explicit path after a scan for key-shaped strings). The three coverage-gap tests and the freeze documentation are intentionally **not** committed (the user said not to commit in the freeze task). Nothing has been pushed.

---

## M. Frontend Stage 1: foundation (2026-12-16)

Source for M1-M11: **Assistant (approved)**: proposed in the Stage 1 plan and approved by the user as a whole on 2026-12-16 (the roadmap, `docs/FRONTEND_ROADMAP.md`, had listed several as proposals). M12 and M13 record where the tools produced something different from the plan (the shadcn preset and the `cn` package; the final versions), and the `.gitignore` finding in M7 was not in the plan either: these are reported to the user for review.

### M1. Dev API access goes through a Vite proxy
- **Detail:** `vite.config.ts` proxies `/api` to `API_PROXY_TARGET` (default `http://localhost:5000`) for `vite` and `vite preview`; the dev server is pinned to port 5173 with `strictPort`. The default `VITE_API_BASE_URL` is `/api`.
- **Reason:** one origin, so no CORS and a single cookie; `strictPort` keeps the backend's post-login redirect to `CLIENT_URL` (`http://localhost:5173`) valid. Cookies are host-scoped, so the Google callback on `:5000` and the app on `:5173` share `jobvault.sid` (reasoned, not yet observed with real Google sign-in).
- **Verified:** the proxy forwards `GET /api/health` and a 404 to a throwaway stub on port 5000 and passes `Set-Cookie` through. **Not verified against the real backend.** The production cookie strategy is still a Stage 10 decision (`docs/KNOWN_ISSUES.md` §3).

### M2. Test stack
- **Detail:** Vitest 5.1.2 (same as the server), jsdom, React Testing Library, user-event, jest-dom, MSW 3 (`msw/node`), tests co-located as `*.test.ts(x)`, explicit imports from `vitest` (no globals). MSW is set to fail on any unhandled request (`onUnhandledFrame: 'error'`; MSW 3 renamed `onUnhandledRequest`). Test configuration lives in `vite.config.ts` (`test` block); it works with the template's `devtools` option.

### M3. Extensionless imports
- **Detail:** relative and `@/` imports carry no `.ts`/`.tsx`. Enforced by removing `allowImportingTsExtensions` from `tsconfig.app.json` (tsc fails) and by an ESLint `no-restricted-imports` regex rule. Both were shown to reject a `.ts` import. `tsconfig.node.json` is unchanged. The server's `.js` suffixes come from NodeNext and do not apply to a bundler project.

### M4. Stricter TypeScript and ESLint
- **Detail:** ESLint uses `recommendedTypeChecked` with `projectService` plus the server's four rules. `tsconfig.app.json` now sets `strict`, `noUncheckedIndexedAccess`, `noImplicitReturns`, `noImplicitOverride`, `forceConsistentCasingInFileNames` explicitly (the template relied on the default). A deliberate probe file was rejected by `tsc` (index access, type mismatch, extension import) and by ESLint (`any`, floating promise, extension import), then removed.
- **Scoped exception:** `src/components/ui/**` (shadcn-generated, overwritten when the CLI is re-run) has `react-refresh/only-export-components` and `consistent-type-imports` turned off. No rule is disabled elsewhere.

### M5. File naming
- **Detail:** kebab-case file names, PascalCase component names. `lib/` only (no `utils/`; shadcn's helper lives in `lib/utils.ts`).

### M6. Query defaults
- **Detail:** `createQueryClient()` factory; `staleTime` 30 s; `refetchOnWindowFocus: false`; a query is retried at most twice and never after a 4xx `ApiError`; mutations are never retried. Covered by tests that count real attempts.

### M7. Environment
- **Detail:** `VITE_API_BASE_URL` validated by Zod in `src/lib/env.ts` (a path starting with a single `/` or an http(s) URL; trailing slash removed; empty means `/api`); an invalid value throws a message naming the variable. `API_PROXY_TARGET` has no `VITE_` prefix and is read only by `vite.config.ts`, so it is not in the bundle. `client/.env.example` is committed.
- **Found while implementing:** `client/.gitignore` did not ignore `.env`. It now ignores `.env` and `.env.*` except `.env.example`.

### M8. The 401 handler is Stage 2
- **Detail:** "a 401 from any call except `GET /api/auth/me` clears the session and goes to `/login`" needs the router and `AuthProvider`, so it is built in Stage 2. Stage 1's client only maps errors.

### M9. Query devtools
- **Detail:** `@tanstack/react-query-devtools` is a dev dependency, loaded lazily only when `import.meta.env.DEV`. The production bundle contains no devtools code (checked: no match in `dist/assets/*.js`).

### M10. Temporary home page
- **Detail:** `/` is a heading and one sentence; `src/app/pages/home-page.tsx` says it is replaced in Stage 2/3. The shadcn `Button` is used by the not-found page. Only routes that exist are registered.

### M11. API client and error contract
- **Detail:** one Axios instance (`withCredentials: true`, 30 s timeout) and `apiGet/apiPost/apiPatch/apiDelete` that return the unwrapped `data`. Every failure is an `ApiError { status, code, message, details }`: the server's own `code`/`details` when the body is an error envelope; `INVALID_RESPONSE` (with the real HTTP status) for HTML, a missing envelope or a 2xx body that is not an envelope; `NETWORK_ERROR` and `TIMEOUT` with status 0. A cancelled request is re-thrown as is. The shape of `data` is trusted per `docs/API.md` (a cast), not validated at runtime; each feature types its own calls.

### M12. shadcn setup differs from what the plan assumed
- **Source:** Assistant (consequence of the CLI version, to be reviewed by the user).
- **Detail:** `npx shadcn@4.24.1 init -t vite -b radix -p nova -y` prompts for a preset, so the first (default) one, **Nova** (Radix base, Lucide icons, Geist font), was used; the visual identity is a Stage 3 decision and this theme (neutral, with a `.dark` variant defined but no dark-mode toggle) is a placeholder. The CLI wrote `components.json`, `src/lib/utils.ts`, `src/components/ui/button.tsx` and `src/index.css`, and installed `radix-ui`, `class-variance-authority`, `tw-animate-css`, `@fontsource-variable/geist`, `shadcn` (its runtime `shadcn/tailwind.css` import) and `cn`.
- **`cn` instead of `clsx` + `tailwind-merge`:** `src/lib/utils.ts` is `export { cn } from "cn"`. `cn` is the shadcn-ui organisation's own package (repository `shadcn-ui/cn`, maintainer shadcn, MIT, 0.5.2), the CLI's current default. Kept so that later `shadcn add` output imports the same helper; `tailwind-merge` was therefore not installed. If the project should not depend on it, replace `utils.ts` with a `clsx` + `tailwind-merge` implementation and re-check generated components.

### M13. Versions installed
- **Detail (from `client/package.json`, caret ranges like the rest of the project; the lockfile pins exact versions):** runtime `@tanstack/react-query` 5.108.7, `radix-ui` 1.8.4, `class-variance-authority` 0.7.1, `cn` 0.5.2, `tw-animate-css` 1.5.0, `@fontsource-variable/geist` 5.3.1, `shadcn` 4.24.1; dev `vitest` 5.1.2, `jsdom` 31.3.0, `@testing-library/{react 16.3.3, dom 10.4.2, user-event 14.6.15, jest-dom 8.0.0}`, `msw` 3.0.11, `@tanstack/react-query-devtools` 5.108.7. `sonner` was not installed (Stage 3).

### M14. No change to the backend
- **Detail:** nothing under `server/` was changed by Stage 1. The two `server/` test files modified in the working tree predate it (`docs/PROJECT_STATUS.md` §2).

---

## N. Frontend Stage 2: authentication (2026-12-16)

Source for N1-N9: **User (approved the Stage 2 plan as written, 2026-12-16)**; the wording of the detail is the Assistant's. N10 records where the implementation differs from or adds to the plan. No package was added and nothing under `server/` was changed.

### N1. A 401 ends the session through the TanStack Query caches, not an Axios interceptor
- **Detail:** `createQueryClient({ onUnauthorized })` (`src/lib/query-client.ts`) installs an `onError` on the `QueryCache` and the `MutationCache`. It calls the callback once when a failed query or mutation is an `ApiError` with status 401 **and** code `UNAUTHORIZED`; a 401 that is not our envelope (a proxy's page becomes `INVALID_RESPONSE`) never signs anybody out. The app passes `endSession` (`src/app/app-query-client.ts`). The redirect to `/login` is not done by the service layer: the route guards follow the session state.
- **`GET /api/auth/me` is outside the handler by construction:** its `queryFn` turns 401 `UNAUTHORIZED` into `null`, so it never fails (this is the roadmap's "a 401 from any call except `GET /api/auth/me`").
- **Rule that keeps it sound:** every API call goes through `useQuery` or `useMutation`. A call made outside TanStack (a bare `apiGet` in an event handler) would not reach the handler. The alternative that would (an Axios interceptor with a registered callback) was not chosen because it couples the HTTP client to routing and needs the same exclusion by URL.

### N2. The session is one TanStack Query, exposed through `AuthProvider` and `useAuth()`
- **Detail:** key `['auth','me']`, data `AuthUser | null`. `AuthState` is `loading`, `authenticated` (user), `unauthenticated` or `error` (with `retry`). A non-401 failure (network, 5xx, malformed answer) is `error`, not `unauthenticated`: it shows an error screen with "Try again" and never redirects. A known answer wins over a failed background refresh. Default retry policy (M6) applies, so the error screen appears after about 3 s.

### N3. Route guards
- **Detail:** `ProtectedRoute` and `PublicOnlyRoute` are layout routes (`src/features/auth/route-guards.tsx`). Loading shows a status message on both, so `/login` never flashes before a redirect. Signed out on a protected page goes to `/login`; signed in on `/login` goes to `/`. There is no return to the page the user wanted: the backend always redirects to `CLIENT_URL` (D7). The not-found route stays public.

### N4. `/login` and `/`
- **Detail:** `/login` has a heading, one line of purpose, the error banner and "Continue with Google", a plain `<a href="{VITE_API_BASE_URL}/auth/google">` styled as the shadcn `Button` (a full-page navigation to the API, never XHR). `/` (signed in) is still the temporary home page, now showing the user's name and email (rendered as text) and a "Sign out" button; Stage 3 replaces it.

### N5. The `auth_failed` message does not claim a cause
- **Detail:** the backend sends denied consent, a bad `state`/token, an unverified email and an email already used by another Google account to the same URL. The alert says: "We couldn't sign you in with Google. Please try again. If it keeps happening, check that your Google email is verified." Any other `?error=` value is ignored and never echoed. The parameter stays in the URL.

### N6. Logout
- **Detail:** `POST /api/auth/logout` through `useMutation`. On success `endSession(queryClient)`: cancel running queries, remove every cached query except the `['auth']` ones, set `['auth','me']` to `null` (the roadmap's "clear the whole query cache", done in a way that is safe with mounted observers). On failure the user stays signed in and a `role="alert"` says so; the button is disabled while the request is pending, so a double click sends one request.

### N7. Session check policy
- **Detail:** `/me` keeps the M6 defaults; `refetchOnWindowFocus` stays off. A session that expires (7 days) is noticed by the 401 handler on the next call, not by polling.

### N8. Wiring
- **Detail:** `createAppQueryClient()` lives in `src/app/app-query-client.ts` (a separate file because `react-refresh/only-export-components` forbids a component file from exporting it). `AppProviders` renders `AuthProvider` inside `QueryClientProvider`; `src/test/render.tsx` builds the same client and provider tree but not the devtools, which `AppProviders` lazy-loads in dev and test mode.

### N9. Layout and types
- **Detail:** `src/features/auth/` (first feature folder): `auth-types`, `auth-api` (`authKeys`, `fetchCurrentUser`, `logoutRequest`, `googleSignInUrl`), `session` (`endSession`), `auth-context`, `auth-provider`, `use-auth` (`useAuth`, `useAuthenticatedUser`), `route-guards`, `session-splash`, `auth-error-screen`, `login-page`, `logout-button`. `AuthUser` is copied from `docs/API.md`. Shared MSW handlers and a user fixture are in `src/test/auth-handlers.ts`.

### N10. Differences from the plan, and what is not verified
- **Tests wait for the real retry backoff.** The plan implied a fast path for the three "session check failed" tests. An edit to `src/test/render.tsx` that set `retryDelay: 0` was refused by the tool permission layer, so those tests keep the production policy and wait up to 6 s (test timeout 15 s). The suite is about 3 s slower per such test; no production code is affected.
- **Added beyond the plan:** `useAuthenticatedUser()` (a typed accessor for pages behind `ProtectedRoute`) and `app-query-client.ts` (N8).
- **Not verified:** real Google sign-in, Atlas, the real backend's cookie behaviour through the proxy, production cookies and hosting, other browsers, and accessibility beyond Testing Library role queries. A real-browser run exercised the app against a throwaway stub of the API on port 5000 (not the backend). The real sign-in is a separate step that needs the user's go-ahead (it connects to their Atlas database).

---

## O. Frontend Stage 3: application shell and design system (2026-12-16)

Source for O1-O14: **User (approved the Stage 3 plan, 2026-12-16)**. O1-O4 were chosen by the user from options (direction, theme, gallery, home page); O5-O14 are calls the plan listed for the user to overrule, and the approval covered them. O15-O17 record where the implementation differs from the plan or what building it found. Nothing under `server/` was changed and no `.env` file was read.

### O1. Visual direction: "Archive"
- **Detail:** a vault is an archive. The one memorable element is the **status badge drawn as a file-folder tab** (flat foot in the status colour, rounded top corners). Everything else is quiet: cool "paper" surfaces, deep teal as the only accent, 8 px radius (`--radius: 0.5rem`), no shadows (surfaces separate by tone and a 1 px rule), left-aligned, sentence case, no all-caps labels.
- **Type:** Literata (variable) for page titles (`PageHeader`) and the wordmark only; Instrument Sans (variable) for everything else. Self-hosted through Fontsource (no CDN). Geist was removed. shadcn's generated dialog and sheet titles use `font-heading`; `ConfirmDialog` and the drawer override them with `font-sans` so the serif stays limited to page titles and the wordmark.
- **Other options offered and not chosen:** "Transit line" (white and navy, status badges as station dots) and "Plain utility" (the Nova default with one accent).
- **Reason:** fits the "Vault" name and long reading sessions; the alternatives were either gimmicky with one nav item or had no identity.

### O2. Light and dark, following the system
- **Detail:** both palettes live in `src/index.css` (`:root` and `.dark`, plain sRGB hex so contrast can be checked exactly, with `color-scheme` set per theme). The choice is Light, Dark or System (default), kept by an own `ThemeProvider` (`src/app/theme-provider.tsx`, `theme-context.ts`, `use-theme.ts`; pure helpers in `src/lib/theme.ts`) in `localStorage` under `jobvault.theme`; storage that is blocked is tolerated (the choice then lasts until reload). `main.tsx` applies the saved theme before the first render. No `next-themes`, no inline script (so a later Content-Security-Policy is unaffected).
- **Where:** the choice lives in the user menu (Theme: Light, Dark, System).
- **Status colours:** seven (Saved slate, Applied steel blue, Assessment ochre, Interview violet, Offer green, Rejected rose, Withdrawn grey), each with an icon and a text label, so colour is never the only signal. Tokens `--status-*`, `--status-*-foreground`, `--status-*-foot` exist in both themes.
- **Contrast:** 80 text and non-text pairs (both themes) checked by script: text >= 4.5:1, focus ring and input borders >= 3:1, status foot >= 3:1 against both the page card and the badge. One pair failed on the first draft (the light input border, 2.87:1) and was darkened to `#6f8782`. Results: `docs/PROJECT_STATUS.md` section 13.

### O3. A development-only component gallery
- **Detail:** `/dev/components` (`src/app/pages/components-gallery-page.tsx`) shows colours, type, buttons, the seven status badges, visibility badges, empty and error states, skeletons, pagination, the confirm dialog and toasts. It is registered in `routes.tsx` only when `import.meta.env.DEV`, with the `import()` inside that check, inside the shell, not in the navigation. The production bundle was searched for its strings and for the devtools: none found.
- **Reason:** no real page uses the building blocks until Stage 4, so this is the only honest way to look at them at three widths.

### O4. `/` stays a temporary "Home"
- **Detail:** one nav item, "Home" (`/`). The page is a `PageHeader` ("Welcome, {first name}", "Signed in as {email}") and an `EmptyState`. It does not call itself a dashboard. Stage 4 replaces it and renames the nav item. The sidebar is sparse (one item) until Stage 5; accepted so that no link is dead.

### O5. A custom shell on shadcn `sheet`, not the shadcn `sidebar` component
- **Detail:** at 1024 px and wider (`lg`) a fixed 15 rem sidebar and no top bar; below, a top bar (menu button and wordmark) and the same sidebar content in a left drawer (`sheet`: focus trap, Escape, focus returns to the menu button, closes on navigation and when the window grows). Only one of the two is mounted (`useMediaQuery` over `matchMedia`, `src/hooks/use-media-query.ts`), so there is one `nav` landmark at any width. Nav rows are 44 px tall under 1024 px (touch).
- **Reason:** `sidebar` is about 700 generated lines (collapse, rail, sub-menus, a `sidebar_state` cookie) for features not needed, and it switches at 768 px. The roadmap listed a `Topbar` unconditionally; it exists only below 1024 px because a desktop bar would be empty.

### O6. User menu in the sidebar footer; logout lives only there
- **Detail:** `UserMenu` (avatar with initials fallback, name and email as text; the picture is requested with `referrerPolicy="no-referrer"`) opens a dropdown with the theme choice and "Sign out". The mutation moved to `useLogout()` (`src/features/auth/use-logout.ts`; same `endSession` on success); a failure shows the toast "We couldn't sign you out. Please try again." and the user stays signed in; while it is pending the item reads "Signing out…" and is disabled. `LogoutButton` had no remaining user and was deleted.

### O7. Layout routes
- **Detail:** `RootLayout` is a bare `<Outlet/>`. `ProtectedRoute` then `AppShell` for signed-in pages; `PublicOnlyRoute` then `PublicLayout` (wordmark and one centred column) for `/login`; `*` goes through `SiteLayout`: the shell for a signed-in user, the public frame otherwise (a splash while the session loads; a failed session check also gets the public frame, because the 404 page needs no session). `SessionSplash` and `AuthErrorScreen` are centred full-height screens (the error screen has its own `main`). Each layout has one `<main id="main-content">` and a shared `SkipLink`.

### O8. `ConfirmDialog` uses `alert-dialog`
- **Detail:** the roadmap said `dialog`. An alert dialog is the right role for a destructive confirmation: focus starts on Cancel, Tab stays inside, Escape cancels. The confirm button is a plain button (not `AlertDialogAction`, which closes the dialog before the caller knows the outcome); the caller closes on success. While `isPending` both buttons are disabled and Escape and the overlay are ignored. `dialog` is added by the stage that first needs it.

### O9. `ErrorState` and `describeError`
- **Detail:** `ErrorState` takes any value; `describeError` (`src/lib/describe-error.ts`) branches on `ApiError.code`, never on the message: `NETWORK_ERROR`, `TIMEOUT` and `INVALID_RESPONSE` (made up by the client) get our own plain text, a server-coded error shows the server's `message`, anything else (including a plain `Error`) a generic line, so internals never reach the screen. `role="alert"`; an optional Retry with a pending state. `AuthErrorScreen` uses it too.

### O10. Toasts
- **Detail:** `sonner` 2.0.8 through `src/components/shared/toaster.tsx`, mounted once in `AppProviders`, styled with the tokens and following the resolved theme. The shadcn `sonner` wrapper was not used (it needs `next-themes`). Rule: a toast confirms or reports an action the user just took, and an action keeps the same name on its button and in its toast; a failed page load uses `ErrorState`.

### O11. Other building blocks
- **Detail:** `PageHeader`, `EmptyState`, `LoadingSkeleton` (`rows` and `cards`; one `status` announcement, the shapes are hidden), `StatusBadge`, `VisibilityBadge` (outlined pill, Public or Private), `Pagination` (Previous, "Page 2 of 7", Next; hidden for one page or none; `aria-disabled` rather than `disabled` at the ends so keyboard focus is not lost). Domain types shared by features live in `src/types/` (`application-status`, `visibility`, `pagination`).

### O12. Dependencies
- **Detail:** added `sonner` 2.0.8, `@fontsource-variable/literata` 5.3.1, `@fontsource-variable/instrument-sans` 5.3.1; removed `@fontsource-variable/geist`. shadcn `sheet`, `dropdown-menu`, `avatar`, `skeleton`, `alert-dialog`, `badge` were generated by the CLI (`shadcn@4.24.1`, which reported only `cn` and `button` as dependencies, so no new npm package came from it). Versions were checked on the registry before installing.

### O13. Density
- **Detail:** compact-comfortable: 14 px UI text, 16 px reading text, 32 px controls on desktop, 44 px nav rows and menu button under 1024 px, content at most 72 rem wide.

### O14. Left to Stage 9
- **Detail:** moving focus to the new page on a route change and per-route document titles (also in `docs/KNOWN_ISSUES.md`).

### O15. Differences from the plan, and what building it found
- **Tokens are hex, not OKLCH** (the plan said "tuned in OKLCH"): exact sRGB values make the contrast script exact.
- **Focus did not return to the opener of a controlled alert dialog.** Radix returns focus only to an `AlertDialogTrigger`; `ConfirmDialog` is controlled (opened from a button or a menu item), so a test showed focus falling to `body`. `ConfirmDialog` now remembers the element that had focus when it opened (layout effect, before Radix moves focus) and restores it on close. Covered by a test and a mutation check.
- **Radix in jsdom needs stubs.** `src/test/browser-stubs.ts` provides `matchMedia` (with `setViewport()` and `setSystemDark()` helpers), `ResizeObserver`, pointer-capture and `scrollIntoView`; it also resets the viewport, `localStorage` and the `.dark` class after every test. Default test width is 1280 px.
- **The Stage 2 tests changed**, because the home heading is now "Welcome, Jane" and Sign out is a menu item: the "clicked twice" logout test became "one request even if the menu is opened again while signing out", and the logout-failure test looks for the toast instead of an inline alert.
- **Rendering the whole name as text:** the first-name heading takes the first whitespace-separated word, so a hostile name such as `<img src=x ...>` shows as the plain text `Welcome, <img`; the full name appears as text in the menu. A test asserts that no `img` or `b` element exists.
- **Production bundle:** JS 671 kB (527 kB after Stage 2); Vite warns about chunks over 500 kB. Code splitting is Stage 9. All Fontsource subsets (latin, latin-ext, cyrillic, greek, vietnamese) are copied to `dist/assets`; a browser downloads only the ones a page's characters need (not measured).

### O16. Not verified
- Real Google sign-in, Atlas and the real backend (the browser run used a throwaway API stub on port 5000, as in Stage 2); screen readers; browsers other than Chromium; real devices or touch; whether a real Google avatar loads with `no-referrer`; a one-frame flash of the wrong theme on first paint for a saved dark theme; the contrast of anything not in the checked list; the 44 px target size beyond the two elements measured.

### O17. Test-runner flakiness recurred on new test files
- **Detail:** "Vitest failed to find the runner" (`docs/KNOWN_ISSUES.md` section 2.1, failure mode A) appeared on the **client** suite for the first time, on newly created test files (up to 6 consecutive runs of one file); it always cleared without a source change, and the full suite then passed three times in a row. Not investigated (same decision as for the server, L1).

### O18. Commit structure for Stages 2 and 3 (2026-12-16)
- **Source:** User (asked for a proposal with explicit file lists, then approved "four commit").
- **Detail:** because Stages 2 and 3 overlap in `routes.tsx`, `providers.tsx`, `home-page.tsx`, `render.tsx` and `auth-routes.test.tsx`, they were committed as one frontend milestone, not split artificially. Four commits, each staged by explicit path, no trailer, nothing amended, nothing pushed: `ca33fcd test: close coverage gaps in error handling and auth` (the two backend test files), `18ae628 docs: correct API and database documentation` (`docs/API.md`, `docs/DATABASE.md`; their provenance as freeze-time documentation work was inferred from content, not from history), `1252081 feat: add authentication and application shell` (76 files under `client/`), `242b86a docs: record frontend stages 2 and 3`. A scan of the 85 changed files for key-shaped strings found none, and no `.env` file was in the set. The user declined a fifth commit for the stale "uncommitted" wording, so that wording was fixed in the working tree afterwards (this edit) and is itself uncommitted until the user asks.

---

## P. Frontend Stage 4: dashboard (2026-12-16)

Source: **User** for P1 and P2 (chosen when the plan was presented: "omit the list", "like a Kanban board"); the rest are calls from the approved plan that the user could overrule. Nothing under `server/` was changed, no `.env` was read, no package was added.

### P1. No "Recently updated" list
- **Detail:** the dashboard API has no activity feed, and a list built from `GET /api/applications?limit=5` would only order by last status change, have nothing to link to (no tracker page until Stage 6) and show anonymous rows for hidden or removed jobs (no title is returned for them). Revisit at Stage 6, when the card and the hidden/removed placeholders exist.

### P2. The status breakdown is drawn as board lanes
- **Detail:** seven lanes in pipeline order (Saved to Withdrawn), the order the Stage 6 board will use. Each lane is a folder tab (`StatusBadge`) resting on a top rule in the status's foot colour, over a body with the count and "job"/"jobs"; an empty lane is dashed with "None". No cards inside the lanes: the API returns counts only. Not clickable (no tracker page yet). Lanes wrap instead of scrolling: 2 columns under 640 px, 4 + 3 up to 1279 px, seven in a row from 1280 px. The reading of "like a Kanban board" as "the breakdown is a board" is the Assistant's; the user did not say otherwise.

### P3. The four numbers are one ruled panel
- **Detail:** one `bg-card` panel with 1 px rules between cells (2x2 on phones, 4 across from 640 px), a `dl` (label as `dt`; number and caption as `dd`). Numbers are Instrument Sans, semibold, tabular. `StatCard` is a cell, not a card. No gradients, shadows or motion.

### P4. `/` is the dashboard; "Home" is gone
- **Detail:** `DashboardPage` replaces `HomePage` at `/` (the backend always redirects to `CLIENT_URL` and the guards send signed-in users to `/`). The nav item is "Dashboard" with the `LayoutDashboard` icon; `app/pages/home-page.tsx` was deleted. The greeting and email left the page (both are in the user menu). The 404 page's "Back to home" still goes to `/`.

### P5. The response is validated with Zod
- **Detail:** `fetchDashboard` parses the body (four non-negative integer counts, a count for each of the seven statuses; unknown fields ignored). A wrong shape becomes `ApiError` `INVALID_RESPONSE` and shows `ErrorState`. Reason: no route has an `errorElement`, so a malformed body that crashed a render would show React Router's default error page. This is stricter than M11 ("the shape of `data` is trusted") and applies to this endpoint only.

### P6. Help text and counting rules
- **Detail:** captions always visible under each number (Saved: "Jobs in your tracker with the status Saved."; Applications: "Everything in your tracker except Saved."; Interviews: "Applications in Interview right now."; Jobs contributed: "Jobs you added and haven't deleted, public and private."), and a native, closed `details` "How these numbers are counted" with four notes (saved + applications is the whole tracker; interviews is a snapshot, no status history; hidden or removed jobs still count until the card is deleted; private jobs count as contributed). All text lives in `features/dashboard/dashboard-copy.ts`. The word "cards" is avoided; the unit is "job".

### P7. States
- **Detail:** loading is a skeleton with the same footprint and one `status` announcement, with the title already shown; an error is `ErrorState` ("Couldn't load your dashboard") with "Try again", which stays on screen as "Trying again…" while it retries (the last error is remembered because the query forgets it when it refetches); a failed background refresh keeps the numbers; a 401 is left to the global handler. **Empty rule:** the board is replaced by an `EmptyState` iff all seven counts are 0, so "contributed 2, tracker empty" shows the zeros panel above the empty state. The empty state has **no action button** because Explore does not exist yet: Stage 5 should add "Explore jobs" to it.

### P8. Structure
- **Detail:** `src/features/dashboard/` (`dashboard-api` with `dashboardKeys.all = ['dashboard']` for later invalidation, `use-dashboard`, `dashboard-copy`, `dashboard-page`, `stat-card`, `status-board`, `dashboard-skeleton`, `counting-notes`). Components stay in the feature folder, so `/dev/components` was not extended. `src/test/dashboard-handlers.ts` holds the fixtures (docs/API.md example, all zeros) and MSW handlers.
- **Existing tests changed:** `routes.test.tsx`, `auth-routes.test.tsx` and `app-shell.test.tsx` now register a dashboard handler (MSW fails any unhandled request) and look for the "Dashboard" heading and nav link. One auth test that used `['dashboard']` as an example of a cached query now uses `['applications','list']`, because the dashboard really owns that key.

### P9. Test and tooling findings
- **The OneDrive resolution failure returned, now on first-time and edited files.** Vitest and `vite build` failed with "Failed to resolve import" for installed packages (zod, msw, react, testing-library, `react-router/dom`; a different package each run; a new one-line probe file failed too), consistently for files written or edited in the last hour, in the `OneDrive\Desktop` copy. Same family as `docs/KNOWN_ISSUES.md` 2.1 and O17. Not fixed. The checks below were run from a copy of `src` and `node_modules` placed **outside OneDrive** (mirrored with `robocopy`), where nothing failed. A junction to the OneDrive `node_modules` was not enough for the build; a real copy was.
- **Wait margin:** one dashboard test timed out once on a busy machine (a 1 s `findBy` in a 33 s run instead of 18 s); the dashboard waits now allow 3 s.
- **Not verified in Stage 4:** see `docs/PROJECT_STATUS.md` section 13.

## Q. Frontend Stage 5: Explore Jobs (2026-12-16)

Source: **User** for Q1, Q2 and Q5 (chosen from options when the plan was presented: "index rows", "own page", "ask unless Saved"; the user then approved the whole plan). The rest are calls from the approved plan that the user could overrule. Nothing under `server/` was changed, no `.env` was read, no package was added.

### Q1. Explore lists jobs as index rows
- **Detail:** one full-width ruled row per job in a bordered `bg-card` list (not a card grid): title (the link, stretched over the row so the whole row opens the job), company, then place / kind of work / closing date with icons, up to four skills and "+N more", the creator and "Posted 15 Dec 2026", and the save control at the right (under the text on phones). Dates are shown in UTC, so a closing date shows the same day everywhere. The Archive theme is unchanged (Literata stays on page titles only; row titles are Instrument Sans).

### Q2. A job opens on its own page, `/jobs/:id`
- **Detail:** not a side sheet. A real URL that survives reload and can be shared, back button works, and Stage 6 and 7 can link to it. The page has a "Back to Explore" link, the title, the company, the save control, "About this job" (plain text, line breaks kept, no HTML), skills, and a ruled facts list (place, kind of work, internship duration, experience, salary, closing date, original posting, apply link, creator, posted date; facts a job lacks are left out). The owner also sees the visibility badge; Edit and Delete wait for Stage 7. The sidebar does not highlight "Explore" on a job page (the nav matches one path); not changed.

### Q3. Search and page live in the URL
- **Detail:** `?q=&page=`. The box keeps what is typed and writes the trimmed text (at most 100 characters) to the URL 400 ms after typing stops; Enter writes it at once. A search replaces the history entry and returns to page 1; a page change adds an entry, keeps the search and scrolls the results into view. The box follows the URL (back button, shared link). `?page=abc`, `0`, `-2`, `1.5` and empty fall back to page 1 and never reach the server. The limit is the server default, 20. After more than five words a hint says only the first five are used. While the next page loads the old one stays, dimmed and marked busy (`keepPreviousData`). The result count line ("45 jobs", "1 job matching “job 3”") is a `status` region.

### Q4. Save and un-save are optimistic, rolled back per job
- **Detail:** `useSaveJob(jobId)` (`features/jobs/use-save-job.ts`). On save: cancel running `jobs` queries, set `application: { id: 'pending', status: 'SAVED' }` on that job in **every cached copy** (every list page and the detail), send `POST /api/applications {jobId}`, then write the real `{ id, status }` (the id is needed to un-save). On failure only **that job** goes back (not a snapshot of the whole cache, so a second save in flight is not undone) and a toast says why: "This job is no longer available" for 404, otherwise "Couldn't save this job" with the server's text. Un-save sends `DELETE /api/applications/:id`, restores the previous `application` on failure, and treats 404 as success (already removed elsewhere). After every save or un-save, success or failure, `['jobs']`, `['applications']` and `['dashboard']` are invalidated (the roadmap table). While a save is unanswered its button is `aria-disabled` and busy (no id yet to un-save with). The same button element stays in place when the state flips, so keyboard focus is not lost. The logic lives in the mutation options, not in `mutate()` callbacks, so it completes even if the row is unmounted by a page change. Success toasts: "Saved to your tracker", "Removed from your tracker" (action results, as O10 requires).
- **Not built:** an "Open in tracker" link. The tracker page does not exist until Stage 6, and no dead link is allowed (O). Stage 6 adds it next to the status tab.

### Q5. Un-saving asks first once a job has moved past Saved
- **Detail:** removing the record deletes its status, notes and applied date for good, and the list does not show notes. Status Saved: removed at once (with rollback). Any other status: a `ConfirmDialog` ("Remove this job from your tracker?", names the status, says status, notes and dates are lost and it cannot be undone), focus on Cancel, Escape cancels. **Known gap:** a job still at Saved that has notes is removed without a question, because Explore does not know about notes.

### Q6. What a 404 on a job means
- **Detail:** the page says "This job isn't available — it may have been removed, made private by the person who shared it, or never existed" and never says which, because the server itself does not reveal whether a private job exists (docs/API.md "Jobs"). It links back to Explore. An id that is not 24 hex characters is never requested (the server would answer 400) and shows the same page. Other failures (5xx, network, wrong shape, timeout) show `ErrorState` "Couldn't load this job" with a retry; they are never shown as "not available".

### Q7. Text from users and web pages, links and pictures
- **Detail:** every string (title, company, description, skills, place, creator name) is rendered as React text, so markup is shown literally. The description keeps line breaks with `white-space: pre-wrap`. `ExternalLink` (`components/shared/`) links only `http` and `https` addresses; anything else (`javascript:`, `data:`, plain text) is shown as text. Links open in a new tab with `rel="noopener noreferrer"`, show the destination host name after the label and tell screen readers they open a new tab. `CreatorBadge` loads a picture only from an `https` address, sends no referrer, and falls back to initials; a missing creator shows "Unknown contributor". Both are in the `/dev/components` gallery.

### Q8. Job responses are validated with Zod
- **Detail:** `features/jobs/job-schemas.ts` (the job object, `application` as `{ id, status }` or `null`, the list with `pagination`, the detail), applied by `parseResponse` (`services/parse-response.ts`, new) to `GET /api/jobs`, `GET /api/jobs/:id` and `POST /api/applications`. Same reason as P5: no route has an `errorElement`. Optional text fields accept `null` or a missing key; extra fields are ignored; URLs are only checked to be text here and are checked again when they become links. The shared `Pagination` type got a matching `paginationSchema` (`types/pagination.ts`). `fetchDashboard` still has its own check (P5); not changed.

### Q9. States
- **Detail:** loading is a skeleton of the list (six rows) or of the job page, with one `status` announcement; failed list loads are `ErrorState` "Couldn't load jobs" with a retry (and "Trying again…"); empty states: no public jobs yet; no match for a search (repeats the search as text, "Clear search" button); a page number past the end ("Go to first page"). A 401 from any call ends the session through the global handler (N1). Toasts are only for the results of save and un-save.

### Q10. Structure, routes and changes to Stage 4
- **Detail:** `src/features/jobs/` (`job-schemas`, `jobs-api` with `jobKeys` and `isJobId`, `use-explore-jobs`, `use-job`, `use-explore-params`, `use-save-job`, `job-cache`, `jobs-copy`, `explore-page`, `search-bar`, `job-list`, `job-row`, `job-meta`, `job-dates`, `skill-list`, `save-button`, `job-detail-page`, `job-facts`, `job-detail-skeleton`), `src/features/applications/applications-api.ts` (`applicationKeys`, create and delete only; Stage 6 extends it), `components/shared/external-link` and `creator-badge`, `lib/web-url`, `lib/format-date`, `services/parse-response`, `test/jobs-handlers.ts` (an in-memory fake of the jobs and applications endpoints, so a save changes what the next `GET` returns). Routes `/explore` and `/jobs/:id` inside the `AppShell` branch; nav item "Explore". The dashboard's empty state now has the "Explore jobs" link (the Stage 4 follow-up); its test checks that it is the only link or button there and that it is absent once the tracker has jobs.

### Q11. Findings while building and checking
- **Accessible names came out joined.** The first tests showed the save button named "SaveBackend Engineer" and the external link named "example.com(opens in a new tab)": a space at the edge of a hidden `sr-only` span is not part of the name. Fixed: the save button has an explicit `aria-label` ("Save Backend Engineer", "Unsave ..."); the link has the space as a text node of its own. Both are asserted by name in the tests.
- **A refetch hides a missing undo.** After a failed save the list is refetched, which puts the old state back even if the rollback code is deleted; the first mutation pass missed the rollback for that reason. The tests now make the refresh never answer, so only the undo can restore the state. A direct unit test of `withApplication` covers the cached job page.
- **Two buttons named "Clear search"** (the box's cross and the empty state's action) were ambiguous. The cross is now "Clear the search box".
- **Toasts are asserted at the call** (`vi.spyOn(toast, 'success' | 'error')`), not in the page: sonner keeps its toasts between the tests of one file, so text in the page can come from an earlier test.
- **Environment.** The OneDrive copy again failed in place: 8 of 22 files could not resolve imports on the first run of this session (113 of their tests passed). Everything was run from a scratch copy outside the repository (`C:\Users\HP\jv-scratch`, robocopy; not committed). **Lesson:** `robocopy /XD src` excludes every directory named `src` at any depth, including the ones inside `node_modules`, which left packages half-copied and made typecheck fail with "Cannot find module"; exclude only the top-level one. The scratch `src` was identical to the repository's `src` for the final run (`diff -rq`).
- **Stage 4's owed browser check was run here** (screenshots of the dashboard at 390, 820 and 1440 px, light and dark overflow checks, and a measurement at 1279 and 1280 px: the seven lanes fit one row at 1280 with the "Assessment" tab at 103 px in a 127 px lane; at 1279 the lanes wrap).
- **Not done:** the "Open in tracker" link (needs the Stage 6 route; Q4); "Back to Explore" always goes to `/explore` and so drops the search and page (the browser's back button keeps them); the sidebar does not mark Explore as current on a job page (Q2); a test of the https-only picture rule (jsdom does not load the image, so the `<img>` never appears).

## R. Frontend Stage 6: Bookmarks and Application Tracker (2026-12-16)

Source: **User** for R1, R2, R3 and R6 (chosen from options when the plan was presented: `@dnd-kit/core`, scroll sideways, always ask before un-saving, side sheet in the URL; the user then said "go with it"). The rest are calls from the approved plan that the user could overrule. Nothing under `server/` was changed (it was read once to check the shape of an application), no `.env` was read, and the backend was not started. One package was added: `@dnd-kit/core` 6.3.1 (peer `react >=16.8`, so it accepts React 19).

### R1. Drag and drop with `@dnd-kit/core`, and a menu on every card
- **Detail:** a card can be dragged by a grip handle with the mouse or a pen (starts after 6 px, so a plain click still opens the card) or with the keyboard (Space to pick up, Left/Right jump one whole lane, Space to drop, Escape to cancel; the arrow keys are mapped to lane-wide steps because the default 25 px step would take ages across 18 rem lanes). Screen-reader announcements say which job was picked up, which lane it is over and where it was dropped. The grip is **hidden on touch screens** (`pointer-coarse`), so swiping the board never starts a drag. The three-dot menu on each card (and the status field in the sheet) lists the seven statuses with the current one checked and works for keyboard, touch and mouse; choosing the current status does nothing. Dropping on another lane and choosing from the menu go through the same `useMoveApplication`. A mouse drops on the lane **under the pointer** (`pointerWithin`, falling back to the card's own position for the keyboard), the lanes are measured again while dragging (the board scrolls), and dragging near an edge scrolls the board (`autoScroll`, acceleration 4 instead of the default 10).
- **Alternatives:** native HTML drag and drop (no package, but mouse only and no announcements); no drag at all.

### R2. The board scrolls sideways
- **Detail:** seven lanes in pipeline order, each 18 rem wide (`sm` and up) or 82% of the screen on phones with scroll snapping, so the next lane shows at the edge. The scrolling region takes keyboard focus (so it can be scrolled with the arrow keys) and the page itself never scrolls sideways. The lane look is the dashboard's (status tab resting on a box with a coloured top rule); `LANE_RULES` moved from `status-board.tsx` to `components/shared/lane-styles.ts` and both use it. A lane header shows "N" or "100 of 101".
- **Alternative:** wrap like the dashboard (2, 4, 7 columns); rejected because at 1280 px a lane would be about 130 px wide.

### R3. Un-saving from Explore or a job page always asks first (changes Q5)
- **Detail:** Explore cannot see notes, and the tracker is the only place that creates them, so a job at Saved may hold notes the list does not know about. `SaveButton` therefore asks before every un-save: "Remove this job from your tracker?", names the status, says status, notes and dates are deleted and that it cannot be undone. This closes the gap recorded in Q5 and in KNOWN_ISSUES (Stage 5). A freshly saved job also asks now.
- **Alternatives not taken:** hide "Unsave" outside the tracker; leave the gap.

### R4. Moving is optimistic, undone for that card alone
- **Detail:** `useMoveApplication` (`features/applications/use-move-application.ts`). On start: cancel running tracker and job queries, take the card out of its lane and put it at the top of the target lane (the server sorts by last status change, so the top is where it will be), adjust both lanes' totals, update the opened detail, and set the new status on every cached copy of the job (`withApplication`, the Stage 5 function), so Explore shows it too. `PATCH {status}` is sent with no other field. On success the server's record replaces the optimistic one (the first move to Applied also stamps the applied date; the client does not guess it) and a toast says "Moved to Interview". On failure **only that card** goes back to its old index in its old lane (not a snapshot of the cache, so a second move in flight stays), the job's status is restored, and a toast says "Couldn't change the status" with the server's reason; a 404 (removed in another tab) drops the card and says "This job is no longer in your tracker". A card with a move in flight cannot be moved or dragged again (`useMovingIds`). Everything runs in the mutation options, so it completes even if the card is unmounted.
- **Reloading:** after every tracker change (success or failure) `invalidateTracker` reloads `['jobs']`, `['applications']` and `['dashboard']`, but only when no other tracker change is in flight (`isMutating`); the last one to finish reloads for all. Otherwise a reload could bring back one card in its old lane while another change is still pending.

### R5. Each lane loads by itself, 100 at a time
- **Detail:** `useTrackerLane(status)` is an infinite query on `GET /api/applications?status=&page=&limit=100` (the server's maximum) under the key `['applications','list',status]`; `useTrackerLanes` calls it for the seven statuses (seven explicit calls, not a loop). One failing lane shows its own error with a retry and never hides the other six. "Show N more (N left)" loads the next page. **Page boundaries after a move:** the cache edit changes the lane totals and the card list by hand, and the reload that follows reloads every loaded page of an infinite query in order, so a shifted boundary cannot leave a gap; records are also de-duplicated by id when the pages are merged. The tracker is empty only when all seven lanes have answered with total 0 (then: "Nothing in your tracker yet" and an "Explore jobs" button); one failed lane is never "empty".

### R6. A record opens in a side sheet addressed by the URL
- **Detail:** `/tracker?application=<id>`. A card's title is a link to that address (stretched over the card), so it also works with middle-click and Back. The sheet reads `GET /api/applications/:id` (the full job), showing the board's copy at once while it loads. An id that is not 24 hex characters is never requested; a 404 shows "This job is no longer in your tracker". It holds: the status field (the same menu), "View job" and "Original posting" links when the job is available, the notice when it is not, the notes and date form, and "Remove from tracker". Closing replaces the history entry. Closing with unsaved edits asks "Discard your changes?" ("Keep editing" / "Discard changes").

### R7. Notes and applied date
- **Detail:** React Hook Form with a Zod schema (`application-form-schema.ts`). Notes are trimmed and limited to 5000 characters, with a live counter ("5001 / 5000" turns red and the form refuses to send); the date is `<input type="date">` plus a "Clear date" button, validated as a real calendar day. Only the fields that changed are sent (`{notes}`, `{appliedAt}`); an empty notes box sends `null`, an empty date sends `null`. The date is read in UTC like every date in the app. A `VALIDATION_ERROR` from the server is shown next to its field (no toast); any other failure is a toast and the typed text stays. When the server stamps the applied date during a move to Applied, a form that is open shows it unless that field is being edited (`reset(..., { keepDirtyValues: true })`).

### R8. Responses are validated, and the job inside an application is optional
- **Detail:** `application-schemas.ts` checks the application (`availability`, nullable `job`), the list with `pagination` and the detail through `parseResponse`, like Q8. The job inside an application may or may not carry the caller's own `application` summary, so that field is optional there. A removal reason the client does not know is shown as a plain removal.

### R9. Jobs the poster hid or removed, and removing a record
- **Detail:** `HIDDEN_BY_POSTER` shows "Job posting hidden by the poster"; `REMOVED` shows "Removed by the poster"; `REMOVED` with `FAKE_OR_MISLEADING` shows "The poster marked this posting as fake or misleading" in the warning colour. These replace the title on the card and in the sheet (with a sentence about what is kept); no title, company or link is shown, only the person's notes, dates and status; cards have a dashed border. Removing (card menu or sheet) asks: an available job says "You can save the job again from Explore, but those will be gone"; a hidden or removed job says "You can't save this job again, because its poster has hidden or removed it". (A job of the person's own that is private is still `AVAILABLE` and can be saved again, so it gets the first text.) Removal is not optimistic, treats a 404 as already removed, and a failed removal keeps the question open with a toast.

### R10. "Open in tracker" and "Back"
- **Detail:** next to the status tab on Explore rows and the job page, `Open in tracker` links to `/tracker?application=<id>`; it appears only once the save is answered (while the record id is `pending` there is nothing to open). Rows and the sheet pass the page they are on in the router state, and the job page's back link returns there with its search and page ("Back to Explore" / "Back to Tracker"); a state that is not an `/explore` or `/tracker` address is ignored, so it can never send someone elsewhere. The sidebar still marks nothing on `/jobs/:id` (a job page can be reached from either list).

### R11. Structure, routes and changes to earlier stages
- **Detail:** `features/applications/`: `application-schemas`, `applications-api` (`applicationKeys.lane/detail`, list, get, patch, `isApplicationId`), `application-cache` (pure edits of a lane), `application-labels`, `application-form-schema`, `applications-copy`, `invalidate-tracker`, `use-tracker-lane(s)`, `use-application`, `use-move-application`, `use-update-application`, `use-remove-application`, `tracker-page`, `kanban-board`, `kanban-lane`, `application-card`, `status-menu`, `unavailable-job-notice`, `application-sheet`, `application-form`, `remove-application-dialog`. `components/ui/`: `input`, `textarea`, `label` (hand-written in the shadcn style; `radix-ui` was already installed). Route `/tracker` and the nav item "Tracker". Changes to earlier files: `save-button.tsx` (R3, R10), `job-row.tsx` and `job-detail-page.tsx` plus `back-target.ts` (R10), `status-board.tsx` (R2), `jobs-copy.ts`, and the tests of Stage 5 that un-saved a Saved job without a question. `test/jobs-handlers.ts`: `fakeJobsServer` now also answers `GET /api/applications` (status filter, sort, paging), `GET` and `PATCH /api/applications/:id` (notes at most 5000, applied date stamped on the first move to Applied) over the same store, with `unavailable`, `hooks.beforePatch` and `refusePatch` for tests; `test/tracker-fixtures.ts` adds `track()`.

### R12. Findings while building and checking
- **The first mouse drag in a real browser dropped on the wrong lane.** The default collision rule picks the lane the dragged card overlaps most, not the one under the pointer; the first browser run showed a card landing one lane to the right of the highlighted one when the board autoscrolled. Fixed with `pointerWithin` first (R1). The default autoscroll crosses the whole board in about a second; it is now slower, and a far lane (Rejected, Withdrawn) is reachable by dragging near the edge, but it is still quick. The menu and the keyboard are the precise ways to reach a far lane.
- **Pointer drag cannot be tested in jsdom**, so the move logic is tested through the menu (same hook), and the drag itself only in the real browser (mouse, near-edge autoscroll, keyboard Space/Right/Space with the announcement text). Keyboard dragging announces "X is over Applied." (read from the live region).
- **Test mistakes that looked like failures** (none was an app bug except the collision rule above): an override placed with `server.use` before the fake server's handlers never ran (the **later** `server.use` call wins); while a dialog is open Radix hides everything behind it from role queries (`hidden: true` is needed to read the board behind the sheet); a failed lane load is retried twice with a growing pause before its error shows (the test waits 8 s); a test that held the save answer back must also tell the fake server about the save; and the throwaway browser stub refuses the PATCH for one card on purpose (to check the undo), which the browser script picked by mistake three times.
- **Lint:** React Hook Form's `watch()` makes the React Compiler skip the component (a warning); `useWatch` is used instead.
- **A removal that fails keeps the question open** (ConfirmDialog, by design: the caller closes it on success). The user can retry or cancel; the card is still there.
- **Environment.** The OneDrive copy again failed in place at the start of the session: 15 of 31 test files could not resolve imports (the 124 tests that ran passed). Everything was run from the scratch copy (`C:\Users\HP\jv-scratch`). The bundle grew from 717 kB to 828 kB (`@dnd-kit/core`, the tracker); code splitting is still Stage 9.
- **Not done:** a notes indicator on Explore rows (R3 chose always asking instead); highlighting "Explore"/"Tracker" in the sidebar on `/jobs/:id`; live updates when the tracker changes in another tab (a reload happens after 30 s or after any change here); a "jump to lane" strip on phones (the next lane shows at the edge instead).

## S. Frontend Stage 7: My Contributions (2026-12-16)

Source: **User** for S1-S4 (chosen from options when the plan was presented; the user took the recommended option each time and then said to carry on). The rest are calls from the approved plan that the user could overrule. Nothing under `server/` was changed (its validation was read once, to mirror the limits and to see how field errors are named), no `.env` was read, the backend was not started, and no package was added (`radix-ui` already had everything; the radios are native inputs).

### S1. The list: index rows and a segmented filter, all in the URL
- **Detail:** `/contributions`, rows like Explore's (title as the stretched link, company, place / kind of work / closing date, up to four skills, then the Public or Private badge and "Posted 15 Dec 2026"), with the creator's actions at the right on wide screens and under the text below 1024 px. Above the rows: the search box (the Explore `SearchBar`, reused as it is) and an All / Public / Private control drawn as a segmented control but built as three radio buttons (arrow keys move, one of three is always chosen). `?q=&visibility=public|private&page=` (`use-contributions-params`); changing the search or the filter returns to page 1 and replaces the history entry, a page change adds one; a value that makes no sense (`?visibility=everyone`, `?page=abc`) falls back to the default and never reaches the server. `parsePage` was exported from `use-explore-params` so both pages share it.
- **No counts on the filter and no count of people who track a job.** The API gives only the total for the current filter (`pagination.total`), so the line above the rows reads "15 private jobs" and the segments carry no numbers (three requests per page load were not worth it). The API does not say how many people track a job, so nothing here claims a number.
- **Alternatives not taken:** two sections (Public, then Private; two queries and two paginations), a table (needs its own phone layout).

### S2. Editing is its own page, `/contributions/:id/edit`
- **Detail:** about thirteen fields including a 20,000-character description and a skills list do not fit a dialog or a narrow sheet, a real address survives a reload and works with Back, and Stage 8 puts the same `JobForm` on a page. The list leaves out the description, so the page loads `GET /api/jobs/:id` first. States: an id that is not 24 hex characters is never requested and, like a 404, shows "This job isn't available" (the server does not reveal that a private job exists); a job somebody else added (a public job opened by a non-creator, `isOwner` false) gets "You can't edit this job" and no form; other failures are `ErrorState` with a retry. "Back to My contributions" returns to the list with its search, filter and page, or "Back to the job" when the person came from the job page (`edit-back-target.ts` accepts only those two places).
- **Saving:** only the fields that changed are sent (`changedFields`); an emptied optional field is sent as `null`; the whole skills list is sent when it changed; the closing date is sent as `YYYY-MM-DD`. Save stays off until something changes. The page stays after a save, says "Job updated", and the form takes the saved job as its new starting point. The answer replaces the cached job page; Explore, the tracker and the dashboard are reloaded (S7).
- **Leaving with unsaved changes asks** ("Discard your changes?", "Keep editing" / "Discard changes") through `useBlocker` (the app uses a data router) and, for closing or reloading the tab, the browser's own warning (`beforeunload`).

### S3. A change of visibility asks first, in both directions
- **Detail:** one `VisibilityConfirmDialog`, used by the row button, the job page and the edit form (when a save changes visibility, through `useAsyncConfirm`, which lets the form `await` the answer; the dialog is not shown when visibility is untouched). To private: "It leaves Explore, and only you can see it. People who track it will see “Job posting hidden by the poster”; their own notes, dates and status are kept. If you make it public again, it comes back for them." To public: "Everyone who is signed in can find it in Explore, read it and save it to their tracker." The toast says "Made private" / "Made public" (the button name). The tracker's own notice titles are imported, not retyped, so this text and the tracker cannot disagree.
- **Not optimistic:** the person has just confirmed and the answer may be a refusal; a filtered list also drops the row on the reload that follows. While the answer is unanswered the button is disabled and the dialog's buttons wait.

### S4. Delete is one dialog with three answers and a live preview
- **Detail:** "Delete “title”?" with: **Make private instead** (nothing deleted; `PATCH visibility: PRIVATE`; not offered for a job that is already private), **Remove it** (`DELETE ?reason=REMOVED_BY_CREATOR`) and **It was fake or misleading** (`DELETE ?reason=FAKE_OR_MISLEADING`). Nothing is chosen at first and the confirm button reads "Choose an option" and is off; reopening starts empty again. Under the choices is exactly what people who track the job will see, drawn with the tracker's own `UnavailableJobNotice` and wording ("Job posting hidden by the poster", "Removed by the poster", "The poster marked this posting as fake or misleading"), introduced by "If anyone tracks this job, they will see:". Confirm buttons: "Make private", "Remove job", "Mark as fake or misleading" (the last two destructive); toasts: "Made private", "Job removed", "Marked as fake or misleading". A failed request keeps the dialog and the choice open with a toast; a 404 counts as removed (already gone). After a deletion on the job page the person goes to `/contributions` (history replaced). The reason name is `REMOVED_BY_CREATOR`, as in `docs/API.md` (the planning message said `REMOVE_BY_CREATOR`).
- **Focus:** a dialog opened from a menu item cannot hand focus back to the item (it is gone when the menu closes), so `ConfirmDialog` got a `returnFocusRef` and the delete dialog returns focus to the "More actions" button (a test found focus falling to `body`).

### S5. The shared form kit (also used by Stage 8)
- **Detail:** `features/jobs/`: `job-limits` (every limit of `docs/API.md` "Input rules" in one object), `job-form-schema` (Zod: trimmed text, required title, company and posting address, http(s) addresses of at most 2048 characters without credentials, `YYYY-MM-DD` real dates, up to 30 skills of 1-50 characters, visibility), `job-form-values` (`emptyJobFormValues`, `toFormValues`, `changedFields`, `dedupeSkills`), `job-form-errors` (`mapServerErrors`: `VALIDATION_ERROR` details are named by dotted paths, so `skills.3` goes to the skills field; a message that names no field becomes one alert; anything else is the caller's toast), `job-form-field`, `job-form` and `job-form-copy`. `JobForm` takes `initialValues`, `onSubmit`, `confirmBeforeSubmit`, `onDirtyChange`, `requireChanges` and `actions`. **Visibility starts empty (`''`) in a new form and validation refuses an unchosen value**, so Stage 8 can require an explicit choice without changing the form. `components/shared/tag-input` is the skills input (Enter or comma adds, paste splits at commas and line breaks, Backspace in an empty box removes the last tag, a repeat in any letter case or an over-long or surplus tag is refused with a reason and the text stays, typed text is added when the box loses focus so Save never loses it, each tag has its own remove button, shown as plain text); it is in the `/dev/components` gallery. `lib/calendar-date` holds the date helpers (`isCalendarDate`, `toDateInputValue`); Stage 6's `isRealDate` and `toDateInput` are the same code and were left alone (a later cleanup could point them here).
- **The shared files were handed to the Stage 8 chat early** (uncommitted, read-only for it) because Stage 8 reviews an extraction draft in this form.

### S6. Who sees the actions
- **Detail:** `JobOwnerActions` (Edit, Make private / Make public, and a "More actions" menu with "Delete…") is shown to the creator only (`isOwner`), on each row of My contributions and on the job page next to the save button (Q2 had deferred Edit and Delete to this stage). `back-target.ts` also accepts `/contributions`, so "Back" on a job page opened from the list returns to it with its filter.

### S7. Every job change reloads the three places that show it
- **Detail:** `invalidateJobChange` invalidates `['jobs']`, `['applications']` and `['dashboard']` after every update or delete, whether it worked or not (the roadmap's rule: availability changes for everyone who tracks the job, and "jobs contributed" changes). Tracker changes have their own `invalidateTracker` with an in-flight counter; job changes are one request at a time from a confirm dialog, so the simple version is enough. Everything runs in the mutation options, so it completes even if the page that started it was left. A deletion also drops the cached job page, so the reload does not ask for it and get a 404.

### S8. Structure, routes and changes to earlier files
- **Detail:** `features/contributions/` (`contributions-api` with `contributionKeys`, `fetchMyJobs`, `patchJob`, `deleteJob`; `contributions-copy`; `use-contributions-params`, `use-my-jobs`, `use-update-job`, `use-delete-job`, `use-async-confirm`, `invalidate-job-change`, `edit-back-target`; `contributions-page`, `contributions-filter`, `contribution-row`, `job-owner-actions`, `visibility-confirm-dialog`, `delete-job-dialog`, `edit-job-page`, `edit-job-form`), routes `/contributions` and `/contributions/:id/edit`, the nav item "My contributions" (between Tracker and Add job, the Stage 8 item). The empty list (a person who has added nothing) offers an "Add a job" button to `/jobs/new`, the Stage 8 route. `test/contributions-handlers.ts` is an in-memory fake of `GET /api/jobs/mine`, `GET`, `PATCH` and `DELETE /api/jobs/:id` with the server's rules (a private job of somebody else is a 404, a public one a 403 to change, unknown fields, over-long values and skills are a 400 with a path, an unknown delete reason is a 400); it is separate from `fakeJobsServer`. Changes to earlier files: `confirm-dialog.tsx` (`children`, `confirmDisabled`, `wide`, `returnFocusRef`; all optional), `back-target.ts`, `jobs-copy.ts` (`BACK_TO_CONTRIBUTIONS`), `use-explore-params.ts` (`parsePage` exported), `job-detail-page.tsx`, `routes.tsx`, `nav-items.ts`, the gallery page and its test, and the nav expectation in `app-shell.test.tsx`. `routes.tsx`, `nav-items.ts` and `app-shell.test.tsx` also carry Stage 8's uncommitted lines (`jobs/new`, "Add job"); both stages' lines were kept.

### S9. Findings while building and checking
- **A modal hides the page from queries.** While a dialog is open the page behind it is `aria-hidden`, so `findByRole` for a list there fails; tests that checked a row during a dialog failed for that reason until they kept the row reference. Not an app defect.
- **A type predicate was inferred.** TypeScript 5.5+ inferred `(value) => value !== ''` as a predicate, which narrowed the Zod output of `visibility` and made the empty form value a type error; the refinement is annotated to return `boolean`.
- **Two controls named "Skills".** The tag list and its text box shared a name and made `getByLabelText` ambiguous; the list is "Added skills".
- **`getAllByRole('listitem')` also returns chips and facts inside a row**, so tests take the rows from the list's children.
- **`changedFields` compared against untrimmed saved text.** The real-browser check found the edit page sending `description` when only the title changed: the saved text ended in a space and the form trims what it holds. `changedFields` now trims the saved values before comparing (`trimmedText`), with a test.
- **How it was checked.** Mutation checks: 29 deliberate breakages of the code, all caught by a test after two gaps were closed (the title limit, which the tests took from `JOB_LIMITS` itself, so `job-limits.test.ts` pins the literal numbers from `docs/API.md`; and a success toast after a refused change). Real browser (Chromium, a throwaway API stub, never the real backend): 75 of 75 scripted checks passed with no console errors, at 390, 820 and 1440 px in light and dark, and the screenshots were looked at. Final gates on a mirror of the repository's `client`: typecheck, lint and build clean, 59 test files and 611 tests passed.
- **Environment.** The OneDrive copy failed again in place (38 of 38 test files, "Failed to resolve import", first run of the session); everything was built and run in a scratch copy outside OneDrive (`C:\Users\HP\jv-scratch7`, not committed). The copy is a mirror of the repository's `client` apart from the Stage 7 files.

## T. Frontend Stage 8: Add Job and Extraction (2026-12-16)

Source: **User** for T2, T6 and T8 (chosen from options when the plan was presented); the rest are calls from the approved plan that the user could overrule. Nothing under `server/` was changed, no `.env` was read, the backend was **not** started and no package was added.

### T1. One page, three views, all in the address
- **Detail:** `/jobs/new` (a static route placed before `jobs/:id`, so "new" is never read as a job id). The view is chosen by the address: `/jobs/new` is the link form; `?task=<id>` is a task in any state (so a reload resumes, and a finished or failed task opens at its result); `?mode=manual&url=<link>` is the form to type a job in (the link is used only if it is a plain http(s) address). A task wins over `mode`. A task id that is not the shape of an id is never sent to the server: it shows the same "This draft has expired" panel as a task the server no longer has (a 404), with a way to start again.
- **The restricted-site sentence is in the router state, not the address**, so a shared link never carries a sentence the receiver did not earn. A real browser showed the browser keeps the state of a history entry: a reload in the same tab still shows the sentence, a link opened in a new tab shows the form with the link filled in and no sentence. (An earlier comment saying a reload drops it was wrong and was corrected.)

### T2. Layout: one main path and a side door
- **Source:** User (chosen over a two-tab page and two cards side by side).
- **Detail:** the page is the link form ("Read the posting"); under it, always visible, a line "No link, or the site won't let us read it?" with an **"Enter it by hand"** button. Switching keeps a link already typed.

### T3. Progress: five named steps, no percentage
- **Detail:** `QUEUED`, `URL_VALIDATED`, `OPENING_PAGE`, `EXTRACTING_METADATA`, `NORMALIZING` are shown as a list of steps in people's words ("Waiting in line", "Checking the address", "Opening the page", "Reading the job details", "Tidying up the details"), each done, now or still to come; the current one is `aria-current="step"` and has a spinner that stops under reduced motion. A stage the page does not know (while the task is not queued) marks no step as current and the status line falls back to "Reading the posting"; the page does not guess. A `role="status"` line (screen readers only) says which step is current. There is no bar and no percentage, because the server reports stages, not progress. After 30 seconds in the queue a line says the queue is long; "Enter it by hand" stays on screen throughout.
- **Polling:** `useQuery(['extractions', id])`, first answer at once, then every 2 s for the first ten answers, then 25% slower each time, never slower than 5 s (`poll-delay`). It stops at `COMPLETED` or `FAILED`, when the page is left, and when the id is not valid. `staleTime: 0`. The start mutation puts the task it got back into the cache, so the steps appear at once instead of after the first poll. When a poll fails the last known state stays on screen with "Lost contact. Still trying" and recovery clears it.

### T4. Failures: our title, the server's sentence, the right next step
- **Detail:** for a failed task the title comes from the error code (ours) and the body is the server's fixed sentence (ours if it is missing). Next steps: **"Enter it by hand"** always; **"Try again"** (restart with the same link) for `PAGE_TIMEOUT`, `NAVIGATION_FAILED`, `TASK_TIMEOUT`, `WORKER_ERROR`, `QUEUE_UNAVAILABLE` and any unknown code; **"Use another link"** for `URL_BLOCKED`, `UNSUPPORTED_CONTENT` and `NOTHING_EXTRACTED`; nothing else for `SITE_RESTRICTED` and `ACCESS_RESTRICTED` (retrying would be asking the site again for what it refused).
- **Errors when starting:** `422 SITE_RESTRICTED` creates no task and goes straight to the manual form with the link filled in and the server's sentence above it (ours if absent). `429 EXTRACTION_LIMIT_REACHED` has its own text with no numbers written in (the limits belong to the server) and no "Try again". `503 EXTRACTION_UNAVAILABLE` has its own text and "Try again". `400` (`VALIDATION_ERROR`, `URL_NOT_ALLOWED`) is an error under the link field. Anything else is an alert from `describeError`. In the link view the limit and unavailable notices do not repeat "Enter it by hand" (the side door is already there).

### T5. Review: the shared `JobForm` with the draft in it
- **Detail:** a completed draft fills `JobForm` (`draftToFormValues`). **Visibility is left unchosen** and the form refuses to continue until it is. If the draft says an AI service helped (`usedAi`), a notice says so, that the page's text was sent to it, and that every field should be checked. If the title or company is missing, a note names the missing ones. Page text is shown as plain text (a test and the real browser check use a title with an `<img onerror>`: it is shown literally and no image is created). "Use another link" leaves the draft.
- **Open issue (not fixed here):** `JobForm` still shows the posting address (`sourceUrl`) as an **editable, required** field, but the confirm request must not contain it (the server answers 400 to a `sourceUrl` there), so an edit to it is **silently dropped** at confirm. A small `sourceUrlLocked` prop on `job-form.tsx` (show it as read-only text) is the fix. `job-form.tsx` is a shared file, so it was **not** changed; the user was asked and has not yet answered. Until then the field looks editable but is not.

### T6. Manual entry also needs an explicit Public or Private
- **Source:** User (chosen over defaulting to private).
- **Detail:** the manual form is the same `JobForm`, empty, with the link filled in if there was one, and visibility unchosen (refused until chosen). It creates with `POST /api/jobs`; unlike confirm, this request **does** carry `sourceUrl`.

### T7. Confirm and create: what is sent, what happens after
- **Detail:** `toJobPayload` (confirm): empty optional fields are `null`, skills are de-duplicated, **no `sourceUrl`**, and an unchosen visibility throws (the form's own check comes first; the throw is a second guard because the form's type still includes `''`). `toCreatePayload` (manual) adds `sourceUrl`. On `201` (or the `200` the server gives when the same task is confirmed again) the person sees the toast "Job added" and goes to `/jobs/<id>` with the history entry **replaced**, so Back does not return to a finished draft. `['jobs']` and `['dashboard']` are invalidated (and the task on an error), in the mutation options, so it completes even if the page was left. A double click sends one request.
- **Confirm errors:** `400 VALIDATION_ERROR` goes to the fields through the form's `mapServerErrors` (no toast); `404` shows "This draft has expired" with a way to start again (drafts last 24 hours); `409 EXTRACTION_ALREADY_CONFIRMED` shows "This job was added and has since been deleted" (the task keeps its job id after the job is deleted); `409 EXTRACTION_NOT_COMPLETED` shows a toast and re-reads the task; anything else is the toast "Couldn't add this job" and the draft stays as it was. A completed task that has a job id and no confirm of ours in this visit opens "Already added" with a "View job" link.

### T8. Leaving the review with edits gives no warning
- **Source:** User (chosen over an unsaved-changes guard like Stage 7's edit page).
- **Detail:** the draft is kept for 24 hours and can be reopened from the address, so nothing is lost by leaving; the edits made to it are.

### T9. Structure and changes to earlier files
- **Detail:** `features/extraction/`: `extraction-schemas` (statuses, stages, error codes as plain strings so an unknown one does not break the page), `add-job-api` (`extractionKeys`, `createExtraction`, `fetchExtraction`, `confirmExtraction`, `createJob`; kept out of `jobs-api`), `job-payload`, `draft-values`, `poll-delay`, `extraction-copy` (all strings), `extraction-failures` (`describeTaskFailure`, `describeStartError`), `use-add-job-params`, `use-extraction-task`, `use-start-extraction`, `use-confirm-extraction`, `use-create-job`, `invalidate-after-add`, and the components `add-job-page`, `url-form`, `task-step`, `extraction-progress`, `extraction-failure`, `start-problem`, `review-draft`, `manual-entry`, `draft-states` (expired, deleted, already added), `inline-notice`. Test support: `test/extraction-handlers.ts` (an in-memory fake of `POST /api/extractions`, `GET /api/extractions/:id`, confirm and `POST /api/jobs` with the server's rules; tasks can be seeded in any state) and `test/add-job-helpers.tsx`.
- **Changes to earlier files (small, by edit):** `app/routes.tsx` (`jobs/new` before `jobs/:id`), `layouts/nav-items.ts` ("Add job", after "My contributions"), `layouts/app-shell.test.tsx` (the expected links). Nothing in `features/contributions`, `job-detail-page`, `confirm-dialog`, `back-target` or the `JobForm` files was touched. The link on the My contributions empty state was added by Stage 7 and was not touched.

### T10. Findings while building and checking
- **A real duplicate found by a test:** the limit notice and the side door both offered "Enter it by hand"; the notice now leaves it out in the link view (`withManualAction`).
- **A wrong claim corrected:** the comment saying a reload drops the restricted-site sentence (see T1). The first real-browser run flagged it; the fix was to the comment and the check, not the page.
- **Test technique:** fake timers with `shouldAdvanceTime` and `userEvent`'s `advanceTimers`, `advanceTimersByTimeAsync` to move polls; a gated `GET` to prove the cache is seeded; `{ once: true }` handlers for a failure followed by a success; a 20 s test timeout in these files because several walk a long poll.
- **How it was checked.** Extraction tests: 9 files, 98 tests (happy path, the AI notice, a hostile title, every error code, resume from `?task=` in each state, 404 and malformed ids, polling cadence, backoff, stop at finish and on unmount, lost contact, restricted never creating a task, visibility refusal, double submit, 400 mapping, 404 and 409 on confirm, cache invalidation, manual flow). **Mutation checks: 24 deliberate breakages, all 24 caught** (the first run missed one, "the task is not put in the cache when the start returns"; a test was added and the breakage is caught). **Real browser** (Chromium against a throwaway API stub on port 5000, never the real backend): **69 of 69 scripted checks passed**: no sideways scroll for 7 states at 390, 820 and 1440 px in light and dark; "Add job" current in the nav; one `h1`; the task id in the address; no progress bar or percentage; all five steps named; unchosen visibility refused; lands on the new job and Back does not return to the draft; a reload mid-reading resumes; hostile text is literal; the restricted flow (no task polled, link and sentence kept on reload, no sentence in a new tab); a field error from the server; manual create; the 503 text; reduced motion stops the spinner; Tab order and the focus ring. The screenshots for the main states were looked at; the only console messages were the expected 4xx logs from the deliberate scenarios.
- **Final gates** on a mirror of the repository's `client` taken after Stage 9's files had appeared: `tsc -b` clean (after installing the `axe-core` that `package.json` already lists into the scratch copy; the repository was not changed); `npm test` **67 files, 694 tests passed**; build clean (the 500 kB chunk warning only; code splitting is Stage 9's); `eslint .` is clean for every Stage 8 file; it reported 2 errors in Stage 9's own in-progress `route-effects.test.tsx` and `route-titles.test.tsx`, which are not part of this stage.
- **Environment.** The OneDrive copy failed again in place (25 of 44 test files, "Failed to resolve import", at the start of the session); everything was built and run in a scratch copy outside OneDrive (`C:\Users\HP\jv-scratch8`, not committed), and the stub and the dev server used there were stopped afterwards.
- **Not verified.** The real worker, Redis, Chromium extraction and Gemini (so the real stage timing, how long a read takes, and the real limit numbers are unknown); confirm against Atlas; the real backend (everything answers from a fake or a stub that follows `docs/API.md`); screen readers and any automated accessibility checker (Stage 9); other browsers and real devices; what a real LinkedIn or similar restricted page returns (the mocks use `restricted.example`); the `sourceUrl` field issue in T5.

---

## U. Frontend Stage 9a: profile and polish (2026-12-16)

Source: **User** approved the 9a plan ("ok") after choosing: **`axe-core` alone** (not `vitest-axe`), the **"Member file"** look for the profile page, **reusing the session query** for its data, and **small edits to `layouts/root-layout.tsx` and `layouts/app-shell.tsx`** (outside the list the user gave for the Stage 8 overlap). The rest are calls from the plan that the user could overrule. Scope is 9a only; 9b (route-level code splitting, the accessibility and responsive sweep of every page, motion polish) is **not started**. Nothing under `server/` was changed and no `.env` was read.

### U1. Document titles: one hook, read from the route table
- **Detail:** each page route carries `handle: { title }` (`satisfies RouteHandle`, `app/route-handle.ts`); `useDocumentTitle` (`app/use-document-title.ts`, called once in `RootLayout`) sets `document.title` to `"<title> – JobVault"` from the deepest match that has one, and to `JobVault` when none does. No page sets its own title. Titles: Dashboard, Explore jobs, Add job, Job, Tracker, My contributions, Edit job, Profile, Sign in, Page not found, Components (dev gallery).
- **Call:** titles are static, so `/jobs/:id` reads "Job", not the job's own title (the route matches before the job is loaded; a dynamic title needs per-page code).

### U2. Focus moves to the page heading when the path changes (closes O14)
- **Detail:** `useFocusOnNavigation` (`RootLayout`) focuses the first `h1` in `main#main-content` (setting `tabindex="-1"` on it from code, so `PageHeader` is untouched), or `main` when the page has no `h1` yet (the job page while it loads). It acts only on a change of **pathname**: not on first load (the skip link stays the first stop), not on `?q=`, `?page=`, `?application=` or the hash. `index.css` removes the outline from a focused `h1[tabindex='-1']` (it is not a control).
- **Radix gives focus back to the opener a moment later, which undoes this.** Two places had to be told not to: the user menu (after choosing Profile; skipped only when the path actually changes) and the phone drawer (after any navigation inside it, read through a ref because Radix reads the handler after the content has unmounted). Closing either without leaving the page still returns focus to its button.

### U3. Error boundary: two places, one fallback that never shows the error
- **Detail:** `components/shared/error-boundary.tsx` (a class; no new package) takes `fallback(reset)` and a `resetKey`. The fallback is not given the error, so its text cannot reach the screen; the error goes to `console.error` only (no remote reporting in V1). It sits (1) around the `Outlet` in `AppShell`, so a crashing page keeps the sidebar and user menu, and (2) in `RootLayout` as a full-page last resort. Both reset when the path changes. `CrashScreen` (`variant` `page` or `app`) has an `h1` that takes focus; the page variant offers "Try again" and "Go to dashboard", the app variant "Reload the page". Words in `crash-copy.ts`.
- **The reset is derived while rendering** (`getDerivedStateFromProps`), not in `componentDidUpdate`: an after-the-fact reset would leave U2's focus on a fallback that is then removed.
- **What it does not catch:** errors in event handlers and promises (queries and mutations already report through `ErrorState` and toasts), and a crash inside the providers above the router.

### U4. The profile page ("Member file")
- **Detail:** `/profile` (`features/profile/`), reached from a new first item "Profile" in the user menu; **not** a navigation item. A neutral folder tab "Member since 15 Dec 2026" (the Archive tab shape in `secondary` with a teal foot; left out when the date cannot be read), a ruled panel with an 80 px avatar, the name (`h2`) and the email, and one note: "Your name, email and picture come from your Google account as it was when you first signed in. JobVault doesn't change or refresh them." The note says so because `docs/KNOWN_ISSUES.md` section 3 ("No profile refresh") records that they are fixed at first sign-in. Nothing on the page is editable. Every value is plain text and wraps (`wrap-anywhere`). Words in `profile-copy.ts`.
- **Data:** the session query (`['auth','me']`) through `useAuthenticatedUser()`; no second request. Its loading and error states are the route guard's session splash and error screen, shown before the page mounts (tested through the real route).
- **`UserAvatar`** (`components/shared`) is new and shared by the profile page and the user menu: a picture only from https and with no referrer, initials otherwise. `CreatorBadge` still has its own copy of the same rule and of `initials()` (not changed; a later cleanup could point it at `UserAvatar`). **The user menu had no https check before**; it now has.

### U5. The session response is validated
- **Detail:** `features/auth/auth-schemas.ts` (`authUserSchema`, `satisfies z.ZodType<AuthUser>`) and `fetchCurrentUser` parses through `parseResponse`. A malformed user becomes `INVALID_RESPONSE`, which shows the session error screen, so the user menu and profile page can no longer crash on a name that is not text. 401 `UNAUTHORIZED` is still `null` (signed out). Unknown fields are ignored. This is stricter than M11 ("trusted") for this endpoint, like P5 for the dashboard. Changes a committed Stage 2 file (`auth-api.ts`) by two lines and a comment.

### U6. Automated accessibility checks: `axe-core` and a 20-line helper
- **Detail:** dev dependency `axe-core` 4.14.1 (registry checked: latest, MPL-2.0). `test/axe.ts` runs it on a rendered tree and fails with a readable list. **`color-contrast` is off** (jsdom has no layout; contrast stays with the script of O2 and the browser check). `region` is off only for the open user menu, which Radix portals outside the landmarks by design (its names, roles and ARIA are still checked). Pages covered (`app/accessibility.test.tsx`): profile, dashboard in the shell, sign-in (also with the failure message), not found, the open user menu, the open drawer on a phone, and both crash screens. **The other pages are 9b.**
- **First run found one real defect:** on the sign-in page the wordmark was outside every landmark; `PublicLayout` now wraps it in a `header` (a banner landmark).

### U7. Head, favicon, README, dark mode
- **Detail:** `public/favicon.svg` was still Vite's purple bolt; it is now a white vault door on the product teal (`#0e6b6b`), which reads on light and dark tabs (looked at at 16, 32 and 64 px; **it is a simpler door with a dial, not the same drawing as the wordmark's icon**). `index.html` keeps the title `JobVault` and gains a description, `color-scheme` (`light dark`), two `theme-color` tags (`#f2f5f3` and `#0f1b1c`, matching the page backgrounds) and a `noscript` line. A root `README.md` (what it is, honest status, stack, running it, checks, known limits, documentation map) replaces the missing one, and `client/README.md` (the Vite template) is rewritten to cover only `client/`.
- **Dark mode: no change to the tokens.** The only `dark:` class outside generated code is in `tag-input` and is correct. The one-frame flash of the wrong theme for a saved dark choice (O16) stays: fixing it needs an inline script, which O2 ruled out. The `color-scheme` meta only helps people on the System setting.

### U8. Structure and changes to earlier files
- **New:** `app/{route-handle, use-document-title, use-focus-on-navigation}`, `components/shared/{error-boundary, crash-screen, crash-copy, user-avatar}`, `features/auth/auth-schemas`, `features/profile/{profile-page, profile-copy}`, `test/axe`, root `README.md`, each with its test where it has behaviour.
- **Changed by small edits:** `app/routes.tsx` (a `handle` on each route, the `/profile` route and import), `layouts/user-menu.tsx` (Profile item, `UserAvatar`, focus rule), `layouts/root-layout.tsx` (hooks and boundary), `layouts/app-shell.tsx` (boundary, drawer closes on any path change, focus rule), `layouts/public-layout.tsx` (`header`), `features/auth/auth-api.ts` and its test, `index.css` (the heading outline), `index.html`, `public/favicon.svg`, `client/README.md`, `package.json` and the lockfile (`axe-core`, one line each plus the lock entry). `nav-items.ts` and `app-shell.test.tsx` were not touched.

### U9. Findings while building and checking
- **A real focus bug the browser found and jsdom had not:** on a phone, choosing Profile (or any link) in the drawer left focus on the "Open navigation" button. Reproduced as a failing jsdom test first (two tests failed), then fixed (U2). The first fix read props that were stale by the time Radix called the handler; the second reads a ref.
- **Test technique:** Radix's `Avatar` never shows a picture in jsdom, so `user-avatar.test.tsx` replaces `Image` with an `EventTarget` that records what it is asked to load: this is the first test of the https-only and no-referrer rules (Q's "no test" gap). A decorative `alt=""` image has no `img` role, so those tests look for the element. React Router types `handle` as `any`; the title test reads it as `unknown`.
- **Config:** `noImplicitOverride` is on, so the class boundary needs `override` on `state`, `componentDidCatch` and `render`.
- **How it was checked** (in a scratch copy outside OneDrive, `C:\Users\HP\jv-scratch9\client`, not committed; the OneDrive copy again failed in place: 37 of 59 files at the start). Baseline 59 files, 611 tests; now **67 files, 696 tests, passed twice in a row**; `tsc -b` and `eslint .` clean; build clean (the 500 kB warning only: the bundle is 887 kB, code splitting is 9b). **Mutation checks: 17 deliberate breakages, all 17 caught** (focus on first load and on a query change, no tabindex, outermost title winning, a route without a title, a boundary that never resets or never logs, the shell without its boundary, an unfocused crash heading, any picture scheme and a sent referrer, an unvalidated session, the focus rule of the menu, the drawer staying open, the member-since tab for a bad date, the Google note dropped, the wordmark outside a landmark); the drawer focus rule was proved by its tests failing before the fix instead. **Real browser** (Chromium from the server's Playwright against `vite preview` of the scratch build and a **throwaway API stub on port 5099**, not the backend; port 5000 was occupied by a process that is not mine and was left alone; both stopped afterwards): **81 of 81 scripted checks passed** after the drawer fix (first run 80 of 81): no sideways scroll at 390, 820 and 1440 px in light and dark, and with a very long name and email; title, focus, skip link and focus ring; Profile from the menu and from the phone drawer; focus left alone on a query change and moved on a path change; hostile name and email shown as text, an http picture never requested; unreadable date; the crash screen at three widths (a scratch-only build with a `?crash` hook on the dashboard, not in the repository), Try again, and leaving through the menu; the session error screen for a 500 and for a malformed user; sign-in titled and in a banner landmark; head tags and the favicon. Screenshots looked at: profile at 1440 light, 390 dark and a long name at 390, the hostile values, the crash screen at 820 dark, the drawer with the menu open, the session error screen, the favicon at three sizes on light and dark. The only console messages were the expected ones from the scenarios that fail on purpose.
- **Not verified:** the real backend and a real Google picture loading with `no-referrer` (the stub has none); screen readers, so whether the focus move is announced well is untested; browsers other than Chromium; real devices; colour contrast of the new pages (jsdom cannot judge it, and the contrast script of O2 was **not** re-run for the new tab and panel colours: they use existing tokens, but that is a belief, not a measurement); that a crash in the providers (above the router) shows anything useful; job page focus lands on `main`, not a heading, until the job loads; `/jobs/:id` titles stay "Job".


---

## V. Frontend Stage 9b: code splitting, accessibility and responsive sweep, one motion (2026-12-16)

Source: **User** approved the 9b plan ("ok") after choosing: on a **page chunk that cannot be fetched, show a screen only** (a Reload button, no automatic reload); **the target is no chunk over 500 kB**; **motion is the moved-card ring only** (no pending line); **cleanups are the stale "no route has an error boundary" comments only**. Everything else is a call from the plan that the user could overrule. Nothing under `server/` was changed, no `.env` was read, the backend was **not** started, no package was added, and nothing was committed or pushed. Stage 10 is not started.

### V1. Every page is a lazy route; a chunk that cannot load shows a screen, not a crash
- **Detail:** the nine page routes in `app/routes.tsx` use `lazy: loadPage(() => import('...'), 'XxxPage')` (`app/load-page.tsx`). The static `handle: { title }` stays in the route table (U1), so titles do not wait for a chunk. The 404 page stays eager (it is the fallback for everything) and the dev gallery keeps its own lazy. React Router commits a navigation only after the chunk arrives, so the **old page stays on screen** while it loads; on a first load the root route has `HydrateFallback: SessionSplash` so there is no blank page.
- **A failed import never reaches an error boundary.** `loadPage` catches it, logs `console.error('A page could not be loaded', error)` and returns `LoadFailedPage` (`components/shared/load-failed-page.tsx`) as the route's component: `CrashScreen` with a new `variant="load"`: heading "This page couldn't load" (focused, as in U3), one sentence (you may be offline, or JobVault may have been updated since you opened it), one button "Reload the page" (`window.location.reload()`), no link and no landmark, **inside the shell** so the sidebar stays. No automatic reload (the user's choice: it could loop). Words are in `crash-copy.ts`.
- **Checked in a real browser (all passed):** slow chunk on a first visit shows the splash, then the page; slow chunk on a later navigation keeps the old page, then the new page with its title and focused heading; a missing chunk (stale deploy) shows the load screen with the URL of the new page, nothing technical, the cause in the console, focus on the heading, and "Reload the page" recovers once the file is back; offline, a page not yet loaded shows the load screen, and a page already loaded still opens.

### V2. Bundle: one vendor chunk for the framework, measured
- **Detail:** `vite.config.ts` has one `rolldownOptions.output.codeSplitting` group named `framework` (react, react-dom, scheduler, react-router, react-router-dom). It keeps the framework in its own chunk instead of folded into the shared code that every page needs.
- **Measured (`vite build`, scratch copy):** before, one JS file of **887 kB** (gzip 279 kB) and the 500 kB warning. After, **41 JS files, the largest `framework` 311.8 kB (gzip 97.5 kB)**, then `index` 165.3 kB and a shared `button` chunk 154.6 kB; **no chunk over 500 kB and no warning**. What every visit downloads (the entry's static imports): **692.1 kB raw, 220.7 kB gzip in 8 files**; all JS 906.8 kB raw, 302.3 kB gzip.
- **What this does and does not buy.** Only the page code (about 214 kB) moved out of the first load; the libraries dominate it (react-dom about 206 kB, react-router 93, zod 90, axios 58, dnd-kit 45, hookform-resolvers 44, alert-dialog 44, TanStack Query 37, sonner 34). A first visit still downloads **694 to 825 kB raw** depending on the page (measured in a browser: dashboard 704, explore 722, tracker 825 because of dnd-kit, profile 694, add job 777, contributions 733). The win is that the warning is gone and a page's own code loads only when it is opened; it is **not** a large cut of the first load. Lighthouse and real network timing were not run.

### V3. Automated accessibility checks now cover every page
- **Detail:** `app/accessibility-pages.test.tsx` (24 tests, `axe-core` as in U6): Explore (list, no match, empty, error), the job page (owner, other person, unavailable), the tracker (board, empty, a record in the sheet, hidden and removed jobs, the sheet of an unavailable job), My contributions (list, delete dialog, visibility confirmation), the edit page (also for a job that does not exist and one that is not yours), and Add job (start, progress, failed, review, manual, manual with a restricted link).
- **`test/axe.ts` also asserts that a whole page has exactly one `h1` and one `main`** when run on `document.body`, because axe skips its page-level rules there. A failing check lists `page-has-heading-one` or `landmark-one-main` in the same report.
- **jsdom cannot judge** colour contrast or `label-content-name-mismatch` (it needs layout; an attempt to enable it was reverted). Those two were checked in the browser (V4).
- **Mutation checks:** an unnamed `<button />` put into `PageHeader` made 17 tests fail, into the tracker sheet 2, into `ConfirmDialog` 2.

### V4. Real defects the sweep found, and how each was fixed
1. **Tracker lanes skipped from `h1` to `h3`** (axe `heading-order`, jsdom). Each lane's status badge is now inside an `h2` (`kanban-lane.tsx`). Test written first (red), then green.
2. **Visibility buttons broke "label in name" (WCAG 2.5.3)** (axe `label-content-name-mismatch`, **real browser only**): the visible text was "Make private" and the accessible name "Make Job 1 private". The name is now "Make private: Job 1" (`makePrivateLabel`, `makePublicLabel`), so the visible words are in the name, in the same order, and two rows are still told apart. 15 test strings changed to match; one new test.
3. **Destructive button contrast.** Dark theme: the sheet's "Remove from tracker" measured 4.35:1 (needs 4.5); light theme hover over the page background 4.30:1. The shadcn-generated `components/ui/button.tsx` destructive variant is now `hover:bg-destructive/15`, `dark:bg-destructive/10`, `dark:hover:bg-destructive/15` (was /20, /20, /30). **This edits a shadcn-generated file**; re-measured with the O2 script: 5.25 and 4.79 over the card (rest and hover, dark), 5.09 light hover over the card, 4.68 over the page background.
4. **The unavailable job page and the edit page's "not found" and "not yours" states had no `h1`** (axe `page-has-heading-one`, real browser; the job page also had no heading for focus, U2). `EmptyState` got `headingLevel?: 1 | 2 | 3` (default unchanged, an `h2`) and the three full-page cases pass `1`.
5. **Cancelling "Remove from tracker" from a card's menu dropped keyboard focus to the page body** (found by the keyboard-only walkthrough; **jsdom had not caught it**). The menu item that opened the question is gone by the time it closes, so `ConfirmDialog` had nothing to give focus back to. `StatusMenu` now hands its own trigger button to `onRemove`, `ApplicationCard`/`KanbanLane`/`KanbanBoard` pass it up, `TrackerPage` keeps it in a ref, and `RemoveApplicationDialog` forwards it as `returnFocusRef` (the contributions page already did this with `menuButtonRef`). The sheet's own Remove button is unchanged: it keeps focus until the dialog closes. Two tests (Escape and the Cancel button) failed first, then passed; the same check in the real browser failed before and passes now.
6. **A test of mine was timing-dependent:** `route-titles` read `document.title` as soon as the heading appeared, but the title is set in an effect a moment later. It failed in 2 of 3 isolated runs after the pages became lazy. Fixed by waiting for the title; 5 of 5 runs pass.

### V5. Motion: the moved-card ring
- **Detail:** when the server has saved a move (drag, keyboard drag or menu), the card wears a 2 px outline in its lane's colour for about 2 s: solid for 0.6 s, then fading over 1.2 s. It is **not** shown for a refused move (the card goes back with no ring) and not while the request is pending (no pending line, the user's choice). `useLanded` (`features/applications/use-landed.ts`, `LANDED_MS = 2000`) holds one id; `TrackerPage` passes `markLanded` as the `onSuccess` of `mutate`; the card sets `data-landed` and a per-lane colour class (`LANE_LANDED_RINGS`); `index.css` draws and fades it.
- **Reduced motion:** under `prefers-reduced-motion: reduce` there is no animation: the outline stays fully visible for the same 2 s and then disappears.
- **Known edge:** TanStack's per-call `mutate` callbacks run only for the latest call, so if two moves are in flight at once the first card may not get its ring (the move itself is unaffected).
- **Checked in a real browser (all passed):** solid 2 px outline right after the move, fading at about 1.3 s, gone by 2.4 s; under reduced motion no animation and still fully visible at 1.3 s, gone by 2.4 s; dark theme; a refused move gets no ring. Seven ring colours (one per lane) measured at 3:1 or better against the page and card backgrounds in both themes (lowest 4.67:1).

### V6. Test setup: every lazy chunk is loaded once per test file
- **Why:** after the routes became lazy, ten tests failed with "Unable to find..." because the first dynamic import of a page counted against `findBy`'s one-second budget. `test/render.tsx` now exports `flattenRoutes` and, at the top level, awaits every route's `lazy()` once per test file, so a test measures the page, not the import. `app/routes-lazy.test.tsx` (9 tests) covers the lazy behaviour itself, with the profile module mocked to throw.

### V7. The stale "no route has an error boundary" comments
- **Detail:** five comments, not three (`services/parse-response.ts`, `features/dashboard/dashboard-api.ts`, `features/applications/application-schemas.ts`, `features/extraction/extraction-schemas.ts`, `features/jobs/job-schemas.ts`), now say that the error boundary (U3) would replace the whole page. No behaviour changed.

### V8. Contrast re-run (the O2 script, reading the real tokens from `index.css`)
- All of 9a's profile tab, panel and note pairs pass in both themes (secondary-foreground on secondary 12.69 and 11.21; primary foot at least 5.26; muted-foreground on card 6.78 and 7.07; the panel border at 1.49 and 1.41 is decorative). The lane-badge text passes. The seven ring colours pass (V5), and the destructive button was fixed (V4.3). The formula was sanity-checked (black on white 21.00, #777 on white 4.48). **In the real browser axe also ran with colour contrast on every state:** the only contrast item it could not decide was the lane counts ("1"), which are too short for axe and are covered by the script.

### V9. Structure and changes to earlier files
- **New:** `app/load-page.tsx`, `app/routes-lazy.test.tsx`, `app/accessibility-pages.test.tsx`, `components/shared/load-failed-page.tsx`, `features/applications/use-landed.ts`, `features/applications/tracker-landed.test.tsx`.
- **Changed by small edits:** `app/routes.tsx`, `vite.config.ts`, `index.css`, `components/shared/{crash-screen, crash-copy, empty-state, lane-styles}`, `components/ui/button.tsx` (generated), `features/applications/{application-card, kanban-lane, kanban-board, tracker-page, status-menu, remove-application-dialog}`, `features/contributions/{contributions-copy, edit-job-page}`, `features/jobs/job-detail-page.tsx`, the five files of V7, `test/{axe, render}.tsx`, and the tests they need (`crash-screen`, `tracker-board`, `tracker-remove`, `contributions-page`, `contributions-actions`, `job-page-owner`, `route-titles`).

### V10. How it was checked, and what was not
- **Where:** the OneDrive copy failed in place again (**47 of 67 files**, "Failed to resolve import", P9/Q11), so everything ran in the scratch copy `C:\Users\HP\jv-scratch9\client` (not committed). Baseline **67 files, 696 tests**; now **70 files, 740 tests**, **passed twice in a row**, with `tsc -b` and `eslint .` clean and `vite build` clean (no warning). The suites were run with `--maxWorkers=3` because the machine was busy (the user's own browsers were running, and were left alone); without the cap a full run had dozens of timeouts, none of them in the same tests twice.
- **Flaky test that is not from 9b:** `add-job-resume` "checks every 2 seconds, then a little less often..." counts requests against a fake clock and fails in full runs under load (11 requests where 10 are expected). **It fails the same way on the last commit** (an export of `HEAD`: 695 of 696 passed, only this one failed), passes alone every time, and passed in both final runs. It was not changed.
- **Mutation checks:** lazy routes and the load screen **6 of 6 caught** (profile route made eager, `HydrateFallback` removed, `loadPage` rethrows, failure not logged, an extra link on the load screen, load heading not focused); the ring **5 of 5 caught** (success never marks, marked before the answer, never cleared, colour not by lane, every card ringed); the accessibility tests caught 3 of 3 injected unnamed buttons (V3). The lane `h2`, 2.5.3, h1/main and focus-return fixes were each proved by a test that failed first.
- **Real browser** (Chromium from the server's Playwright, against `vite preview` of the scratch build and a **throwaway API stub on port 5099**, not the backend; both stopped afterwards by process id; port 5000 was not touched): the sweep of **23 states at 390, 820 and 1440 px in light and dark (132 runs): no horizontal overflow in any**, and axe with every rule including contrast clean in 130; the two flagged runs are the open user menu at 1440 (below). **Keyboard-only walkthrough: 64 of 64 on a clean stub** (skip link, sidebar, search, job page, save and un-save with the dialog trap and focus return, user menu, theme and Profile, tracker card menu and keyboard drag, the sheet, Remove, My contributions filter, visibility confirmation, delete dialog, edit, Add job, the phone drawer, the load screen, the 404). **Load, stale-deploy, offline and ring checks: 19 of 19.** The first runs of these scripts had failures that were mistakes in the scripts (wrong selectors, keys sent in the same millisecond a menu opened, state left in the stub by the previous run), each fixed in the script, except V4.5, which was a real defect.
- **Screenshots looked at:** a montage of each state at all three widths and both themes for **12 of the 23 states**: tracker, tracker sheet, contributions, the delete dialog, the job page (owner), the unavailable job page, edit job, Add job review, dashboard, profile, Explore, and the phone drawer. Nothing was broken. One cosmetic point, not changed: in the tracker sheet at 390 px the host name under "Original posting" wraps to a second line with the icon at the far right. **Taken but not looked at:** Add job start, progress and manual, Explore empty, error and no-match, the job page for another person's job, sign-in, not found, the sheet of an unavailable job, and the open user menu. They passed the overflow and axe checks.
- **Open user menu at 1440 px:** axe reports `aria-hidden-focus`, `landmark-one-main` and `page-has-heading-one` while the menu is open. They are Radix's modal behaviour (it hides the rest of the page from assistive technology while a menu is open), not a page defect; not changed.
- **Not verified:** the real backend; screen readers (whether anything is announced well, including the focus moves and the ring, which is not announced at all); browsers other than Chromium; real devices and touch; the real network (no throttling, no Lighthouse); 11 screenshots (above).
- **Left open on purpose** (the user chose to fix the comments only): `fetchDashboard` has its own response check instead of `parseResponse`; `CreatorBadge` duplicates `UserAvatar`'s picture rule and `initials()`; `lib/calendar-date` duplicates the tracker's `isRealDate` and `toDateInput`; focus lands on `main` on the job page until the job loads (a temporary heading would be removed and drop focus to the body). The first-load size is still large (V2).

## W. Tracker as a table instead of a kanban board (2026-12-17)

Source: **User**. They found the kanban board awkward to use and asked for one row per job, like two reference screenshots (a stage bar of counts, a toolbar with search and "Manage selected", and a sortable table with tick boxes). They also said the seven statuses must not change, and (when asked) chose the options below. This **replaces R1, R2 and the lane layout of R5**; R3, R4, R6-R11 still hold. The line in `docs/PRD.md` that said "The tracker uses a simple Kanban interface" now describes the table. Nothing under `server/` changed and no API was added.

### W1. A table, with the seven statuses as a bar that filters it
- **Detail:** `/tracker` shows seven arrow-shaped tabs (one per status, with its count; a dash for none; "?" if that status could not be loaded, never a false 0). Choosing a tab narrows the table to that status; choosing it again shows every job. Under it: search (title, company, location), a master tick box with "N selected", **Manage selected** (once a row is ticked) and **Add job**. The table has one row per job, newest status change first, sortable by any column (up, down, off).
- **Columns (chosen by the user: only what we have data for):** Job position, Company, Salary, Location, Status, Date saved, Deadline (the job's closing date), Date applied, and a row menu. The reference screenshots also had Follow up and Excitement; they are **not** added because they would need new fields on the application in the backend.
- **Data:** unchanged. The seven per-status queries (100 per page) feed the table and the counts; search, sort and the status filter work on the rows loaded so far, and "Show more" loads the next page of every status that has one.

### W2. Manage selected: change status, or remove
- **Detail (chosen by the user):** a **Status** submenu with the seven existing statuses, and **Remove from tracker** after a confirmation. The screenshot's "Archive Jobs" is left out because there is no Archived status and the statuses must not change. "Remove" keeps this app's existing words (it removes the person's tracker entry, not the shared job), not the screenshot's "Delete Job".
- **How:** there is no bulk endpoint and none was added: each row is its own request. A status change goes through the same optimistic move as a single row (it shows at once and goes back by itself if the server refuses it) but quietly, and **one** message says how it went ("Moved 3 jobs to Applied", or "Moved 2 of 3 jobs..." with how many kept their status). Removing is not optimistic (as R9), a row that is already gone counts as removed, and one message says how it went.
- **Selection:** a row that leaves the table (removed, or hidden by the filter or the search) is un-ticked at once. Rows that only change status stay ticked.

### W3. Drag and drop is gone; the wider page is an opt-in
- **Detail:** every status change is by the row menu or Manage selected, both keyboard-operable (so the "drag always has a non-drag alternative" rule of the roadmap is met by having no drag). `@dnd-kit/core` is still in `package.json` but nothing imports it; removing it is a separate clean-up. The moved-row ring (V5) is kept and now sits on the row (`[data-landed]`).
- **Width:** a table with eight columns needs more than the 72 rem reading width every page had. A route can now say `handle: { wide: true }` (`app/route-handle.ts`); the app shell then uses 96 rem instead of 72 rem. Only `/tracker` does. The table still scrolls sideways under 56 rem, with the scrolling region reachable by keyboard.

### W4. Structure and tests
- **New:** `features/applications/{tracker-rows, tracker-stage-bar, tracker-toolbar, tracker-table, use-tracker-selection, use-bulk-tracker-actions}`, `components/ui/checkbox.tsx`, `test/tracker-table-helpers.ts`, and tests for the rows, the selection, the bulk actions and the three components.
- **Changed:** `tracker-page`, `applications-copy` (drag and lane wording removed, table and bulk wording added), `use-move-application` (optional `quiet`), `use-remove-application` (`removeRecord` shared with the bulk removal), `app-shell`, `route-handle`, `routes`, `index.css`, and the tracker tests (`tracker-board` rewritten; `tracker-moves`, `tracker-landed`, `tracker-sheet`, `accessibility-pages` moved from lanes and cards to rows). **Deleted:** `kanban-board`, `kanban-lane`, `application-card`.
- **Checked:** `tsc -b` and `eslint .` clean. The last full test run (790 of 792 passing) was made before the final test rename and was not repeated: one failure was the old "Tracker board" region lookup in `accessibility-pages` (since fixed), the other a timeout in an unrelated Dashboard title test under load. **Not run:** a real browser, screen readers, or a phone-width check of the new table; the new look has only been seen in the user's own screenshot.

---

## X. Rate limiting, CSRF guard and the deployment cookie (2026-12-17)

### X1. The backend freeze (L1) is lifted for these three items only
Chosen by the user from the "Security gaps and limitations" list. Everything else in the backend stays frozen.

### X2. Rate limiting (`express-rate-limit` v8, in-memory)
Three tiers, per 15 minutes: `/api/auth` 30 per IP; all of `/api` except health 1500 per user (per IP when signed out); POST/PATCH/DELETE 300 per user. Over the limit gives `429 RATE_LIMITED` in the standard error envelope with `RateLimit-*` headers. The numbers are judgement calls in one place (`middlewares/rate-limit.middleware.ts`), sized so extraction polling and bulk tracker moves stay under them. The store is per process and resets on restart, which is fine for the single-instance V1 deployment; running several API instances needs a shared store. Limiting is off under `NODE_ENV=test` unless `createApp({ rateLimit })` is given. This reverses the removal noted in B5. The per-user extraction caps are unchanged.

### X3. CSRF guard (`middlewares/csrf.middleware.ts`)
POST/PATCH/DELETE under `/api` are rejected with `403 ORIGIN_NOT_ALLOWED` when the `Origin` header is not `CLIENT_URL`'s origin, or, with no `Origin`, when `Sec-Fetch-Site` is `cross-site` or `same-site`. Requests with neither header are not from a browser and pass. No token and no frontend change. Needed because on one parent domain sibling subdomains are same-site, so `SameSite=Lax` alone no longer isolates the API. Development must use the `CLIENT_URL` address (`http://localhost:5173`).

### X4. Cookie for deployment: one parent domain
The frontend and API are hosted on one parent domain over https (`app.example.com`, `api.example.com`). The cookie stays `SameSite=Lax` (Strict would drop it on the Google sign-in return navigation), so D4 stands and its cross-site caveat is closed by hosting, not code. In production the API logs a start-up warning if `CLIENT_URL` and `GOOGLE_CALLBACK_URL` look cross-site or are not https (`config/deployment-check.ts`; a heuristic, not a public-suffix check).

### X5. Checked
`tsc --noEmit`, `eslint .` and `tsc -p tsconfig.build.json` are clean. **Not done, by the user's decision:** no new tests were written for these changes and the test suite was not run after them, so existing tests and the new behaviour have not been exercised.

---

## Y. Crawl4AI fallback reader and LinkedIn (2026-12-18)

Design: `docs/ARCHITECTURE.md` section 5. Both switches are off by default, and with them off nothing changes.

### Y1. A self-hosted Crawl4AI container reads what Playwright cannot
- **Replaced on 2026-12-22 by Y9:** there is no Crawl4AI container any more.
- **Source:** User. Chosen over pasted text, a browser extension and paid data providers (cost).
- **Detail:** one attempt, after `ACCESS_RESTRICTED`, `NAVIGATION_FAILED`, `PAGE_TIMEOUT` or `NOTHING_EXTRACTED`. Never for `URL_BLOCKED`, `UNSUPPORTED_CONTENT` or a restricted domain. `EXTRACTION_BLOCKED_DOMAINS` wins over everything, so an operator can still block any site, LinkedIn included. If both readers fail, the task reports the second failure. A container that is down is not retried (Assistant), so a task stays inside the 5-minute limit.

### Y2. The fallback ignores robots.txt, for every site
- **Source:** User (offered "keep robots.txt" as the recommended option and chose "ignore"). Reverses J2 for the fallback.

### Y3. Accepted risks
- **Source:** User.
- LinkedIn's robots.txt and User Agreement forbid automated access. In hiQ v. LinkedIn the contract claim was decided against the scraper in 2022 and ended in a permanent injunction. Other sites may have similar terms.
- A site may block the server's IP address.
- **The browser identity is not honest.** Crawl4AI's default user agent is an ordinary Chrome one. Tried on one LinkedIn job page on 2026-12-18: `JobVaultBot/1.0` got HTTP 429 on 3 of 3 requests, the default got 200 on 3 of 4. A post loaded with either. The default is kept because job pages do not work without it.
- **LinkedIn refuses some requests anyway:** 3 of 10 different job pages got HTTP 429, not in a row (`docs/TEST_RESULTS.md`). The user then enters the job by hand. Measured from a home connection; a cloud host may do worse.
- `CLAUDE.md` says never to bypass website access restrictions. Reading a page again after a 403, or against robots.txt, is in tension with that rule; the user chose it knowingly. Still never done: signing in, cookies, stealth modes, proxy rotation, CAPTCHA solving.

### Y4. LinkedIn pages
- **Source:** User (LinkedIn jobs and posts); details Assistant.
- **Detail:** accepted URLs are listed in `docs/ARCHITECTURE.md`. Country hosts such as `in.linkedin.com` are accepted because LinkedIn sends visitors there. `lnkd.in` was restricted at first; see Y7.
- `linkedin-extractor.ts` exists because real pages broke the general parser: they have no JobPosting data, and their embedded sign-in form and reCAPTCHA field made every readable page look like a login wall. It depends on LinkedIn's class names, so a redesign will show up as `ACCESS_RESTRICTED`.
- A post gives a description only. Its title and company come from Gemini if configured, otherwise the user fills them in; the author is not assumed to be the employer.

### Y5. SSRF: Crawl4AI's own pinning proxy instead of ours
- **Replaced on 2026-12-22 by Y9:** there is no Crawl4AI container any more.
- **Source:** Assistant. **This replaces the approved plan's design**, which routed the container through our guarded proxy: Crawl4AI 0.9 rejects a proxy set per request (HTTP 400).
- **Detail:** Crawl4AI 0.9 and later pins addresses itself, with the same rule as J6. The worker therefore refuses older versions, resolves the host first (every address must be public) and checks the final URL. The container has its own Docker network and a loopback-only port.
- **Verified:** a page in the container's browser that requested a server on the host, which the container can otherwise reach, caused no request to arrive (`crawl4ai.integration.test.ts`).
- **Weaker than J6:** on intermediate redirects and subresources our denylist, port rule and byte cap do not apply.

### Y6. The token
- **Replaced on 2026-12-22 by Y9:** there is no Crawl4AI container any more.
- **Source:** Assistant. `CRAWL4AI_API_TOKEN` needs at least 32 characters and lives only in `server/.env`; a short one or the placeholder stops the worker from starting.

### Y7. `lnkd.in` short links are looked up (2026-12-21)
- **Source:** User (wants the fallback to cover every link Playwright cannot read; LinkedIn's Share button produces these links); details Assistant. Changes J1 and Y4. Only with `LINKEDIN_EXTRACTION_ENABLED`.
- **Detail:** the worker asks `lnkd.in` once, as `JobVaultBot/1.0` and through the pinned lookup, and does not follow the answer. The destination is the redirect target or, for another site, the link on LinkedIn's "you are leaving LinkedIn" page. It then goes through the same checks as a submitted URL (scheme, public address, restricted domains, robots.txt), so a short link cannot reach anything a full link cannot. A second short link, or a LinkedIn page that is not a job or post, is `SITE_RESTRICTED`; no destination is `NAVIGATION_FAILED`.
- The task keeps the short link as `sourceUrl`; `finalUrl` is the page that was read. Submitting both the short and the full link is therefore not recognised as the same job.

### Y8. Crawl4AI opens every page first (2026-12-22)
- **Replaced on 2026-12-22 by Y9:** there is no Crawl4AI container any more.
- **Source:** User ("go with Crawl4AI"), after asking how to use the self-hosted version well. Changes the order in Y1 and amends J2: with Crawl4AI on, `robots.txt` matters only when Playwright steps in.
- **Reason, measured on 2026-12-22 from a home connection:** of 16 links Playwright got usable content from 7, Crawl4AI with the old settings from 12, with the new ones from 14. The other two were a closed job and a Cloudflare challenge. Of 12 real job pages (Naukri, Foundit, Unstop, Workday and others) the old settings read 10, the new ones 12. Naukri, Foundit, Unstop, TCS and Workday refuse the honest `JobVaultBot/1.0`.
- **Settings:** wait 3 seconds instead of 2, close cookie notices, read frames and shadow DOM. When Crawl4AI reports a page that is still empty (`Structural:`), one more look after 8 seconds. Waiting is what mattered: pages built by scripts (Workday) were often empty after 2 seconds. A real refusal is never asked again.
- **Playwright is the backup** only when the container could not deliver: down, too slow, wrong token. It keeps `robots.txt` and its honest name. Not for LinkedIn.
- **Not used:** stealth, a changed user agent, `magic`, proxies, cookies, and Crawl4AI Cloud, which "runs the browsers and manages the proxies" (its README). The self-hosted server refuses proxies and scripts sent with a request anyway. So pages behind a bot challenge cannot be read, and the user is told so.
- **Cost:** the risks in Y3 now apply to every link and not only to pages Playwright could not read: an ordinary Chrome identity, no `robots.txt`, and the weaker address checks of Y5.

### Y9. Our own Chromium instead of the Crawl4AI container (2026-12-22)
- **Source:** User ("cut down on 8 GB"). Replaces Y1, Y5, Y6 and Y8. Y2, Y3, Y4 and Y7 stay: read "the Chrome reader" where they say Crawl4AI. Design: `docs/superpowers/specs/2026-12-22-built-in-browser-design.md`.
- **What Crawl4AI did for us was not special.** Read in its code and tested one difference at a time: it runs full Chromium with an ordinary Chrome name, lets the browser make its own requests, and waits. Our old reader was refused for its name, for the word `HeadlessChrome` that Playwright's small shell sends, and because Node fetched the page first. The network played no part: both used the same address.
- **Measured with the finished code, home connection:** 25 of 26 job and career pages opened (Himalayas, a Cloudflare challenge, did not open with Crawl4AI either) and 5 of 5 LinkedIn jobs. In a Linux container 10 of 11, with a peak of 800 MB of memory.
- **Size:** Docker counts 8.32 GB for the Crawl4AI image and 2.72 GB for the whole worker with Chromium and the matching model's runtime. Chromium is 424 MB of that.
- **One reader, no second try.** Another reader at the same address did not open more. HTTP 429, which LinkedIn gives at random, means "try later" and gets one more try after a few seconds: 5 of 5 LinkedIn jobs opened with it, 3 of 5 without.
- **Safer than Y5:** every connection goes through our guarded proxy again (J6), also redirects and what the page loads. The proxy admits `linkedin.com` for a LinkedIn task only.
- **Not used, as before:** stealth, hiding that the browser is automated, proxies, cookies, CAPTCHA solving.
- **Known gap:** text inside shadow DOM is not read. No tested page needed it.
- **Never tested: a cloud host.** Sites may treat its address more strictly.

### Y10. The version with Crawl4AI as a backup is on its own branch (2026-12-22)
- **Source:** User. `feat/crawl4ai-backup` has the same code plus Crawl4AI, tried once when Chrome cannot read a page. Here Chrome works alone (Y9).

## Z. Pushed extraction progress (2026-12-21)

### Z1. Server-Sent Events, with polling as the fallback
- **Source:** User. Replaces the polling part of A3.
- **Reason:** a poll costs about five MongoDB operations even when nothing changed, so load grew with the number of waiting users.
- **Why not WebSockets:** updates flow one way. SSE is plain HTTP, so the session, ownership and rate-limit code applies unchanged, and browsers reconnect by themselves. A two-way feature such as chat would be a reason to look again.

### Z2. How a change reaches the browser
- **Source:** Assistant (approved plan).
- **Detail:** the worker saves the change, then publishes the task id (nothing else) on the Redis channel `extraction:changed`. Each API process has one subscriber connection. It reads the task as its owner and sends it. Reads of one stream never overlap, so an older state cannot follow a newer one.
- **Best effort:** a failed announcement never fails an extraction. While the stream is live the client still polls every 30 s, which covers a lost message and triggers the `TASK_TIMEOUT` check.

### Z3. Limits of a stream
- **Source:** Assistant (approved plan).
- **Detail:** at most 5 per user per API process (`429 TOO_MANY_STREAMS`), a heartbeat every 20 s, and an end after 5 minutes, when the browser reconnects and its session is checked again. On shutdown the API ends its streams first, because the HTTP server waits for open responses.
- **Known limit:** over HTTP/1.1 a browser allows about six connections per host across tabs, and each stream holds one. Serve production over HTTP/2.

### Z4. The extraction rate limit is configurable
- **Source:** User.
- **Detail:** `EXTRACTION_JOBS_PER_MINUTE` (worker, 1-600, default 10 as before) is shared by all workers on the queue. At scale it is reached long before polling is a problem. Raising it helps only if `EXTRACTION_CONCURRENCY`, the number of workers and the Gemini quota allow it.

## AA. Users bring their own Gemini key (2026-12-21)

### AA1. No shared key
- **Source:** User. One key for everybody would put every user's AI calls on the owner's quota and bill.
- **Detail:** a button leads to Google AI Studio; the user pastes the key into JobVault. The worker no longer reads `GEMINI_API_KEY`, so it cannot be used for other people by mistake. The models stay a server setting.

### AA2. A key unlocks AI help, not link reading
- **Replaced on 2026-12-22 by AD1 (User):** reading a link now needs a key.
- **Source:** User (chosen over locking all link reading).
- **Reason:** reading a link works without AI; a key only fills in more of the form. (Originally: Gemini was asked only when the title or company was missing. Changed by AA6.)

### AA3. Stored encrypted until the user removes it
- **Source:** User (chosen over keeping it only until sign-out); mechanics Assistant (approved plan).
- **Detail:** AES-256-GCM with a random IV per save and the user id as additional authenticated data, so a record copied to another user does not decrypt. `AI_KEY_ENCRYPTION_SECRET` is shared by the API and the worker. The key never enters Redis, a task, a log or a response; only its last four characters are shown.
- **Known limits:** whoever holds both the database and the secret can read the keys. There is no secret rotation: after a change, users save their keys again.

### AA4. Checked when saved, marked when refused
- **Source:** Assistant (approved plan).
- **Detail:** saving asks Google to list one model, which needs a valid key and generates nothing. A `401`, `403` or invalid-key answer during an extraction marks the key `REJECTED`, unless it was replaced meanwhile, and the user is asked for a new one. A key that is missing, refused or unreadable never failed an extraction (until 2026-12-22: now it does, see AD1 and AD3).
- **One extractor per task:** an extractor remembers refusals and cooldowns, so sharing one would let one user's key affect others. The cost is that a model cooldown is no longer remembered between tasks.

### AA5. Offering it
- **Amended on 2026-12-22 by AD1:** the card takes the place of the link box until a key is saved. There is no offer to read a link again with AI.
- **Source:** Assistant (approved plan).
- **Detail (until AD1):** on Add job, in Profile, and on a draft whose title or company was missing. After saving a key there, the link could be read again as a new task, which counted towards the daily limit.

### AA6. AI is asked whenever a field is empty (2026-12-21)
- **Replaced on 2026-12-22 by AD2 (User):** Gemini reads every page. The check that a value is on the page stays as described here.
- **Source:** User. Experience, skills and salary are often stated only inside the description, so asking only about a missing title or company left them empty.
- **Detail:** with a key saved, Gemini is asked when any field it could fill is empty (`hasAiGaps`), which is nearly every posting. Its text includes the JSON-LD description when the page does not show it.
- **Priority is unchanged:** it fills empty fields only. A value read from the page is never replaced, and the description is never written by AI.
- **Nothing is inferred (User).** A value is kept only if the text explicitly states it, otherwise it stays `null` (`gemini.grounding.ts`). This replaced a plain substring check that accepted "Java" for "JavaScript" and a closing date whose year alone appeared. Now: whole words and whole numbers only, not the end of a range or decimal, and a closing date needs its day, month and year, in a form that can be read only one way.
- **NFKC is for comparison only (User)** and limited to styled characters that stand for exactly one plain one (𝐅 for F). Full NFKC would turn "₹50¹" into "₹501" and confirm a value the text does not state.
- **Known limits:** the check proves that the words are in the text, not that they mean what the field says; the user's review covers that. A correct value can be dropped when the text words it differently.
- **Costs:** usually one Gemini call per link on the user's own key, more when a model fails or a second reader is tried; a few more seconds per link; and the text of nearly every posting goes to Google, which the key settings now say. Links are limited to 50 per user in a rolling 24 hours by default (`EXTRACTION_MAX_TASKS_PER_USER_PER_DAY`, 1 to 200). The limit is not atomic (J10), so treat it as a default, not a guarantee.
- The offer to add a key appeared on a draft only when the title or company was missing (removed by AD1).

## AB. Communities (V2, 2026-12-21)

Extends A5, which reserved this for V2. Requirements: `docs/PRD.md` 4.1.

### AB1. Members view jobs inside each community
- **Source:** User (chosen over one combined feed and over mixing community jobs into Explore).
- **Detail:** Explore stays public only. A combined feed can be added later.

### AB2. COMMUNITY is a third visibility
- **Source:** User (chosen over separate share records and over copying the job).
- **Consequence (accepted):** only the person who added a job can put it in a community. A public job found in Explore cannot be passed on without adding it again.
- **Detail:** one job can be in several communities (User), at most 10 (Assistant, approved plan).

### AB3. The admin decides who may share
- **Source:** User. The default, everyone, is from the approved plan.
- **Detail:** `sharingPolicy` is `EVERYONE` or `MODERATORS`. It never affects viewing or bookmarking, or jobs already shared.

### AB4. An invite link leads to a request, not to membership
- **Source:** User (chosen over joining at once).
- **Reason:** a link that leaks out of a group chat does not let strangers in.
- **Known limit:** the person approving sees only the requester's Google name and picture, not their email address.

### AB5. Shared jobs stay when the person who shared them leaves
- **Source:** User (chosen over removing their private jobs, or all their jobs).

### AB6. One admin, stored on the community
- **Source:** Assistant (approved plan). The PRD said "owner" and the README "admin"; "admin" is used everywhere.
- **Detail:** `Community.adminId`, not a membership role, so a handover is one atomic update and needs no transaction. The admin cannot leave without handing over, and becomes a moderator afterwards. If the new admin leaves during the handover, either the handover is undone or their membership is restored.

### AB7. Outsiders get 404, members without the role get 403
- **Source:** Assistant (approved plan), the same rule as for jobs. A pending request counts as an outsider.

### AB8. An invite link survives sign-in
- **Source:** Assistant (approved plan). A narrow exception to N3 (no "return to the page you wanted").
- **Detail:** sign-in always ends at the home page (D7), so a signed-out visitor would lose the invite. The client keeps the code in `sessionStorage` (this tab only), opens the invite once from the home page after sign-in, and forgets it. Only a well-formed invite code is stored or read back, so it cannot be used to send anyone to another address.

### AB9. One neutral notice for a tracked job that can no longer be seen
- **Source:** Assistant (approved plan). Replaces the wording "Job posting hidden by the poster" (section R).
- **Detail:** the tracker says "This job is no longer shared with you". The same state now also covers a job shared only in communities the person is not in, or taken out by a moderator, so blaming the poster could be untrue. The API state keeps its name, `HIDDEN_BY_POSTER`.

### AB10. Adding a job from a community preselects it
- **Source:** Assistant (approved plan). An exception to J4 (the visibility starts unchosen).
- **Detail:** "Share a job" opens `/jobs/new?community=<id>`, and the id stays in the address through every step. The person asked for that community, so it is not a silent default. A community they may not share in is dropped; the server checks again.

## AC. Job matching (V2, 2026-12-21)

Requirements: `docs/PRD.md` 4.2. Plan: `docs/MATCHING_PLAN.md`.

### AC1. The % measures fit to the requirements, nothing else
- **Source:** User (approved design), chosen over one score that blends interest and fit, and over two scores.
- **Detail:** interests choose which jobs are considered. There are no hiring outcomes to learn from, so the % is never described as the chance of a call.

### AC2. Bands instead of one 80% cut-off
- **Source:** User raised a threshold of about 80%; bands from the approved design. 80 and 60 are starting values, to be tuned on real jobs.

### AC3. Gemini marks requirements; our code computes the %
- **Source:** Assistant (approved design).
- **Reason:** a score a model states directly varies between runs and cannot be explained.

### AC4. The resume is stored, encrypted, and read by the worker
- **Source:** User wants it stored in MongoDB; reading in the worker is the Assistant's proposal, approved. It replaces the first idea of reading it in the API and not keeping it.
- **Reason:** a slow or rate-limited Gemini call does not hold up the upload, a restart does not lose the work, and Gemini stays in one process.

### AC5. The API copies the shortlisted jobs into the run
- **Source:** Assistant. Keeps J3 (the worker never reads Jobs) as it is.

### AC6. A free-text summary next to the listed fields
- **Source:** Assistant. Requirements such as a degree or a kind of project cannot be judged from roles, skills and years alone.

### AC7. Limits and progress of resume reading
- **Source:** Assistant. 5 MB, PDF only, 10 reads per user in 24 hours. The limit is not atomic (as J10).
- **Detail:** the client polls. A read is short and rare, so a second event stream is not worth its code.
- **Known limit:** the draft cannot be checked against the resume's text as extraction does (AA6), because Gemini reads the PDF itself. The user's review is the check.

### AC8. Which jobs are scored, and how often
- **Source:** Assistant. 20 jobs per run and 5 runs per user in 24 hours, because every batch uses the user's own Gemini quota. Pressing the button again continues with the next jobs.
- The user's own PRIVATE jobs are left out; their own PUBLIC and COMMUNITY jobs are not.
- Saving a job from the page does not remove it from the page, but a tracked job is not scored again.

### AC9. Known limits of the score
- **Source:** Assistant. The model judges what counts as a requirement, so two runs can differ a little.
- A posting could contain text written to influence the model. The prompt tells it to ignore that, which reduces the risk but does not remove it. The effect is limited to a wrong score shown to one person.

### AC10. Every job is ranked, by keywords and by meaning
- **Source:** User asked that no good job be missed and for a production-level design; keywords plus embeddings proposed by the Assistant and approved.
- **Reason:** keywords are exact for skill names but miss other wordings; embeddings catch those but are vague about exact skills. Fusing both and letting an LLM check only the top is the common design for matching people and jobs.
- The 20 per run is only the number of jobs Gemini checks in detail, to protect the user's quota (AC8).

- **Corrected on 2026-12-21 by AC14**, after measuring: keywords no longer take part in the order.

### AC11. No knowledge graph
- **Source:** Assistant, on the User's question; approved.
- **Reason:** someone has to build and maintain the links between skills. Published systems do use one next to keywords and embeddings, so it stays an option: add it only if the evaluation shows a gap the other two cannot close.

### AC12. The embedding model runs in our worker, not behind an API
- **Source:** Assistant (approved plan).
- **Reason:** there is no shared key (AA1) and jobs belong to no single user's quota. It also keeps job and preference text on our own server.
- **Cost:** about 140 MB of worker memory. Embedding blocks the worker's event loop for up to about 0.8 s per job, once per job; if that ever disturbs link reading, the embedding consumer can run as its own process without other changes.

### AC13. Missing experience limits the score
- **Source:** Assistant, approved by the User. Without it, a job asking for 3 years and seven skills the person has would score 88% for someone with no experience, although the point of the feature is to find jobs likely to answer.

### AC14. Meaning ranks, Gemini picks (corrects AC10)
- **Source:** Assistant, from measurements on a blind test set; the User asked for the most optimal approach.
- **Reason:** fusing keywords and meaning found 67% of the best jobs in the first 20, meaning alone 75%, and no model or wording got past 77%; but 99% were among the first 100. A quick read by Gemini chooses the 20 out of those 100.
- **Cost:** two more, short Gemini requests per run on the user's key (6 instead of 4).
- The model changed from bge-small to arctic-embed-s: same size and speed, slightly better on the test set, and the files come from its maker.

---

## AD. Links are read by Gemini, with the user's own key (2026-12-22)

Design: `docs/superpowers/specs/2026-12-21-gemini-link-reading-design.md`. Scores: `server/evaluation/extraction/README.md`.

### AD1. Reading a link needs the user's own working key
- **Source:** User. Replaces AA2. A user without a key enters the job by hand.
- **Detail:** the API answers `409 AI_KEY_REQUIRED` and creates no task. The worker looks the key up again before it opens anything, because a key can be removed or refused in between. Without `AI_KEY_ENCRYPTION_SECRET` nobody can save a key, so submitting answers `503`.
- **Cost:** people who read links without a key lose that until they add one.

### AD2. Gemini reads the page, code checks every answer
- **Source:** User ("fill all places by just using Gemini"). Replaces AA6.
- **Reason:** before, the title was the first `h1` of the page and AI was not allowed to correct it. On 28 real job pages that gave titles such as "Sorry, Internet Explorer 11 is no longer supported by SmartRecruiters" and "job details".
- **Detail:** Gemini gets the page title, the headings, the site's own job data and the visible text, and says whether the page shows one job, a list or no job. Each value must be on the page (`gemini.grounding.ts`). A bad value is dropped alone; before, one skill that was too long discarded the whole answer.
- Gemini still never writes the description. It gives the numbers of the first and the last line and the code copies that part of the page. Quoting the first and last words instead failed on 13 of 14 pages.

### AD3. The site's own job data wins
- **Source:** Assistant, approved by the User with the design.
- **Reason:** most job sites publish the title, company and place for search engines, in separate fields. Small errors in that data (raw line breaks, trailing commas, `&amp;`, a type written as a URL) are repaired instead of discarding it.
- With several postings on a page, only the one named by the page's title or main heading counts. A single posting is trusted as it is.
- **Two exceptions, experience and pay (Assistant, 2026-12-22):** the page's own words win and the site's data is the fallback. Sites publish these as bare numbers, often only the minimum: Naukri and Foundit say 1 month where the page says "0 - 5 years", Unstop gives one amount for a range.
- "Hybrid" or "Remote" on the page is added to the site's place. Placeholders (`-`, `NA`) are nothing. A code that Workday puts before a company name (`ADUS-Adobe Inc.`) goes when the page never shows it.
- If Gemini cannot answer, a page with this data still gives a draft.

### AD4. A CAPTCHA script does not make a page unreadable
- **Source:** Assistant, approved with the design.
- **Reason:** Greenhouse, SmartRecruiters and every site behind Cloudflare load such a script on readable pages. 9 of 47 real job pages were refused for it.
- **Detail:** it counts only on a page with no job data and under 1,500 characters of text. Nothing is solved or signed in to, as before.

### AD5. One plain sentence and the form
- **Source:** User. "This website can't be read. Enter the job details yourself and post it." stands above the empty form, with the link filled in. A closed page, a list of jobs, a missing key and a Gemini failure have their own sentence (`extraction.messages.ts`).

### AD6. A set of real pages decides
- **Source:** Assistant, approved with the design.
- **Result:** on 37 job pages 37 titles right (before: 25), 37 companies (20), none refused (9). On 10 pages kept out of all tuning: 10 titles (9), 10 companies (4), 10 places (2).
- **Detail:** 59 pages from 37 sites with answers typed by hand, 13 of them kept for a final check. `npm run evaluate:extraction` scores a change. The saved pages are other companies' content, so they stay on the developer's machine and out of Git.

## AE. Explore filters and derived facets (2026-12-22)

Design and API contract: `docs/superpowers/plans/2026-12-22-explore-filters.md`. Source: **User** approved the design and contract on 2026-12-22, asking for server and client to be built against the same fixed contract. Implemented server-side on 2026-12-22.

### AE1. Free text stays; internal facets are derived on every write
- **Source:** User (approved design).
- **Detail:** `Job` keeps the page's free-text `location`, `employmentType`, `experience`, `salary`, `internshipDuration`, `skills` and adds an internal `facets` object (`workModes`, `cities`, `experienceMin/Max`, `jobTypes`, `salaryMin/Max`, `stipendMin/Max`, `durationMin/Max`, `skillKeys`). `deriveJobFacets` (`server/src/modules/jobs/job-facets.ts`) parses those fields and `title` when the job is created and when an update changes a source field, from the job as it will be after the update. Missing or unclear facts stay null/empty and are never guessed. Parsing rules are pure and covered by tests; they include work modes from location/employment type, city aliases and state/country dropping, experience/duration ranges (months converted to years), job types and internship detection (duration or intern/internship in the title), rupee-only pay (foreign currency, hourly/weekly/daily pay, unclear period or implausible figures are rejected), stipend for internships versus salary otherwise, and lower-case unique skill keys.
- **Reason:** filtering and counting must happen in MongoDB, while what the user sees stays the page's own words (H4). Keeping the derived values internal avoids a fixed vocabulary that would lose real postings.
- **Cost / changed H4 cost:** the original H4 cost "no consistent values to filter on; advanced filtering is out of V1 scope" is no longer true. New costs: parsing is heuristic, only facts stated in text match, and updates must re-derive facets (tested). Legacy jobs without `facets` still list/read/count harmlessly; `npm run backfill:job-facets` (cursor, sets only `facets`, keeps `updatedAt`, idempotent, prints only counts) fills them when run deliberately (not run against any real database).
- **Private API:** `facets` is never returned by any endpoint; `JobView` exposes only the job fields (plus the new `department`).

### AE2. Department is a fixed code list; Gemini is the one judgement field
- **Source:** User (approved contract/design).
- **Detail:** `department` is a nullable field of Job, create/update bodies, extraction confirm and `extractedData`, one of the fixed codes (`SOFTWARE_ENGINEERING`, `DATA_AI`, `IT_INFRASTRUCTURE`, `CYBER_SECURITY`, `QUALITY_ASSURANCE`, `HARDWARE_CORE_ENGINEERING`, `PRODUCT_MANAGEMENT`, `DESIGN`, `MARKETING`, `SALES`, `CUSTOMER_SUPPORT`, `FINANCE`, `HUMAN_RESOURCES`, `OPERATIONS`, `CONSULTING`, `LEGAL`, `HEALTHCARE`, `EDUCATION`, `OTHER`) or null. The server sends codes only; the client owns labels. A blank string becomes null; unknown codes are `400`.
- **Gemini exception:** the extraction answer schema and prompt ask for `department` from the fixed list. Unlike every other field, it is chosen by judgement from that list instead of copied from the page; the prompt says so without weakening the copy/grounding rules for other fields. `checkAnswer` skips the on-page grounding check for it, but still drops any value that is not a valid code (a valid code survives even if the page never uses that code's word); blank/missing stays null and is not counted as dropped. A page read without Gemini (`buildDraft(page, null)`) gives `department: null`; site JSON-LD job data has no department field. Tasks stored before this change still read and confirm; a missing `department` means null and confirm defaults it to null.
- **Reason:** department is a small closed classification useful for filtering; code strings stay stable while the client can localize labels. The exception is narrow and explicit so other extracted fields remain grounded in the page.

### AE3. Explore query, sort and filter counts
- **Source:** User (approved contract).
- **Detail:** `GET /api/jobs` and `GET /api/jobs/filters` share `exploreJobsQuerySchema` (`server/src/modules/jobs/jobs.validation.ts`): old `q`/`page`/`limit` plus repeated list filters (`department`, `workMode`, `location`, `jobType`, `salary`, `stipend`, `duration`, `skill`), single filters (`experience` 0–50, `postedWithin` 1/7/30, `openOnly` default false) and `sort` (`newest` default or `closing`). Lists repeat the key, allow at most 20 values, ignore duplicates and are OR; different parameters are AND; a missing fact never matches an active filter. Values are strict Zod schemas; `$` operators and regex characters in values are harmless (category enums reject them; free text is escaped/lower-cased). `openOnly=true` keeps jobs with no closing date or one today or later UTC; `sort=closing` orders upcoming closing dates soonest, then no closing date, then closed jobs, ties newest then `_id` descending. Community pages keep the original `exploreQuerySchema` (q/page/limit only), and matching prompts, embeddings and search text are unchanged.
- **Filter counts:** `GET /api/jobs/filters` requires a session, ignores `page`/`limit`/`sort`, and counts PUBLIC non-deleted jobs only. Each section's counts apply every other filter and `q` but not the section's own choice. Every option value is a string; zero-count options are omitted unless chosen (chosen options are always returned, count 0 if needed). `department`, `location` and `skill` sort by count desc then name (`location`/`skill` capped at 50 plus chosen ones); the others keep the table order. `experience.count` counts jobs stating experience; `openOnly.count` counts jobs still open; `postedWithin` counts are cumulative. Skills differing only in case are one option (displayed with one original spelling; matching is case-insensitive). `location` matches case-insensitively and exactly after regex escaping. See `docs/API.md` for the full contract.

### AE4. Gemini also finds the application link (2026-12-22)
- **Source:** User (asked for it); the method is Assistant.
- **Before:** nothing ever filled `applicationUrl` when reading a link, and an address behind words such as "Apply here" was lost with the markup.
- **Detail:** the page content now has up to 8 lines `Link: <words> -> <address>` for links that may be the way to apply and whose address the text does not show (`page-links.ts`). Gemini may answer only an address that is on the page, compared whole; any other is dropped. A link to the page itself, an address with a user name in it and anything but http(s) never counts. Words inside a `Link:` line cannot support any other field. Nothing opens the address.

## AF. New-job counts and pictures for communities (2026-12-22)

Design: `docs/superpowers/specs/2026-12-22-community-notifications-design.md`, approved by the user with a mockup. This changes section 4.1 of the PRD, which listed notifications as not included.

### AF1. Counts, not a list of notifications
- **Source:** User (asked for WhatsApp-style numbers); the method is Assistant, approved.
- **Detail:** each membership stores `jobsSeenAt`, and new jobs are counted from it. There is no notification record per person and job.
- **Cost:** no history of notifications, and "seen" is per community, not per job.

### AF2. Checked every 30 seconds, not pushed
- **Source:** Assistant, approved.
- **Reason:** Server-Sent Events would hold one open connection per signed-in user for a counter. The rule in `CLAUDE.md` to push with Server-Sent Events is about extraction status and is unchanged.

### AF3. Jobs record when they were shared
- **Source:** Assistant, approved.
- **Reason:** only the creation time was known, so an old private job shared today would not have counted and would have been far down the list. Community jobs are now ordered by share time.
- **Consequence (accepted):** jobs shared earlier never count as new. Taking a job out and sharing it again makes it new again.

### AF4. "Seen" is the newest job on screen
- **Source:** Assistant.
- **Detail:** the client sends that job's share time, not the current time, so a job shared between loading and marking still counts. Searching or opening page 2 marks nothing.

### AF5. Pictures are in MongoDB
- **Source:** Assistant, approved.
- **Detail:** the browser crops to 256x256 and sends a JPEG; the server accepts at most 200 KB, checks the first bytes and refuses SVG, which can hold scripts. Members only, like everything in a community, so invite pages show no picture.

### AF6. Clock times are in the person's own time zone
- **Source:** Assistant.
- **Detail:** the communities list shows the time of the latest job. Other dates in the app are calendar dates in UTC; a clock time in UTC would be wrong for almost everyone.

## AG. HR contacts (2026-12-22)

Design: `docs/superpowers/specs/2026-12-22-hr-contacts-design.md`, approved by the user with a mockup.

### AG1. Contacts are fields of the job
- **Source:** User (the visibility rule); the method is Assistant, approved.
- **Detail:** the HR contacts page is computed from jobs with the Jobs service's own `visibleTo` rule. There is no separate collection that could keep a contact after its job became private or was deleted.

### AG2. Only contacts written on the page
- **Source:** Assistant, approved.
- **Detail:** Gemini proposes them and the code keeps an email only if the whole address is on the page, and a phone number only if its digits are together on one line. An address written another way ("hr [at] acme.com") is left out. Digits in decorative letters, common on LinkedIn, count as plain digits.

### AG3. The person decides before saving
- **Source:** Assistant, approved.
- **Reason:** a contact is someone's personal data. The form says who will see it. Contacts are never logged.

### AG4. Tap to copy works on the text itself
- **Source:** User (asked for it); the method is Assistant.
- **Detail:** the browser finds emails and phone numbers in a description, so jobs added earlier have it too. Beyond the job's own numbers it recognises numbers with `+` and Indian mobile numbers; pay, years and ids are left alone.

### AG5. One rule for a valid contact
- **Source:** Assistant.
- **Detail:** `jobs/job-contacts.ts` holds pure functions used by both the Jobs validation and the extraction. The ESLint boundary of J3 allows that one file only.

## AH. JobVault as a phone app (2026-12-22)

Design: `docs/superpowers/specs/2026-12-22-mobile-app-design.md`, approved by the user. Below 1024 px this replaces the top-bar menu button and drawer of O5.

### AH1. Three round buttons instead of a drawer
- **Source:** User.
- **Detail:** Add job bottom right, Profile bottom left, the menu directly above Profile. The menu opens seven round links with their names beside them; phones on their side get two columns. The buttons hide while the on-screen keyboard is open. Theme and Sign out are now on the profile page too, because the user menu is in the sidebar only.

### AH2. An installable web app, not a store app
- **Source:** User (asked for a web app that LinkedIn can share to); the method is Assistant, approved.
- **Detail:** a manifest with a `share_target`. Browsers on iPhone do not support it, so the link box has "Paste link", which works everywhere the clipboard can be read.
- **Not included:** a service worker and offline use. Chromium does not need one to install an app, and cached pages could be out of date.

### AH3. A shared link is filled in, never started
- **Source:** User (extracts when the person clicks); the security reason is Assistant.
- **Reason:** any website can open `/share` or `/jobs/new?link=`. Starting by itself would let it spend the person's Gemini key and daily limit.
- **Detail:** only a plain http(s) address within the length limit is accepted. Signed out, it is kept in `sessionStorage` until sign-in, like an invite (AB8); the most recent of the two wins.

### AH4. The tracker is cards below 768 px
- **Source:** Assistant, approved.
- **Detail:** same rows, selection and actions as the table; a "Sort by" select replaces the column headers.

### How it was checked
- 1,242 client tests, type check, lint and build pass. Chromium at 360, 390 and 820 px in light and dark, 157 screens with a fake API: no sideways page scroll, no control under 24 px, none stuck under the round buttons at the end of a page.
- In the same browser: sharing signed in and signed out, a share without a link, and pasting. Nothing was sent to the extraction API before the button was pressed. The browser's only objection to installing was the private window of the test.
- **Not checked:** a real phone, sharing from the LinkedIn app, Safari, and Google sign-in inside the installed app. These need an HTTPS deployment.

## AI. Bottom bar on phones, and no dashboard (2026-12-22)

### AI1. The dashboard page is gone
- **Source:** User: the tracker already shows the same information. Replaces P4 at every width.
- **Detail:** `/` forwards to `/tracker`. It stays an address because sign-in, invites, shared links and the installed app all start there. `features/dashboard/` is deleted.
- **Kept (Assistant):** `GET /api/dashboard` in the backend. Nothing in the app calls it now.

### AI2. A bar with the four main pages
- **Source:** User. Changes AH1.
- **Detail:** below 1024 px, Tracker, Explore, For you and Communities stand in a bar between Profile and Add job. The menu button above Profile opens only My contributions and HR contacts. The new-jobs count moved from the menu button to Communities in the bar.
- **Assistant:** the sidebar on wide screens lists the pages in the same order. On the Add job page, where that button is hidden, the bar takes its space.

## AJ. CI/CD (2026-12-23)

How it works and how to use it: `docs/DEPLOYMENT.md`. Replaces "deploying from GitHub automatically" as a non-goal in the deployment design.

### AJ1. A push to `main` goes online by itself, after the checks
- **Source:** User, including that both the frontend and the backend are built and tested first.

### AJ2. The server fetches; GitHub does not log in
- **Source:** Assistant.
- **Reason:** GitHub's machines have no fixed address, so logging in would need SSH open to the internet and a server key on GitHub. The deployment design allows SSH from the user's address only.
- **Detail:** the workflow moves the `production` branch, and a timer on the server follows it.

### AJ3. A bad version goes back by itself
- **Source:** Assistant.
- **Detail:** the images of the running and the previous version are kept. `/version` names the commit that is online.

### AJ4. Tests wait for the session index
- **Source:** Assistant.
- **Detail:** on Linux `app.test.ts` closed the database while connect-mongo was still creating its index: every test passed and the run failed. The shared test helper now waits. No production code changed.

## AK. Browser extension and Pending posts (2026-12-24)

Design: `docs/superpowers/specs/2026-12-24-browser-extension-design.md`, approved by the user. Plan: `docs/superpowers/plans/2026-12-24-browser-extension.md`.

### AK1. The extension sends the text, not only the link
- **Source:** User.
- **Reason:** the worker is not signed in to LinkedIn, so it cannot open every post, and LinkedIn refuses some requests. The page is opened only when the text is missing or cut off.
- **Consequence:** the task keeps the captured text until reading succeeds. This is the one exception to "never store raw page content".

### AK2. One worker and one queue
- **Source:** Assistant, approved.
- **Reason:** the Gemini step, its checks, the review form and confirming are the same. Posts from the extension have a lower priority, so a pasted link does not wait behind a batch.

### AK3. Visibility is chosen after reading
- **Source:** User. Results wait on Pending posts for up to 30 days, and nothing is published before the review.
- **Assistant:** a post known not to be public on LinkedIn can only be saved as private.

### AK4. The post's address is read inside LinkedIn's page
- **Source:** User, after a test with ScrollCollector on their own feed: 23 of 23 posts had a link.
- **Reason:** the feed shows no post address, and JobVault needs one for each job.
- **Risk, known to the user:** LinkedIn's own code could notice the script, its rules do not allow such extensions, and it may limit an account. The extension shows no warning (User); `docs/EXTENSION.md` has one sentence. Nothing tries to hide the extension.

### AK5. No AI in the extension
- **Source:** User (Gemini fills the fields); the word check is Assistant.
- **Detail:** a post needs two signs of a job offer to be collected. The person ticks the posts, and Gemini turns away what is not a job.

### AK6. One extension may call one address
- **Source:** Assistant, approved.
- **Detail:** the request guard lets `EXTENSION_ID` through for `POST /api/extractions/batch` only. The ID is public and follows from the `key` in the manifest; an empty value turns it off.

### AK7. Parts of ScrollCollector are adapted
- **Source:** User. JobVault is a non-commercial capstone project, which its licence (PolyForm Noncommercial 1.0.0) allows. The licence and its notice ship with the extension in `THIRD_PARTY_NOTICES.md`. Commercial use would need new code or permission.

### AK8. Only posts from the extension count as "already pending"
- **Source:** Assistant, found while reviewing.
- **Reason:** a pasted link that was read but not saved is not on Pending posts. Counting it would tell the person that a post waits there when it does not.

### AK9. One Start scan button, no question
- **Source:** User, on first use.
- **Detail:** access to LinkedIn is a normal permission, given when the extension is loaded, instead of one the browser asks for at the first scan. **Start scan** starts at once and **Stop scan** stops; the permission stays. Nothing is read on LinkedIn until the button is pressed.

### AK10. The feed is read as soon as it changes
- **Source:** Assistant, after the user saw posts missed while scrolling fast.
- **Detail:** there is no fixed interval. A change on the page is read at once, at most every 100 ms (before: 250 ms after the change). A post without a link is looked at again for 250 ms, and is taken without one when it leaves the page. A report that does not reach the background is sent again.
- **Measured** with 120 made-up posts, each on the page for 120 ms: 40 collected before, 120 after.

### AK11. Remove and Read more on each row
- **Source:** User. The word check also lets some posts through that are not wanted.
- **Detail:** a removed post is remembered like a sent one, so it does not come back. The popup says how many posts on the page are hidden for that reason (Assistant, after the user took a missing post for a scanning error).

### AK12. Open LinkedIn tabs are scanned again after a reload
- **Source:** Assistant, from the user's report and an error on Brave's extensions page.
- **Detail:** reloading the extension left open LinkedIn tabs unscanned while the popup said that the scan was on, and registered its scripts twice ("Duplicate script ID"). Both were reproduced in the browser with the old build and are gone with the new one.

### AK13. JobVault offers the extension as a download
- **Source:** User, who asked for a one-click install and chose this for now.
- **Why not one click:** Chrome lets no website install an extension. The nearest thing is the Chrome Web Store, which needs a paid developer account and a review by Google.
- **Detail (Assistant):** the page `/extension` has the download, three steps and a message once the extension is there. The extension talks to one address only, so the website's image builds the file for its own `SITE_ADDRESS`. The page can ask the extension for its version and nothing else.
- **Limits:** no automatic updates, Developer mode stays on, and not on phones.

### AK14. The word check accepts more ways to offer a job
- **Source:** User, with a post that was missed ("<company> hiring Software Engineer", without "is").
- **Detail (Assistant):** still two signs, one of which must be an offer. New offers: "hiring" or "looking for" followed by a job's name, job alerts, walk-ins and campus drives. New details: years of experience, LPA, "Freshers welcome", batch years, and a link or address to apply.
- **Checked** with 39 real items the user had collected: the same 7 job posts as before, none of the other 32.

### AK15. A side panel instead of a popup
- **Source:** User, who compared it with ScrollCollector. The popup covered the feed and closed at every click on the page.
- **Detail (Assistant):** a click on the icon opens the panel, and another one closes it. The panel follows the current tab, new scan numbers and signing in while it is open. It uses the website's colours, shows more of each post and links to it.
- **"Add this page"** needs a click on the icon on that page first. The `tabs` permission would avoid that, but the browser then warns that the extension can read the browsing history.

### AK16. The scan covers every website
- **Source:** User. It covered LinkedIn only.
- **Detail (Assistant):** job boards, career pages and other social sites have their own scanner; LinkedIn's is unchanged. Design: `docs/superpowers/specs/2026-12-26-scan-every-website-design.md`.
- **Permission:** all websites. Mail, documents, chats, search results and JobVault are left out, and nothing is read while the scan is off. This replaces the click that **Add this page** needed (AK15).
- **Full list:** one job board can have hundreds of jobs. Its unopened jobs make room before posts that were read in full.
- **Checked once on real pages** in Brave with an empty profile: Greenhouse, Ashby, Lever, SmartRecruiters, Workday, Zoho, Internshala, Unstop, Cutshort and Y Combinator gave their jobs; Wikipedia, BBC News and Hacker News gave nothing. Naukri, Foundit and Instahyre refuse automated browsers, so they were not tried on real pages. Naukri was tested with made-up pages.

### AK17. Hidden posts can be shown again
- **Source:** Assistant, after the user twice took a hidden post for one that the extension did not recognise.
- **Detail:** **Show them** puts the posts on this page that were sent, removed or cleared back in the list.

### AK18. Jobs can be filtered by website
- **Source:** User (buttons for well-known websites, and Others). The list of websites is Assistant.
- **Detail:** the website follows from the job's link, in `server/src/modules/jobs/job-sites.ts`. Nothing new is stored, so older jobs are covered. A post without a link counts as Others.
- **Where:** Explore, the tracker and Pending posts. In the tracker it covers the jobs loaded so far, as its search does.

### AK19. The side panel filters its list by website and role
- **Source:** User (buttons with website names, and roles such as Software Developer and AI/ML). The lists of websites and roles are Assistant.
- **Detail:** both groups work together, and several buttons can be on. A website without a well-known name has a button with its address, at most five; the rest are under Others. A role comes from words in the title, or in the text of a post without one, in `extension/src/panel/roles.ts`. It needs no AI and nothing leaves the browser. A job can have more than one role; unusual titles are under Others.
- **Only what is shown:** Select all, Send and Clear work on the shown posts, so that nothing out of sight is sent or removed.
- **Not stored in JobVault:** the role is not sent. JobVault has its own department for each job.

### How it was checked
- Unit and API tests in `server/`, `client/` and `extension/`.
- Once by hand with a script outside the repository: the built extension in Chromium and Brave, the real API, website and worker code, and an in-memory MongoDB. LinkedIn, Gemini and the queue were made up. It covered scanning, sending with the real session cookie, reading, review, private-only posts, posts without a link, a failed post, Try again and Remove.
- The install steps, by the same kind of script in Chromium and Brave: download, unzip, load the folder, and the open page says that it is installed.
- **Not checked yet:** a real Gemini answer for a post, and the Docker build of the download (its commands were run by hand). LinkedIn's real feed was tried by the user only.

## AL. Copper palette and new logo (2026-12-26)

### AL1. Copper instead of teal
- **Source:** User, who picked it to match their portfolio site. Replaces the colours in O1 and O2; the rest of the "Archive" direction stays.
- **Detail:** warm paper surfaces and copper (`#8a4f1d`, `#d99a5b` on dark) as the only accent. The side panel of the extension uses the same colours. Assessment moved from ochre to yellow, so that it is not mistaken for the accent. The other status colours did not change.
- **Contrast:** 138 pairs checked by script in both themes. All pass (text 4.5:1, borders and feet 3:1) except the light-theme hover shade of buttons and links (3.8 to 4.3), which was as low in teal.

### AL2. A briefcase and a share sign
- **Source:** User, who made the logo with ChatGPT. The briefcase stands for jobs, the share sign for sharing them with communities.
- **Detail:** redrawn as a vector from the picture; replaces the vault door. Dark brown on light pages, cream on dark ones (`client/src/layouts/logo-mark.tsx`). The browser tab and the PNG icons of the website and the extension show it in cream on a copper tile and are made from `client/public/favicon.svg`. The name is still JobVault.

## AM. Signing out goes to the public website (2026-12-28)
- **Source:** User. Before, it went to `/login`.
- **Detail:** `VITE_WEBSITE_URL` (`WEBSITE_URL` in `deploy/.env`) holds the website's address. Without it, signing out still goes to `/login`. An expired session also goes to `/login`, as before, so that the person can continue where they were.

## AN. Hosting on an own laptop, behind a Cloudflare Tunnel (2027-01-02)

How to set it up: `docs/DEPLOYMENT.md`. A server with a public address still works as before.

### AN1. Cloudflare Tunnel, and no open ports
- **Source:** User, who hosts on an old laptop and wants a tunnel to a subdomain of their own domain. Cloudflare instead of ngrok is Assistant, approved: ngrok's free plan has no custom domain.
- **Detail:** `cloudflared` runs as the Compose service `tunnel`, only with `COMPOSE_PROFILES=tunnel`. With `CLOUDFLARE_TUNNEL_TOKEN` set, ports 80 and 443 open on the server itself only, since ports that Docker publishes pass the firewall. It uses HTTP/2 over TCP, because many networks block UDP.
- **Consequence:** Cloudflare decrypts the traffic, as it holds the certificate visitors see.

### AN2. The visitor's address comes from Cloudflare
- **Source:** Assistant.
- **Reason:** signed-out visitors are limited by address, and behind the tunnel all of them would share the tunnel's.
- **Detail:** Caddy listens for the tunnel on port 8080, which is never published, and passes `Cf-Connecting-Ip` to the API there. On port 443 that header is ignored.
