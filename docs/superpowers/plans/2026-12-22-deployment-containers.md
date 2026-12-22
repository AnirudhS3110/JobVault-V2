# Deployment containers Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** One command starts the website, API, worker and Redis over HTTPS, on the laptop and later on a server.

**Architecture:** `deploy/compose.yml` runs four containers. Caddy holds the built website and passes `/api` to the API. Redis is on a network without internet access.

**Tech Stack:** Docker Compose, Caddy 2, the existing `node:24-bookworm-slim` images.

**Spec:** `docs/superpowers/specs/2026-12-22-deployment-design.md`, order of work steps 1 and 2. Steps 3 to 6 (server, going live, backups, project docs) need the measurements and get their own plan.

## Global Constraints

- Only Caddy publishes ports: 80 and 443.
- The worker never receives the Google or session secrets.
- `docker-compose.yml` and development keep working as now.
- No secrets in images or in git.

## Review Focus

- A page address opened directly (`/jobs/new`) shows the app, not 404.
- A missing file under `/assets/` answers 404, not the app's HTML, or old tabs break after an update.
- Extraction progress arrives as it is sent, not buffered.
- Opening `https://localhost` must not force HTTPS on `http://localhost:5173` (no HSTS on localhost).
- A missing setting stops the start with its name.

### Task 1: Refuse Azure's platform address

**Files:** `server/src/modules/extraction/ip-address.ts`, `ip-address.test.ts`

- [x] Add `168.63.129.16` and `::ffff:168.63.129.16` to the "not public" cases, `168.63.129.15` and `.17` to the public ones. Run: two fail.
- [x] Add `['168.63.129.16', 32]` to `NON_PUBLIC_IPV4_RANGES`. Run: all pass. Commit.

### Task 2: API image

**Files:** `server/Dockerfile`

- [x] Split into stages: `compile` (build only), `worker-files` (model, pruning), `api`, and `worker` last, so `build: ./server` still gives the worker.
- [x] `api` has no Chromium, Playwright, matching model or its runtime; user `node`; runs `dist/server.js`.
- [x] Build both targets. The API answers `/api/health` with 200 against a throwaway MongoDB.

### Task 3: Website image

**Files:** create `client/Dockerfile`, `client/.dockerignore`, `client/Caddyfile`

- [x] `SITE_ADDRESS` (default `localhost`) is the only setting. `/api` and `/api/*` go to `api:5000`.
- [x] `index.html` is not cached, `/assets/*` for a year. Security headers on the website; the API sets its own.

### Task 4: Production compose file

**Files:** create `deploy/compose.yml`, `deploy/.env.example`, `deploy/.gitignore`

- [x] Networks: `web` (Caddy, API), `queue` (Redis, API, worker; internal), `outbound` (worker).
- [x] `CLIENT_URL` and `GOOGLE_CALLBACK_URL` come from `SITE_ADDRESS`. Logs are limited in size.
- [x] Smoke test with a throwaway MongoDB and dummy settings: every Review Focus line, a redirect to Google with a Secure cookie, Redis not reachable from the laptop, no Google or session settings in the worker. Commit.

### Task 5: Measure (with the user)

- [ ] The user signs in, saves a Gemini key, reads links, uploads a resume and runs matching while memory is recorded. Repeat with limits that leave 500 MB of 2 GB for the operating system.
