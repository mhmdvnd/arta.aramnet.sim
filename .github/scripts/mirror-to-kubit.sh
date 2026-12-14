#!/usr/bin/env bash
# Copy an image from Docker Hub to the Kubit registry, retrying while Kubit is down.
#
# Usage: mirror-to-kubit.sh <kubit-registry> <source-image> <target-image>
# Env:   KUBIT_REGISTRY_USERNAME, KUBIT_REGISTRY_PASSWORD (required)
#        MIRROR_DELAYS            wait (seconds) before each retry, space-separated;
#                                 the last value repeats until the deadline
#                                 (default "30 60 120 600 1200 1800":
#                                 quick retries, then 10 min, 20 min, then every 30 min)
#        MIRROR_DEADLINE_SECONDS  stop retrying after this long (default 20400 = 5 h 40 min,
#                                 under the 6 h GitHub-hosted job limit)
#        MIRROR_CMD_TIMEOUT       per-command timeout in seconds (default 300)
#
# Each attempt runs both `docker login` and `docker buildx imagetools create`: either one
# can hit the Kubit "TLS handshake timeout". imagetools copies registry-to-registry and
# keeps the same digest, so a retry after a partial copy is safe.
set -euo pipefail

if [ "$#" -ne 3 ]; then
  echo "::error::usage: mirror-to-kubit.sh <kubit-registry> <source-image> <target-image>"
  exit 2
fi
REGISTRY="$1"
SOURCE="$2"
TARGET="$3"

if [ -z "${KUBIT_REGISTRY_USERNAME:-}" ] || [ -z "${KUBIT_REGISTRY_PASSWORD:-}" ]; then
  echo "::error::KUBIT_REGISTRY_USERNAME and KUBIT_REGISTRY_PASSWORD must both be set."
  exit 1
fi

read -r -a DELAYS <<< "${MIRROR_DELAYS:-30 60 120 600 1200 1800}"
DEADLINE_SECONDS="${MIRROR_DEADLINE_SECONDS:-20400}"
CMD_TIMEOUT="${MIRROR_CMD_TIMEOUT:-300}"
START=$(date +%s)

mirror_once() {
  printf '%s' "$KUBIT_REGISTRY_PASSWORD" \
    | timeout "$CMD_TIMEOUT" docker login "$REGISTRY" -u "$KUBIT_REGISTRY_USERNAME" --password-stdin \
    && timeout "$CMD_TIMEOUT" docker buildx imagetools create --tag "$TARGET" "$SOURCE"
}

attempt=1
while true; do
  echo "Attempt $attempt: $SOURCE -> $TARGET"
  if mirror_once; then
    echo "Mirrored on attempt $attempt."
    exit 0
  fi

  index=$((attempt - 1))
  if [ "$index" -ge "${#DELAYS[@]}" ]; then
    index=$((${#DELAYS[@]} - 1))
  fi
  delay="${DELAYS[$index]}"
  elapsed=$(( $(date +%s) - START ))
  if [ $((elapsed + delay)) -ge "$DEADLINE_SECONDS" ]; then
    echo "::error::Kubit registry still failing after $attempt attempts in ${elapsed}s; giving up before the job time limit."
    exit 1
  fi

  echo "::warning::Attempt $attempt failed; next try in ${delay}s (elapsed ${elapsed}s)."
  sleep "$delay"
  attempt=$((attempt + 1))
done
