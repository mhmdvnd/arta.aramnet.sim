#!/usr/bin/env bash
# Copy an image from Docker Hub to the Kubit registry, with a few retries while Kubit is down.
#
# Usage: mirror-to-kubit.sh <kubit-registry> <source-image> <target-image>
# Env:   KUBIT_REGISTRY_USERNAME, KUBIT_REGISTRY_PASSWORD (required)
#        MIRROR_MAX_ATTEMPTS  total tries, the first one included (default 3)
#        MIRROR_DELAYS        wait (seconds) before each retry, space-separated; the last value
#                             repeats if there are more retries than values
#                             (default "600 1200": try, 10 min, try, 20 min, try, then fail)
#        MIRROR_CMD_TIMEOUT   per-command timeout in seconds (default 300)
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

read -r -a DELAYS <<< "${MIRROR_DELAYS:-600 1200}"
MAX_ATTEMPTS="${MIRROR_MAX_ATTEMPTS:-3}"
CMD_TIMEOUT="${MIRROR_CMD_TIMEOUT:-300}"
START=$(date +%s)

mirror_once() {
  printf '%s' "$KUBIT_REGISTRY_PASSWORD" \
    | timeout "$CMD_TIMEOUT" docker login "$REGISTRY" -u "$KUBIT_REGISTRY_USERNAME" --password-stdin \
    && timeout "$CMD_TIMEOUT" docker buildx imagetools create --tag "$TARGET" "$SOURCE"
}

attempt=1
while true; do
  echo "Attempt $attempt of $MAX_ATTEMPTS: $SOURCE -> $TARGET"
  if mirror_once; then
    echo "Mirrored on attempt $attempt."
    exit 0
  fi

  elapsed=$(( $(date +%s) - START ))
  if [ "$attempt" -ge "$MAX_ATTEMPTS" ]; then
    echo "::error::Kubit registry still failing after $attempt attempts in ${elapsed}s; giving up."
    exit 1
  fi

  index=$((attempt - 1))
  if [ "$index" -ge "${#DELAYS[@]}" ]; then
    index=$((${#DELAYS[@]} - 1))
  fi
  delay="${DELAYS[$index]}"
  echo "::warning::Attempt $attempt of $MAX_ATTEMPTS failed; next try in ${delay}s (elapsed ${elapsed}s)."
  sleep "$delay"
  attempt=$((attempt + 1))
done
