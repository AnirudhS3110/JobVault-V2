# Browser extension and Pending posts

Status: **approved by the user on 2026-12-24.** Written on 2026-12-24 from the discussion of 2026-12-23 and 2026-12-24.

## Why

People find jobs while scrolling LinkedIn. Adding each one by copying its link interrupts them. The extension collects job posts while they scroll; they pick, review and post them later, together.

## What the user decided

- One extension for Chrome and Brave.
- It scans continuously while the person scrolls the LinkedIn feed, and collects **all** jobs in LinkedIn's Jobs section.
- The person ticks which collected posts are extracted.
- The extension sends the post's text, so the worker does not open the page again. Gemini sorts the text into fields.
- Private, public or community is chosen **after** extraction, during review. Nothing is published before that.
- Results wait on a new page, **Pending posts**.
- Feed posts are read the way ScrollCollector reads them, including its link reader inside LinkedIn's page (option A below, chosen on 2026-12-24).
- Code from ScrollCollector and Riff may be reused. JobVault is a non-commercial capstone project.

## What people see

**First use.** The person clicks the icon. If they are not signed in to JobVault in that browser, there is a "Sign in" link. Scanning is off until they press "Start scan", which starts at once without a question (changed on 2026-12-24, user; before, the browser asked for access to LinkedIn at this point). The extension shows no warning about LinkedIn's rules (the user's decision, 2026-12-24); the install guide has one sentence about them.

**Scrolling.** The icon shows how many jobs were collected. Nothing is added to LinkedIn's page.

**The list**, when the icon is clicked:

```
JobVault                       Scanning [on]
12 collected                   [Select all]
[x] React Developer · Acme · Bengaluru     Job
[x] "We're hiring React devs, 2+ yrs..."   Post by Asha R.
[ ] Data Analyst · Beta · Remote           Job
[Send 2 to JobVault]           [Clear list]
```

On any other site the popup also offers **Add this page**, which adds the page's address.

**Pending posts**, a new page in JobVault:

```
Pending posts (3)
  React Developer · Acme · Bengaluru        [Review] [Remove]
  Reading: "We're hiring React devs..."
  Your Gemini key has reached its limit     [Try again] [Enter by hand] [Remove]
```

**Review** opens the existing review form, filled in. The person corrects it, chooses the visibility and posts it, and returns to Pending posts, where that card is gone. While something is being read, the page refreshes itself every few seconds. In the menu it stands beside My contributions.

## Not included

- Automatic scrolling or clicking, and buttons inside LinkedIn's page.
- Anything meant to hide the extension from LinkedIn.
- Reading comments, profiles or messages.
- Splitting one post that names several jobs into several jobs.
- Posting many jobs in one go without reviewing each.
- Automatic scanning of sites other than LinkedIn.
- Firefox, Safari and phones. Phones keep the Share menu.

## Approaches

| Question | Chosen | Not chosen |
|---|---|---|
| When to read LinkedIn | **Continuously, with an on/off switch** (user) | Only on a click: less account risk, but easy to forget and misses posts that LinkedIn has unloaded |
| What to send | **Text and link** (user) | Link only: the worker is not signed in, so it cannot open posts for connections, and LinkedIn refuses some requests |
| Where results wait | **The existing `extractiontasks` collection, extended** (proposed 2026-12-23, not objected to) | A new collection: the worker would save results twice, and review and posting would be built again |
| How to find a post's link | **ScrollCollector's in-page reader** (user) | Only visible links, see "Links of feed posts" |

## Links of feed posts

LinkedIn's Jobs section always gives a link. Feed posts mostly do not: ScrollCollector, Riff and linkedin_scrapper each found that the 2026 feed shows no post ID. Riff reads it from the comments, but they start closed and it has to click to open them. JobVault requires a link on every job, and by the time of the review the post is hard to find again.

| | A. Include ScrollCollector's in-page reader (chosen) | B. Only what the page displays |
|---|---|---|
| How | A small script inside LinkedIn's page reads the post's ID from the data the page already holds | Only links and IDs that are visible |
| Links found | 23 of 23 feed posts in the user's test with ScrollCollector on 2026-12-23 (19 `activity`, 4 `ugcPost`) | Few |
| Account risk | Higher: the script runs where LinkedIn's own code could notice it. It puts the ID on the post for a moment and removes it | Lower |
| Without a link | The person pastes it during review | The same, but for most feed posts |

A was chosen because with B the feed half of the extension mostly does not do its job. An ID that was already given to another post is thrown away, as linkedin_scrapper does, because the page's data can mention other posts.

## The extension

New folder `extension/`: TypeScript, Vite, React for the popup, Vitest. Manifest V3.

**Permissions**

| Permission | Why |
|---|---|
| `storage` | The collected list |
| `activeTab` | The address and title for "Add this page" |
| `scripting` | Registers the LinkedIn script when scanning is turned on |
| JobVault's own address | To send posts with the person's existing sign-in |
| `https://www.linkedin.com/*` | To read posts while scanning. Given when the extension is loaded |

**Parts**

- `content/`: runs on LinkedIn. One `MutationObserver`, handled in batches a fraction of a second apart. It remembers the posts it has seen in memory, where ScrollCollector marks them in the page. LinkedIn reuses elements while scrolling, so an element that shows a different post counts as a new post.
- `content/posts.ts`: finds feed posts by `role="listitem"` with a `componentkey` that starts with `update-card`, and the text by `data-testid="expandable-text-box"`. Older markup is the fallback. All selectors live in one file.
- `content/jobs.ts`: finds job cards by their link (`/jobs/view/<id>` or `currentJobId=<id>`). A card gives title, company and place. An opened job also gives its description.
- **Long posts.** LinkedIn shows the first lines and hides the rest behind "see more", but the hidden text appears to be in the page already. The extension reads the text from the page's elements, not only what is visible, and never clicks. In the user's test with ScrollCollector on 2026-12-23, none of 23 feed posts was cut off; the longest had 1,910 characters. ScrollCollector's own limit of 2,000 characters is not taken over; ours is 20,000. Should a post still end in "…", the longer text replaces it if the person opens "see more"; otherwise the worker opens its link, and without a link it is sent as it is, and its card says that the text may be incomplete.
- `content/hiring.ts`: decides whether a feed post offers a job, by words such as "hiring", "vacancy" and "send your resume". Posts by people looking for a job ("open to work") are left out. A post with a LinkedIn job attached is collected as that job. At least two signs are needed. A first try on the 23 posts of the user's export found all 7 hiring posts and nothing else, but the words were chosen after reading those posts. No AI runs in the extension: the person ticks the posts, and Gemini turns away what is not a job.
- `background.ts`: keeps the list, the number on the icon and the sending.
- `popup/`: the list and the switch.

**Links.** In this order: a link or ID on the post itself; the ID inside its comments when they are showing (`replaceableComment_urn:li:comment:(activity:<id>,...)`, from Riff); the page's address when the post is open on its own page; the in-page reader. Without any, the post is collected without a link.

**What differs from ScrollCollector**

| ScrollCollector | JobVault | Why |
|---|---|---|
| Replaces email addresses and phone numbers before saving | Keeps them | "Send your resume to ..." is often the only way to apply |
| Cuts a post at 2,000 characters | 20,000 | Long job descriptions |
| Marks each post in LinkedIn's page and leaves the marks there | Remembers posts in the extension's own memory | LinkedIn's page can see marks |
| Without a sure match, takes the post ID mentioned most often | The same, but not an ID that another post already has | A wrong link is worse than none |
| Reads job cards only | Also the description of an opened job | The card has no description |
| Runs on every website and sorts posts with AI in the browser | Runs on LinkedIn only and finds job posts by words; Gemini sorts the fields later | Fewer permissions, smaller extension |

**The list** stays in the browser: at most 300 posts, removed after 7 days. A post that was sent or cleared is not collected again. It is only sent to JobVault when the person presses Send.

**Licences.** Parts adapted from ScrollCollector (PolyForm Noncommercial 1.0.0) and Riff (MIT) are named in `extension/THIRD_PARTY_NOTICES.md`, with their licence texts and ScrollCollector's "Required Notice" line. This file ships inside the extension.

**Settings.** JobVault's address is set when the extension is built: `http://localhost:5173` for development, the real domain once there is one.

**Installing.** Free: a zip file loaded through the browser's developer mode. The Chrome Web Store charges a one-time registration fee, so it is left for later and needs the user's yes. A fixed `key` in the manifest keeps the extension's ID the same everywhere.

## The server

**`ExtractionTask`, new fields**

| Field | Meaning |
|---|---|
| `origin` | `LINK` (default, also for old tasks) or `EXTENSION` |
| `sourceUrl` | May now be `null`, only for `EXTENSION` posts without a link |
| `captured` | `{ kind, text, cutOff, author, title, company, location }` or `null`, with `kind` `POST`, `JOB` or `PAGE`. Kept for "Try again" and removed when reading succeeds |
| `audience` | Who could see the post on LinkedIn: `PUBLIC`, `LIMITED` or `UNKNOWN` (default) |
| `dismissedAt` | Set by Remove. The task is hidden, not deleted, so the daily limit cannot be reset |

This changes the rule "never store raw page content" for `captured.text` only.

**Endpoints**, all for the signed-in owner only

| Method and path | What it does |
|---|---|
| `POST /api/extractions/batch` | At most 10 posts per request, each with at most 20,000 characters. Answers for each one: created, already pending, already added, or refused with the reason |
| `GET /api/extractions/pending` | The Pending posts page, newest first, in pages |
| `POST /api/extractions/:id/retry` | Reads a failed one again. Does not count towards the daily limit |
| `POST /api/extractions/:id/dismiss` | Remove |
| `POST /api/extractions/:id/confirm` | As today. It takes a `sourceUrl` only when the task has none, and refuses anything but `PRIVATE` when `audience` is `LIMITED` |

**Limits that must change**

- The daily limit counts tasks that have not expired. With 30 days that would mean 50 a month, so it will count tasks **created in the last 24 hours**. It stays at 50, shared with pasted links.
- A task unfinished after 5 minutes is reported as failed. In a batch, posts wait longer than that, so for `EXTENSION` tasks the 5 minutes start when reading starts. Waiting may take up to 2 hours.
- "Two at a time" stays for pasted links. A batch is limited by the daily limit only.
- `EXTENSION` tasks expire after 30 days, others after 24 hours as today.
- Extension posts have a lower queue priority, so a pasted link never waits behind a batch.

**The worker.** A task with captured text skips opening the page. The text goes to the same Gemini step and the same checks as a page. A task without it (a job that was never opened, or a company page) is opened as today, which for LinkedIn needs `LINKEDIN_EXTRACTION_ENABLED`. The worker still never touches jobs or applications.

- A post that names several jobs becomes a draft with the text as description, and the person fills in the title.
- A post that is not about a job fails with "No job was found", and offers Remove.

**Security**

- The extension uses the existing sign-in cookie. It never sees a password or a key.
- Requests from another origin are refused today. One exact extension ID, from a new setting `EXTENSION_ID`, is let through for `POST /api/extractions/batch` only.
- Text from the extension is untrusted: checked by Zod, stored as plain text, and marked as untrusted for Gemini, like page text.
- Links are checked by the same rules as pasted ones. A post's link must be a LinkedIn post address. `url-guard.ts` accepts only `activity` addresses today, so `ugcPost` and `share` are added.

## Posts that are not public

When LinkedIn marks a post as visible to connections or a group only, its `audience` is `LIMITED`, and the review form offers Private only, with one sentence why. None of the projects read this mark, so step 1 has to show whether it can be read. If the extension cannot tell, the form asks the person to check that the post is public before sharing it. This prevents accidents; it cannot stop someone who retypes a post.

## When something goes wrong

| Case | What happens |
|---|---|
| Not signed in | The popup says so and links to sign-in. The list stays |
| No Gemini key | The popup links to Profile. Nothing is sent |
| Daily limit reached | The rest stay ticked in the popup |
| Gemini's limit reached | The card offers Try again. The text is still there, so LinkedIn is not needed again |
| No link | The review form asks for it, and suggests the apply link when the post has one |
| LinkedIn changes its page | Few or no posts are found. The popup says "Scanning, but no posts recognised on this page" |

## Steps

Each step ends with tests and the user's look at it.

1. **Test on the real feed.** Only the scanner and the popup's counts; nothing is sent. The user scrolls for a few minutes. It reports: posts seen, posts recognised as hiring, how many have a link and by which way, how many long posts are cut off, and whether "visible to" can be read. For a few long posts the user opens "see more", and the text before and after is compared. The user looks at the numbers before step 2 starts.
2. **Server:** fields, endpoints, limits, worker.
3. **Pending posts page.**
4. **Sending** from the extension, and "Add this page".
5. **Finish:** licences, install guide, CI, and `PRD.md`, `ARCHITECTURE.md`, `DATABASE.md`, `API.md`, `DECISIONS.md`, `README.md`.

## Tests

- Extension: saved, made-up LinkedIn markup for posts, jobs, job seekers, posts without links, reused elements, text hidden behind "see more", the "Jobs recommended for you" box (not a post) and news about students who got jobs (not an offer). A test that the page's HTML is the same after scanning as before.
- Server: ownership, both limits, the 2-hour wait, retry, dismiss, a `LIMITED` post, a missing link, the extension origin allowed on one address and refused on the others, and that captured text is removed after success.
- Client: each kind of card, the review form without a link, Private only.
- By hand, in Chrome and in Brave: sign-in is recognised, a batch of 10 real posts arrives, one is posted to each visibility.

## Done when

A person scrolls LinkedIn, sends 10 posts, and finds them on Pending posts with their fields filled in. They post one privately, one publicly and one to a community, and nothing was visible to others before that.

## Calls made here, not by the user

The popup instead of a side panel, 300 posts and 7 days in the browser, 30 days on the server, batches of 10, the 2-hour wait, Private only for posts that are not public, sending only the link for company pages, no number beside Pending posts in the menu, and installing by zip file.
