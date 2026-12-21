
# JobVault

## Project Overview
JobVault is a community-powered job opportunity organizer and application tracker.

Users can submit job opportunities by pasting URLs, review extracted information, publish opportunities publicly or keep them private, explore public jobs, bookmark jobs, and track their applications.

Read the following documents before implementing features:
- `docs/PRD.md` — product requirements and scope.
- `docs/ARCHITECTURE.md` — system architecture and design decisions.
- `docs/DATABASE.md` — database collections and relationships.
- `docs/API.md` — API contracts.

These documents are the source of truth. If implementation requires changing an agreed decision, explain the reason and ask before making a significant architectural change.

## Technology Stack

### Backend
- Node.js
- Express.js
- TypeScript
- MongoDB Atlas
- Mongoose
- Zod for validation
- Passport.js with Google OpenID Connect for authentication
- Redis and BullMQ for background jobs
- Playwright for job-page extraction
- Gemini API for optional AI-assisted extraction
- Vitest and Supertest for testing

### Frontend
- React
- Vite
- TypeScript
- Tailwind CSS
- shadcn/ui
- TanStack Query
- React Hook Form
- Zod
- Axios

### Infrastructure
- Git and GitHub
- MongoDB Atlas
- Redis
- Docker where useful
- Vercel for frontend deployment
- A Node.js-compatible host for backend and worker deployment

## Architecture Principles

- Use a feature-oriented architecture.
- Keep HTTP routes, controllers, services, validation and database access separated.
- Controllers must remain thin. Business logic belongs in services.
- Use repositories where they provide meaningful separation or reusable query logic; do not add unnecessary abstractions.
- Keep the extraction worker separate from the Express request-handling process.
- Communicate with the worker through BullMQ and Redis.
- Use REST APIs for frontend-backend communication.
- Push extraction status with Server-Sent Events; polling is the fallback. Do not introduce WebSockets without a concrete requirement (a two-way feature).
- Keep shared job opportunities separate from user-specific application records.
- Follow the architecture documented in `docs/ARCHITECTURE.md`.

## Coding Standards

- Use TypeScript throughout the project.
- Prefer explicit types and avoid `any`.
- Use async/await for asynchronous operations.
- Validate all external input using Zod.
- Use centralized error handling.
- Keep functions small and focused.
- Use meaningful names for variables, functions and files.
- Avoid duplicated business logic.
- Do not over-engineer or introduce abstractions without a clear benefit.
- Do not leave placeholder implementations or silently ignore errors.
- Never hardcode credentials, API keys, secrets or environment-specific URLs.
- Keep secrets in environment variables and provide an `.env.example`.

## Security Rules

- Never trust client-supplied user IDs for authorization.
- Derive the authenticated user from the verified session.
- Enforce ownership and visibility checks on every relevant resource.
- Use secure, HTTP-only cookies for authentication.
- Validate URLs before passing them to Playwright.
- Prevent SSRF by blocking localhost, private IP ranges and unsafe redirect destinations.
- Apply request timeouts and resource limits to extraction jobs.
- Never bypass authentication barriers, CAPTCHAs, or website access restrictions.
- Never expose API keys or secrets in logs, responses or frontend code.

## Development Workflow

For every feature:

1. Understand the existing code and relevant documentation.
2. Explain the proposed implementation plan before making significant changes.
3. Break the work into small, logical steps.
4. Implement one step at a time.
5. Add or update tests.
6. Run relevant tests, type checks and linting.
7. Report changed files, implementation details and verification results.

Do not modify unrelated files.

Do not silently change agreed product requirements or architecture.

Do not claim that something works unless it has been verified.

## Git Standards

Use conventional commit messages:
- feat:
- fix:
- refactor:
- test:
- docs:
- chore:

Keep commits focused and meaningful.

## Current Development Priority

We are implementing the backend first.

Follow this order:
1. Project foundation.
2. Google authentication.
3. Job management.
4. Bookmarks and application tracking.
5. Background extraction worker.
6. Dashboard and testing.
7. Frontend implementation.

Do not start implementing the entire application in one operation. Work incrementally and wait for approval before moving to a major feature.
