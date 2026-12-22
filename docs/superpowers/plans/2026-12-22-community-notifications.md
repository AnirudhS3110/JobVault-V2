# Community notifications and pictures: implementation plan

**Goal:** new-job counts on the sidebar and each community, community pictures, and a redesigned communities list.

**Spec:** `docs/superpowers/specs/2026-12-22-community-notifications-design.md`

**Execution:** Task 1 (`server/`) and Task 2 (`client/`) run in parallel against the contract below, one DeepSeek V4.1 Flash subagent each. The orchestrator does Task 3, reviews both and commits.

## Global constraints

- No new dependencies. Strict TypeScript, no `any`. Zod for every external input and every response.
- Do not open `server/.env`. Do not commit. Task 1 touches only `server/`, Task 2 only `client/`.
- Test first. Finish with the package's full test, typecheck, lint and build commands passing.
- Follow the style of the surrounding files: copy text in `communities-copy.ts`, thin controllers, short comments that say why.

## API contract

All endpoints use the usual envelope and need a session. A non-member or pending requester gets `404 NOT_FOUND`.

| Endpoint | Who | Answer |
|---|---|---|
| `GET /api/communities/new-jobs` | session | `{ total: number, communities: [{ id: string, count: number }] }`, only communities with `count > 0` |
| `POST /api/communities/:id/jobs/seen` body `{ upTo: ISO datetime }` (strict) | member | `{ jobsSeenAt: ISO }` |
| `POST /api/communities/:id/picture` raw body, `image/jpeg`, `image/png` or `image/webp`, max 200 KB | admin | `{ community }` |
| `DELETE /api/communities/:id/picture` | admin | `{ community }`; also when there is none |
| `GET /api/communities/:id/picture` | member | the image bytes; `404` when there is none |

Picture errors: `415 PICTURE_TYPE_NOT_SUPPORTED` (declared type not accepted, or the bytes do not match it), `413 PICTURE_TOO_LARGE`, `400 VALIDATION_ERROR` for an empty body.

The community object (every endpoint that returns one) gains:

- `pictureVersion: string | null`: changes with each new picture. The client uses it as `?v=`; the server ignores `v`.
- `jobsSeenAt: ISO`: the caller's effective time: the later of `joinedAt` (or the membership's `createdAt` when null) and the stored `jobsSeenAt`.
- `latestJob: { title, company, sharedAt: ISO } | null`: **only in `GET /api/communities`**. `sharedAt` falls back to the job's `createdAt`.

Jobs in `GET /api/communities/:id/jobs` gain `sharedAt: ISO | null` (null for jobs shared before share times were recorded) and are ordered by `sharedAt ?? createdAt` descending, then `_id` descending. Other job endpoints do not return `sharedAt`.

## Task 1: Server

**Files:** modify `jobs/job.model.ts`, `jobs/jobs.service.ts`, `communities/{community.model,community-membership.model,communities.service,communities.controller,communities.routes,communities.validation}.ts`; create `communities/community-picture.model.ts`, `communities/community-picture.ts` (type detection from bytes), `communities/community-news.routes.test.ts`, `communities/community-picture.routes.test.ts`. All under `server/src/modules`.

1. **Share times.** `IJob.communityShares: { communityId: ObjectId; sharedAt: Date }[]` (no `_id`, default `[]`), index `{ 'communityShares.communityId': 1, 'communityShares.sharedAt': -1 }`. `createJob` adds an entry per community. `updateJob`, only when `visibility` is sent: kept communities keep their entry (or stay without one), added ones get now, removed ones lose it; any other visibility empties it. `removeJobsFromCommunity` removes the entry in the same update pipeline (`communityShares` may be missing on old documents: `$ifNull`). It is never returned by the API.
2. **Order and `sharedAt`** in `listJobsInCommunity`, by aggregation, without returning `description`. Explore and My Contributions keep their queries.
3. **Counts.** `ICommunityMembership.jobsSeenAt: Date | null`. One aggregation over all the caller's ACTIVE communities, not one query each. Counts jobs with `visibility: 'COMMUNITY'`, `deletedAt: null`, not created by the caller, and `sharedAt` strictly after the caller's effective time. The Jobs service owns the job query; the Communities service passes the ids and times.
4. **Seen.** One atomic update that never moves the time backwards and never past now (`upTo` is capped).
5. **`latestJob`** for the list, in one aggregation.
6. **Pictures.** Collection `CommunityPicture { communityId, contentType, data: Buffer }` with an index on `communityId`; `ICommunity.pictureId: ObjectId | null`, whose string is `pictureVersion`. Upload: insert the new picture, point the community at it with a filter that repeats `adminId`, delete the picture that update replaced; if the pointer update matches nothing, delete the new picture and answer 403. Deleting a community deletes its pictures. `GET` answers with the stored content type, `Cache-Control: private, max-age=86400`, `Cross-Origin-Resource-Policy: same-site` and `Content-Disposition: inline`. Only the admin's body is stored; use `express.raw` as `resume.routes.ts` does.
7. Register `/new-jobs` before the `/:id` routes.

**Tests must cover:** other people's share counts and the caller's own does not; total equals the sum; shared before joining does not count; an old private job shared today counts and is first in the list; editing a shared job does not make it new again; remove and share again does; deleted, removed and made-private jobs stop counting; a job in two communities counts in each; a job without `communityShares` never counts, has `sharedAt: null` and is ordered by `createdAt`; seen clears only that community and only for that person; an older `upTo` does not move back and a future one is capped, so a later share still counts; pending and outsiders get 404 on seen and picture and see no counts; moderator and member get 403 on upload and delete; type, size, mismatched bytes, SVG and empty body errors; replace leaves one picture document; delete picture; deleting the community removes pictures; `latestJob` correct with none, own and removed jobs.

## Task 2: Client

**Files:** modify `features/communities/{communities-api,community-schemas,communities-copy,use-communities,communities-page,community-page,community-jobs,community-settings}.ts(x)`, `features/jobs/{job-schemas,job-list,job-row}.ts(x)`, `layouts/{sidebar-content,topbar}.tsx`, `test/communities-handlers.ts`; create `features/communities/{community-avatar,community-picture-form,crop-picture}.ts(x)`, `components/shared/count-bubble.tsx`, `features/communities/community-news.test.tsx`, `features/communities/community-picture.test.tsx`. All under `client/src`.

1. **Schemas and API** for the contract. `sharedAt` on a job is optional and nullable. Key `communityKeys.newJobs = ['communities', 'new-jobs']`.
2. **`useNewJobs()`**: `refetchInterval: 30_000`, `refetchOnWindowFocus: true`, `staleTime: 0`. A failure shows no bubble and no error. The communities list and a community's jobs use the same interval and focus rule. Rows take their count from `useNewJobs`, so the sidebar and the rows always agree.
3. **`CountBubble({ count })`**: nothing for 0, "99+" above 99, primary colours, tabular numbers, `aria-hidden`. Next to it, screen-reader text such as "5 new jobs" / "1 new job".
4. **Navigation.** The bubble sits at the right of Communities when expanded, on the icon's corner when folded, and on the menu button's corner in the top bar, whose label becomes "Open navigation, 5 new jobs in communities". The nav link's accessible name still starts with "Communities".
5. **`CommunityAvatar({ community, size })`**: round, 52px in the list, 56px on the community page, 80px in Settings. The picture is `${env.apiBaseUrl}/communities/:id/picture?v=<pictureVersion>`, with initials if there is none or it fails to load. The initials' colours come from the existing `status-*` tokens, chosen by the community's id so they never change.
6. **Communities list** as in the mockup: avatar; name with the time at the right (time today, "Yesterday", otherwise a date; primary colour when there are new jobs); latest job as "Title at Company" with the bubble at the right, truncated to one line; then members, role and requests waiting. "No jobs yet" without a latest job. The whole row is one link. No horizontal scroll at 320px.
7. **Community page.** Avatar beside the title. On the Jobs tab, page 1 without a search, and not placeholder data: when the first job's `sharedAt` is later than the cached community's `jobsSeenAt`, post it as `upTo`, then write the answer to the detail cache and invalidate `newJobs`. Do not go through `useCommunityAction` (it reloads everything and shows toasts). A failure is not shown and is tried again at the next refresh, never in a loop. The "New" tag compares with the `jobsSeenAt` held from when the tab was opened, and never appears on the person's own jobs.
8. **Settings.** A "Community picture" section with the avatar, "Add picture" or "Change picture", and "Remove picture" when there is one. Accepts JPG, PNG and WebP up to 10 MB before cropping. `cropPicture(file): Promise<Blob>` centre-crops to 256x256 on white and returns `image/jpeg` at quality 0.85. An unreadable file or wrong type gives a message beside the button.

**Tests must cover:** the bubble on the sidebar expanded, folded and in the top bar; nothing at 0; "99+"; a failed count request shows nothing; order and content of rows; opening Jobs posts the newest `sharedAt` once and clears the count; a search or page 2 does not post; the New tag stays after clearing and is absent on own jobs and on `sharedAt: null`; only the admin sees the picture section; upload, replace, remove and error messages; the avatar falls back to initials; existing accessibility tests still pass.

## Task 3: Review, documents and verification (orchestrator)

- Review both diffs against the spec; run every check again; look at the real pages in light and dark, wide and narrow.
- Update `docs/PRD.md` (4.1 and the V2 list), `docs/API.md`, `docs/DATABASE.md`, `docs/ARCHITECTURE.md` if it applies, `docs/DECISIONS.md` (new section AF) and `docs/PROJECT_STATUS.md`.
- Commit server, client and documents separately.
