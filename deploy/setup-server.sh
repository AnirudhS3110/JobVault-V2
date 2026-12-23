#!/usr/bin/env bash
# Prepares a new Ubuntu server, once: swap, Docker, the code in /opt/jobvault, and the timer that puts
# new versions online. Safe to run again. From the server:
#
#   curl -fsSLO https://raw.githubusercontent.com/AnirudhS3110/JobVault-V2/production/deploy/setup-server.sh
#   sudo bash setup-server.sh
#
# Then fill in /opt/jobvault/deploy/.env. The site comes online by itself after that.

set -euo pipefail

REPOSITORY=${REPOSITORY:-https://github.com/AnirudhS3110/JobVault-V2.git}
APP=/opt/jobvault

[ "$(id -u)" = 0 ] || { echo "Run this with sudo."; exit 1; }

# Images are built here while the app runs, which can need more memory than a small server has.
if [ -z "$(swapon --show --noheadings)" ]; then
  fallocate -l 4G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile >/dev/null
  swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >>/etc/fstab
fi

export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get install -qy ca-certificates curl git
if ! docker compose version >/dev/null 2>&1; then
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  . /etc/os-release
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $VERSION_CODENAME stable" \
    >/etc/apt/sources.list.d/docker.list
  apt-get update -q
  apt-get install -qy docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi

[ -d "$APP/.git" ] || git clone --branch production "$REPOSITORY" "$APP"
if [ ! -f "$APP/deploy/.env" ]; then
  install -m 600 "$APP/deploy/.env.example" "$APP/deploy/.env"
fi

install -m 644 "$APP"/deploy/systemd/jobvault-deploy.{service,timer} /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now jobvault-deploy.timer

echo
echo "Ready. Now fill in the settings:  sudo nano $APP/deploy/.env"
echo "Then watch the first deployment:  journalctl -fu jobvault-deploy"
