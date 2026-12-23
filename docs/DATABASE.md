
# JobVault — Database Design

Database: MongoDB
ODM: Mongoose

## 1. User

Represents an authenticated JobVault user.

Fields:
- _id
- googleId: string (unique)
- email: string (unique)
- name: string
- profilePicture: string | null
- createdAt
- updatedAt

Google account identity is used for authentication.

## 2. Job

Represents a shared job opportunity.

Fields:
- _id
- title: string
- company: string
- description: string | null
- sourceUrl: string
- applicationUrl: string | null
- location: string | null
- employmentType: string | null
- experience: string | null
- salary: string | null
- internshipDuration: string | null
- skills: string[]
- closingDate: Date | null
- department: one of the department codes (SOFTWARE_ENGINEERING, DATA_AI, IT_INFRASTRUCTURE, CYBER_SECURITY, QUALITY_ASSURANCE, HARDWARE_CORE_ENGINEERING, PRODUCT_MANAGEMENT, DESIGN, MARKETING, SALES, CUSTOMER_SUPPORT, FINANCE, HUMAN_RESOURCES, OPERATIONS, CONSULTING, LEGAL, HEALTHCARE, EDUCATION, OTHER) | null
- contactEmails: string[] (at most 5, lower case)
- contactPhones: string[] (at most 5, as written)
- facets: internal object (never returned by the API), derived from the free-text fields above (and `title`) on create and on every update that changes a source field: `workModes`, `cities`, `experienceMin`, `experienceMax`, `jobTypes`, `salaryMin`, `salaryMax`, `stipendMin`, `stipendMax`, `durationMin`, `durationMax`, `skillKeys` (lower case). Missing or unclear facts are `null`/empty; values are derived, not stored as replacements for the free text.
- visibility: PUBLIC | PRIVATE | COMMUNITY
- communityIds: ObjectId[] -> Community (not empty exactly when visibility is COMMUNITY)
- communityShares: { communityId, sharedAt }[] (when it was shared in each community; internal, see section 7)
- createdBy: ObjectId -> User
- createdAt
- updatedAt
- deletedAt: Date | null
- deletionReason: FAKE_OR_MISLEADING | REMOVED_BY_CREATOR | null

A Job contains opportunity information, not an individual user's application progress.

`deletionReason` is `null` until the creator deletes the job; it is then set together with `deletedAt` and never changes. It lets users who tracked the job be told whether the creator marked it as fake or misleading, or simply removed it. A job made PRIVATE has no reason field: for someone who is not its creator, a PRIVATE job they track can only have been withdrawn.

## 3. Application

Represents an individual user's relationship with a job.

Fields:
- _id
- userId: ObjectId -> User
- jobId: ObjectId -> Job
- status: SAVED | APPLIED | ASSESSMENT | INTERVIEW | OFFER | REJECTED | WITHDRAWN
- savedAt: Date
- appliedAt: Date | null
- statusUpdatedAt: Date
- notes: string | null
- createdAt
- updatedAt

Create a unique compound index on:
(userId, jobId)

This prevents a user from creating duplicate tracking records for the same job.

Bookmarking creates an Application record with status SAVED.

Updating the status changes the user's Application record only.

Multiple users can track the same Job independently.

Implementation notes:
- `savedAt` and `statusUpdatedAt` default to the creation time. `statusUpdatedAt` changes only when the status value really changes. `savedAt` never changes.
- Besides the unique `(userId, jobId)` index, `(userId, statusUpdatedAt desc, _id desc)` serves the tracker list.
- An Application is never deleted when its Job is made PRIVATE or soft-deleted. It keeps the user's status, notes and dates. The owner is shown the job's availability (available, hidden by the poster, or removed with the reason from `Job.deletionReason`), computed when the record is read. Holding an Application does not grant access to a Job: visibility rules (section 6) are unchanged.
- Deleting an Application (un-bookmarking) is a hard delete of that user's own record.

## 4. ExtractionTask

Represents a background URL extraction operation, or a LinkedIn post the browser extension sent to JobVault.

Fields:
- _id
- userId: ObjectId -> User
- origin: LINK | EXTENSION
- sourceUrl: string | null (null only for EXTENSION posts without a link)
- status: QUEUED | PROCESSING | COMPLETED | FAILED
- stage: string
- extractedData: object | null
- captured: object | null (kind, text, cutOff, author, title, company, location)
- audience: PUBLIC | LIMITED | UNKNOWN
- errorCode: string | null
- errorMessage: string | null
- jobId: ObjectId -> Job | null
- dismissedAt: Date | null
- queuedAt: Date
- startedAt: Date | null
- createdAt
- updatedAt
- expiresAt: Date

Extraction results are temporary until the user confirms and saves the job. A LINK task expires 24 hours after creation; an EXTENSION task expires after 30 days. `captured.text` is the one exception to never storing raw page content: it is the untrusted text the extension sent, kept until reading succeeds (then cleared to an empty string) or the task is dismissed.

Do not store secrets or raw API keys in this collection.

### AiKey

A user's own Gemini API key, encrypted. One per user; kept apart from User, which is loaded on every request.

Fields:
- _id
- userId: ObjectId -> User (unique)
- ciphertext, iv, authTag: string (AES-256-GCM, with the user id as additional authenticated data)
- lastFour: string (the only part ever shown)
- status: ACTIVE | REJECTED
- savedAt: Date
- createdAt
- updatedAt

The encryption secret (`AI_KEY_ENCRYPTION_SECRET`) is never in the database. Only the API creates, replaces and deletes these records; the worker reads them and may set `status` to REJECTED. Removing a key is a hard delete.

### JobPreferences

What work a user is looking for (`docs/MATCHING_PLAN.md`). One per user; private to its owner.

Fields:
- _id
- userId: ObjectId -> User (unique)
- roles: string[]
- skills: string[]
- experienceYears: number | null
- summary: string | null (experience and education in the user's own words)
- locations: string[]
- jobTypes: (FULL_TIME | PART_TIME | INTERNSHIP | CONTRACT)[]
- createdAt
- updatedAt

Removing it is a hard delete and also deletes the user's JobMatch records.

### Resume

A user's PDF resume, encrypted, and the draft read from it. One per user; private to its owner.

Fields:
- _id
- userId: ObjectId -> User (unique)
- file: { ciphertext, iv, authTag } (binary; AES-256-GCM, with `resume:<userId>` as additional authenticated data; never loaded except to read it)
- sizeBytes: number
- uploadedAt: Date
- readId: string (unique; a new UUID for every read)
- readRequestedAt: Date
- status: QUEUED | PROCESSING | READY | FAILED
- draft: object | null
- errorCode: string | null
- createdAt
- updatedAt

Encrypted with `AI_KEY_ENCRYPTION_SECRET`. The API creates, replaces and deletes these records; the worker reads the file and writes only `status`, `draft` and `errorCode`, always matching on `readId`. Removing it is a hard delete.

### ResumeRead

One record per started read, only to count them (10 in 24 hours). Kept when a resume is deleted.

Fields:
- _id
- userId: ObjectId -> User
- createdAt (TTL: 24 hours)

Index: `(userId, createdAt)`.

### MatchRun

One request to score jobs for a user. Kept 24 hours, which is also how runs are counted (5 in 24 hours).

Fields:
- _id
- userId: ObjectId -> User
- status: QUEUED | PROCESSING | COMPLETED | FAILED
- active: true while QUEUED or PROCESSING, otherwise absent
- preferencesHash: string
- preferences: object | null (a copy; removed when the run ends)
- jobs: { jobId, contentHash, and the job's text }[] (a copy; emptied when the run ends)
- consideredJobs: number
- quickReadDone: boolean (the jobs are chosen; a retry after a crash does not ask Gemini about them again)
- totalJobs: number (0 until the quick read has chosen the jobs)
- scoredJobs: number
- errorCode: string | null
- createdAt (TTL: 24 hours)
- updatedAt

Indexes: unique `(userId)` where `active` is true, so a user has at most one unfinished run; `(userId, createdAt)`.

The API creates the run and may end it (queue failure, timeout, deleted preferences). The worker reads it and writes only `status`, `active`, `quickReadDone`, `totalJobs`, `scoredJobs`, `errorCode`, the reduction of `jobs` to the chosen ones and the removal of the copies.

### JobMatch

How well a user's preferences meet one job. Private to that user.

Fields:
- _id
- userId: ObjectId -> User
- jobId: ObjectId -> Job
- preferencesHash: string
- contentHash: string
- score: number | null (0 to 100)
- requirements: { text, importance: MUST | NICE, result: MET | PARTLY | MISSING }[]
- limitedByExperience: boolean
- notSuitable: boolean (the quick read rated the job 0: no score, never returned by the API, only remembered so that it is not read again)
- scoredAt: Date
- createdAt
- updatedAt

Indexes: unique `(userId, jobId)`, and a TTL of 90 days on `scoredAt`. Written only by the worker, which also deletes matches for older preferences after a complete run; the API deletes them with the job preferences. It never makes a job visible: the API checks visibility on every read.

### SearchVector

The meaning of a job or of a set of job preferences as numbers, for ranking (`docs/MATCHING_PLAN.md` stage 4b).

Fields:
- _id
- kind: JOB | PREFERENCES
- ownerId: ObjectId (a Job or a User)
- contentHash: string (over the model id and the text)
- text: string | null (what to embed; removed once embedded)
- vector: binary | null (384 32-bit floats; null until embedded)
- createdAt
- updatedAt

Index: unique `(kind, ownerId)`. The API creates, replaces and deletes these records, with the job or the preferences; the worker writes only `vector` and the removal of `text`, matching on `contentHash`. A vector never makes a job visible and is never returned by the API.

## 5. Relationships

User -> Job:
One user can contribute many jobs.

User -> Application:
One user can have many application records.

Job -> Application:
One job can be tracked by many users.

User -> ExtractionTask:
One user can submit many extraction tasks.

User -> AiKey:
One user can have at most one saved key.

User -> JobPreferences:
One user can have at most one set of job preferences.

User -> Resume:
One user can have at most one stored resume.

User -> MatchRun, User -> JobMatch, Job -> JobMatch:
One user can have many runs and at most one match per job.

## 6. Important Business Rules

- Only the creator can edit or delete their own job.
- PRIVATE jobs are visible only to their creator.
- PUBLIC jobs are visible to authenticated users.
- COMMUNITY jobs are visible to their creator and to ACTIVE members of the communities they are in.
- A user's application status is never stored on the Job document.
- A user can have only one Application record per Job.
- Deleting or removing a job must not accidentally expose private data.
- Dashboard counts must be calculated from the relevant records.
- Use appropriate indexes for common lookups and searches.

## 7. Future Changes

Communities (V2, `docs/PRD.md` 4.1). Implemented in `server/src/modules/communities`.

### Community

Fields:
- _id
- name: string
- description: string | null
- adminId: ObjectId -> User (the one admin)
- sharingPolicy: EVERYONE | MODERATORS
- inviteCode: string (unique; 16 random bytes, base64url)
- pictureId: ObjectId -> CommunityPicture | null
- createdAt
- updatedAt

### CommunityMembership

One person in one community, or their request to join it.

Fields:
- _id
- communityId: ObjectId -> Community
- userId: ObjectId -> User
- role: MODERATOR | MEMBER
- status: PENDING | ACTIVE
- joinedAt: Date | null
- jobsSeenAt: Date | null (the share time up to which this person has seen the community's jobs)
- createdAt
- updatedAt

Indexes: unique `(communityId, userId)`, `(userId, status)`, and `(communityId, status, createdAt, _id)`.

The admin is `Community.adminId`, not a role here, so handing over is one atomic update. The admin always has an ACTIVE membership. A PENDING membership gives no access. Declining, leaving and removing are hard deletes. Deleting a community deletes its memberships and takes its jobs out of it.

### CommunityPicture

Kept apart from Community, so reading a community never loads the image.

Fields:
- _id
- communityId: ObjectId -> Community (indexed)
- contentType: image/jpeg | image/png | image/webp
- data: Buffer (at most 200 KB)

`Community.pictureId` names the current one. Replacing inserts the new picture, moves `pictureId`, then deletes the old picture. Deleting a community deletes its pictures.

### Jobs in communities

- `communityShares` gets an entry when a job is put in a community and loses it when the job leaves. Editing a job keeps its entries; sharing it again makes a new one. Jobs shared before 2026-12-22 have none: they never count as new and are ordered by `createdAt`. No migration is needed.
- When a job leaves its last community, one update empties `communityIds` and sets `visibility` to PRIVATE.
- Jobs saved before communities existed have no `communityIds`; it reads as empty, so no migration is needed.
- Nothing is removed when the person who shared a job leaves the community.

## 8. Implementation status (as built; verified against the model files)

Sections 1 to 7 are the design. This section records what the code actually does, where it adds to or details the design. Models are in `server/src/modules/<feature>/*.model.ts`; every model uses `timestamps: true` for `createdAt` and `updatedAt`.

### User (`users`) 
- Matches section 1. `googleId` and `email` are required and carry unique indexes; `email` is lowercased and trimmed, `name` is trimmed, `profilePicture` defaults to `null`.
- If Google supplies no name, the part of the email before `@` is stored. Name, email and picture are not refreshed on later logins.

### Job (`jobs`)
- Matches section 2 plus the added `deletionReason` and internal `facets`. Required: `title`, `company`, `sourceUrl`, `visibility`, `createdBy`. `title`, `company` and `sourceUrl` are trimmed. Defaults: `null` for `description`, `applicationUrl`, `location`, `employmentType`, `experience`, `salary`, `internshipDuration`, `closingDate`, `department`, `deletedAt` and `deletionReason`; `[]` for `skills`, `contactEmails` and `contactPhones`; jobs saved before the contact fields existed are read as having none, so no migration is needed. The HR contacts page is an aggregation over jobs, not a collection. `department` accepts only the fixed codes (or `null`); `""` becomes `null`. The schema has no default for `visibility`; the API defaults it to `PRIVATE` on create (validation layer), and length and URL rules also live in the validation layer, not the schema.
- `facets` is internal and never serialized in a response. It is derived by `deriveJobFacets` (`server/src/modules/jobs/job-facets.ts`): `workModes`, `cities`, `experienceMin/Max` (years), `jobTypes`, `salaryMin/Max` (rupees per year), `stipendMin/Max` (rupees per month), `durationMin/Max` (months) and `skillKeys` (lower case, unique). `deriveJobFacets` is called by `createJob` and by `updateJob` whenever a source field (`title`, `location`, `employmentType`, `experience`, `salary`, `internshipDuration`, `skills`) is in the update, using the job as it will be after the update. Pay goes to `stipend` for internships (job type `INTERNSHIP`, an internship duration, or intern/internship in the title) and to `salary` otherwise.
- Legacy jobs without `facets` still read, list and count safely (they simply match no facet filter and contribute no facet options). `npm run backfill:job-facets` (`server/scripts/backfill-job-facets.ts`) walks every job with a cursor and sets only `facets` via the raw collection, keeping `updatedAt`; it is idempotent and prints only scanned/updated counts. It must not be run against a real database without the owner's go-ahead.
- `deletionReason` is `FAKE_OR_MISLEADING` or `REMOVED_BY_CREATOR`; the API sets it together with `deletedAt` and never changes it afterwards.
- Indexes: `{ visibility, deletedAt, createdAt: -1, _id: -1 }` (Explore), `{ createdBy, deletedAt, createdAt: -1, _id: -1 }` (My Contributions) `{ communityIds, deletedAt, createdAt: -1, _id: -1 }` (a community) and `{ communityShares.communityId, communityShares.sharedAt: -1 }` (new jobs in communities). There is no text index and no index on `facets` or `department`; keyword search and facet filtering scan the PUBLIC non-deleted set (acceptable at current scale).

### Application (`applications`)
- Matches section 3. Required: `userId`, `jobId`. `status` defaults to `SAVED`; `savedAt` and `statusUpdatedAt` default to the current time; `appliedAt` and `notes` default to `null`.
- Indexes: **unique** `{ userId, jobId }`, and `{ userId, statusUpdatedAt: -1, _id: -1 }` for the tracker list (an addition to the design).
- Lifecycle: created `SAVED` by bookmarking; `status` may move between any two statuses; `statusUpdatedAt` changes only when `status` changes; the first change to `APPLIED` with no `appliedAt` stamps it; `savedAt` never changes; hard-deleted when the user removes it. It is never touched when its job is made PRIVATE or soft-deleted.

### ExtractionTask (`extractiontasks`)

Model file: `server/src/modules/extraction/extraction.model.ts` (verified field by field on 2026-12-15). Matches section 4 plus the additions below. Written by the API (create, confirm link) and by the extraction worker (lifecycle fields only, see `docs/ARCHITECTURE.md` §8).

| Field | Type and default | Notes |
|---|---|---|
| `userId` | ObjectId -> User, required | never returned by the API |
| `origin` | `LINK` \| `EXTENSION`, required, default `LINK` | old documents without it are read as `LINK` |
| `sourceUrl` | string (trimmed) or `null`, default `null`; required unless `origin` is `EXTENSION` | canonical URL with the fragment removed; `null` only for an extension post without a link; also the same-URL de-duplication key |
| `finalUrl` | string or `null`, default `null` | **addition.** The URL after redirects, once the page was opened |
| `status` | `QUEUED` \| `PROCESSING` \| `COMPLETED` \| `FAILED`, required, default `QUEUED` | |
| `stage` | `QUEUED` \| `URL_VALIDATED` \| `OPENING_PAGE` \| `EXTRACTING_METADATA` \| `NORMALIZING` \| `COMPLETED` \| `FAILED`, required, default `QUEUED` | coarse steps; no percentage |
| `extractedData` | mixed (object) or `null`, default `null` | the draft; validated by Zod (`extraction.data.ts`) before it is written; every value the page did not state is `null`; no raw page content |
| `captured` | `{ kind, text, cutOff, author, title, company, location }` or `null`, default `null` | **addition.** What the extension read from the post; `kind` is `POST`, `JOB` or `PAGE`; `text` is at most 20,000 characters of plain text and is the one exception to storing raw page content; the worker clears `text` to `""` on success; kept on failure |
| `audience` | `PUBLIC` \| `LIMITED` \| `UNKNOWN`, default `UNKNOWN` | **addition.** Who could see the post on LinkedIn; old documents without it are read as `UNKNOWN` |
| `errorCode` | one of `SITE_RESTRICTED`, `ACCESS_RESTRICTED`, `URL_BLOCKED`, `PAGE_TIMEOUT`, `NAVIGATION_FAILED`, `UNSUPPORTED_CONTENT`, `JOB_LIST`, `NOTHING_EXTRACTED`, `AI_KEY_MISSING`, `AI_KEY_REJECTED`, `RATE_LIMITED`, `AI_UNAVAILABLE`, `TASK_TIMEOUT`, `WORKER_ERROR`, `QUEUE_UNAVAILABLE`, or `null` | **addition** |
| `errorMessage` | string or `null`, default `null` | a fixed user-safe sentence for `errorCode`; raw errors are never stored |
| `jobId` | ObjectId -> Job or `null`, default `null` | **addition.** Set when the user confirms; makes confirmation idempotent. The worker never writes it |
| `dismissedAt` | Date or `null`, default `null` | **addition.** Set by Remove; dismissed tasks are hidden on every other endpoint but kept so the daily limit cannot be reset. Old documents without it are read as not dismissed |
| `queuedAt` | Date, default creation time | **addition.** Last time the task was put in the queue; an extension task queued longer than 2 hours is reported as timed out |
| `startedAt` | Date or `null`, default `null` | **addition.** When the worker claimed it; a processing task older than 5 minutes is reported as timed out |
| `expiresAt` | Date, **required**, default creation time + 24 h (`LINK`) or + 30 days (`EXTENSION`) | section 4 allows `null`; as built it is always set. Never written by the worker |
| `createdAt`, `updatedAt` | timestamps | |

Indexes: TTL `{ expiresAt: 1 }` with `expireAfterSeconds: 0` (MongoDB removes expired tasks asynchronously, so **the application enforces expiry on every read, on confirm, on retry, on dismiss, on the worker's claim, and in the limits**; the index only cleans up), and `{ userId: 1, createdAt: -1 }` (the active-task limit, the 24-hour daily cap, the same-URL and same-captured-text checks, and Pending posts listing). Built by `ExtractionTask.init()` in `server.ts` and in the worker entry. There is no delete endpoint (deleting would let a user reset the 50-per-24-hours cap).

### Dashboard 

The dashboard stores nothing. `GET /api/dashboard` counts the caller's `applications` grouped by `status`, and the caller's non-deleted `jobs` (`createdBy` with `deletedAt: null`), on every request, using the existing indexes (both start with the user's id). Definitions: `docs/API.md` "Dashboard", `docs/DECISIONS.md` K1-K2.

### Other collections
- `sessions`: created and indexed (TTL index on `expires`) by `connect-mongo`; there is no Mongoose model. Each document is keyed by the opaque session id and holds the cookie settings and the Passport user id (and, while a sign-in is in progress, the OpenID Connect state and nonce); the lifetime is 7 days.
- `ExtractionTask` (section 4): implemented, described above. `Community` and `CommunityMembership` (section 7): implemented as described there.

### Relationships (references only; no cascades)
- `Job.createdBy` -> `User`; `Application.userId` -> `User`; `Application.jobId` -> `Job`; `ExtractionTask.userId` -> `User`; `ExtractionTask.jobId` -> `Job`. Nothing is deleted or updated automatically when a referenced document changes: soft-deleting a Job leaves its Applications, and there is no user deletion.