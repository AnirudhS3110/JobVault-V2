# New-job counts, community pictures and the communities list

Approved by the user in chat on 2026-12-22, with a mockup.

**Why:** people miss jobs because nothing tells them a community has new ones until they open it.

## What people see

- The sidebar shows a bubble beside Communities with the total number of new jobs. It also shows when the sidebar is folded, and on the menu button on narrow screens.
- Each community in the list shows its picture (or coloured initials), name, latest job and when it was shared, its own new-job count, members, role and requests waiting. The newest activity comes first; communities without jobs come last, by name.
- **New** means: shared in the community by someone else, after the person joined and after they last looked at its jobs. Counts above 99 show as "99+"; zero shows nothing.
- Opening the Jobs tab clears that community's count. Jobs that were new keep a "New" tag until the person leaves the tab.
- Counts refresh every 30 seconds while the page is visible, and when the person returns to it.
- The admin sets, replaces or removes the picture in Settings. The browser crops it to a square. Only members can see it.

## Approaches

- **Live updates: a 30-second check (chosen)** or Server-Sent Events, which need an open connection per user for a counter.
- **Unread state: one "seen up to" time per membership (chosen)** or one notification record per person per job, which only pays off with a notification history.
- **Pictures: MongoDB (chosen)**, since they are at most 200 KB, or a file storage service, which needs another account and more keys.

## Decisions

- A job records when it was shared in each community (`communityShares`). Before this only its creation date was known, so an old private job shared today would have been missed. Jobs shared earlier have no share time and never count as new.
- Taking a job out and sharing it again gives it a new share time. Editing it does not.
- Community jobs are ordered by share time, falling back to creation time.
- "Seen" is sent as the share time of the newest job on screen, not the current time, so a job shared between loading and marking is not lost. It never moves backwards.
- The picture is checked by its first bytes, not only its declared type. SVG is not accepted.

## Not included

A notification history, email or push notifications, muting, pictures on invite pages and in pending requests, and notifications about anything other than shared jobs.
