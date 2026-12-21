
# JobVault — System Architecture

## 1. Architecture Overview

JobVault uses a feature-oriented architecture with layered responsibilities inside each backend module.

The system contains:
- React frontend.
- Express REST API.
- MongoDB database.
- Redis and BullMQ queue.
- Separate Node.js extraction worker.
- Playwright and Chromium.
- Gemini API, with each user's own key: required to read a link, a resume or to find matches.
- Self-hosted Crawl4AI container, the worker's first page reader when it is on (section 5).

![JobVault architecture: the React client, the Express API, MongoDB, the Redis queue and the separate extraction worker with Playwright, headless Chrome, the optional Crawl4AI fallback and optional Gemini](architecture-flow.png)

## 2. Backend Architecture

The Express API handles:
- Authentication.
- User profile.
- Job CRUD operations.
- Job discovery and search.
- Bookmarks and application tracking.
- Dashboard statistics (`modules/dashboard`, built: counts derived from the caller's own Application and Job records on each request, no stored aggregates).
- Extraction task creation and status retrieval.
- Communities: membership, roles, invite links, join requests and shared jobs (`modules/communities`, `docs/DECISIONS.md` AB). The Jobs service owns the one rule for who can see a job; it asks `community-access.ts` about membership.

The extraction worker handles:
- Receiving extraction jobs from BullMQ.
- Opening publicly accessible pages with Playwright, and with Crawl4AI when Playwright cannot read them (if enabled).
- Extracting metadata and page content.
- Structuring information.
- Reading the page's content with Gemini, using the key of the task's owner.
- Persisting extraction results and task status.

The worker must not run inside the API request handler.

## 3. Request Flow

Routes
  -> Middleware
  -> Controller
  -> Service
  -> Repository (where useful)
  -> Mongoose Model
  -> MongoDB

Responsibilities:

### Routes
Define HTTP endpoints and attach middleware.

### Middleware
Authentication, authorization, validation and request-level concerns.

### Controllers
Handle HTTP requests and responses. Keep controllers thin.

### Services
Contain business logic and coordinate operations.

### Repositories
Encapsulate reusable database queries where meaningful.

### Models
Define Mongoose schemas and persistence structure.

### Validators
Define request and input validation using Zod.

## 4. Suggested Backend Structure

server/
  src/
    config/
    modules/
      auth/
        auth.routes.ts
        auth.controller.ts
        auth.service.ts
        auth.validation.ts
        user.model.ts
      jobs/
        jobs.routes.ts
        jobs.controller.ts
        jobs.service.ts
        jobs.validation.ts
        job.model.ts
      applications/
      extraction/
      dashboard/
      communities/
    middlewares/
    utils/
    types/
    workers/
      extraction.worker.ts
    app.ts
    server.ts

The worker is a separate process entry point within the server package initially. It can be deployed independently while sharing the same codebase.

## 5. Extraction Architecture

1. Client submits a job URL.
2. API validates the URL and checks that the user has a working Gemini key (`409 AI_KEY_REQUIRED` otherwise, and no task).
3. API creates an ExtractionTask record.
4. API adds a task to BullMQ.
5. API immediately returns the task ID.
6. Worker processes the task.
7. Worker updates the extraction result and task status.
8. Client polls the extraction status endpoint.
9. Client reviews and edits extracted information.
10. Client confirms the job and selects visibility.
11. API creates the Job record.

Do not create a published Job automatically when extraction finishes.

### Where URL and domain restrictions apply

Restrictions are enforced in layers; a failure at any layer ends the task and the user is pointed to manual entry.

1. **API:** URL syntax (http/https, ports 80 and 443, no credentials), literal private or loopback addresses and the **domain denylist**. A restricted domain is answered `422 SITE_RESTRICTED` and no task is created or queued. LinkedIn is restricted unless `LINKEDIN_EXTRACTION_ENABLED` is on, and then only job pages and public posts are accepted (see "Crawl4AI fallback").
2. **Worker, stage `URL_VALIDATED`:** the same checks again, DNS resolution (every address must be public) and the **robots.txt** check for the page's origin. Anything that cannot be established reliably fails closed as `SITE_RESTRICTED`, unless Crawl4AI is on: robots.txt then decides only whether Playwright may open the page as its backup.
3. **Worker, stage `OPENING_PAGE`:** Chromium reaches the network only through a local pinning proxy that resolves each host, validates the address and connects to that exact address. Every request is also checked in Playwright routing: denylist, scheme, redirect count, and robots.txt for main-frame navigations. A redirect to a restricted or non-public destination is blocked and the final URL is validated again.
   *As built:* Playwright does not run request handlers for the redirect legs of a navigation, so the page fetcher follows main-frame redirects itself (automatic redirects off) and authorizes every hop before it is requested; the browser is then sent to the last validated URL (`docs/DECISIONS.md` J10). Subresources and iframes are checked against the URL guard only, and images, media and fonts are never loaded.
4. **After navigation:** login walls, CAPTCHAs and HTTP 401/403/429/999 fail the attempt as `ACCESS_RESTRICTED`. A CAPTCHA script or a password field counts only on a page with no job data and under 1,500 characters of text: many job pages load a CAPTCHA for their apply form. The page is not tried again through the other reader. Login walls and CAPTCHAs are never solved or signed in to.

Manual job creation (`POST /api/jobs`) does not go through any of this, so it keeps working for every URL.

### Page readers: Crawl4AI and Playwright

With `CRAWL4AI_ENABLED`, a self-hosted Crawl4AI container opens every page and Playwright is the backup. Without it (the default) Playwright opens every page alone. Decided by the user on 2026-12-18 and 2026-12-22; it reverses J1 and J2 in `docs/DECISIONS.md` (see section Y there, mainly Y8, for the reasons and the accepted risks).

```
                       ExtractionTask (URL)
                               |
                   URL guard + denylist ---- refused ----> FAILED
                               |
                     the owner's Gemini key ---- none ---> FAILED
                               |
                      Crawl4AI container ---- the page refuses or is empty ----> FAILED
                     (its own pinning proxy)
                               | ok        \\
                               |            the container is down or too slow (not for LinkedIn)
                               |                                 |
                               |                            robots.txt ---- not allowed ----> FAILED
                               |                                 | allowed
                               |                            Playwright (our guarded proxy)
                               |                                 | ok
                               +----------------+----------------+
                                                v
                       same parser -> Gemini -> each value checked -> draft
```

- **What it is.** A self-hosted `unclecode/crawl4ai` container (0.9 or later) that the worker calls over HTTP (`POST /crawl`, bearer token). It only returns HTML. Parsing, Gemini and validation stay in the worker. The API never calls it.
- **When Playwright steps in.** Only when Crawl4AI itself failed with `NAVIGATION_FAILED`, `PAGE_TIMEOUT` or `WORKER_ERROR`. A page that refused, was empty or has no job is not opened a second time. If Playwright cannot read the page either, Crawl4AI's failure is the one reported.
- **Settings.** 3 seconds for the page to settle, cookie notices closed, frames and shadow DOM included. A page that Crawl4AI calls empty (`Structural:`) gets one more look after 8 seconds. As many pages at once as the worker's concurrency.
- **When neither is used.** For a refused URL (`URL_BLOCKED`: private address, bad scheme or port) or a domain in `EXTRACTION_BLOCKED_DOMAINS`, including when Playwright was redirected to one.
- **LinkedIn.** Only job pages (`/jobs/view/...`, or a job list with `?currentJobId=`), `/posts/...` and `/feed/update/urn:li:activity:<digits>`, over https on `linkedin.com`, `www` or a two-letter country host, reduced to one canonical URL. `lnkd.in` short links are looked up by the worker (`linkedin-short-link.ts`: one request, not followed) and the place they lead to is then checked and read like a submitted URL: a LinkedIn job or post by Crawl4AI only, any other site as described here. Every other LinkedIn page stays restricted. These pages have their own small reader (`linkedin-extractor.ts`) instead of the general parser, because they always embed a sign-in form and comments; a page showing neither a job nor a post is `ACCESS_RESTRICTED`.
- **SSRF.** The container does its own networking, so our guarded proxy does not see its traffic, and Crawl4AI refuses a proxy set per request. Protection is therefore layered differently: (1) the worker applies the URL guard and resolves the host, requiring every address to be public, before handing the URL over; (2) from 0.9 on, Crawl4AI sends all browser traffic, including redirects and subresources, through its own pinning proxy, which refuses non-public addresses and connects to the address it checked, so the worker refuses to use an older version; (3) the container runs on its own Docker network, away from Redis, with its port on loopback only; (4) the final URL goes through the URL guard before the HTML is used. Not covered by the container: our denylist and port rule on intermediate redirects and subresources, and the per-task byte cap (the worker caps the response size instead).
- **Limits.** No cookies, accounts, stealth modes, proxy rotation or CAPTCHA solving. Unlike Playwright, which identifies itself as `JobVaultBot/1.0`, Crawl4AI presents its default Chrome user agent.
- **Switches.** `CRAWL4AI_ENABLED` (worker) and `LINKEDIN_EXTRACTION_ENABLED` (API and worker). With both off Playwright opens every page and LinkedIn is refused.

### Extraction Stages

- QUEUED
- URL_VALIDATED
- OPENING_PAGE
- EXTRACTING_METADATA
- NORMALIZING
- COMPLETED
- FAILED

Do not display fabricated percentage progress.

## 6. AI-Assisted Extraction

Gemini reads the page and code checks every answer (`docs/DECISIONS.md` AD):

1. Crawl4AI, or Playwright, retrieves publicly accessible page content.
2. `extractors.ts` collects the page title, the headings, the site's own job data (JSON-LD, `job-data.ts`) and the visible text, at most 20,000 characters.
3. Gemini, with the task owner's key, says what the page shows (one job, a list, no job) and fills in every field it states.
4. Each value is checked alone against the page (`gemini.grounding.ts`). A bad value is dropped; the others stay.
5. `read-job-page.ts` combines them: a value from the site's own job data wins, Gemini fills the rest. For experience and pay the page's own words win.
6. Return extracted data for user verification.

Missing information must remain null. Gemini never writes the description: it gives the numbers of its first and last line, and the code copies that part of the page. If Gemini cannot answer, a site with its own job data still gives a draft; otherwise the task fails with a sentence that points to manual entry.

Never bypass access controls, authentication barriers, CAPTCHAs or website restrictions.

### Job matching (in progress)

Plan and contracts: `docs/MATCHING_PLAN.md`. It keeps the API / worker boundary of section 8: the API chooses the jobs to score and copies their text into a match run, so the worker still never reads Jobs. Every Gemini call that reads a resume or scores a job runs in the worker, with the user's own key. Queue payloads stay ids only.

## 7. Frontend Architecture

Use feature-oriented organization.

client/src/
  app/
  features/
    auth/
    dashboard/
    jobs/
    applications/
    communities/
    extraction/
    profile/
  components/
    ui/
    shared/
  layouts/
  services/
  hooks/
  lib/
  types/

Use:
- TanStack Query for server state.
- React Context for authentication state.
- React Hook Form and Zod for forms.
- Axios through a centralized API client.
- Local React state for local UI interactions.


## 8. Communication

- Frontend communicates with backend through REST APIs.
- API communicates with the worker through BullMQ and Redis.
- Worker persists results in MongoDB.
- The API pushes extraction progress to the frontend with Server-Sent Events (`GET /api/extractions/:id/events`). The frontend polls when the stream is unavailable (`docs/DECISIONS.md` section Z).
- WebSockets are not required for V1: updates flow only from the server to the browser.

### API / worker boundary

- The API and the worker communicate **only through BullMQ and Redis**. The queue payload is the task id and nothing else (no URL, no user data, no secrets). The worker never calls the API and the API never calls the worker.
- After saving a change, the worker publishes the task id on the Redis channel `extraction:changed`. Each API process subscribes once and reads the task from MongoDB, the source of truth, for each open stream. A lost message is covered by the client's 30-second poll.
- For extraction the worker may access MongoDB for **ExtractionTask lifecycle data only** (status, stage, final URL, extracted data, error code and message). It never writes `userId`, `jobId` or `expiresAt`.
- For resumes it may read `Resume` and write only its `status`, `draft` and `errorCode` (`docs/MATCHING_PLAN.md` stage 3).
- For matching it may read `MatchRun`, write its progress fields, and write and delete `JobMatch`. It gets the jobs' text from the run, never from Jobs.
- For ranking by meaning it may read `SearchVector` and write its `vector` and the removal of its `text` (stage 4b).
- The worker **never creates, reads or modifies Job or Application records.** A Job is created only by the existing Jobs service when the authenticated user confirms an extraction result and supplies the visibility explicitly.
- `expiresAt` is enforced by the application on every read and on confirmation. MongoDB's TTL index only cleans up and runs asynchronously.

## 9. Security

- Validate all incoming input.
- Enforce resource ownership.
- Protect private jobs.
- Secure authentication cookies.
- Restrict CORS to trusted origins.
- Prevent SSRF in URL extraction.
- Block private and loopback IP destinations.
- Revalidate redirect destinations.
- Set browser navigation and execution timeouts.
- Limit extraction concurrency and resource usage.
- Keep credentials out of logs and queue payloads.
- Do not extract from denylisted domains. Playwright honours robots.txt and fails closed when permission cannot be established. Crawl4AI does not consult robots.txt, by the user's decision (section 5, `docs/DECISIONS.md` Y).
- Keep the Crawl4AI container on loopback, on its own network, with a long random token, at version 0.9 or later.
- Connect to validated IP addresses only (a pinning proxy), so DNS rebinding cannot redirect a checked host name to an internal address.
- Never bypass authentication, CAPTCHAs, access controls or rate limits.

## 10. Backend as built (verified against the source on 2026-12-15)

The architecture above is implemented as follows. Status and verification: `docs/PROJECT_STATUS.md`; decisions: `docs/DECISIONS.md`; the backend is frozen while the frontend is built.

**Processes.** Two Node processes share one codebase and one MongoDB database: the **API** (`server/src/server.ts`, Express 5) and the **extraction worker** (`server/src/workers/extraction.worker.ts`, started with `npm run dev:worker` / `npm run start:worker`). They communicate **only through BullMQ and Redis**; the queue payload is `{ taskId }` and nothing else. The worker never calls the API and the API never calls the worker. The API runs without Redis (only the extraction endpoints then answer `503 EXTRACTION_UNAVAILABLE`); the worker requires `REDIS_URL` and `MONGODB_URI` and reads none of the Google or session variables.

**API.** `createApp()` mounts, in this order, helmet, CORS (only `CLIENT_URL`, credentials on), request logging, a 1 MB JSON parser, the MongoDB-backed session (`jobvault.sid`), Passport, then `/api/health`, `/api/auth`, `/api/jobs`, `/api/applications`, `/api/communities`, `/api/dashboard`, `/api/extractions`, `/api/ai-key`, the 404 handler and the central error handler. Each feature module has routes, a thin controller, a service and Zod validation; there is no repository layer. Every route requires a session and acts on the signed-in user, except `GET /api/health`, the two Google sign-in endpoints and `POST /api/auth/logout` (public and idempotent).

**Extraction as built.** (1) The API validates the URL and the restricted-domain list, creates an `ExtractionTask` and enqueues its id; it answers at once and the frontend polls. (2) The worker claims the task, re-validates, checks `robots.txt`, opens the page in Playwright Chromium through a per-task guarded proxy that resolves each host, validates every address and connects only to the validated address, follows main-frame redirects itself with every hop authorized first, reads JSON-LD, metadata and visible text, asks Gemini to read them, checks each value, validates the draft with Zod and stores it on the task. (3) The user reviews the draft and calls `POST /api/extractions/:id/confirm`, which **creates the Job through the existing Jobs service** (`createJob`), idempotently, with the visibility the user chose. A Job is never created by the worker. The worker may write only `ExtractionTask` lifecycle fields and the `status` of an `AiKey`; ESLint forbids it from importing the Jobs and Applications modules.

**Queue and Redis.** Queue `extraction`; two attempts with exponential backoff for transient faults only; worker concurrency 2 by default with a limit of 10 starts per minute; Redis for development from `docker-compose.yml` (`redis:7-alpine`, append-only file, `noeviction`, 256 MB, bound to `127.0.0.1`). Details: `docs/PROJECT_STATUS.md` §3.5.

**Gemini.** Used only inside the worker: a configurable primary and fallback model (ids come from `GEMINI_MODEL_PRIMARY` and `GEMINI_MODEL_FALLBACK`, never from code), bounded calls (30 s each, 60 s per read), only values the page explicitly states (`gemini.grounding.ts`), and it never writes the description. Each user brings their own key (`modules/ai-keys`, `docs/DECISIONS.md` AA): the API checks it with Google and stores it encrypted, and the worker decrypts the key of the task's owner for each read. There is no shared key. Without a working key a link is not read at all. Details: `docs/DECISIONS.md` AD, J7 and J10.

**Dashboard.** `modules/dashboard`: one aggregation on the caller's applications and one count on the caller's jobs per request; no stored aggregates.

**Not built:** deployment configuration, rate limiting, metrics, CI. **Never run:** Atlas, real Google sign-in, a deployed host (`docs/KNOWN_ISSUES.md`).
