
# JobVault — API Contracts

Base path: `/api`

All endpoints exchange JSON. Authentication (V1) uses a secure, HTTP-only session cookie; the authenticated user is always derived from the session, never from client-supplied IDs.

## 1. Response Envelope

Every response uses one of two shapes.

### Success

```json
{
  "success": true,
  "data": {}
}
```

- `data` holds the resource, list or result of the operation.
- HTTP status is 2xx.

### Error

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request validation failed",
    "details": [{ "path": "email", "message": "Invalid email" }]
  }
}
```

- `code`: stable, machine-readable identifier in UPPER_SNAKE_CASE. Clients should branch on `code`, not `message`.
- `message`: human-readable summary.
- `details`: optional. Present only when extra context helps, such as per-field validation errors.
- HTTP status is 4xx or 5xx.
- Internal error details, stack traces and secrets are never included. Unexpected failures return `INTERNAL_SERVER_ERROR` with a generic message.

### Common error codes

| HTTP | Code | Meaning |
|------|------|---------|
| 400 | `VALIDATION_ERROR` | Request body, query or params failed Zod validation. `details` lists the issues. |
| 400 | `INVALID_JSON` | Request body is not valid JSON. |
| 401 | `UNAUTHORIZED` | Authentication required or session invalid. |
| 403 | `FORBIDDEN` | Authenticated but not allowed to access the resource. |
| 403 | `ORIGIN_NOT_ALLOWED` | A POST, PATCH or DELETE came from a browser origin other than `CLIENT_URL` (CSRF guard). The configured extension origin (`EXTENSION_ID`) is also allowed for exactly `POST /api/extractions/batch`. Requests with no `Origin` and no cross-site `Sec-Fetch-Site` (curl, servers) are not affected. |
| 404 | `NOT_FOUND` | Route or resource does not exist (or is not visible to the user). |
| 413 | `PAYLOAD_TOO_LARGE` | Request body exceeds the size limit (1 MB). |
| 429 | `RATE_LIMITED` | Too many requests. Per 15 minutes: 30 on `/api/auth` per IP, 1500 on `/api` per user (health excluded), 300 writes per user. `RateLimit-*` headers say when to retry. |
| 500 | `INTERNAL_SERVER_ERROR` | Unexpected server error. |

Feature modules may add their own codes; they are documented with the endpoints that use them. Any route that does not exist returns `404 NOT_FOUND`; an invalid `:id` in a path is `400 VALIDATION_ERROR`.

## 2. Endpoints

Index of everything implemented (all paths are under `/api`; "session" means a signed-in user, otherwise `401 UNAUTHORIZED`). The extraction endpoints are documented in their own section below. The dashboard endpoint is documented in its own section at the end.

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/health` | public | Liveness check |
| GET | `/auth/google` | public | Start Google sign-in (302) |
| GET | `/auth/google/callback` | public | Google redirect target (302) |
| GET | `/auth/me` | session | Current user |
| POST | `/auth/logout` | public | Sign out |
| POST | `/jobs` | session | Create a job |
| GET | `/jobs` | session | Explore PUBLIC jobs (search, filters, sort) |
| GET | `/jobs/filters` | session | Filter options and counts for Explore |
| GET | `/jobs/mine` | session | My Contributions |
| GET | `/jobs/:id` | session | One visible job |
| PATCH | `/jobs/:id` | session, creator | Edit a job (including visibility) |
| DELETE | `/jobs/:id` | session, creator | Soft delete, optional `?reason=` |
| POST | `/applications` | session | Bookmark a job |
| GET | `/applications` | session | The caller's tracker |
| GET | `/applications/:id` | session, owner | One application |
| PATCH | `/applications/:id` | session, owner | Update status, notes, `appliedAt` |
| DELETE | `/applications/:id` | session, owner | Remove from the tracker |
| POST | `/extractions` | session | Start extracting a job page (202; 200 if one is already running for that URL) |
| POST | `/extractions/batch` | session (or the configured extension origin on this route only) | Queue up to 10 captured LinkedIn posts (200, per-post results) |
| GET | `/extractions/pending` | session, owner | The caller's pending extension posts, newest first, pages |
| GET | `/extractions/:id` | session, owner | Poll an extraction task |
| GET | `/extractions/:id/events` | session, owner | Stream an extraction task's changes (Server-Sent Events) |
| POST | `/extractions/:id/retry` | session, owner | Read a failed extension post again (200) |
| POST | `/extractions/:id/dismiss` | session, owner | Hide an extension post and clear its captured text (204) |
| POST | `/extractions/:id/confirm` | session, owner | Save the reviewed draft as a job (201; 200 on repeat) |
| GET | `/contacts` | session | HR contacts by company, from jobs the caller can see |
| GET | `/dashboard` | session | The caller's summary numbers |
| GET | `/ai-key` | session | Whether the caller has a Gemini key saved |
| POST | `/ai-key` | session | Save or replace the caller's Gemini key |
| DELETE | `/ai-key` | session | Remove the caller's Gemini key |
| GET | `/job-preferences` | session | The caller's job preferences |
| POST | `/job-preferences` | session | Save or replace the caller's job preferences |
| DELETE | `/job-preferences` | session | Remove the caller's job preferences |
| GET | `/resume` | session | The caller's resume: status and draft, never the file |
| POST | `/resume` | session | Upload or replace the resume and start reading it (202) |
| POST | `/resume/read` | session | Read the stored resume again (202) |
| DELETE | `/resume/draft` | session | Clear the draft, keep the file |
| DELETE | `/resume` | session | Remove the resume and its draft |
| GET | `/matches` | session | The caller's matches and their latest run |
| POST | `/matches/runs` | session | Find and score matching jobs (202; 200 if one is running or nothing is new) |
| POST | `/communities` | session | Create a community |
| GET | `/communities` | session | The caller's communities and pending requests |
| GET | `/communities/new-jobs` | session | How many new jobs there are in the caller's communities |
| GET | `/communities/invites/:code` | session | What an invite link leads to |
| POST | `/communities/invites/:code/requests` | session | Ask to join |
| GET | `/communities/:id` | member | One community |
| PATCH | `/communities/:id` | admin | Change name, description or sharing rule |
| DELETE | `/communities/:id` | admin | Delete the community |
| POST | `/communities/:id/invite-code` | moderator | Reset the invite link |
| POST | `/communities/:id/admin` | admin | Hand the community over |
| GET | `/communities/:id/jobs` | member | The community's jobs |
| POST | `/communities/:id/jobs/seen` | member | Mark the community's jobs as seen |
| DELETE | `/communities/:id/jobs/:jobId` | moderator | Take a job out of the community |
| GET | `/communities/:id/picture` | member | The community's picture (image bytes) |
| POST | `/communities/:id/picture` | admin | Set or replace the picture |
| DELETE | `/communities/:id/picture` | admin | Remove the picture |
| GET | `/communities/:id/requests` | moderator | Requests to join |
| POST | `/communities/:id/requests/:membershipId/approve` | moderator | Approve a request |
| DELETE | `/communities/:id/requests/:membershipId` | moderator | Decline a request |
| GET | `/communities/:id/members` | member | Members and their roles |
| DELETE | `/communities/:id/members/me` | member or requester | Leave, or withdraw a request |
| PATCH | `/communities/:id/members/:membershipId` | admin | Make someone a moderator or a member |
| DELETE | `/communities/:id/members/:membershipId` | moderator | Remove a member (a moderator: admin only) |

### Health

`GET /api/health` — public.

```json
{
  "success": true,
  "data": {
    "status": "ok",
    "uptime": 12.34,
    "timestamp": "2026-12-15T10:00:00.000Z"
  }
}
```

- `uptime`: process uptime in seconds.
- `timestamp`: current server time, ISO 8601.

### Authentication

Sign-in uses Google OpenID Connect. A successful sign-in creates a server-side session stored in MongoDB. The browser receives only an opaque, HTTP-only cookie named `jobvault.sid` (`SameSite=Lax`, `Secure` in production, 7-day lifetime). The frontend must send requests with credentials (`withCredentials: true` in Axios).

The authenticated user is always derived from this session. Clients never send a user ID for authorization.

The public user object returned by the API:

```json
{
  "id": "665f1c2e9b1e8a0012345678",
  "email": "jane@example.com",
  "name": "Jane Doe",
  "profilePicture": "https://lh3.googleusercontent.com/...",
  "createdAt": "2026-12-15T10:00:00.000Z"
}
```

`profilePicture` may be `null`. The Google account ID is never exposed.

#### `GET /api/auth/google` — public

Starts sign-in. Responds `302` to Google's authorization endpoint. The frontend should navigate the browser here (a full page navigation, not an XHR request).

#### `GET /api/auth/google/callback` — public

Redirect URI registered with Google. Not called by the frontend directly.

- Success: creates the user on first login, starts a session and responds `302` to `CLIENT_URL`.
- Failure (access denied, invalid state, invalid token, unverified Google email, or an email already registered to a different Google account): responds `302` to `CLIENT_URL/login?error=auth_failed`. These are browser redirects, not JSON responses.

#### `GET /api/auth/me` — requires authentication

```json
{ "success": true, "data": { "user": { "id": "...", "email": "...", "name": "...", "profilePicture": null, "createdAt": "..." } } }
```

Errors: `401 UNAUTHORIZED` when there is no valid session (including when the user no longer exists).

#### `POST /api/auth/logout` — public, idempotent

Destroys the session and clears the cookie.

```json
{ "success": true, "data": { "loggedOut": true } }
```

Uses `POST` so that a cross-site link cannot log a user out.

### Jobs

All job endpoints require a session (`401 UNAUTHORIZED` otherwise). The creator of a job is always the signed-in user; clients never send a creator id.

**Visibility rules**

- `PUBLIC` jobs are visible to every signed-in user. `PRIVATE` jobs are visible only to their creator. `COMMUNITY` jobs are visible to their creator and to the members of the communities they are shared in; a pending request to join gives no access.
- Soft-deleted jobs are treated as not existing, for everyone including the creator.
- Only the creator can edit or delete a job.
- A job the caller is not allowed to see returns `404 NOT_FOUND`, never `403`, so a private job's existence is not revealed. `403 FORBIDDEN` is returned only when the caller can see the job (it is `PUBLIC`, or shared in one of their communities) but did not create it, on `PATCH` and `DELETE`.

The job object:

```json
{
  "id": "665f1c2e9b1e8a0012345678",
  "title": "Backend Engineer",
  "company": "Acme",
  "description": "Build APIs",
  "sourceUrl": "https://example.com/jobs/1",
  "site": "OTHER",
  "applicationUrl": "https://example.com/apply",
  "location": "Remote",
  "employmentType": "Full-time",
  "experience": "2+ years",
  "salary": "$100k",
  "internshipDuration": null,
  "skills": ["Node.js", "MongoDB"],
  "closingDate": "2027-01-31T00:00:00.000Z",
  "department": "SOFTWARE_ENGINEERING",
  "contactEmails": ["careers@acme.example"],
  "contactPhones": ["+91 98765 43210"],
  "visibility": "PUBLIC",
  "communities": [],
  "createdBy": { "name": "Jane Doe", "profilePicture": "https://lh3.googleusercontent.com/..." },
  "isOwner": true,
  "application": { "id": "665f1c2e9b1e8a0012345999", "status": "SAVED" },
  "createdAt": "2026-12-15T10:00:00.000Z",
  "updatedAt": "2026-12-15T10:00:00.000Z"
}
```

- Optional fields (`description`, `applicationUrl`, `location`, `employmentType`, `experience`, `salary`, `internshipDuration`, `closingDate`, `department`) are `null` when absent.
- `site` is the website of `sourceUrl`, one of `LINKEDIN`, `NAUKRI`, `INDEED`, `INTERNSHALA`, `UNSTOP`, `FOUNDIT`, `GLASSDOOR`, `WELLFOUND`, `INSTAHYRE`, `CUTSHORT`, `HIRIST` or `OTHER` (anything else, including an absent address). It is computed when the job is returned, is present on old jobs too and is not a stored field.
- `department` is one of the fixed codes below, or `null`. Departments are filtered directly; the internal `facets` object derived from the free-text fields is never returned by any endpoint.
- `contactEmails` and `contactPhones` are the HR contacts of the job, `[]` when there are none and for jobs saved before the fields existed.
- `createdBy` holds the creator's display name and picture only (`profilePicture` may be `null`). It is `null` if the creator's account no longer exists. Email, Google id, user id and `deletedAt` are never returned.
- `communities` is `[{ id, name }]` for a `COMMUNITY` job, otherwise `[]`. The creator sees all of them; anyone else sees only the ones they are a member of.
- `isOwner` is `true` when the caller created the job; use it to show Edit/Delete.
- List endpoints omit `description`; fetch `GET /api/jobs/:id` for the full job.
- `application` is the caller's own tracking record for this job (`{ id, status }`), or `null` if they do not track it. It is computed for the caller on each request; the stored Job never holds any user's status, and nobody else's application is ever shown. Use it for a "Saved" badge.

**Input rules** (create and update). Unknown fields are rejected with `400 VALIDATION_ERROR` (`createdBy`, `deletedAt`, `id`, timestamps cannot be set).

| Field | Rule |
|---|---|
| `title`, `company` | required on create; trimmed; 1–200 chars |
| `sourceUrl` | required on create; `http`/`https` URL, at most 2048 chars, no embedded credentials |
| `applicationUrl` | optional; same URL rule, or `null` / `""` for none |
| `description` | optional; at most 20000 chars |
| `location`, `experience`, `salary` | optional; at most 200 chars |
| `employmentType`, `internshipDuration` | optional; at most 100 chars; free text |
| `skills` | optional array, at most 30 items, each 1–50 chars; duplicates (case-insensitive) are dropped. Default `[]` |
| `closingDate` | optional; `YYYY-MM-DD` or ISO 8601 datetime with offset, or `null`. Past dates are allowed |
| `department` | optional; one of `SOFTWARE_ENGINEERING`, `DATA_AI`, `IT_INFRASTRUCTURE`, `CYBER_SECURITY`, `QUALITY_ASSURANCE`, `HARDWARE_CORE_ENGINEERING`, `PRODUCT_MANAGEMENT`, `DESIGN`, `MARKETING`, `SALES`, `CUSTOMER_SUPPORT`, `FINANCE`, `HUMAN_RESOURCES`, `OPERATIONS`, `CONSULTING`, `LEGAL`, `HEALTHCARE`, `EDUCATION`, `OTHER`, or `null` / `""` for none. The server sends codes only; the client owns the labels |
| `contactEmails` | optional array, at most 5 email addresses of at most 254 chars; stored in lower case, duplicates dropped. Default `[]` |
| `contactPhones` | optional array, at most 5 phone numbers of at most 30 chars with 7 to 15 digits; only digits, spaces, `+` (first), `(`, `)`, `-` and `.`. Numbers with the same digits are duplicates and dropped. Default `[]` |
| `visibility` | `PUBLIC`, `PRIVATE` or `COMMUNITY`. **Defaults to `PRIVATE` on create** if omitted |
| `communityIds` | 1-10 community ids with `COMMUNITY`; absent or `[]` otherwise. On update, send it together with `visibility: "COMMUNITY"`; it replaces the whole list. Any other `visibility` clears it |

The caller must be allowed to share (`canShare`, see Communities) in every community they add; otherwise the whole request is `403 COMMUNITY_SHARING_NOT_ALLOWED`, with the same answer for a community that does not exist. On update, communities the job is already in are not checked again, so someone who has left one can still edit their job.

Optional text fields are trimmed and an empty string is stored as `null`. URL validation is syntactic only; nothing is fetched.

List responses share this shape:

```json
{
  "success": true,
  "data": {
    "jobs": [],
    "pagination": { "page": 1, "limit": 20, "total": 0, "totalPages": 0 }
  }
}
```

Query parameters (all job list endpoints): `page` (integer >= 1, default 1), `limit` (integer 1–50, default 20), `q` (search text, at most 100 chars; blank is ignored). Invalid values return `400 VALIDATION_ERROR`. Unknown query parameters are ignored (for example `visibility` on `GET /api/jobs` has no effect: Explore only ever returns PUBLIC jobs). A page beyond the last returns an empty `jobs` array. Results are newest first (`createdAt` descending, then id) unless Explore's `sort` is given.

**Search (`q`).** The text is split on whitespace (first 5 terms). Every term must appear, case-insensitively and as a substring, in at least one of `title`, `company`, `location`, `skills` or `description`. Characters such as `+`, `(` and `.` are matched literally.

**Explore filters (`GET /api/jobs` only).** List parameters repeat the key (`department=DESIGN&department=SALES`), at most 20 values each, duplicates ignored; every list value is trimmed where free text and matched case-insensitively for `location` and `skill`. Invalid values return `400 VALIDATION_ERROR`. Values inside one list are OR; different parameters are AND. A job without the fact does not match while that filter is on.

| Parameter | Values | Matches |
|---|---|---|
| `department` (list) | department codes above | job's `department` |
| `workMode` (list) | `REMOTE`, `HYBRID`, `ONSITE` | derived from location/employment type |
| `site` (list) | `LINKEDIN`, `NAUKRI`, `INDEED`, `INTERNSHALA`, `UNSTOP`, `FOUNDIT`, `GLASSDOOR`, `WELLFOUND`, `INSTAHYRE`, `CUTSHORT`, `HIRIST`, `OTHER` | job's `site`, computed from `sourceUrl` |
| `location` (list) | city name as returned by `/jobs/filters`, 1–80 chars | derived cities, case-insensitively |
| `experience` (one) | whole years 0–50 | the person's own years: `min <= x` and (no max or `max >= x`) |
| `jobType` (list) | `FULL_TIME`, `PART_TIME`, `INTERNSHIP`, `CONTRACT` | derived job types |
| `salary` (list) | `0-3`, `3-6`, `6-10`, `10-15`, `15-25`, `25-50`, `50+` (lakh rupees a year) | `min < high` and (`max > low` or `min >= low`) |
| `stipend` (list) | `UNPAID`, `0-10`, `10-20`, `20-30`, `30+` (thousand rupees a month) | same band rule; a stipend of 0 matches only `UNPAID` |
| `duration` (list) | whole months `1`–`12` | an option within the job's internship duration range |
| `skill` (list) | skill name, 1–50 chars, case-insensitive | job skills |
| `postedWithin` (one) | `1`, `7`, `30` days | jobs created within that many days |
| `openOnly` (one) | `true` or `false` (default `false`) | `closingDate` is `null` or today/later (UTC) |
| `sort` (one) | `newest` (default) or `closing` | `closing`: upcoming closing dates soonest first, then jobs without one, then closed jobs; ties newest first, then `_id` descending |

Values are validated with Zod; `$` operators and regular-expression characters in values are treated as plain data and cannot alter the query.

#### `GET /api/jobs` — Explore

`PUBLIC`, non-deleted jobs from all users, newest first (or by closing date with `sort=closing`). Query: `q`, `page`, `limit` and the Explore filters above. Never returns `PRIVATE` or `COMMUNITY` jobs, including the caller's own (use `/mine` for those). Community pages keep the old query contract (`q`, `page`, `limit` only) and ignore the extra parameters.

#### `GET /api/jobs/filters`

Requires a session. Takes the same query as `GET /api/jobs`; `page`, `limit` and `sort` have no effect. Counts only `PUBLIC`, non-deleted jobs.

```json
{
  "success": true,
  "data": {
    "filters": {
      "department": [{ "value": "SOFTWARE_ENGINEERING", "count": 90 }],
      "workMode": [],
      "site": [{ "value": "LINKEDIN", "count": 20 }],
      "location": [{ "value": "Bengaluru", "count": 12 }],
      "experience": { "count": 34 },
      "jobType": [],
      "salary": [],
      "stipend": [],
      "duration": [{ "value": "6", "count": 3 }],
      "skill": [{ "value": "React", "count": 8 }],
      "postedWithin": [{ "value": "7", "count": 20 }],
      "openOnly": { "count": 80 }
    }
  }
}
```

- Every value is a string. Each section's counts apply every other filter and `q`, but not the section's own choice.
- Options with count 0 are left out, except chosen options, which are always returned (count 0 if need be).
- `department`, `location`, `skill`: highest count first, then by name; `location` and `skill` at most 50, plus chosen ones. The others follow the order of the table above (`workMode` REMOTE/HYBRID/ONSITE; `site` in the `site` filter's code order; `jobType` FULL_TIME/PART_TIME/INTERNSHIP/CONTRACT; `salary`/`stipend` as listed; `duration` 1–12; `postedWithin` 1/7/30).
- `experience.count`: jobs that state experience. `openOnly.count`: jobs still open. `postedWithin` counts are cumulative (a job within 1 day also counts for 7 and 30).
- `skill` values use one original spelling for skills differing only in case; filtering by `skill` is case-insensitive.

#### `POST /api/jobs`

Creates a job. Body: the fields above. Responds `201` with `{ "success": true, "data": { "job": { ... } } }`. Errors: `400 VALIDATION_ERROR`, `401`, `403 COMMUNITY_SHARING_NOT_ALLOWED`.

#### `GET /api/jobs` — Explore

`PUBLIC`, non-deleted jobs from all users, newest first. Query: `q`, `page`, `limit`. Never returns `PRIVATE` or `COMMUNITY` jobs, including the caller's own (use `/mine` for those).

#### `GET /api/jobs/mine` — My Contributions

The caller's own non-deleted jobs, every visibility, newest first. Query: `q`, `page`, `limit`, and optional `visibility` (`PUBLIC`, `PRIVATE` or `COMMUNITY`).

#### `GET /api/jobs/:id`

Responds `200` with `{ "data": { "job": { ... } } }` including `description`. `:id` must be a 24-character hex id, else `400 VALIDATION_ERROR`. Errors: `404 NOT_FOUND` (missing, deleted, or not visible to the caller).

#### `PATCH /api/jobs/:id`

Partial update by the creator; send only the fields to change (at least one). `title`, `company`, `sourceUrl` and `visibility` cannot be set to `null`. The creator may change `visibility`. Sending `skills`, `contactEmails` or `contactPhones` replaces the whole list. Responds `200` with the updated job. Errors: `400 VALIDATION_ERROR`, `403 FORBIDDEN`, `403 COMMUNITY_SHARING_NOT_ALLOWED`, `404 NOT_FOUND`.

#### `DELETE /api/jobs/:id`

Soft-deletes the job (it is kept but no longer visible anywhere). Responds `200` with `{ "success": true, "data": { "deleted": true } }`. Deleting an already-deleted job returns `404 NOT_FOUND`. Errors: `400 VALIDATION_ERROR`, `403 FORBIDDEN`, `404 NOT_FOUND`.

Optional query `reason` records why the creator removed it, so people who tracked the job can be told (see Applications):

| `reason` | Meaning |
|---|---|
| `FAKE_OR_MISLEADING` | The creator says the posting was fake or misleading. |
| `REMOVED_BY_CREATOR` | A plain removal. **Default** when `reason` is omitted. |

Any other value is `400 VALIDATION_ERROR` and nothing is deleted. The reason is stored with the job, is set once, and is the creator's own statement (there is no moderation in V1). To take a job out of Explore without deleting it (for example it was posted by mistake), use `PATCH` with `visibility: "PRIVATE"`.

### Applications (bookmarks and tracking)

An application is one user's tracking record for one job. Saving a job creates it with status `SAVED`; the user then changes its status, notes and applied date. All endpoints require a session (`401 UNAUTHORIZED` otherwise), always act on the signed-in user's own records, and never accept a user id. A record that is missing or belongs to someone else is `404 NOT_FOUND` (never `403`). Applications are never shared: the shared Job never holds a status, and several users can track the same job independently.

The application object:

```json
{
  "id": "665f1c2e9b1e8a0012345999",
  "jobId": "665f1c2e9b1e8a0012345678",
  "status": "APPLIED",
  "savedAt": "2026-12-15T10:00:00.000Z",
  "appliedAt": "2026-12-16T00:00:00.000Z",
  "statusUpdatedAt": "2026-12-16T09:30:00.000Z",
  "notes": "Sent CV to Sam",
  "createdAt": "2026-12-15T10:00:00.000Z",
  "updatedAt": "2026-12-16T09:30:00.000Z",
  "availability": { "state": "AVAILABLE", "reason": null },
  "job": { "id": "665f1c2e9b1e8a0012345678", "title": "Backend Engineer", "...": "the job object above, including site" }
}
```

- `status` is one of `SAVED`, `APPLIED`, `ASSESSMENT`, `INTERVIEW`, `OFFER`, `REJECTED`, `WITHDRAWN`. `appliedAt` and `notes` are `null` when unset. The user id is never returned.
- `availability` and `job` tell the owner what became of the job. Holding an application never gives access to a job:

| `availability.state` | When | `job` | `availability.reason` |
|---|---|---|---|
| `AVAILABLE` | The job is not deleted and is `PUBLIC`, or the caller created it | the job object (no `description` in lists) | `null` |
| `HIDDEN_BY_POSTER` | The caller did not create the job and can no longer see it: the creator made it `PRIVATE`, or it is shared only in communities the caller is not in (they left, or it was taken out of theirs) | `null` | `null` |
| `REMOVED` | The job was deleted by its creator | `null` | `FAKE_OR_MISLEADING` or `REMOVED_BY_CREATOR` (as given to `DELETE /api/jobs/:id`) |

  The application, its status, notes and dates are always kept and stay editable. A hidden job reappears (`AVAILABLE`) if its creator makes it `PUBLIC` again; a removed job never does. A frontend can show "Job posting hidden by the poster" for `HIDDEN_BY_POSTER` and a warning for `REMOVED` (for `FAKE_OR_MISLEADING`: the poster marked it as fake or misleading). Nothing about the job's content, not even its title, is returned for these two states, so a user must recognise such a card from their own notes.

#### `POST /api/applications` — bookmark a job

Body: `{ "jobId": "<24-hex id>" }` and nothing else (unknown fields such as `userId` or `status` are `400`). The job must be visible to the caller under the Jobs rules: their own job (even `PRIVATE`) or any `PUBLIC` job. Responds `201` with `{ "data": { "application": { ... } } }` and status `SAVED`. If the caller already tracks the job, nothing changes and the existing record is returned with `200`, so repeated or concurrent saves never create duplicates. Errors: `400 VALIDATION_ERROR`; `404 NOT_FOUND` for a job that does not exist, is deleted, or is `PRIVATE` to someone else (also when the caller already has an application for it).

#### `GET /api/applications` — the caller's tracker

Query: `status` (optional, one of the statuses), `page` (default 1), `limit` (1–100, default 50). Sorted by `statusUpdatedAt` descending, then id. Responds `{ "data": { "applications": [ ... ], "pagination": { "page", "limit", "total", "totalPages" } } }`. Jobs inside list items omit `description`. A page beyond the last is an empty array. Errors: `400 VALIDATION_ERROR`.

#### `GET /api/applications/:id`

One of the caller's applications with the full job (including `description`) when `AVAILABLE`. Errors: `400 VALIDATION_ERROR` (malformed id), `404 NOT_FOUND`.

#### `PATCH /api/applications/:id`

Partial update; send at least one of:

| Field | Rule |
|---|---|
| `status` | One of the seven statuses. Any status may change to any other. `statusUpdatedAt` is set to now only when the value really changes. The first change to `APPLIED` while `appliedAt` is `null` and none is sent also sets `appliedAt` to now. |
| `notes` | At most 5000 characters, trimmed; `""` or `null` clears it. |
| `appliedAt` | `YYYY-MM-DD` or ISO 8601 datetime with offset, or `null` to clear. An explicit value always wins over the automatic one. Future dates are not rejected. |

`savedAt`, `statusUpdatedAt`, `jobId`, `userId`, ids and timestamps cannot be sent (`400`). Updates are allowed whatever the job's availability. Responds `200` with the updated application. Errors: `400 VALIDATION_ERROR`, `404 NOT_FOUND`.

#### `DELETE /api/applications/:id` — remove from the tracker

Hard-deletes the caller's own record, whatever its status. The shared job and other users' applications are untouched. Removing the record of a `PRIVATE` job does not give access to that job. Responds `200 { "success": true, "data": { "deleted": true } }`. Errors: `400 VALIDATION_ERROR`, `404 NOT_FOUND`.

### Extraction

Implemented on 2026-12-15 (decisions: `docs/DECISIONS.md` section J); extended on 2026-12-24 with batch capture from the browser extension (design: `docs/superpowers/specs/2026-12-24-browser-extension-design.md`). Everything here is covered by the default test suite; the parts that need real Redis, Chromium or Gemini are covered by the opt-in integration suites (see `docs/PROJECT_STATUS.md`). Pages are read by a **separate worker process** (`npm run dev:worker`); with no worker running, pasted-link tasks stay `QUEUED` and are reported as `FAILED` / `TASK_TIMEOUT` after about 5 minutes (extension posts may wait up to 2 hours in the queue). Without `REDIS_URL`, `POST /api/extractions` and `POST /api/extractions/batch` answer `503`.

URL-based extraction turns a job-page URL, or text captured by the browser extension, into a draft for the user to review. It never creates a Job by itself. All endpoints require a session, act only on the signed-in user's own tasks and never accept a user id. A task that is missing, expired, dismissed or someone else's is `404 NOT_FOUND`, and expiry is enforced by the application on every read, not only by MongoDB's asynchronous cleanup. Manual job creation (`POST /api/jobs`) is unaffected by extraction and works for every URL, including restricted ones.

The task object (never contains the user id or raw page content, except `captured.text`):

```json
{
  "id": "665f1c2e9b1e8a0012340001",
  "sourceUrl": "https://example.com/careers/backend-engineer",
  "finalUrl": "https://example.com/careers/backend-engineer",
  "status": "COMPLETED",
  "stage": "COMPLETED",
  "origin": "LINK",
  "audience": "UNKNOWN",
  "captured": null,
  "extractedData": {
    "title": "Backend Engineer",
    "company": "Acme",
    "description": "Build APIs",
    "applicationUrl": null,
    "location": "Remote",
    "employmentType": null,
    "experience": null,
    "salary": null,
    "internshipDuration": null,
    "skills": ["Node.js"],
    "closingDate": null,
    "department": null,
    "contactEmails": [],
    "contactPhones": [],
    "usedAi": false,
    "aiModel": null
  },
  "error": null,
  "jobId": null,
  "createdAt": "2026-12-15T10:00:00.000Z",
  "updatedAt": "2026-12-15T10:00:20.000Z",
  "expiresAt": "2026-12-16T10:00:00.000Z"
}
```

- `status`: `QUEUED`, `PROCESSING`, `COMPLETED` or `FAILED`. `stage`: `QUEUED`, `URL_VALIDATED`, `OPENING_PAGE`, `EXTRACTING_METADATA`, `NORMALIZING`, `COMPLETED` or `FAILED`. There is no percentage progress.
- `origin`: `LINK` for a pasted link (the default, also for old tasks) or `EXTENSION` for a post sent by the browser extension. `sourceUrl` is `null` only for an extension post without a link; the review form then asks for one.
- `audience`: who could see the post on LinkedIn: `PUBLIC`, `LIMITED` or `UNKNOWN` (default).
- `captured`: for an extension post, `{ "kind": "POST" | "JOB" | "PAGE", "text", "cutOff", "author", "title", "company", "location" }` or `null`. It is kept for retrying; on success `captured.text` is cleared to `""` while the rest stays (so the page can say the text may be incomplete). `GET /api/extractions/pending` shortens `captured.text` to 200 characters.
- `extractedData` is `null` until the task completes. Every field the page did not state is `null` (`skills`, `contactEmails` and `contactPhones` are `[]`); nothing is guessed. Drafts stored before the contact fields existed do not have them. `department` is a department code chosen by Gemini from the fixed list, or `null` when unclear, and is `null` for a job read without Gemini. Drafter data stored before `department` existed still reads and confirms (missing `department` means `null`). `usedAi` and `aiModel` say whether Gemini contributed. It reads every page with the owner's own key (see "AI key"). A value from the site's own job data wins, except for experience and pay; Gemini fills the rest, only with values the page explicitly states. `department` is the one exception to the copy-from-the-page rule: it is chosen by judgement from the fixed list.
- `error` is `{ "code", "message" } ` when `FAILED`, otherwise `null`. The message is a fixed, user-safe sentence and always points to manual entry. Show it as it is, above the manual form.
- `jobId` is `null` until the task is confirmed.
- `expiresAt` is 24 hours after creation for `LINK` tasks, and 30 days after creation for `EXTENSION` tasks.

| `error.code` | Meaning |
|---|---|
| `SITE_RESTRICTED` | The site is on the restricted list, including after a redirect. Also, when the Chrome reader is off: `robots.txt` disallows the page, or permission could not be established reliably (fail closed) |
| `ACCESS_RESTRICTED` | The page needs sign-in, shows a CAPTCHA or answered 401, 403, 429 or 999. No sign-in or CAPTCHA is attempted |
| `URL_BLOCKED` | The address, or a redirect target, is not public (loopback, private, link-local, unsafe scheme or port) |
| `PAGE_TIMEOUT`, `NAVIGATION_FAILED` | The page could not be loaded in time |
| `UNSUPPORTED_CONTENT` | The URL is not an HTML page (a PDF or download, for example) |
| `JOB_LIST` | The page lists several jobs and none of them is its subject |
| `NOTHING_EXTRACTED` | No job was found on the page, for example because it has closed, or the site answered 404 or 410; for captured text, Gemini said it is not about a job |
| `AI_KEY_MISSING` | The Gemini key was removed before the page was read |
| `AI_KEY_REJECTED` | Google refused the key |
| `RATE_LIMITED` | The key's Gemini limit is reached; try again later |
| `AI_UNAVAILABLE` | Gemini did not give a usable answer; try again |
| `TASK_TIMEOUT`, `WORKER_ERROR`, `QUEUE_UNAVAILABLE` | Processing did not finish, failed unexpectedly or could not be queued |

#### `POST /api/extractions`

Body: `{ "url": "<http(s) URL>" }` and nothing else. Checks the URL syntax, literal addresses and the restricted-domain list, then creates the task and queues it. The task stores the URL in canonical form with the fragment (`#...`) removed; a LinkedIn URL also loses its tracking parameters. Hostnames are resolved and validated later, by the worker, on every request (the API does not resolve DNS). Responds `202` with `{ "data": { "task": { ... } } }` (status `QUEUED`). If the user already has an unfinished task for the same URL, nothing new is created and that task is returned with `200`.

Errors:

| HTTP | Code | When |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Body is not `{ url }` or the URL is malformed |
| 400 | `URL_NOT_ALLOWED` | Loopback, private or link-local address, a port other than 80 or 443, an unsafe scheme, embedded credentials |
| 409 | `AI_KEY_REQUIRED` | The caller has no working Gemini key. No task is created and nothing counts towards the limit. Checked after the address |
| 422 | `SITE_RESTRICTED` | Restricted domain. This includes LinkedIn, except job pages, post pages and `lnkd.in` links when `LINKEDIN_EXTRACTION_ENABLED=true`. No task is created. `details` is `{ "manualEntry": true }`: the client should offer the manual form with the URL prefilled |
| 429 | `EXTRACTION_LIMIT_REACHED` | The user already has 2 unfinished pasted-link tasks (`EXTRACTION_MAX_ACTIVE_PER_USER`; `EXTENSION` tasks do not count), or has already created 50 tasks in the last 24 hours (`EXTRACTION_MAX_TASKS_PER_USER_PER_DAY`), including extension tasks and dismissed tasks. Checked after the same-URL check, so resubmitting a URL that is already running returns that task instead |
| 503 | `EXTRACTION_UNAVAILABLE` | The queue is unavailable (for example Redis is down), or the server has no `AI_KEY_ENCRYPTION_SECRET` |

#### `POST /api/extractions/batch`

For the browser extension: queue up to 10 captured posts or pages in one request. Body:

```json
{
  "posts": [
    {
      "clientId": "post-1",
      "kind": "POST",
      "sourceUrl": "https://www.linkedin.com/feed/update/urn:li:activity:123",
      "text": "We're hiring a React Developer.",
      "cutOff": false,
      "author": "Asha R.",
      "title": null,
      "company": null,
      "location": null,
      "audience": "PUBLIC"
    }
  ]
}
```

- `posts` has 1 to 10 items; `clientId` is 1 to 200 characters and unique in the request, returned unchanged. `text` is at most 20,000 characters and must not be empty for `POST`; `sourceUrl` is at most 2048 characters and may be `null` only for `POST`. `author`, `title`, `company` and `location` are `null` or at most 200 characters. Unknown fields are rejected.
- Links: a `POST` or `JOB` from any website is accepted when the URL guard allows its address: a public `http` or `https` address (no loopback, private or link-local addresses, no embedded credentials, port 80 or 443 only, and not a built-in or `EXTRACTION_BLOCKED_DOMAINS` restricted domain). The fragment (`#...`) is removed and other query parameters are kept. `PAGE` follows the pasted-link rules, and any refusal becomes `LINK_NOT_ALLOWED` ("This link can't be read. ..."). LinkedIn addresses (`linkedin.com`, its subdomains and `lnkd.in`) keep the stricter canonical rules whatever `LINKEDIN_EXTRACTION_ENABLED` is: a `POST` must be a LinkedIn post address (`/posts/...` or `/feed/update/urn:li:activity|ugcPost|share:<digits>`), a `JOB` a LinkedIn job address (`/jobs/view/<id>` or a job list with `currentJobId`); other LinkedIn addresses are refused with `LINK_NOT_ALLOWED`. A LinkedIn `JOB` with empty text while `LINKEDIN_EXTRACTION_ENABLED` is off is refused with `DESCRIPTION_NEEDED`; a `JOB` from any other website with empty text is queued and the worker opens its page.
- The response is `{ "success": true, "data": { "results": [ ... ] } }` (`200`), one result per post in request order:

```json
{
  "clientId": "post-1",
  "outcome": "CREATED",
  "taskId": "665f1c2e9b1e8a0012340001",
  "error": null
}
```

- `outcome` is `CREATED` (new `EXTENSION` task queued with lower priority), `PENDING` (an own extension task with that address that is not dismissed, expired or confirmed; for a post without a link, the same captured text in an unfinished or failed task), `ALREADY_ADDED` (an own non-deleted job with that address, or a confirmed own task with it), or `REFUSED` (`taskId` is `null`, `error` is `{ "code", "message" }` with one of `EXTRACTION_LIMIT_REACHED`, `LINK_NOT_ALLOWED`, `DESCRIPTION_NEEDED`).
- Posts are handled one after another. The daily limit (50 tasks created in the last 24 hours, dismissed included) is checked per post, so a batch can create some and refuse the rest. The two-at-a-time limit applies to pasted links only.
- If queueing a created task fails, the task is stored as `FAILED` with `QUEUE_UNAVAILABLE` and the result is still `CREATED`, so the card offers "Try again".
- Whole-request errors: `400 VALIDATION_ERROR`, `401 UNAUTHORIZED`, `403 ORIGIN_NOT_ALLOWED`, `409 AI_KEY_REQUIRED` (no task is stored and nothing is queued), `503 EXTRACTION_UNAVAILABLE` (no queue or no encryption secret). The configured extension origin (`EXTENSION_ID`, 32 letters a-p; empty turns it off) is let through the origin guard for exactly this method and address, and nowhere else. `CORS` stays as it is.

#### `GET /api/extractions/pending`

`{ "success": true, "data": { "tasks": [ ... ], "pagination": { "page", "limit", "total", "totalPages" }, "sites": [{ "value": "LINKEDIN", "count": 4 }] } }`. Query: `page` (default 1), `limit` (default 20, at most 50), and optional `site` repeated list (`site=LINKEDIN&site=NAUKRI`; same list validation as Explore's filters: at most 20 values, duplicates ignored, values are the `site` codes above; values inside the list are OR; invalid values return `400 VALIDATION_ERROR`). Returns the caller's own `EXTENSION` tasks that are not dismissed, not confirmed (`jobId` null) and not expired, newest first. When `site` is given, tasks are filtered by the website of their `sourceUrl` (a task with no `sourceUrl` counts as `OTHER`), and `pagination.total` and `totalPages` follow the chosen websites. `sites` counts the caller's own pending posts without applying the `site` choice, in the `site` code order above; zero-count options are omitted unless chosen (then returned with count 0). Stale tasks are marked `FAILED` first (`QUEUED` after more than 2 hours, `PROCESSING` with `startedAt` older than 5 minutes). `captured.text` is shortened to 200 characters in the response. Errors: `400 VALIDATION_ERROR`, `401 UNAUTHORIZED`.

#### `POST /api/extractions/:id/retry`

Reads a failed extension post again. The task must be the caller's own, unexpired `EXTENSION` task with status `FAILED`; otherwise `409 EXTRACTION_NOT_RETRYABLE` (a missing, dismissed, expired or someone else's task is `404`). Requires a working Gemini key (`409 AI_KEY_REQUIRED`) and the queue (`503 EXTRACTION_UNAVAILABLE`). Sets `QUEUED`, `queuedAt` and clears the error, then enqueues it with a new job id (`<taskId>-<current time in ms>`) so BullMQ runs it even if it remembers the old job id of the same task. Only changes a task that is still `FAILED`, so a double click enqueues once (the second gets `409 EXTRACTION_NOT_RETRYABLE`). Does not count towards the daily limit. Answers `200` with `{ "success": true, "data": { "task": { ... } } }`. If queueing fails the task is marked `FAILED` with `QUEUE_UNAVAILABLE` and the answer is `503`.

#### `POST /api/extractions/:id/dismiss`

Removes a pending card. The task must be the caller's own, unexpired `EXTENSION` task; otherwise `404`. Sets `dismissedAt` and clears `captured.text`; repeating it is fine. A dismissed task is `404` everywhere else (detail, events, confirm, retry) and is left out of `GET /api/extractions/pending`. Answers `204` with no body.

#### `GET /api/extractions/:id`

The task as it is now. The client polls this when the event stream is unavailable. Responds `200` with `{ "data": { "task": { ... } } }`. A task still unfinished after about 5 minutes is reported as `FAILED` with `TASK_TIMEOUT`; an extension post still `QUEUED` gets 2 hours waiting from `queuedAt`, and a `PROCESSING` extension post gets 5 minutes from `startedAt`. Errors: `400 VALIDATION_ERROR` (malformed id), `404 NOT_FOUND` (including dismissed tasks).

#### `GET /api/extractions/:id/events`

Pushes progress as Server-Sent Events (`docs/DECISIONS.md` section Z). Responds `200` with `Content-Type: text/event-stream` and sends the current task at once, then again after every change:

```
event: task
data: {"task":{ ... }}
```

`task` is the same object as above, without the `success` envelope. Lines starting with `:` are heartbeats. The stream ends when the task is `COMPLETED` or `FAILED`, and otherwise after 5 minutes; reconnect to continue. Delivery is best effort: a client should still call `GET /api/extractions/:id` now and then (ours does every 30 s).

Errors, sent as ordinary JSON before the stream starts: `400 VALIDATION_ERROR` (malformed id), `404 NOT_FOUND`, `429 TOO_MANY_STREAMS` (5 open streams for this user), `503 EXTRACTION_UNAVAILABLE` (no Redis configured, or the server is stopping). Poll instead.

#### `POST /api/extractions/:id/confirm`

The user's explicit confirmation. Body: the reviewed job fields, using the same rules as `POST /api/jobs` except that **`title`, `company` and `visibility` are required** (there is no default: nothing is published by accident). `sourceUrl` is needed in the body only when the task has none (a post without a link), and is refused when the task already has one; both are `400 VALIDATION_ERROR` on `sourceUrl`, as is not sending it when required. `department` is optional (code or `null`, default `null`). Requires a `COMPLETED`, not dismissed task of the caller. When `audience` is `LIMITED`, only `PRIVATE` is accepted; anything else is `409 POST_NOT_PUBLIC` ("This post is not public on LinkedIn, so it can only be saved as private."). The post-not-public check and the community sharing check (`403 COMMUNITY_SHARING_NOT_ALLOWED`) run before the job id is claimed, so a refusal leaves the draft pending. Creates the Job through the existing Jobs service and responds `201` with `{ "data": { "job": { ... } } }`. Confirming the same task again returns `200` with the same job and creates nothing.

Errors: `400 VALIDATION_ERROR`; `403 COMMUNITY_SHARING_NOT_ALLOWED`; `404 NOT_FOUND` (missing, expired, dismissed or not the caller's); `409 EXTRACTION_NOT_COMPLETED` (still queued, processing or failed); `409 POST_NOT_PUBLIC`; `409 EXTRACTION_ALREADY_CONFIRMED` (the confirmed job has since been deleted).

### AI key

Each user can save their own Gemini API key (`docs/DECISIONS.md` sections AA and AD). Reading a link, reading a resume and finding matches need one; adding a job by hand does not. All endpoints act on the signed-in user's own key and never accept a user id. **The key is never returned**, in full or encrypted, and never appears in an error.

`GET` and `POST` answer `200` with this `data`; `key` is `null` when none is saved:

```json
{
  "available": true,
  "key": { "lastFour": "1a2b", "status": "ACTIVE", "savedAt": "2026-12-21T10:00:00.000Z" }
}
```

- `available` is `false` when the server has no `AI_KEY_ENCRYPTION_SECRET`: keys cannot be saved, and links cannot be read.
- `status` is `ACTIVE`, or `REJECTED` when Google refused the key during an extraction. A rejected key is not used again until it is replaced.

#### `GET /api/ai-key`

#### `POST /api/ai-key`

Body: `{ "apiKey": "..." }` (20 to 300 letters, digits, `.`, `_` or `-`; surrounding spaces are removed). The key is checked with Google first and replaces any saved one. When a check fails, nothing changes.

| HTTP | Code | When |
|---|---|---|
| 400 | `VALIDATION_ERROR` | It cannot be a key |
| 422 | `AI_KEY_REJECTED` | Google refused the key |
| 503 | `AI_KEY_CHECK_FAILED` | Google could not be asked; try again |
| 503 | `AI_KEYS_UNAVAILABLE` | `available` is `false` |

#### `DELETE /api/ai-key`

Deletes the record. Responds `200 { "success": true, "data": { "deleted": true } }`, also when there was none.

### Job preferences

What work the caller is looking for (`docs/PRD.md` 4.2). All endpoints act on the signed-in user's own record and never accept a user id. No Gemini key is needed.

`GET` and `POST` answer `200` with this `data`; `preferences` is `null` when none are saved:

```json
{
  "preferences": {
    "roles": ["Backend developer"],
    "skills": ["Node.js", "MongoDB"],
    "experienceYears": 0.5,
    "summary": "Final-year B.Tech student. Built a job tracker with Express.",
    "locations": ["Bengaluru", "Remote"],
    "jobTypes": ["FULL_TIME", "INTERNSHIP"],
    "updatedAt": "2026-12-21T10:00:00.000Z"
  }
}
```

#### `GET /api/job-preferences`

#### `POST /api/job-preferences`

Replaces the whole record. A missing field is saved as empty, and unknown fields are ignored. At least one role or skill is required; otherwise `400 VALIDATION_ERROR` with path `roles`.

| Field | Rule |
|---|---|
| `roles` | at most 10, each 1 to 80 characters |
| `skills` | at most 50, each 1 to 50 characters |
| `experienceYears` | number from 0 to 50 with at most one decimal, or `null` |
| `summary` | at most 2000 characters, or `null`; an empty string becomes `null` |
| `locations` | at most 10, each 1 to 80 characters |
| `jobTypes` | `FULL_TIME`, `PART_TIME`, `INTERNSHIP`, `CONTRACT`; repeats are dropped |

Text is trimmed. In `roles`, `skills` and `locations`, repeats that differ only in case are dropped and the first is kept.

#### `DELETE /api/job-preferences`

Deletes the record, the caller's matches, and stops a running match run. Responds `200 { "success": true, "data": { "deleted": true } }`, also when there was none.

### Resume

A PDF resume the worker reads to draft the caller's job preferences (`docs/PRD.md` 4.2). One per user, stored encrypted. All endpoints act on the signed-in user's own resume. **The file is never returned.** Nothing here changes the saved job preferences: the client shows the draft and saves it with `POST /api/job-preferences` once the user confirms.

`GET` and every other endpoint except the two `DELETE`s answer with this `data`; `resume` is `null` when none is stored:

```json
{
  "available": true,
  "resume": {
    "status": "READY",
    "sizeBytes": 184320,
    "uploadedAt": "2026-12-21T10:00:00.000Z",
    "draft": {
      "roles": ["Backend developer"],
      "skills": ["Node.js", "MongoDB"],
      "experienceYears": 0.5,
      "summary": "Final-year B.Tech student. Built a job tracker with Express.",
      "locations": [],
      "jobTypes": []
    },
    "error": null
  }
}
```

- `available` is `false` when the server has no encryption secret or no queue: resumes cannot be uploaded or read. Removing one still works.
- `status`: `QUEUED`, `PROCESSING`, `READY` or `FAILED`. Poll `GET /api/resume` while it is one of the first two. A read not finished after 5 minutes is reported as `FAILED` with `TIMEOUT`.
- `draft` has the fields and limits of job preferences without `updatedAt`. It is `null` until `READY`, and after it was cleared.
- `error` is `{ "code", "message" }` when `FAILED`, otherwise `null`; the message is a fixed, user-safe sentence.

| `error.code` | Meaning |
|---|---|
| `AI_KEY_MISSING` | The Gemini key was removed before the resume was read |
| `AI_KEY_REJECTED` | Google refused the key |
| `RATE_LIMITED` | The key's Gemini limit is reached; try again later |
| `NOTHING_FOUND` | No role or skill was found, for example because the file is not a resume |
| `TIMEOUT`, `READ_FAILED`, `QUEUE_UNAVAILABLE` | Reading did not finish, failed or could not be queued |

#### `GET /api/resume`

#### `POST /api/resume`

The body is the PDF itself with `Content-Type: application/pdf`, at most 5 MB (5,242,880 bytes). It replaces the stored resume and its draft. Responds `202`. When any check fails, the stored resume does not change.

| HTTP | Code | When |
|---|---|---|
| 400 | `RESUME_INVALID` | The body is empty or is not a PDF (it must start with `%PDF-`) |
| 409 | `AI_KEY_REQUIRED` | The caller has no working Gemini key |
| 413 | `RESUME_TOO_LARGE` | More than 5 MB |
| 415 | `RESUME_TYPE_NOT_SUPPORTED` | Another content type |
| 429 | `RESUME_LIMIT_REACHED` | 10 reads were started in the last 24 hours, counting uploads and reading again |
| 503 | `RESUME_UNAVAILABLE` | `available` is `false`, or the read could not be queued. In the second case the file is stored with status `FAILED` and `QUEUE_UNAVAILABLE` |

#### `POST /api/resume/read`

No body. Reads the stored file again, clears the draft and responds `202`. Errors: `404 NOT_FOUND` (nothing stored), `409 RESUME_BUSY` (already being read), and `409 AI_KEY_REQUIRED`, `429` and `503` as above.

#### `DELETE /api/resume/draft`

Clears the draft. Responds `200 { "success": true, "data": { "deleted": true } }`, also when there was none.

#### `DELETE /api/resume`

Deletes the file and the draft, also while it is being read. Same response, also when there was none. Saved job preferences stay.

### Matches

Jobs ranked by how well the caller's job preferences meet each job's stated requirements (`docs/PRD.md` 4.2). The score is not a chance of being called. Everything here belongs to the signed-in user and is never visible to anyone else, including the person who added the job.

`GET /api/matches` and `POST /api/matches/runs` answer with this `data`:

```json
{
  "available": true,
  "matches": [
    {
      "job": { "id": "...", "title": "Backend intern", "...": "the job object of \"Jobs\", without description" },
      "score": 92,
      "requirements": [
        { "text": "Node.js", "importance": "MUST", "result": "MET" },
        { "text": "Docker", "importance": "NICE", "result": "MISSING" }
      ],
      "limitedByExperience": false,
      "outdated": false,
      "scoredAt": "2026-12-21T10:00:00.000Z"
    }
  ],
  "run": {
    "id": "...",
    "status": "COMPLETED",
    "consideredJobs": 100,
    "totalJobs": 20,
    "scoredJobs": 20,
    "incomplete": false,
    "error": null,
    "createdAt": "2026-12-21T10:00:00.000Z"
  }
}
```

- `available` is `false` when the server has no encryption secret or no queue: no run can be started. Existing matches are still returned.
- `matches`: at most 200, highest `score` first, then newest job; those with `score` `null` last. `null` means the job states fewer than 3 requirements. Visibility is checked on every request: a job the caller can no longer see, a deleted job and a job whose closing day has passed are left out. A job the caller tracks stays in the list, with its `application`.
- `limitedByExperience` is `true` when the job asks for more years of experience than the preferences state and the score was held down because of it (at most 79 when up to one year short, at most 59 otherwise).
- `outdated` is `true` when the preferences or the job changed after scoring.
- `run` is the latest run of the last 24 hours, or `null`. `status` is `QUEUED`, `PROCESSING`, `COMPLETED` or `FAILED`. Poll while it is one of the first two; finished batches appear in `matches` at once. `consideredJobs` is how many jobs the quick read looks at. `totalJobs` is how many of them are checked in detail; it is `0` until they are chosen, and stays `0` in a `COMPLETED` run that found no suitable job. `incomplete` is `true` for a `COMPLETED` run that could not score every chosen job. A run without progress for 10 minutes, or still waiting after 30, is reported as ended with `TIMEOUT`.
- `error` is `{ "code", "message" }` for a `FAILED` or incomplete run, otherwise `null`. A run that chose jobs but scored none is `FAILED`; one that scored some is `COMPLETED` and `incomplete`.

| `error.code` | Meaning |
|---|---|
| `AI_KEY_MISSING` | The Gemini key was removed before the jobs were scored |
| `AI_KEY_REJECTED` | Google refused the key |
| `RATE_LIMITED` | The key's Gemini limit is reached; try again later |
| `CANCELLED` | The job preferences were deleted |
| `TIMEOUT`, `SCORING_FAILED`, `QUEUE_UNAVAILABLE` | Scoring did not finish, failed or could not be queued |

#### `GET /api/matches`

#### `POST /api/matches/runs`

No body. Ranks the jobs the caller can see, takes up to 100 that have no current match, and queues them; the worker picks the best 20 and scores them.

- `202`: a run was started.
- `200` with the run that is already active, when there is one.
- `200` with `"nothingNew": true` in `data` when no job is left to score. No run is made and it does not count towards the limit.

| HTTP | Code | When |
|---|---|---|
| 409 | `PREFERENCES_REQUIRED` | No job preferences are saved |
| 409 | `AI_KEY_REQUIRED` | The caller has no working Gemini key |
| 429 | `MATCH_LIMIT_REACHED` | 5 runs were started in the last 24 hours |
| 503 | `MATCHING_UNAVAILABLE` | `available` is `false`, or the run could not be queued |

### HR contacts

#### `GET /api/contacts`

The HR contacts of every job the caller can see (the visibility rules under Jobs), grouped by company. Company names that differ only in letter case or spacing are one company. Query: `q` (part of the company name, matched as one piece in any letter case), `page`, `limit`.

```json
{
  "success": true,
  "data": {
    "companies": [
      {
        "company": "Acme",
        "emails": ["careers@acme.example"],
        "phones": ["+91 98765 43210"],
        "jobs": [{ "id": "665f1c2e9b1e8a0012345678", "title": "Backend Engineer", "visibility": "PUBLIC", "communities": [] }],
        "jobCount": 1
      }
    ],
    "pagination": { "page": 1, "limit": 20, "total": 1, "totalPages": 1 }
  }
}
```

- Companies are ordered by name. `jobs` holds the 3 newest jobs with a contact; `jobCount` counts all of them.
- `communities` follows the rule of the job object: only the ones the caller may know about.
- Nothing is stored for this list, so a job that is edited, hidden or deleted changes it at once.

### Dashboard

#### `GET /api/dashboard`

The caller's own summary numbers (`docs/PRD.md` §3.8). Requires a session (`401 UNAUTHORIZED` otherwise). It takes no parameters: the user always comes from the session, and anything sent in the query string is ignored. Nothing is stored; every number is counted from the caller's records when the request arrives, so it always agrees with `GET /api/applications` and `GET /api/jobs/mine`.

```json
{
  "success": true,
  "data": {
    "counts": { "saved": 3, "applications": 5, "interviews": 1, "jobsContributed": 2 },
    "applicationsByStatus": {
      "SAVED": 3, "APPLIED": 2, "ASSESSMENT": 0, "INTERVIEW": 1,
      "OFFER": 1, "REJECTED": 1, "WITHDRAWN": 0
    }
  }
}
```

Definitions (`docs/DECISIONS.md` section K):

| Field | Meaning |
|---|---|
| `counts.saved` | The caller's applications whose status is `SAVED` |
| `counts.applications` | Every application of the caller except `SAVED` (that is, `APPLIED`, `ASSESSMENT`, `INTERVIEW`, `OFFER`, `REJECTED`, `WITHDRAWN`). `saved + applications` is the total number of tracker cards |
| `counts.interviews` | Applications whose status is `INTERVIEW` **right now**. No status history is kept, so a card that moved on to `OFFER` or `REJECTED` is no longer counted |
| `counts.jobsContributed` | The caller's jobs that are not deleted, `PUBLIC` and `PRIVATE` alike (the same set as `GET /api/jobs/mine`) |
| `applicationsByStatus` | One count for each of the seven statuses; a status with no cards is `0` |

An application whose job the poster has since hidden (`HIDDEN_BY_POSTER`) or removed (`REMOVED`) **still counts**, because its card is still on the tracker. The response contains only these numbers: no ids, emails or job content. Only `GET` is routed; other methods get `404 NOT_FOUND`.

### Communities

Groups that share jobs (`docs/PRD.md` 4.1). Every endpoint requires a session. A job is put in a community with `visibility` and `communityIds` when it is created, edited or confirmed from an extraction (see Jobs).

**Access.** In the index above "moderator" includes the admin. Someone who is not a member, or whose request is still pending, gets `404 NOT_FOUND`, as if the community did not exist. A member without the needed role gets `403 FORBIDDEN`. People are addressed by membership id; user ids and email addresses are never returned. Unknown body fields are `400 VALIDATION_ERROR`.

The community object:

```json
{
  "id": "665f1c2e9b1e8a0012345678",
  "name": "Placement Batch 2027",
  "description": null,
  "sharingPolicy": "EVERYONE",
  "role": "ADMIN",
  "canShare": true,
  "pictureVersion": "665f1c2e9b1e8a0012345777",
  "jobsSeenAt": "2026-12-22T09:15:00.000Z",
  "memberCount": 12,
  "createdAt": "2026-12-21T10:00:00.000Z",
  "pendingCount": 2,
  "inviteCode": "q3Jx0b7mT1u9cYk2VwZr8A"
}
```

- `role` is the caller's: `ADMIN`, `MODERATOR` or `MEMBER`. `canShare` says whether they may put jobs in the community: always for the admin and moderators, for members only when `sharingPolicy` is `EVERYONE` (the other value is `MODERATORS`).
- `pendingCount` and `inviteCode` are present only for the admin and moderators; `inviteCode` is not in the list.
- `pictureVersion` is `null` without a picture and changes with each new one. Add it to the picture's address as `?v=` so the browser does not show an old copy; the server ignores `v`.
- `jobsSeenAt` is the time up to which the caller has seen this community's jobs: the later of joining and the last `jobs/seen`.
- `latestJob` is in the list only: `{ title, company, sharedAt }` of the most recently shared job, or `null`. For a job without a recorded share time, `sharedAt` is its creation time.

#### Creating, reading and changing

- `POST /api/communities` `{ name, description? }`: `name` 1-80 characters, `description` at most 500 or `null`. Responds `201` with `{ community }`; the caller is the admin. `409 COMMUNITY_LIMIT_REACHED` when the caller is already the admin of 20.
- `GET /api/communities`: `{ communities, pendingRequests: [{ community: { id, name }, requestedAt }] }`, communities by name.
- `GET /api/communities/:id`: `{ community }`.
- `PATCH /api/communities/:id`: at least one of `name`, `description`, `sharingPolicy`. Responds with `{ community }`.
- `DELETE /api/communities/:id`: `{ deleted: true }`. Removes the community and all its memberships. Its jobs are kept: they leave the community, and a job shared nowhere else becomes `PRIVATE`.
- `POST /api/communities/:id/invite-code`: `{ inviteCode }`. The old code stops working; requests already made stay.

#### Jobs

- `GET /api/communities/:id/jobs`: `{ jobs, pagination }` with the same job objects as `GET /api/jobs`, the query parameters `q`, `page` and `limit`, and the same search. Each job also has `sharedAt`, when it was shared in this community, or `null` for jobs shared before 2026-12-22, when share times began to be recorded. Order: most recently shared first, using the creation time where `sharedAt` is `null`.
- `GET /api/communities/new-jobs`: `{ total, communities: [{ id, count }] }`, only communities with new jobs. A job counts when someone else shared it after the caller's `jobsSeenAt`. Jobs without a share time never count. A job in two communities counts in both.
- `POST /api/communities/:id/jobs/seen` `{ upTo }`: `{ jobsSeenAt }`. `upTo` is an ISO time; send the `sharedAt` of the newest job on screen, so a job shared meanwhile still counts. The time never moves backwards and never past now.
- `DELETE /api/communities/:id/jobs/:jobId`: `{ removed: true }`. Takes the job out of this community only and does not delete it; if it was the job's last community, the job becomes `PRIVATE`. `404` when the job is not in the community.

#### Picture

- `POST /api/communities/:id/picture`: the body is the image itself with `Content-Type` `image/jpeg`, `image/png` or `image/webp`, at most 200 KB. Responds `200` with `{ community }`. `415 PICTURE_TYPE_NOT_SUPPORTED` for another type or when the bytes are not that type, `413 PICTURE_TOO_LARGE`, `400 VALIDATION_ERROR` for an empty body. The web client crops to 256x256 first.
- `DELETE /api/communities/:id/picture`: `{ community }`, also when there was none.
- `GET /api/communities/:id/picture`: the image, not the usual JSON. `404` when there is none. Cached privately for one day.

#### Joining

- `GET /api/communities/invites/:code`: `{ community: { name, description, memberCount }, status, communityId }`. `status` is the caller's: `NONE`, `PENDING` or `ACTIVE`. `communityId` is `null` until they are a member. `404` for an unknown or reset code, `400` for text that cannot be a code.
- `POST /api/communities/invites/:code/requests`: asks to join and responds `200` with the same object. Repeating it changes nothing, also for a member.
- `GET /api/communities/:id/requests`: `{ requests: [{ id, user: { name, profilePicture }, requestedAt }], pagination }`, oldest first.
- Approving responds `{ approved: true }`, declining `{ declined: true }`; `404` when the request is no longer pending. A declined person can ask again.

#### Members

- `GET /api/communities/:id/members`: `{ members: [{ id, user: { name, profilePicture }, role, joinedAt, isMe }], pagination }`, in the order they asked to join.
- `PATCH .../members/:membershipId` `{ role: "MODERATOR" | "MEMBER" }`: `{ role }`.
- `DELETE .../members/:membershipId`: `{ removed: true }`. `DELETE .../members/me`: `{ left: true }`.
- `POST /api/communities/:id/admin` `{ membershipId }`: makes that member the admin and the caller a moderator. Responds with the caller's new view of the `{ community }`.
- `409 ADMIN_CANNOT_LEAVE` when the change would remove or demote the admin; hand over first.

Both lists take `page` (default 1) and `limit` (1-100, default 50). `user` is `null` if the account no longer exists.
