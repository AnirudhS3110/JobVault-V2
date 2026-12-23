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

1. **Server:** Ubuntu 24.04, 4 GB of memory, a static public address. Open ports 80 and 443 to everyone and 22 to your own address only.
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

## Later

| To | Do |
|---|---|
| See which commit is online | open `https://<domain>/version` |
| See what happened | `journalctl -u jobvault-deploy -n 100` |
| Apply a change of `.env`, or try a failed version again | `sudo bash /opt/jobvault/deploy/deploy.sh --force` |
| Undo a version that works but is wrong | `git revert` it on `main` |
| Stop automatic updates | `sudo systemctl disable --now jobvault-deploy.timer` |

The browser extension that people download from the site is built with it, for `SITE_ADDRESS`. After a change of the domain, everyone has to download it again.

An update takes the site offline for a few seconds. Going back changes the code only, never the database.

Not here yet: nightly database backups.
