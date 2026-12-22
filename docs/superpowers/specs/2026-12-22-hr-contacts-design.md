# HR contacts from job posts

Approved by the user in chat on 2026-12-22, with a mockup.

**Why:** many jobs are added from LinkedIn posts that give the HR's email or phone number. People should reach HR directly without searching old posts.

## What people see

- When a link is read, Gemini also returns the emails and phone numbers for applying or for contacting the recruiter. Support, privacy, press and fraud-warning contacts are skipped.
- The job form has "HR emails" and "HR phone numbers", filled in from the page, to correct, add to or empty before saving. It says that everyone who can see the job will see them. Jobs typed by hand have the same fields.
- A new page, **HR contacts**, lists companies by name with their contacts, search by company, tap to copy, and links to the jobs they came from. The same contact in several jobs of a company appears once.
- In every job description, also of existing jobs, tapping an email or phone number copies it.
- The job page also shows the job's contacts with its other facts, because a contact typed by hand may not be in the description.

## Who sees a contact

Exactly those who can see its job: every signed-in user for PUBLIC, members for COMMUNITY, only the poster for PRIVATE.

## Approaches

- **Stored on the job, page built from the jobs the person can see (chosen).** A job made private or deleted takes its contacts with it at once.
- A separate contacts collection. Rejected: it can disagree with the jobs and leak a private number.
- Finding contacts by pattern only, without Gemini. Rejected: it cannot tell a recruiter from a support address.

## Decisions

- A value must be on the page: emails compared whole ignoring case, phone numbers by their digits. Anything else is dropped. "hr [at] acme.com" is not accepted.
- An address behind words such as "Email HR" (`mailto:`, `tel:`) is given to Gemini as a `Link:` line, like application links.
- At most 5 emails and 5 phone numbers per job.
- Contacts are never sent to job matching, embeddings or keyword search.

## Not included

HR names, sending email from JobVault, exporting, and reading existing jobs again.
