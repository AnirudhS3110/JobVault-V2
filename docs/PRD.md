
# JobVault — Product Requirements Document

## 1. Overview

JobVault is a community-powered platform for collecting, discovering and tracking job opportunities.

Job opportunities are often shared across LinkedIn posts, company career pages and messaging groups. JobVault centralizes these opportunities and makes them searchable while allowing users to manage their individual application progress.

## 2. Target Users

- Students looking for internships and placements.
- Fresh graduates looking for entry-level jobs.
- Professionals looking for new opportunities.
- People who share useful job opportunities with others.

## 3. V1 Features

### 3.1 Authentication
- Sign in using Google.
- Create a user record on first successful login.
- Support logout and authenticated sessions.
- Maintain a basic user profile.

Username/password authentication is not part of V1.

### 3.2 Add Job Opportunity

Users can submit a job URL. Reading a URL needs the user's own Gemini API key (changed on 2026-12-22, `docs/DECISIONS.md` AD). A user without one adds the job by hand.

The system:
1. Checks that the user has a working key and validates the submitted URL.
2. Creates an extraction task.
3. Queues it for background processing.
4. Uses Playwright to inspect publicly accessible page content.
5. Collects the page's title, headings, text and the job data the site publishes for search engines.
6. Uses Gemini, with the user's own key, to fill in every field the page states. A value that is not on the page is dropped.
7. Returns the extracted information for user review.
8. Allows the user to edit the information.
9. Allows the user to select visibility.
10. Saves the job only after user confirmation.

Missing or uncertain information must not be invented.

Manual entry must remain available without a key and when extraction fails. When a website cannot be read, the user is told so in one sentence, with the empty form right below it and the link filled in.

#### Restricted websites (V1 decision)

**Changed on 2026-12-18 (`docs/DECISIONS.md` Y):** an optional reader (the worker's own browser, presenting itself as ordinary Chrome), off by default, may read LinkedIn job and post pages and pages that `robots.txt` disallows. When it is on it opens every page. The rules below describe the default, with it off. Logins and CAPTCHAs are never bypassed either way.

Automatic extraction respects the restrictions of the websites it visits:
- **LinkedIn is not extracted automatically in V1.** A URL on `linkedin.com` (any subdomain) is rejected immediately with a clear "site restricted" message that explains automatic extraction is unavailable and offers manual entry. The system never opens LinkedIn pages.
- **Other websites:** the site's `robots.txt` is checked before the page is opened, and disallowed pages are not extracted. A configurable list of known restricted domains is also applied, and redirects are re-checked against both.
- If permission cannot be established reliably, extraction is refused rather than attempted ("fail closed").
- The system never bypasses logins, CAPTCHAs, access controls or rate limits.
- **Manual entry always works.** A restricted or failed URL never prevents a user from entering the job details by hand and saving the opportunity, including with a LinkedIn link as its source URL.

### 3.3 Job Information

A job opportunity may contain:
- Job title
- Company name
- Description
- Job URL
- Location
- Employment type
- Department (fixed code or none)
- Experience requirements
- Salary or stipend
- Internship duration
- Skills
- Application URL
- Closing date
- HR contacts: email addresses and phone numbers (section 4.4)
- Visibility
- Creator
- Created and updated timestamps

Optional fields may be null.

### 3.4 Job Visibility

V1 supports:
- PUBLIC: visible to all authenticated users.
- PRIVATE: visible only to the creator.

V2 adds:
- COMMUNITY: visible to the creator and to the members of the communities the creator chose (section 4.1).

### 3.5 Explore Jobs

- Display PUBLIC jobs.
- Sort by newest first.
- Support keyword search across relevant job fields.
- Allow users to bookmark jobs.
- Do not expose PRIVATE jobs to other users.

### 3.6 Bookmarks and Application Tracking

Bookmarking a job creates a user-specific application/tracking record with status SAVED.

Supported statuses:
- SAVED
- APPLIED
- ASSESSMENT
- INTERVIEW
- OFFER
- REJECTED
- WITHDRAWN

Users can update their status independently.

A shared Job record must never contain an individual user's application status.

The tracker shows one row per tracked job in a sortable table in the frontend, with the seven statuses as a bar that filters it, search, and a way to change the status of, or remove, several selected rows at once (`docs/DECISIONS.md` W; it replaced the earlier Kanban board).

Users can add personal notes and record relevant application dates.

### 3.7 My Contributions

Users can:
- View jobs they submitted.
- See each job's visibility.
- Edit their own jobs.
- Delete their own jobs.

### 3.8 Dashboard (removed from the app)

Removed by the user on 2026-12-22: the tracker shows the same information and is now the first page after signing in (`docs/DECISIONS.md` AI1). `GET /api/dashboard` still exists. The original requirement:

Display useful summary information:
- Number of saved jobs.
- Number of applications.
- Number of interviews.
- Number of jobs contributed.

Statistics must be derived from actual records.

As built (clarification of the four numbers; the requirement above is unchanged, see `docs/DECISIONS.md` K1-K2): saved = applications with status SAVED; applications = every status except SAVED; interviews = applications whose status is INTERVIEW now (no status history is kept); jobs contributed = the user's own jobs that are not deleted, PUBLIC and PRIVATE. Applications whose job the poster later hid or removed still count, because their cards stay on the tracker.

## 4. V2 — Future Scope

- Communities (section 4.1, built).
- Job matching with resume upload (section 4.2, in progress).
- Explore filters and sorting (section 4.3, built).
- HR contacts (section 4.4, built).
- Skill-gap analysis.
- Notifications: new-job counts for communities (section 4.1, built). Email, push and a notification history are not built.
- Expired job detection.
- Browser extension.
- Company pages.

### 4.1 Communities

A community is a group whose members share jobs that only the group can see.

**Joining.** The admin or a moderator shares an invite link. Opening it lets a signed-in person ask to join; the admin or a moderator approves or declines. The link can be reset. There is no public list of communities.

**Roles.** Each community has exactly one admin, who must hand over the role before leaving.

| | Member | Moderator | Admin |
|---|---|---|---|
| View and bookmark the community's jobs | yes | yes | yes |
| Share their own jobs | if the sharing rule is "everyone" | yes | yes |
| Approve or decline requests, share and reset the invite link, remove members, remove jobs from the community | no | yes | yes |
| Appoint and remove moderators, change settings, hand over, delete the community | no | no | yes |

**Sharing rule.** The admin chooses who may share: everyone (the default), or only the admin and moderators. Changing it does not remove jobs already shared.

**Jobs.**
- Members view the jobs inside the community, most recently shared first, search them and bookmark them. Community jobs are never in Explore.
- Only the person who added a job can put it in a community. One job can be in up to 10 communities.
- Jobs stay in the community when the person who shared them leaves.
- Removing a job from its last community, or deleting that community, makes the job PRIVATE. It is not deleted.
- People who tracked a job they can no longer see keep their own status, notes and dates, as in section 3.6.
- Members never see each other's application status.

**New jobs.** A bubble beside Communities in the sidebar shows how many new jobs there are in total, and each community in the list shows its own number. A job is new when someone else shared it after the person joined and after they last looked at that community's jobs. Opening the community's jobs clears its number; the jobs that were new keep a "New" tag during that visit. Numbers refresh every 30 seconds while the page is visible.

**Picture.** The admin can set, replace and remove a picture for the community (JPG, PNG or WebP). Only members see it. Without one, coloured initials are shown.

Not included: a directory of communities, email or push notifications, a notification history, muting, a combined feed, comments and email invitations.

### 4.2 Job matching

Ranks the jobs a user can see by how well the user meets each job's stated requirements. Plan: `docs/MATCHING_PLAN.md`.

- **Job preferences:** wanted roles, skills, experience, locations and job types, filled in by hand or drafted by AI from an uploaded PDF resume. A draft is saved only after the user confirms it.
- **Match %:** fit to the stated requirements. It is not a prediction of being called, and the interface never says it is. Each match lists the requirements met and missing.
- **Bands:** 80 and over is a strong match, 60 to 79 a good match; lower ones are hidden until asked for. A job that states too few requirements gets no %.
- **Own Gemini key:** resume reading and matching need the user's own key. Preferences can be filled in without one.
- **Privacy:** preferences, resume and matches are visible only to their owner, who can delete them. The resume is stored encrypted.

### 4.3 Explore filters and sorting

Explore lets people narrow PUBLIC jobs without opening each one. Job facts stay free text as the page stated them; the server derives comparable internal values on every write and never exposes them (section AE of `docs/DECISIONS.md`).

- **Website:** a row of buttons above the results (All, LinkedIn, Naukri, Indeed, Internshala, Unstop, Foundit, Glassdoor, Wellfound, Instahyre, Cutshort, Hirist, Others) with counts. Several can be chosen, and a website without jobs is not shown. The tracker and Pending posts have the same buttons.
- **Filters:** department, work mode, experience, location, job type, salary band, stipend band, internship duration, skills, date posted, and hide-closed.
- **Counts:** a filter panel endpoint returns option counts that apply every other active filter and the search term, but not the section's own choice. Chosen options remain visible with count 0.
- **Sorting:** newest first (default) or closing soonest, then jobs without a closing date, then closed jobs.
- **Not included:** role category, education, company type, industry, ratings, logos, adverts, currency conversion, filters on community pages or My Contributions.

### 4.4 HR contacts

Many posts, on LinkedIn above all, give the email address or phone number of HR.

- **Reading:** Gemini extracts these from the page along with the other fields. Only contacts written on the page are kept. The person reviews them before saving and can add or remove them, up to 5 emails and 5 phone numbers for each job.
- **Page:** "HR contacts" lists each company with its emails and phone numbers and the jobs they came from, and can be searched by company.
- **Who sees them:** a contact follows its job. PUBLIC: every signed-in user. COMMUNITY: the members of those communities. PRIVATE: only the person who added the job. When the job is changed or deleted, so are its contacts.
- **Tap to copy:** emails and phone numbers in a job's description, its details and on the page copy when tapped. In descriptions this also works for jobs added earlier.
- Jobs added earlier are not read again; their owner can add contacts by editing them.

Not included: names of HR people, sending email, export and checking that a contact works.

### 4.5 Browser extension and Pending posts

People find jobs while browsing LinkedIn, job boards and company career pages. A browser extension for Chrome and Brave collects them, so that they can be added together later. Designs: `docs/superpowers/specs/2026-12-24-browser-extension-design.md` and `2026-12-26-scan-every-website-design.md`.

- Scanning is off until the person turns it on. It collects posts that offer a job, the jobs in a list, a job's own page, and a company page that describes its jobs. Mail, documents, chats and search results are never scanned.
- The person ticks the posts to send. Until then the list stays in the browser.
- Buttons in the side panel filter the list by website and by role.
- The post's text is sent, so the page does not have to be opened again. Gemini, with the person's own key, sorts the text into fields.
- Results wait on the **Pending posts** page. The person reviews each one, chooses private, public or communities, and posts it. Nothing is visible to others before that.
- A post known not to be public on LinkedIn can only be saved as private.
- The extension never scrolls or clicks, and does not get around a sign-in page or a CAPTCHA.
- Posts that were sent or removed before are hidden, and can be shown again.
- A **Get the extension** page has the download, the steps to install it, and says when it is installed.

## 5. V3 — Future Scope

- Employer accounts.
- Direct employer job posting.
- Advanced analytics.

## 6. Explicitly Out of Scope for V1

- Community management.
- Employer accounts.
- Resume parsing.
- Personalized AI recommendations.
- Real-time WebSocket updates (extraction progress is pushed with Server-Sent Events).
- Complex analytics.

## 7. Product Principles

- User verification is required before an extracted job is published.
- Extraction failure must not prevent manual job submission.
- Users must only manage their own application records.
- Public job data and private user tracking data must remain separate.
- Build the smallest complete version before adding advanced features.
