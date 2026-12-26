# JobVault(V2)

A community-powered organizer for job opportunities and a tracker for your job applications.

Two things in one place:

- **An organized way to track applications**: which jobs I saved, which I applied to, and what stage each one is at.
- **An organized way to share opportunities**: instead of pasting links into a whatsapp chat, save the job once, with its details, and let others find it.

Paste a job link and JobVault reads the page for you, so you can review the details, publish the job for everyone, share it in a community or keep it private, then follow your own application for it from Saved to Offer.

> **Status:** Version 1 is built: the backend API, the extraction worker and the React frontend. It has an automated test suite (2,537 server tests, 1,264 client tests, 292 extension tests) and a written test plan.

## Contents

1. [Why I built this](#why-i-built-this)
2. [Architecture at a glance](#architecture-at-a-glance)
3. [Features](#features)
4. [Technologies used](#technologies-used)
5. [Application architecture](#application-architecture)
6. [Setup and installation](#setup-and-installation)
7. [Running the application](#running-the-application)
8. [Screenshots](#screenshots)
9. [Testing](#testing)
10. [Known limitations](#known-limitations)
11. [Future Roadmap for V2](#future-roadmap-for-v2)
12. [AI development experience](#ai-development-experience)
13. [Documentation](#documentation)

## Why I built this

To be very honest this project is one of those projects which i planned months before, but got motivation to start just now due to the submission. About June-July this year I was applying to a lot of internships and had no good way to keep track of them. I ended up with an Excel sheet. Whenever I found an internship worth sharing with my friends, I forwarded the link to friends on WhatsApp, where it was buried in chat history within a day.

I wanted two things in one place:

- **An organized way to track applications**: which jobs I saved, which I applied to, and what stage each one is at.
- **An organized way to share opportunities**: instead of pasting links into a whatsapp chat, save the job once, with its details, and let others find it.

The idea for sharing was a community-based app: people create communities, share job links inside them, and the community admin and moderators manage who joins. JobVault Version 1 kept the part that is useful on its own, which is **job collection, public discovery and application tracking**. Version 2 adds the **communities**.

## Architecture at a glance

What happens when a user pastes a job link:

![JobVault architecture: the React client, the Express API, MongoDB, the Redis queue and the separate extraction worker with Playwright, headless Chrome and Gemini. The picture still shows the Crawl4AI container, which was removed on 2026-12-22](docs/architecture-flow.png)

The numbered steps are explained under [Application architecture](#application-architecture). Dashed arrows are optional parts.

## Features

| Feature | What it does |
|---|---|
| **Sign in with Google** | No passwords are stored. Sessions use secure, HTTP-only cookies. |
| **Add a job from a link** | Paste a URL. A background worker opens the public page, extracts the title, company, location, skills, HR contacts and other details, and shows them to you for review. Nothing is saved until you confirm. Missing information is left empty, never guessed. |
| **Add a job by hand** | Without a Gemini key, or when a website can't be read, you can always type the job in yourself. |
| **Public, community or private** | Publish a job so every signed-in user can see it, share it only in communities you choose, or keep it visible only to you. |
| **Communities** | Create a community and send its invite link. People ask to join, and the admin or a moderator approves them. Members see, search and save the jobs shared inside. The admin decides whether everyone or only moderators can share, and can set a picture for the community. |
| **New-job counts** | A bubble beside Communities shows how many jobs others have shared since you last looked, and each community in the list shows its own number. |
| **Explore** | Browse public jobs and search them by keyword. Buttons narrow them to websites such as LinkedIn, Naukri or Others, also in the tracker and Pending posts. Filter by department, work mode, experience, location, job type, salary, stipend, internship duration, skills and date posted, and sort by newest or closing soonest. |
| **Job matching (For you)** | Fill in your preferences, upload your resume if you like, and JobVault scores the jobs you can see against them with your own Gemini key. Your preferences, resume and matches are visible only to you. |
| **HR contacts** | HR email addresses and phone numbers written in a job post, such as a LinkedIn post, are extracted for you to review. One page lists them by company, with a search. A contact follows its job: public for everyone signed in, community for its members, private only for you. |
| **Tap to copy** | Tap an email address or phone number in a job's description, or on the HR contacts page, to copy it. |
| **Bookmark and track** | Saving a job creates your own tracking record. Move it through **Saved → Applied → Assessment → Interview → Offer**, or mark it **Rejected** or **Withdrawn**. Add notes and dates. The tracker is a table with one row per job: a status bar counts the jobs at each stage and filters the list, you can search and sort every column, and **Manage selected** changes the status of, or removes, several rows at once. |
| **Phone app** | On a phone a bar at the bottom holds Tracker, Explore, For you and Communities, between a round Profile button and a round Add job button. A menu button above Profile opens My contributions and HR contacts. The tracker is a list of cards. Install JobVault from the Profile page or the browser menu. On Android it then appears in the Share menu of apps such as LinkedIn, and the shared link is filled in on the Add job page. Elsewhere, copy the link and tap **Paste link**. It needs a connection and, except on localhost, HTTPS. |
| **Browser extension** | For Chrome and Brave. While you browse LinkedIn, job boards such as Naukri, and company career pages, it collects jobs into a list. You tick the ones you want, and they wait on the Pending posts page until you review and post them. Install it from the **Get the extension** page. More: [docs/EXTENSION.md](docs/EXTENSION.md). |
| **My contributions** | See, edit and delete the jobs you added. |
| **Respectful extraction** | By default, pages are read only if `robots.txt` allows it and LinkedIn is not read. Turning on the Chrome reader lifts both limits (see [Known limitations](#known-limitations)). JobVault never signs in to a site or solves a CAPTCHA. |

A shared job and a person's application to it are stored separately, so one user's status never appears on a job that others can see.

## Technologies used

| Part | Technology |
|---|---|
| Backend (`server/`) | Node.js, Express 5, TypeScript, MongoDB with Mongoose, Zod, Passport (Google OpenID Connect), `express-session` with a MongoDB session store, Helmet |
| Extraction worker (`server/`) | A separate Node.js process: BullMQ and Redis for the queue, Playwright with its own Chromium to open pages, Cheerio for parsing, Gemini (`@google/genai`) with each user's own key to read the page |
| Frontend (`client/`) | React, Vite, TypeScript, Tailwind CSS, shadcn/ui, TanStack Query, React Hook Form, Zod, Axios |
| Testing | Vitest and Supertest (backend); Vitest, Testing Library, MSW and axe (frontend) |
| Infrastructure | Docker (Redis for local development), Git and GitHub |

## Application architecture

**How adding a job works.** The step numbers match the diagram above.

1. **Submit.** The user, who has saved a Gemini key, pastes a link on the "Add job" page. The client sends `POST /api/extractions { url }`.
2. **Save the task.** The API validates the URL and saves an extraction task in MongoDB with the status `QUEUED`.
3. **Enqueue.** The API puts the task id on the BullMQ queue in Redis. The API never opens web pages itself.
4. **Answer at once.** The API replies `202 { taskId }` straight away, so the request never waits for the page.
5. **Pick up.** A BullMQ worker, running in a separate Node process, pulls the task id from the queue.
6. **Validate the URL again.** The worker checks DNS and that the address is public, and that the user's key is still there.
7. **Open the page.** The worker opens the page in its own Chromium, through a guarded proxy that connects only to public addresses it has checked (no SSRF). With `CHROME_READER_ENABLED` it presents itself as ordinary Chrome and waits until the page has filled in: Naukri, Foundit, Unstop, Workday and LinkedIn open this way. Without it, it says that it is `JobVaultBot` and obeys `robots.txt`, and those sites refuse it.
8. **Collect the content.** The worker collects the page title, the headings, the job data the site publishes (JSON-LD) and the text. LinkedIn pages have their own small reader.
9. **Read it with Gemini.** Gemini, with the user's own key, says whether the page shows one job and fills in every field it states. The code checks each value against the page and drops any that is not there. The site's own job data wins where it exists.
10. **Save the draft.** The worker saves the draft and the current stage in MongoDB, then publishes the task id on Redis.
11. **Push.** The API reads the changed task and pushes it to the client over `GET /api/extractions/:id/events` (Server-Sent Events) until it is `COMPLETED` or `FAILED`. If the stream is unavailable, the client polls `GET /api/extractions/:id`.
12. **Review and confirm.** The user edits the draft and chooses who can see the job. `POST /api/extractions/:id/confirm` then creates the Job. The worker never creates or reads Jobs; the API and the worker talk only through Redis.

**Design decisions**

- **Feature-oriented backend.** Each feature (auth, jobs, applications, extraction, dashboard) has its own routes, controller, service, validation and model. Controllers stay thin; business rules live in services.
- **Worker kept separate from the API.** A slow or crashing page extraction cannot block API requests.
- **SSRF protection.** Submitted URLs are checked in layers: URL syntax, a domain denylist, DNS resolution (every address must be public), and every redirect hop. Playwright also obeys `robots.txt`.
- **Ownership on every query.** The signed-in user always comes from the server-side session, never from the request body.
- **Server-Sent Events, not WebSockets.** Progress only flows from the server to the browser, so plain HTTP is enough and the session and ownership checks apply unchanged. Polling is the fallback.

Full detail: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/DATABASE.md](docs/DATABASE.md), [docs/API.md](docs/API.md) and [docs/DECISIONS.md](docs/DECISIONS.md).

### Repository layout

```
client/    React app (see client/README.md)
extension/ Browser extension for Chrome and Brave
server/    Express API and the extraction worker
  src/
    config/       environment and database setup
    modules/      auth, jobs, applications, extraction, dashboard
    workers/      extraction.worker.ts (separate entry point)
docs/      requirements, architecture, API, database, decisions, tests
docker-compose.yml   Redis
```

### API summary

Every response is `{ success, data }` or `{ success: false, error }`. All routes except health and the Google sign-in routes need a signed-in session. Request and response details are in [docs/API.md](docs/API.md).

| Method and path | Purpose |
|---|---|
| `GET /api/health` | Service status |
| `GET /api/auth/google`, `GET /api/auth/google/callback` | Start and finish Google sign-in |
| `GET /api/auth/me`, `POST /api/auth/logout` | Current user; sign out |
| `POST /api/jobs`, `GET /api/jobs`, `GET /api/jobs/mine` | Add a job by hand; Explore public jobs; my contributions |
| `GET /api/jobs/:id`, `PATCH /api/jobs/:id`, `DELETE /api/jobs/:id` | View, edit, delete a job (edit and delete: owner only) |
| `POST /api/applications`, `GET /api/applications` | Bookmark a job; my tracker |
| `GET /api/applications/:id`, `PATCH /api/applications/:id`, `DELETE /api/applications/:id` | Read, update status and notes, remove |
| `POST /api/extractions`, `GET /api/extractions/:id` | Start extraction from a URL; read its status |
| `GET /api/extractions/:id/events` | Stream its progress (Server-Sent Events) |
| `POST /api/extractions/:id/confirm` | Confirm the reviewed result and create the job |
| `GET /api/contacts` | HR contacts by company, from the jobs the user can see |
| `GET /api/dashboard` | Counts of the user's own records (the app no longer shows them) |

## Setup and installation

**You need:**

- Node.js and npm (developed with Node 26 and npm 11)
- A MongoDB database (MongoDB Atlas or a local server)
- A Google OAuth client (for sign-in)
- Docker, only for Redis, which only extraction uses
- A Gemini API key to read job links. Each user creates their own in Google AI Studio and saves it in the app. Without one, jobs are added by hand

**1. Get the code**

```bash
git clone https://github.com/AnirudhS3110/JobVault.git
cd JobVault
```

**2. Backend.** In `server/`:

```bash
npm install
cp .env.example .env
```

Fill in `server/.env`. Every variable is described in `server/.env.example`. The required ones are `MONGODB_URI`, `SESSION_SECRET` (a long random string, at least 32 characters), `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_CALLBACK_URL` and `CLIENT_URL`. Extraction also needs `REDIS_URL`, `AI_KEY_ENCRYPTION_SECRET` (encrypts the users' saved keys), `GEMINI_MODEL_PRIMARY` and `GEMINI_MODEL_FALLBACK`. There is no shared Gemini key. The `.env` file is git-ignored: never commit it, and never put a real key in `.env.example`.

**3. Google sign-in.** In Google Cloud, create an OAuth client of type "Web application". Allow `http://localhost:5173` as an authorized origin and `http://localhost:5000/api/auth/google/callback` as a redirect URI. It must match `GOOGLE_CALLBACK_URL` exactly.

**4. Frontend.** In `client/`:

```bash
npm install
cp .env.example .env
```

**5. Extraction (optional).** From the repository root, start Redis. Then, in `server/`, install the browser once:

```bash
docker compose up -d redis
cd server
npx playwright install --no-shell chromium
```

**6. Reading more sites (recommended, off by default).** Many job sites refuse a reader that says it is a bot, and LinkedIn is not read at all. In `server/.env` set `CHROME_READER_ENABLED=true`, and `LINKEDIN_EXTRACTION_ENABLED=true` if you want LinkedIn. Read the LinkedIn note under [Known limitations](#known-limitations) first. Restart the API and the worker afterwards: they read `.env` only when they start.

Without Redis, everything except extraction still works, and manual job entry is always available.

## Running the application

Use three terminals.

```bash
# 1. API (port 5000), in server/
npm run dev

# 2. Frontend (port 5173), in client/
npm run dev

# 3. Extraction worker (optional), in server/
npm run dev:worker
```

Open **http://localhost:5173** and sign in with Google. The frontend forwards `/api` to the backend, so the browser sees a single origin.

| Where | Command | What it does |
|---|---|---|
| `server/` | `npm run typecheck`, `npm run lint` | Type check and lint |
| `server/` | `npm test` | Default test suite (uses an in-memory MongoDB) |
| `server/` | `npm run test:integration` | Opt-in tests that need Docker Redis, Chromium and a Gemini key |
| `server/` | `npm run build`, `npm start`, `npm run start:worker` | Production build; run the API; run the worker |
| `client/` | `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` | Type check, lint, tests, production build |

## Screenshots

Captured from the running app on `localhost`, in the order a new user meets it. The files are in [docs/screenshots/](docs/screenshots/).

### 1. Sign in

Sign-in is with Google only. The login page has a single button, which opens Google's own account chooser.

![The JobVault sign-in page with a Continue with Google button](docs/screenshots/01-login-page.png)

![Google's account chooser, asking to continue to JobVault](docs/screenshots/02-google-account-chooser.png)

### 2. Add a job from a link

The user pastes a job link and chooses **Read the posting**. If the site cannot be read, **Enter it by hand** is always available.

![The Add a job page with a pasted careers link](docs/screenshots/04-add-job-paste-link.png)

The extraction runs in the background worker. The page shows each stage as it happens (waiting in line, checking the address, opening the page, reading the job details, tidying up the details) and keeps the draft for 24 hours, so a reload picks up where it was.

![The extraction progress page, with the task waiting in line](docs/screenshots/05-extraction-in-progress.png)

### 3. Review before anything is saved

The extracted details appear in an editable form. When an AI service filled in some of them, a notice says so and asks the user to check every field. Nothing is saved until the user chooses **Add job**.

![The review form with title, company, links, place, kind of work, salary and duration, and the AI notice](docs/screenshots/06-review-extracted-details.png)

Further down, the user edits the skills and the description, then chooses who can see the job: **Public** (everyone signed in can find it in Explore), **Private** (only the user) or **Community** (members of the communities the user ticks; the screenshot is from before this option).

![The review form with skills, description and the Public or Private choice](docs/screenshots/07-review-skills-description-visibility.png)

### 4. Track applications

The tracker lists every saved job with its status, dates and deadline. The bar at the top counts jobs per status and works as a filter.

![The tracker table with three jobs and the status bar](docs/screenshots/08-tracker-overview.png)

Choosing a status narrows the list to the jobs at that stage:

![The tracker filtered to Applied](docs/screenshots/09-tracker-filter-applied.png)

![The tracker filtered to Assessment](docs/screenshots/10-tracker-filter-assessment.png)

Selected rows can be changed together, for example moved to another status or removed from the tracker.

![The Manage selected menu with the list of statuses](docs/screenshots/11-tracker-change-status.png)

A row opens a side panel with the job's status, a private notes box, the date applied and a button to remove it from the tracker. Only the user can see their notes.

![The side panel for one tracked job, with notes and the date applied](docs/screenshots/12-tracker-job-details-and-notes.png)

### 5. Explore public jobs

Explore lists the public jobs shared by the community and can be searched by title, company, place or skill. Each job shows the user's own status for it (Saved, Applied, Assessment), a link to open it in the tracker, and a button to unsave it.

![The Explore page with three public jobs and their tracking status](docs/screenshots/13-explore-jobs.png)

## Testing

| Suite | Size | Notes |
|---|---|---|
| Server | 1,070 tests in 39 files | Vitest and Supertest against the real Express app and an in-memory MongoDB, with a stand-in for Google |
| Client | 792 tests in 74 files | Vitest, Testing Library, MSW (mocked API) and axe accessibility checks. 740 in 70 files before the tracker table (see [AI development experience](#ai-development-experience-code0)) |
| Integration (opt-in) | 24 tests in 4 files | Real Redis, real Chromium against a local fixture site, and Gemini |

Typecheck, lint and both production builds pass. A written test plan covers security, extraction quality, ownership, concurrency and the frontend: [docs/TEST_PLAN.md](docs/TEST_PLAN.md). Results are recorded phase by phase, with the evidence, in [docs/TEST_RESULTS.md](docs/TEST_RESULTS.md).

Honest result from the latest run (2026-12-16): the suites are **not reliably green on a busy machine**. The server suite passed 2 of 4 runs while a browser, OneDrive and the worker were competing for memory, with timeouts and test-database start-up failures on the others; three runs on a quieter machine all passed (861 of 861). The client suite passes with `npx vitest run --maxWorkers=3` (740 of 740). No application defect was found in these runs. Details: [docs/TEST_RESULTS.md](docs/TEST_RESULTS.md).

That run is from before the tracker table (2026-12-17). After it, `tsc -b` and `eslint .` are clean, but the client suite was **not re-run after the last edit**: the last full run passed 790 of 792, and one of the two failures (an accessibility test still looking for the old board) was fixed afterwards without a re-run. The other was a timeout in an unrelated Dashboard test while the dev servers were busy.

## Known limitations

Version 1 has these limits on purpose.

- **LinkedIn needs the Chrome reader.** With it off, a LinkedIn URL is rejected with a clear message and the job can be added by hand. With it on, public job and post pages are read, but LinkedIn's terms and `robots.txt` forbid automated access, the Chrome reader ignores `robots.txt` on every site, and LinkedIn refuses some loads at random (one more try a few seconds later opened 5 of 5 in a test) and may block your IP address. Turning it on is your decision and your risk ([docs/DECISIONS.md](docs/DECISIONS.md), section Y). From a post only the text is read; the title and company come from Gemini or from you.
- **The browser extension is not approved by LinkedIn.** LinkedIn's rules do not allow extensions that copy data from its pages, and it may limit an account. The extension also stops finding posts when LinkedIn or another website changes its page.
- **Extraction depends on the site.** Pages behind a login or CAPTCHA, or with little structured data, may produce partial results. The user always reviews them first.
- **One open connection per running extraction.** Over HTTP/1.1 a browser allows about six connections per host, so production should use HTTP/2. If the connection fails, the client polls instead.
- **Only the person who added a job can share it in a community.** A public job from Explore has to be added again to share it in one.
- **Join requests show a name and a picture.** Whoever approves them does not see the person's email address, so approve only people you recognise.
- **Notifications are only counts of new community jobs.** They refresh every 30 seconds while the app is open. There are no emails or push messages, and nobody is told about a request to join or an approval.
- **HR contacts come from what people add.** Jobs added before this feature appear on the HR contacts page only after their owner edits them. Nobody checks that an address or number still works.
- **One parent domain in production.** The session cookie is `SameSite=Lax`, so the frontend and the API must be on one parent domain over https (for example `app.example.com` and `api.example.com`).

## Future Roadmap for V2

**Version 2**

- **Communities (built).** See [Features](#features).
- **LinkedIn within its rules.** Replace the Chrome reader for LinkedIn with a route that respects each site's terms, for example AI-assisted extraction from content the user provides.
- **Built since:** job matching with resume upload, Explore filters, new-job counts and HR contacts. See [Features](#features).
- **Also planned:** email or push notifications, expired-job detection and the browser extension in the Chrome Web Store.



## AI development experience:

I used three tools, one for each stage of the work.

**1. Planning with ChatGPT.** I planned the whole project(inclusive of project PRD) with ChatGPT in think mode, using its voice-to-text feature to talk each decision through. I chose ChatGPT for planning so I would not spend Claude credits on it. With the free ChatGPT plan I could take my time and discuss every detail. In that stage I:

- Designed the backend architecture. I decided on a **separate extraction worker** instead of one single backend server, so the slow page-reading work is kept off the API. It makes the architecture more complicated, but I already have experience with Redis and BullMQ workers from three earlier projects with a similar design.
- Decided the folder structure for frontend and backend. For backend decided to go with Hybrid approach of Feature based folder structure along with layered file structure under *modules* folder. For frontend have used Feature oriented folder/file structure.
- Decided the required API endpoints.
- Got the idea of using **Playwright with headless Chrome** for web-scraping job pages.
- Tried to get around LinkedIn not allowing automated page reading. Because of the time limit, I left that for Version 2.

**2. Foundation with Claude Code.** I used Claude Code only to lay the initial foundation of the project from the plan I had made with ChatGPT.

**3. Implementation and testing with Code0.** I then worked with **Code0** to complete the stagewise implementation and the testing. For testing, I ran it against the project, following [docs/TEST_PLAN.md](docs/TEST_PLAN.md), and recorded what it found in [docs/TEST_RESULTS.md](docs/TEST_RESULTS.md). It reports failures and unverified items as they are, rather than marking them as passing. Afterwards I also used it to **build two changes**, the tracker redesign and the security hardening below, through its plan-first workflow (it asks questions, writes a plan, waits for my approval, then builds task by task).

### Code0 activities

**1. Preflight of the local stack**

- *Task:* check that Redis, the API, the client, the worker and the environment variables were ready, without printing any secret.
- *What Code0 did:* confirmed Redis was healthy, the API answered its health check, and the client loaded in a real headless browser with no error overlay. It confirmed that all eight required environment variables were set, by name only.
- *Where it was honest:* it could not see the worker's terminal, so it marked that check **BLOCKED** instead of passing it. It also noted that `/api/health` does not test the database connection.
- *Outcome:* 5 of 6 checks passed and 1 was blocked, pending the worker's start-up log lines.

**2. Automated baseline and flaky-test triage**

- *Task:* run type checks, lint, all tests and both builds, and diagnose any failure.
- *What Code0 found:* type checks, lint and builds passed. The server suite passed 2 of 4 runs, and the client's own `npm test` failed while `--maxWorkers=3` passed 740 of 740. Every failure was a timeout or a start-up failure on a busy machine, and no application bug was found.- *What I did myself:* I committed the Vite configuration fix for OneDrive ([`70cc351`](https://github.com/AnirudhS3110/JobVault/commit/70cc351)) before the client runs. I stopped the worker before the integration test, so it would not take the test's queue jobs. I closed the browsers and paused OneDrive for the quiet-machine runs. After that, three more server runs were all green.
- *Outcome:* test reliability on a busy machine is the finding. One integration failure was an HTTP 503 from the Gemini service, not a code defect.

**3. Tracker redesign: from a Kanban board to a table**

- *Task:* I found the Kanban board awkward to use and asked for one row per job, like two reference screenshots, **without changing the seven existing statuses**.
- *What Code0 did:* it read the tracker code and the screenshots, then asked me three questions instead of guessing. The reference had columns we have no data for (Follow up, Excitement) and an "Archive" action with no matching status. I chose: only the columns we have data for; Manage selected with a Status submenu and Remove; and a status bar that filters the table, with no grid view. It wrote a plan with seven tasks, which I approved before any code changed.
- *What was built:* a status bar of arrow-shaped tabs with a count per status, search, sortable columns (job position, company, salary, location, status, date saved, deadline, date applied), tick boxes and **Manage selected**. A bulk change is one request per row (there is no bulk endpoint), shows at once, goes back by itself for any row the server refuses, and reports once ("Moved 2 of 3 jobs..."). The three kanban files and drag-and-drop were removed. While it was running I asked for a wider table, so the tracker page can now opt into a wider frame (96 rem instead of 72 rem). Only that page uses it.
- *Docs and tests:* it updated [docs/PRD.md](docs/PRD.md), which said "Kanban", and added section W to [docs/DECISIONS.md](docs/DECISIONS.md). It rewrote the tracker tests for rows and added tests for the row helpers, the selection, the bulk actions and the new components (client: 740 tests in 70 files before, 792 in 74 after).
- *Where it was honest:* it did not leave out that the last full test run (790 of 792) came before a final fix and was not repeated, that no real browser or phone-width check was done, and that `@dnd-kit/core` is left installed but unused. I told it to stop re-running the whole suite for a UI-only change, and it did, checking types and lint only.
- *What I did myself:* I approved the plan, chose the options above, and asked for the wider page. Two automatic task checkpoints had also swept my unrelated uncommitted files into local commits; before pushing, Code0 undid those two local commits so only the tracker work went into [`52d235e`](https://github.com/AnirudhS3110/JobVault/commit/52d235e), co-authored by Code-Zero.
- *Outcome:* the tracker is a table. `tsc -b` and `eslint .` are clean. The commit is on `main`.

**4. Backend built in six phases**

- *Task:* build the API one phase at a time, in the order set in `CLAUDE.md`: foundation, Google authentication, jobs, bookmarks and applications, URL extraction with the background worker, and the dashboard with test hardening.
- *What Code0 did:* each phase was one approved plan with a short checklist of one-line tasks (models and validation, services, routes, tests, docs). Every phase ended with a `feat:` commit followed by a `docs:` commit, so the code and the written record stay together.
- *What kept it safe:* ownership and visibility checks on every record, URL validation and SSRF blocking before anything reaches Playwright, and extraction kept in a separate worker behind BullMQ and Redis.
- *What I did myself:* I approved each phase before the next one started, and I decided the scope changes.
- *Outcome:* the server has 861 passing tests in 34 files at the Phase 1 baseline, and the API contract in [docs/API.md](docs/API.md) was treated as frozen from then on.

**5. Frontend built in nine stages**

- *Task:* build the client stage by stage on top of the frozen API: foundation, authentication, application shell, dashboard, explore and job detail, bookmarks and tracker, my contributions and the shared job form, add job with link extraction, then profile and polish.
- *What Code0 did:* each stage was one plan, one `feat:` commit and one `docs:` commit that records what was built and verified, following [docs/FRONTEND_ROADMAP.md](docs/FRONTEND_ROADMAP.md). Stage 9 was split into 9a (profile, error boundary, route titles) and 9b (code splitting, accessibility and responsive sweep). Each feature has its own folder under `client/src/features`.
- *Where it was honest:* it recorded what each stage verified and what it did not, for example the unconfirmed real browser checks, instead of marking them passing.
- *What I did myself:* I approved every stage, and I asked for the later tracker redesign (activity 3) after using the first version.
- *Outcome:* the client has 740 passing tests in 70 files before the tracker redesign, and typecheck, lint and the production build pass.

**6. Security checks and hardening**

- *Task:* after the security tests in [docs/TEST_PLAN.md](docs/TEST_PLAN.md), I picked two gaps from the known-limitations list to fix: **rate limiting** and **CSRF protection**. I also asked it to settle the open cookie decision for deployment.
- *What Code0 did:* it asked me which two gaps and which deployment shape, then wrote a plan that I approved. The decisions: a CSRF guard that rejects write requests from any origin other than the frontend (no frontend change); `express-rate-limit` with three tiers (sign-in per IP, all requests per user, writes per user); and one parent domain for the frontend and API, which keeps the `SameSite=Lax` cookie working. The API now also logs a start-up warning in production if the configured URLs look cross-site or are not https. It recorded the decisions as section X in [docs/DECISIONS.md](docs/DECISIONS.md) and added the new `403` and `429` errors to [docs/API.md](docs/API.md).
- *Where it was honest:* the earlier security run (Phase 2) had already reported three unfixed findings, including a `500` for an unsupported `Content-Encoding` header and prompt-injection limits in the AI extraction, instead of hiding them. For this change it states that **no new tests were written and the test suite was not run**, because I asked it to save tokens. Only `tsc --noEmit`, `eslint .` and the build were run, and all passed. The rate-limit numbers are its own judgement and are kept in one place so they can be tuned.
- *What I did myself:* I chose which two gaps to fix, chose the one-parent-domain deployment, approved the plan, and decided to skip the new tests. Still to do by me: run `npm --prefix server test` once and use the app at `http://localhost:5173`, since writes from any other origin now get `403`.
- *Outcome:* typecheck, lint and build are clean. The behaviour itself is **not yet verified by a test run**.


## Documentation

| File | Contents |
|---|---|
| [docs/PRD.md](docs/PRD.md) | Product requirements and scope |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | System design |
| [docs/API.md](docs/API.md) | The API contract |
| [docs/DATABASE.md](docs/DATABASE.md) | Collections and relationships |
| [docs/DECISIONS.md](docs/DECISIONS.md) | Every agreed decision and why |
| [docs/FRONTEND_ROADMAP.md](docs/FRONTEND_ROADMAP.md) | The frontend, stage by stage |
| [docs/PROJECT_STATUS.md](docs/PROJECT_STATUS.md) | What is built and how it was verified |
| [docs/TEST_PLAN.md](docs/TEST_PLAN.md) | The test plan |
| [docs/TEST_RESULTS.md](docs/TEST_RESULTS.md) | Test results with evidence |
| [client/README.md](client/README.md) | Frontend scripts, structure and conventions |

