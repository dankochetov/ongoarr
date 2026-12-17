#!/usr/bin/env bash
# Starts an image without an .env file and checks that Docker reports it healthy, that the page is served, and that the
# service names the missing settings. Usage: scripts/check-image.sh <image>
# CHECK_TIMEOUT_SECONDS (default 60) is the time that the container has to become healthy.
set -euo pipefail

if [[ $# -ne 1 ]]; then
  echo "Usage: $0 <image>" >&2
  exit 1
fi

IMAGE=$1
TIMEOUT_SECONDS=${CHECK_TIMEOUT_SECONDS:-60}
NAME="ongoarr-check-$$"

cleanup() {
  local exit_code=$?
  if [[ ${exit_code} -ne 0 ]]; then
    echo "The check failed. This is the log of the container:" >&2
    docker logs "${NAME}" >&2 || true
  fi
  docker rm --force --volumes "${NAME}" >/dev/null 2>&1 || true
  exit "${exit_code}"
}
trap cleanup EXIT

fail() {
  echo "$1" >&2
  exit 1
}

# Docker picks a free port on the host, so there is no race with other programs.
docker run --detach --name "${NAME}" --publish 127.0.0.1::8080 "${IMAGE}" >/dev/null

deadline=$((SECONDS + TIMEOUT_SECONDS))
until [[ "$(docker inspect --format '{{.State.Health.Status}}' "${NAME}")" == "healthy" ]]; do
  if [[ "$(docker inspect --format '{{.State.Running}}' "${NAME}")" != "true" ]]; then
    fail "The container stopped before it became healthy. Read the log below and fix the cause."
  fi
  if ((SECONDS >= deadline)); then
    fail "The container was not healthy after ${TIMEOUT_SECONDS} seconds. Read the log below, or raise CHECK_TIMEOUT_SECONDS."
  fi
  sleep 1
done

address="http://127.0.0.1:$(docker port "${NAME}" 8080/tcp | head -n 1 | sed 's/.*://')"

curl --silent --show-error --fail "${address}/" | grep --quiet --ignore-case '<!doctype html' \
  || fail "The address ${address}/ did not serve the page. Check that the image holds the built web page."

state=$(curl --silent --show-error --fail "${address}/api/state")
for name in SONARR_API_KEY QBIT_PASSWORD JACKETT_API_KEY; do
  grep --quiet "${name}" <<<"${state}" || fail "The answer of /api/state does not name the missing setting ${name}."
done

echo "The image ${IMAGE} is healthy, serves the page and names the missing settings."
