# Deployment

```
push or merge to main
  -> GitHub Actions: Frontend, Backend, Docker images      any failure stops here
  -> the "production" branch moves to that commit
  -> the server looks at that branch every minute, builds the commit and starts it
       it does not start or does not answer -> the version before it comes back
  -> GitHub Actions waits until the site runs the commit   (once SITE_ADDRESS is set)
```

| File | What it does |
|---|---|
| `.github/workflows/ci-cd.yml` | Lint, type check, tests and build of the client and the server; the images; the release |
| `deploy/setup-server.sh` | Prepares a new Ubuntu server, once |
| `deploy/deploy.sh` | Puts the newest `production` commit online, or goes back |
| `deploy/systemd/` | Runs `deploy.sh` every minute |

A pull request to `main` runs the checks only. Never commit to `production` by hand.

GitHub has no key to the server, and the server's SSH port stays closed to everyone but you. The server reads the public repository; if the repository becomes private, it needs a read-only deploy key.

## First time

1. **Server:** Ubuntu 24.04, 4 GB of memory, a static public address. Open ports 80 and 443 to everyone and 22 to your own address only. A computer at home or behind a shared network has no public address: see "Behind a Cloudflare Tunnel".
2. **Domain:** an `A` record to the server's address.
3. **Atlas:** allow the server's address under Network Access.
4. **Google sign-in:** add `https://<domain>/api/auth/google/callback` as a redirect URI.
5. **Release once:** merge to `main` and wait until the `production` branch exists.
6. **On the server:**
   ```bash
   curl -fsSLO https://raw.githubusercontent.com/AnirudhS3110/JobVault-V2/production/deploy/setup-server.sh
   sudo bash setup-server.sh
   sudo nano /opt/jobvault/deploy/.env
   ```
   With an existing database, `AI_KEY_ENCRYPTION_SECRET` must be the value used until now, or saved Gemini keys cannot be read.
7. **Watch it:** `journalctl -fu jobvault-deploy`
8. **On GitHub:** Settings > Secrets and variables > Actions > Variables, add `SITE_ADDRESS` with the domain, without `https://`.

## Behind a Cloudflare Tunnel

For a server without a public address, such as an old laptop. It connects out to Cloudflare, and visitors reach it through that connection: no port is open to the network. The domain must use Cloudflare's nameservers, and the network must let TCP port 7844 out. Ask whoever runs the network first.

1. In the Cloudflare dashboard, **Networking > Tunnels**: create a tunnel, and copy the token from the command it shows (the long text after `--token`). Do not run that command; JobVault brings its own `cloudflared`.
2. Add a route to the tunnel for a published application: your subdomain and domain, and the service `http://web:8080`. Cloudflare creates the DNS record, so leave out step 2 of "First time".
3. In `/opt/jobvault/deploy/.env`, besides the other settings:
   ```
   COMPOSE_PROFILES=tunnel
   CLOUDFLARE_TUNNEL_TOKEN=<the token>
   WORKER_MEMORY_LIMIT=1500m
   ```
   The last line is for a server with 4 GB of memory. The token lets anyone run the tunnel: keep it out of GitHub and out of messages.
4. For Atlas, allow the public address of the network (`curl https://api.ipify.org` on the server). It can change, and then the app loses its database until the new one is allowed.

Ports 80 and 443 then answer on the server itself only, which is how `deploy.sh` checks a new version. That check does not see whether the tunnel works; GitHub's "Check the live site" does.

Nothing else may use the `web` network's port 8080: the API trusts the visitor's address that arrives there.

## Later

| To | Do |
|---|---|
| See which commit is online | open `https://<domain>/version` |
| See what happened | `journalctl -u jobvault-deploy -n 100` |
| Apply a change of `.env`, or try a failed version again | `sudo bash /opt/jobvault/deploy/deploy.sh --force` |
| Undo a version that works but is wrong | `git revert` it on `main` |
| See whether the tunnel is connected | `docker logs jobvault-live-tunnel-1` |
| Stop automatic updates | `sudo systemctl disable --now jobvault-deploy.timer` |

The browser extension that people download from the site is built with it, for `SITE_ADDRESS`. After a change of the domain, everyone has to download it again.

An update takes the site offline for a few seconds. Going back changes the code only, never the database.

Not here yet: nightly database backups.
