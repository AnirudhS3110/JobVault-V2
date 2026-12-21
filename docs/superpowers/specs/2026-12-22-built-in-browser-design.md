# Opening job pages without the Crawl4AI container

Status: asked for by the user on 2026-12-22 ("cut down on 8 GB"). Replaces the draft `2026-12-22-browser-fallback-design.md`, which was written against the older code.

## What Crawl4AI does for us

With the settings we send, nothing secret. It is open source, so this was read in its code and then tested one difference at a time.

| What it does | Why pages open |
|---|---|
| Runs full Chromium, with an ordinary Chrome name | Our Playwright reader says `JobVaultBot/1.0`, and Playwright's small headless shell adds `HeadlessChrome` to a header. Unstop, Naukri and Foundit refuse those |
| Lets the browser request the page itself | Our reader fetches it with Node first. Foundit refuses that |
| Waits 3 seconds, and we ask again after 8 | Pages built by scripts are empty at first |
| Uses the same IP address as we do | So the network plays no part |

## Measured with a throwaway version, 2026-12-22, home connection, through our guarded proxy

| | Built-in Chromium | Crawl4AI |
|---|---|---|
| 24 job and career pages | 23 opened (Himalayas refused, Cloudflare) | the same 23 |
| 2 Foundit job pages | refused, after many test loads that evening | refused at the same time |
| LinkedIn, 4 jobs, one load each | 2, the others HTTP 429 | 2 showed the job, but all 4 came with status 429, so the app refuses them |
| LinkedIn, 5 jobs, one retry after 6 seconds | 5 | not tried |
| Time for one page | 2 to 7 seconds | 3 to 9 seconds |
| Downloaded for one page | 1 to 3 MB | not measured |
| Disk | one Chromium, about 420 MB on Linux (the worker already needs one of 280 MB) | 8.32 GB as Docker counts it |

**Never tested:** a cloud host. Sites may treat its address more strictly, whichever reader is used.

## Design

**One reader at a time, chosen by a setting.** No first and second try any more.

| | `CHROME_READER_ENABLED=true` | `false` (default) |
|---|---|---|
| Name | ordinary Chrome, with the real Chromium version and platform | `JobVaultBot/1.0` |
| `robots.txt` | not consulted (user's decision, `DECISIONS.md` Y2) | obeyed |
| Page and redirects | requested by the browser, through the guarded proxy | followed by our code, hop by hop |
| LinkedIn | when `LINKEDIN_EXTRACTION_ENABLED` | refused |

- **One Chromium.** Both readers use full Chromium in one shared process. It starts with the first page and closes after 5 minutes without work, to free memory. Every page gets a fresh context and its own proxy.
- **Safety gets stronger than with the container.** Every connection goes through our guarded proxy: public addresses only, blocked domains, ports, 15 MB for one task. For a LinkedIn task the proxy admits `linkedin.com`, and for no other task.
- **Waiting for the page, not for a clock.** Done when the page shows at least 500 characters that have not changed for 1 second, at the earliest 1.5 seconds and at the latest 11 seconds after the page has loaded. A page that answers 4xx or 5xx is not waited for.
- **Jobs in a frame.** When the page itself shows under 500 characters, the text of its frames is added. Some career systems put the whole job in one.
- **HTTP 429 means "try later".** One more try, after the time the site asks for if that is 10 seconds or less, otherwise after 6 seconds. Never for another refusal.
- **Not used:** stealth patches, hiding that the browser is automated, proxies, cookies, sign-ins, CAPTCHA solving. As before, pages behind a bot check cannot be read, and the user is told so.

**Known gap:** text inside shadow DOM is not read. Crawl4AI could, but no page tested needed it.

**Removed:** the Crawl4AI fetcher, its tests, its settings and its compose service.

## Done means

- The 24 pages and the LinkedIn jobs open as in the table above, with the finished code.
- A page cannot make the browser reach a private address, checked with a local test server.
- The scores in `server/evaluation/extraction/README.md` do not change: what is done with the HTML is untouched.
