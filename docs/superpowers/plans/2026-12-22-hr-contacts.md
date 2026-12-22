# HR contacts: implementation plan

**Goal:** Gemini extracts HR emails and phone numbers; they live on the job, are listed per company on a new page, and can be copied with a tap.

**Spec:** `docs/superpowers/specs/2026-12-22-hr-contacts-design.md`

**Execution:** Task 1 (`server/`) and Task 2 (`client/`) run in parallel against the contract below, one DeepSeek V4.1 Flash subagent each. The orchestrator does Task 3 and commits.

## Global constraints

- No new dependencies. Strict TypeScript, no `any`. Zod for every external input and every response.
- Do not open `server/.env`. Do not commit. Task 1 touches only `server/`, Task 2 only `client/`.
- Test first. Finish with the package's full test, typecheck, lint and build commands.
- Follow the surrounding files. Test data uses `example.com`-style domains and made-up numbers only.
- Never log a contact.

## API contract

**Job fields** `contactEmails: string[]` and `contactPhones: string[]`:

- Accepted by `POST /api/jobs` and `POST /api/extractions/:id/confirm` (default `[]`) and `PATCH /api/jobs/:id` (replaces the whole list).
- Emails: valid, trimmed, lower-cased, at most 254 characters, at most 5, duplicates removed.
- Phones: trimmed, inner whitespace collapsed, at most 30 characters, only digits, spaces and `+ ( ) - .`, `+` only first, 7 to 15 digits, at most 5, duplicates by digits removed (the first stays). Kept as written otherwise.
- Returned with every job object, `[]` for older jobs. `extractedData` of an extraction task has both too; tasks stored earlier lack them, so clients treat them as optional.

**`GET /api/contacts`** (session). Query: `q` (optional, trimmed, max 100, matches part of the company name, ignoring case, literally), `page` (default 1), `limit` (1-50, default 20). Answer:

```json
{
  "companies": [
    {
      "company": "Acme Technologies",
      "emails": ["careers@acme.example"],
      "phones": ["+91 98765 43210"],
      "jobs": [{ "id": "...", "title": "Backend Engineer", "visibility": "COMMUNITY", "communities": [{ "id": "...", "name": "Batch 2027" }] }],
      "jobCount": 4
    }
  ],
  "pagination": { "page": 1, "limit": 20, "total": 1, "totalPages": 1 }
}
```

- Built from non-deleted jobs the caller can see that have at least one contact. Companies are the same when their names match ignoring case and repeated whitespace; the name shown is from the newest job. Order: company name, ignoring case.
- `emails` and `phones` come from all those jobs, newest job first, without duplicates (phones by digits). `jobs` holds the 3 newest; `jobCount` counts all.
- `communities` follows the job object's rule: only those the caller may see. `total` counts companies.

## Task 1: Server

**Files:** modify `modules/jobs/{job.model,jobs.validation,jobs.service}.ts`, `modules/extraction/{extraction.data,gemini.prompt,gemini.answer,page-links,read-job-page,job-data,linkedin-extractor,extractors}.ts`, `app.ts`; create `modules/jobs/job-contacts.ts` (limits, schemas, normalising, shared by jobs and extraction), `modules/contacts/contacts.{routes,controller,service,validation}.ts`, `modules/contacts/contacts.routes.test.ts`. All under `server/src`.

1. **Job fields** as in the contract. `requireCreator`, facets, matching content, embedding text and keyword search do not change and must not contain contacts.
2. **Prompt.** Two list fields, copied exactly: emails and phone or WhatsApp numbers a candidate can use to apply or to reach the recruiter or HR for this job. Not customer support, privacy, press, accommodation-request or fraud-warning contacts, not a number that is a job ID, date, pay or pin code, and never one with characters added, such as a country code the page does not show. `[]` when there are none.
3. **Check** in `gemini.answer.ts` against the whole content including `Link:` lines, value by value, a bad one dropped and noted in `dropped`:
   - An email is kept only if it is one of the whole emails on the page, compared through `comparable` of `gemini.grounding.ts` (export it), so styled letters work. `hr@acme.com` is not on a page that only has `chr@acme.com` or `hr@acme.com.au`.
   - A phone is kept only if its digits appear in order on one line, with at most 3 separator characters (space, no-break space, `( ) . -`) between two digits, and no digit directly before or after.
   - Over 5: the first 5 stay.
4. **Hidden addresses.** `mailto:` and `tel:` links inside the part of the page already used for links give `Link: <label> -> mailto:<address>` / `tel:<number>`: without the query, decoded safely (a bad escape is skipped), only when the text does not already show it, at most 5. For LinkedIn too. They must not become an `applicationUrl`, and words in them still support no other field.
5. **Draft.** `buildDraft` copies the lists when not empty and marks `usedAi`. No regular-expression fallback when Gemini did not answer.
6. **`GET /api/contacts`.** `contacts.service.ts` uses the one visibility rule of the Jobs service (export what it needs; do not write a second rule). Page and count companies in MongoDB; merging a page's contacts may be in code. Escape `q`.

**Tests must cover:** validation of each limit, bad values, duplicates, default and replace on PATCH, `[]` for old jobs; prompt mentions both fields; the grounding cases above plus styled letters, a number split by spaces, brackets or dashes, an added country code, an invented email, an email only in a `mailto:` line, a wrong type (string instead of list) without losing other fields, over 5; a LinkedIn post with both; matching and embedding text contain no contact given only in the contact fields; contacts endpoint: 401; public seen by anyone, community only by active members (not pending, not after leaving), private only by the poster; gone after delete, after made private and after being taken out of the community; a person who sees only one of a company's two jobs gets only that job's contacts, title and count; grouping, name from the newest job, duplicate phones written differently, 3 jobs with the full count, order, paging and total, `q` with regular-expression characters.

## Task 2: Client

**Files:** modify `features/jobs/{job-schemas,job-form-schema,job-form-values,job-form-copy,job-limits,job-form,job-facts,job-detail-page}.ts(x)`, `features/extraction/{extraction-schemas,draft-values,job-payload}.ts`, the edit-job payload, `components/shared/linked-text.tsx`, `layouts/nav-items.ts`, `app/routes.tsx`; create `components/shared/copy-button.tsx`, `lib/contacts-in-text.ts`, `features/contacts/{contacts-api,contacts-copy,contacts-page,use-contacts}.ts(x)`, `test/contacts-handlers.ts`, and tests beside them. All under `client/src`.

1. **Schemas.** Both fields on the job schema with `default([])`; optional in `extractedData`. Form values hold `string[]`, with the contract's limits and messages next to the field, including server errors for them.
2. **Form.** "HR emails" and "HR phone numbers" as `TagInput`s near the description. A phone number contains spaces, so a space must not end it. Help text: "Everyone who can see this job will see these. Leave them out if HR did not share them for applicants." Extracted values arrive filled in.
3. **`CopyButton({ value, variant: 'inline' | 'chip' })`**: a real `button`, named "Copy <value>", showing the value and a copy icon; after a copy it shows a tick and "Copied" for 2 seconds without moving the text around it (in `inline`, only the icon changes) and says so to screen readers. When the clipboard is refused, a toast says so. Copies the text as shown.
4. **`contactsInText(text, knownPhones)`** returns `{ index, value, kind: 'email' | 'phone' }[]`. Emails by pattern, without a full stop that ends the sentence. A phone is one of `knownPhones` as written, or a number with `+` and 8-15 digits, or an Indian mobile number (10 digits starting with 6-9, optionally after 0 or 91), with spaces, dashes, dots or brackets between digits. Not part of a longer number, word, web address or email, and not an amount after a currency sign or `Rs`/`INR`. `LinkedText` takes optional `phones` and draws web addresses as today, and contacts as `inline` copy buttons. Only the job description uses it that way.
5. **Job page.** Description with copy buttons; "HR contact" in `JobFacts` with `chip` buttons, when there are any.
6. **HR contacts page** at `/contacts`, nav item "HR contacts" after Communities, as in the mockup. `q` and `page` live in the URL like Explore's, using the shared search bar if its label can be set. Each row: company; "From <job link>, <job link>" and "+N more"; "Only you" for private jobs, the community names for community jobs, nothing for public; contacts as `chip` buttons. Query key `['contacts', ...]`, `staleTime: 0`, previous page kept while loading. Loading, error, empty ("No HR contacts yet"), nothing-matched and page-beyond-end states like the other lists. Back link from a job opened here returns here.

**Tests must cover:** the patterns, positive and negative (year ranges, pay, pin codes, job IDs, a number inside a web address, an email at the end of a sentence, two numbers separated by a slash); copy success, failure and the return to normal; extracted contacts in the review form and in the confirm body; editing and emptying them; invalid email and phone messages; page rows, search, paging, every state, labels per visibility; axe on the new page; route title and nav.

## Task 3: Review, documents and verification (orchestrator)

- Review both diffs, rerun every check, run the real app in a browser, look at light, dark and phone widths.
- Update PRD, API, DATABASE, DECISIONS (new section AG), and README: Features, plus the outdated lines about notifications.
- Commit server, client and documents separately.
