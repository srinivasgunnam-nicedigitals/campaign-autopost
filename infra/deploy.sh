#!/usr/bin/env bash
# Deploys one release on the VPS. GitHub Actions copies this file and docker-compose.prod.yml
# into DEPLOY_PATH and runs it over SSH after the images for that commit are in the registry.
# It can also be run by hand from DEPLOY_PATH, e.g. to roll back:
#   ./deploy.sh <commit-sha>
#
# Steps: pull the images, start the data services, run migrations, start the app, then wait
# until the API, web app and worker are healthy. If they are not, the last good release is
# started again (migrations are never undone: they are append-only, so an older release still
# runs on a newer schema) and the script exits non-zero so the GitHub run fails.
#
# It prints no setting values. .env.production lives only in DEPLOY_PATH.
set -euo pipefail
cd "$(dirname "$0")"

readonly WAIT_SECONDS=300
readonly KEEP_RELEASES=3
readonly CHECKED=(api web worker)

tag="${1:-}"
if [[ ! "$tag" =~ ^[0-9a-f]{7,40}$ ]]; then
  echo "usage: deploy.sh <commit sha>" >&2
  exit 2
fi
if [[ ! -f .env.production ]]; then
  echo "deploy: .env.production is missing in $(pwd)" >&2
  exit 2
fi

# One deploy at a time, whether from GitHub or by hand.
exec 9>.deploy.lock
if ! flock -n 9; then
  echo "deploy: another deploy is running" >&2
  exit 1
fi

dc() {
  local release="$1"
  shift
  IMAGE_TAG="$release" docker compose -f docker-compose.prod.yml --env-file .env.production "$@"
}

# Prints each checked service's health; returns 0 once all are healthy, 1 on timeout or when one
# is unhealthy or has stopped.
wait_healthy() {
  local release="$1" deadline=$((SECONDS + WAIT_SECONDS)) svc id state all
  while ((SECONDS < deadline)); do
    all=1
    for svc in "${CHECKED[@]}"; do
      id="$(dc "$release" ps -q "$svc" 2>/dev/null || true)"
      if [[ -z "$id" ]]; then
        state=missing
      else
        state="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$id")"
      fi
      case "$state" in
        healthy) ;;
        starting | running | missing) all=0 ;;
        *)
          echo "deploy: $svc is $state" >&2
          return 1
          ;;
      esac
    done
    if ((all)); then
      return 0
    fi
    sleep 5
  done
  echo "deploy: not healthy after ${WAIT_SECONDS}s" >&2
  return 1
}

release() {
  local release="$1"
  echo "deploy: pulling $release"
  dc "$release" --profile tools pull --quiet || return 1
  dc "$release" up -d --no-build postgres redis minio || return 1
  echo "deploy: migrating"
  dc "$release" run --rm migrate || return 1
  echo "deploy: starting"
  dc "$release" up -d --no-build --remove-orphans || return 1
  wait_healthy "$release"
}

# Removes this app's images except the newest releases, never another app's.
prune() {
  local keep repo t
  keep="$(tail -n "$KEEP_RELEASES" .deployed-history)"
  while read -r repo; do
    while read -r t; do
      if [[ -n "$t" ]] && ! grep -qx "$t" <<<"$keep"; then
        docker image rm "$repo:$t" >/dev/null 2>&1 || true
      fi
    done < <(docker image ls "$repo" --format '{{.Tag}}')
  done < <(dc "$tag" --profile tools config --images | sed "s/:$tag\$//" | grep -E '/(web|api|worker|backup)$' | sort -u)
}

previous="$(cat .deployed-tag 2>/dev/null || true)"

if release "$tag"; then
  echo "$tag" >.deployed-tag
  echo "$tag" >>.deployed-history
  prune
  echo "deployed $tag"
  exit 0
fi

echo "deploy: $tag failed; last log lines:" >&2
dc "$tag" logs --no-color --tail 50 "${CHECKED[@]}" bucket-init >&2 || true

if [[ -n "$previous" && "$previous" != "$tag" ]]; then
  echo "deploy: starting the previous release $previous again" >&2
  if release "$previous"; then
    echo "deploy: rolled back to $previous" >&2
  else
    echo "deploy: the previous release did not come back healthy either" >&2
  fi
fi
exit 1
