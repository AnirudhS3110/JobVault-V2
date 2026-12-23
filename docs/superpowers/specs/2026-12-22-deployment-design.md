# Containers and deployment

Status: draft for approval, 2026-12-22. The user approved the approach and the order of work in chat. Nothing here is built.

## Why

JobVault has only run on the user's laptop. It should be online, free or close to it, for the user and a small group (assumed), and on HTTPS so the phone app can be tested. The user wants it inside a private network (VPC) of their own.

**It fails if** anything except the website and `/api` is reachable from the internet, if losing the server loses saved jobs, or if it costs money the user did not agree to.

## Goals

1. One command starts the whole app, the same way on the laptop and on a server.
2. The server size is chosen from measurements.
3. The setup does not depend on one cloud provider.

**Not goals:** several servers, automatic scaling, zero-downtime updates, deploying from GitHub automatically (added later: `docs/DEPLOYMENT.md`), monitoring dashboards, getting around sites that refuse cloud addresses.

## Approaches

| | Approach | Trade-off |
|---|---|---|
| **A (picked)** | **Website, API, worker and Redis on one server** | One address, one command. If the server is down, everything is |
| B | Website on Vercel, the rest on one server | Faster far away. Two deployments, and sign-in needs a shared domain or a proxy |
| C | Free services (Vercel, Render, Upstash) with the worker on the laptop | No server. No private network, and links are read only while the laptop is on |

A changes the agreed stack, which names Vercel for the frontend.

## Design

```
                 One server in the user's VPC
Browser --HTTPS--> Caddy --+-- website files
                           +-- /api --> API ----+
                                                +-- Redis
                 Job sites <-- Worker ----------+
                         API and Worker --TLS--> MongoDB Atlas
```

| Container | Holds | Reachable from |
|---|---|---|
| Caddy | The built website; HTTPS certificates | The internet, ports 80 and 443 |
| API | The Express server, without Chromium or the matching model (it loads neither) | Caddy |
| Worker | The existing image | Nothing connects to it |
| Redis | The queues, kept on disk | API and worker |

**Network, three layers**
- Cloud firewall: 80 and 443 from anywhere, SSH from the user's address only.
- Docker: only Caddy publishes ports. Redis is on a network without internet access. The worker is not on Caddy's network.
- Atlas: accepts the server's fixed address only. Free clusters have no private endpoints or peering.

**One origin.** The website calls `/api` on its own address, as in development. `CLIENT_URL` and `GOOGLE_CALLBACK_URL` use the same host, so the cookie, the CSRF check and `trust proxy = 1` (Caddy is the only proxy) stay as they are. Extraction progress is a stream and must not be buffered or cut before its 5 minutes.

**Settings.** One git-ignored file on the server. Each container gets only what it needs: the worker never sees the Google or session secrets. `AI_KEY_ENCRYPTION_SECRET` must be backed up; without it every user has to save their Gemini key again.

**Safety fix.** The link check refuses private addresses but not `168.63.129.16`, a public-looking address for Azure's internal platform service, which network firewall rules do not cover. It is added to the refused addresses, with a test.

**Backups.** A nightly database dump on the server, the last 7 kept. A restore is tried once before going live.

**Updating.** Pull `main` on the server and build there. This also gives the right image for an Arm server.

## Order of work

1. **Build:** the safety fix, the API image, the Caddy image with the website, and a production compose file. Development and `docker-compose.yml` keep working as now.
2. **Measure on the laptop:** the user signs in and saves a Gemini key; then several links, one resume and one matching run, while memory is recorded for each container. Once without a limit and once with 2 GB for all of them together.
3. **Choose the server:** 2 GB if the limited run finishes everything without a container being killed and with memory to spare for the operating system, otherwise 4 GB. Oracle Always Free if the user has an accepted card, else Azure for Students.
4. **Create the network and server**, then open the same job pages from there before anything else. If the sites refuse the address, the worker moves to the laptop over a private connection; that gets its own short design.
5. **Go live:** address and HTTPS, Google sign-in, Atlas access list, backups, a restart test, and the open phone checks in `docs/DECISIONS.md` AH.
6. **Docs:** `CLAUDE.md` (the Vercel line), `ARCHITECTURE.md`, `DECISIONS.md`, `PROJECT_STATUS.md`, `README.md`, and a deployment guide.

Each step ends with tests, type checks and lint where code changed. Steps 1 and 2 need no cloud account.

## Known before starting

- The worker image is 2 to 2.7 GB and peaked at 800 MB of memory. The API used 130 MB idle and 168 MB after 1,500 health requests (Windows, without Redis).
- Oracle's free servers are Arm. The worker image has never been run on Arm.
- Azure's $100 lasts about 4 months on an always-on 4 GB server (estimate); then the subscription is disabled. The database is on Atlas for that reason.
- Never tested: Atlas, real Google sign-in in production mode, and any job site from a cloud address.

## Calls made here, not by the user

- Caddy, because it gets and renews HTTPS certificates by itself.
- Building on the server instead of using an image registry.
- 7 nightly backups.
- The web address is chosen at step 4. Azure offers a free host name; on Oracle a domain is needed.

## Left to the builder

File layout, image details, container names, security headers for the website (Google profile pictures must still load) and cache rules.
