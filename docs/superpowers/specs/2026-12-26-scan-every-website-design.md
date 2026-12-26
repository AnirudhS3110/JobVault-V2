# Scan every website: design

The extension scans LinkedIn only. While the scan is on it must also collect jobs on every other website: job boards such as Naukri, companies' career pages, and posts on other social sites. Collecting stays local; nothing is sent before the person ticks it. Ideas for reading unknown pages come from ScrollCollector (PolyForm Noncommercial 1.0.0; keep its notice in a file that adapts its code).

## What is collected on a website

LinkedIn keeps its own scanner (`content/scanner.ts`), unchanged. Everywhere else `content/web/` finds, in this order:

1. **A job's own page.** The page publishes one schema.org `JobPosting` in JSON-LD (or one whose title matches the page's `h1`), or its address looks like a job's address and the page has an `h1` and job words ("responsibilities", "requirements", "qualifications", "apply", "experience"). Gives a `JOB` with the whole text of the job.
2. **A list of jobs.** Links to jobs, on a board or a career page. Each gives a `JOB` with the title, the address and the text of its card, marked `cutOff: true`: JobVault then opens the job's page, and falls back to the card's text. When the person opens the job, its own page replaces the text (same key, longer text).
3. **Posts.** A post on X, Facebook, Reddit or any page with `article` elements, when `isHiringPost` says that it offers a job. Gives a `POST`.
4. **A company page that describes its jobs in its text.** Only when 1 to 3 found nothing: the address, title or `h1` is about careers or jobs, and `isHiringPost` accepts the page's text. Gives a `PAGE` with that text.

## Contract between the parts

`CollectedPost` (`src/types.ts`) does not change its shape.

| Found | kind | key | url | text | cutOff | linkSource |
|---|---|---|---|---|---|---|
| Job page | `JOB` | `page:<address>` | address | the job's text | from `fitText` | `address` |
| Job in a list | `JOB` | `page:<address>` | address | the card's text | `true` | `element` |
| Post | `POST` | `page:<address>`, or `text:<hash>` without a link | address or null | the post's text | from `fitText` | `element` or `none` |
| Company page | `PAGE` | `page:<address>` | address | the page's text | from `fitText` | `address` |

`<address>` is `jobAddress(url)` / `cleanAddress(url)`: `https:` or `http:` only, no `#`, no tracking parameters. `audience` is `UNKNOWN`. A `JOB` always has a title.

`content/web/web-scanner.ts` exports `createWebScanner(options: ScannerOptions): Scanner` with the types of `content/scanner.ts`. `content/web.ts` is its entry, like `content/feed.ts`; the build writes `web.js`, a classic script.

**Server:** the batch endpoint takes a `JOB` or `POST` from any address that `checkUrl` allows. A LinkedIn address keeps today's stricter rules.

## Where it does not scan

JobVault itself, and pages that hold private messages or documents: Gmail, Google Docs and Drive, Outlook, Yahoo Mail, Proton Mail, WhatsApp, Telegram, Messenger, Discord, Slack and Teams. Also Google, Bing and DuckDuckGo result pages, ChatGPT, Gemini and Claude, whose text only talks about jobs. Pages inside other pages (iframes) are read only when they come from a known job system such as Greenhouse, because companies show their jobs that way.

## Permission

`https://*/*` and `http://*/*` replace the LinkedIn and JobVault host permissions. The extension may then see the address of every page, so `activeTab` and the "click the icon first" step for **Add this page** go away.

## Limits

- A job board can refuse JobVault's own browser. The card's text is then all there is, unless the person opens the job first.
- Nothing scrolls, clicks or signs in, and nothing gets around a sign-in page or a CAPTCHA.
