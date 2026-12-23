#!/usr/bin/env bash
# Puts the newest commit of the production branch online. The jobvault-deploy timer runs this every
# minute; it does nothing when there is nothing new.
#
#   sudo systemctl start jobvault-deploy          now, instead of within a minute
#   sudo bash /opt/jobvault/deploy/deploy.sh --force   again, also a commit that failed or already runs
#   journalctl -u jobvault-deploy                 what happened
#
# A version that does not start or does not answer is replaced by the one before it, and is not tried
# again until there is a new commit. The database is not part of this: nothing here changes it back.

set -euo pipefail

BRANCH=production

compose() { APP_VERSION=$1 docker compose -f deploy/compose.yml "${@:2}"; }

read_state() { cat "$state/$1" 2>/dev/null || true; }

# Name, state and number of restarts of every container.
containers() {
  compose "$1" ps -aq | xargs docker inspect -f '{{.Name}} {{.State.Status}} {{.RestartCount}}' | sort
}

# True when the site answers through Caddy and no container is down or restarting.
healthy() {
  local version=$1 before after
  for _ in $(seq 1 "${HEALTH_ATTEMPTS:-36}"); do
    # Straight to this machine, without checking the certificate: DNS and certificates are not something
    # an older version would repair. GitHub checks the site from outside.
    if [ "$(curl -ksS --max-time 5 --resolve "$site:443:127.0.0.1" "https://$site/version" 2>/dev/null)" = "$version" ] &&
      curl -fksS --max-time 5 --resolve "$site:443:127.0.0.1" "https://$site/api/health" >/dev/null 2>&1; then
      # A container that cannot start keeps restarting; give it a moment to show that.
      before=$(containers "$version")
      sleep "${SETTLE_SECONDS:-15}"
      after=$(containers "$version")
      if [ "$before" != "$after" ] || grep -qv ' running ' <<<"$after"; then
        echo "A container does not stay up:"
        echo "$after"
        return 1
      fi
      return 0
    fi
    sleep 5
  done
  echo "The site did not answer."
  return 1
}

remove_old_images() {
  local image
  docker images --format '{{.Repository}}:{{.Tag}}' | { grep -E '^jobvault-(web|api|worker):' || true; } |
    while read -r image; do
      case ${image#*:} in
        "$1" | "$2") ;;
        *) docker rmi "$image" >/dev/null || true ;;
      esac
    done
  docker image prune -f >/dev/null
  docker builder prune -f --filter until=168h >/dev/null
}

main() {
  cd "$(dirname "$(readlink -f "$0")")/.."
  state=$(git rev-parse --absolute-git-dir)/deploy-state
  mkdir -p "$state"

  # Never two at once.
  exec 9>"$state/lock"
  flock -n 9 || { echo "Another deployment is running."; exit 0; }

  git fetch --quiet origin "$BRANCH"
  local target current
  target=$(git rev-parse FETCH_HEAD)
  current=$(read_state current)
  if [ "${1:-}" != --force ] && { [ "$target" = "$current" ] || [ "$target" = "$(read_state failed)" ]; }; then
    exit 0
  fi

  site=$(sed -n 's/^SITE_ADDRESS=//p' deploy/.env 2>/dev/null | tail -1 | tr -d "\"'\r")
  if [ -z "$site" ] || [ "$site" = jobvault.example.com ]; then
    echo "Fill in deploy/.env first."
    exit 1
  fi

  echo "Deploying $target (now: ${current:-nothing})"
  git checkout --quiet --detach "$target"

  # Old containers keep serving during the build.
  if compose "$target" config --quiet && compose "$target" build &&
    compose "$target" up -d --remove-orphans && healthy "$target"; then
    echo "$target" >"$state/current"
    rm -f "$state/failed"
    # Deploying the same commit again must not cost the version to go back to.
    [ "$target" = "$current" ] || echo "$current" >"$state/previous"
    remove_old_images "$target" "$(read_state previous)"
    echo "Online: $target"
    exit 0
  fi

  echo "FAILED: $target"
  compose "$target" logs --tail 40 api worker web || true
  echo "$target" >"$state/failed"
  if [ -n "$current" ] && [ "$current" != "$target" ]; then
    echo "Going back to $current"
    git checkout --quiet --detach "$current"
    compose "$current" up -d --no-build --remove-orphans
    healthy "$current" && echo "Back online: $current"
  fi
  exit 1
}

# In a function that exits, so that bash never reads on in this file after a checkout replaced it.
main "$@"
