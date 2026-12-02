#!/bin/bash
# Build the simulator image and push it to Docker Hub. Used by CI
# (.github/workflows/build-aramnet-sim-dev.yml) and by hand.
#   ./build-and-push.sh <version>
# Test tool: development cluster only, never production.

set -euo pipefail

DOCKER_USERNAME="${DOCKER_USERNAME:-zarrafe}"
SERVICE_NAME="arta-aramnet-sim"
VERSION="${1:-latest}"

echo "Service:  $SERVICE_NAME"
echo "Image:    $DOCKER_USERNAME/$SERVICE_NAME:$VERSION"

if ! docker info > /dev/null 2>&1; then
  echo "Error: Docker is not running" >&2
  exit 1
fi

CACHE_FLAG=""
[ "${NO_CACHE:-}" = "true" ] && CACHE_FLAG="--no-cache"

# The cluster nodes are amd64; better-sqlite3 is compiled inside the image for that platform.
docker build \
  --platform linux/amd64 \
  $CACHE_FLAG \
  -t "$DOCKER_USERNAME/$SERVICE_NAME:$VERSION" \
  .

docker push "$DOCKER_USERNAME/$SERVICE_NAME:$VERSION"

echo "Pushed: $DOCKER_USERNAME/$SERVICE_NAME:$VERSION"
