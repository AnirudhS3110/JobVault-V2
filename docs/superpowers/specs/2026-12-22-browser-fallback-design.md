# Reading refused job pages without Crawl4AI

Status: draft for approval, 2026-12-22. Nothing here is built.

## Why

Crawl4AI is only used to read pages our own reader cannot. Its image is a 2.3 GB download, about 6 GB unpacked, and its docs ask for 4 GB of RAM. That is too much to deploy for one feature.

It has no special technique at the settings we use. Both readers leave from the same public IP address, without a proxy. Ours is refused because of what it sends. One thing was changed at a time, on 2026-12-22, from a home connection:

| What the site sees | Refused by (HTTP 403) |
|---|---|
| The name `JobVaultBot/1.0` | Unstop, Naukri, Foundit |
| `HeadlessChrome` in the `sec-ch-ua` header, which Playwright's headless shell sends even with another user agent | Naukri, Foundit |
| The main page requested by Node (`route.fetch`) instead of by Chromium | Foundit |

Crawl4AI runs full Chromium with an ordinary Chrome user agent, and the browser makes its own requests. The same recipe in a small Linux container gave:

| | Result |
|---|---|
| 11 job pages Crawl4AI had opened before | 11 opened |
| LinkedIn job pages | 5 of 8 loads opened, the rest HTTP 429. Crawl4AI so far: 9 of 13 |
| Himalayas (Cloudflare) | refused, as with Crawl4AI |
| Size with Node, Chromium and system libraries | about 1 GB unpacked |
| Peak memory, one page at a time | about 545 MB |

These runs did not use the guarded proxy, except on Naukri and Foundit (Windows). **Never tested: a cloud host**, whose IP address sites may treat more strictly.

## Goals

1. Read every page Crawl4AI reads for us today, LinkedIn included.
2. No extra container, token or service.
3. Safety checks at least as strong as today's.

**Not goals:** reading any website whatsoever; stealth patches, paid or rotating proxies, sign-ins, saved cookies, CAPTCHA solving (`DECISIONS.md` Y3 stays); changing how fields are extracted; a worker Dockerfile (next piece of work, once a host is chosen).

**It fails if** a page Crawl4AI opened no longer opens, or a page can make the browser reach a private address.

## Approaches

| | Approach | Trade-off |
|---|---|---|
| **A** | **Full Chromium inside our worker** | One browser of about 420 MB, no second service |
| B | Keep the smaller headless shell and overwrite its `sec-ch-ua` header | About 140 MB smaller, but it depends on a faked header that has to be kept right by hand |
| C | A slimmer Crawl4AI image | Still a second service with Python and its own browser |

**Proposed: A.** The user asked for the same technique at low storage (2026-12-22).

## Design

**Two tries, as today.**

| | First try | Second try |
|---|---|---|
| Name | `JobVaultBot/1.0` | Ordinary Chrome, with the real Chromium version |
| `robots.txt` | Respected | Not consulted (`DECISIONS.md` Y2) |
| Main page and redirects | Followed by our code, hop by hop | Requested and followed by the browser |
| LinkedIn | Never | Job and post pages, when switched on |

The rules for when the second try runs do not change, and it still runs once.

**One browser.** Full Chromium replaces the headless shell for both tries, in one shared process. Each page gets its own fresh context and its own guarded proxy.

**Safety on the second try**
- All traffic goes through our guarded proxy: public addresses only, blocked domains, allowed ports and the download limit, on every connection. Crawl4AI applies only its own address check to redirects and page resources.
- The page address is checked before opening and the final address after, as now.
- Not checked per redirect: `robots.txt` (not used here) and our limit of 5 redirects. Chromium has its own limit.
- **LinkedIn needs one new proxy option.** The proxy blocks `linkedin.com` today, and it sees only host names, so the existing page rule cannot be reused there. The option admits LinkedIn's own hosts for one LinkedIn task. It is off for every other task, and `EXTRACTION_BLOCKED_DOMAINS` still wins.

**Settings**

| Now | After |
|---|---|
| `CRAWL4AI_ENABLED` | `BROWSER_FALLBACK_ENABLED`, off by default |
| `CRAWL4AI_URL`, `CRAWL4AI_API_TOKEN`, `CRAWL4AI_TIMEOUT_MS` | removed; the existing page timeouts apply |
| `LINKEDIN_EXTRACTION_ENABLED` | kept; needs `BROWSER_FALLBACK_ENABLED` |

**HTTP 429 from LinkedIn** ends the task as today, and the user can try again or enter the job by hand. An automatic retry is left out: the refused pages opened some minutes later, and it is not known whether a short wait helps.

## Order of work

1. **New reader**, next to Crawl4AI, tests first. Local test server: the user agent sent, no `HeadlessChrome`, a redirect to a private address refused, LinkedIn hosts refused unless the option is on.
2. **Switch the worker over** and rename the settings. Check with the 11 pages and a few LinkedIn pages, this time through the proxy.
3. **Remove Crawl4AI:** fetcher, tests, compose service, settings.
4. **Docs:** a new `DECISIONS.md` section replacing Y1 and Y5, plus `ARCHITECTURE.md`, `API.md`, `README.md`, `PROJECT_STATUS.md` and the diagram.

Each step ends with tests, type checks and lint. Step 3 starts only if step 2 opens the same pages.

**Branch:** from `feat/job-matching`, because the worker file and the docs differ there from `main`.

## Left to the builder

File layout, helper names and log wording.
