#!/bin/sh
set -e

# A mounted /app/data hides the image's seed and the recorded price clock.
# store.ts reads data/seed.json on first boot and on «بازنشانی کامل».
# The recorded player reads data/recorded-session.json. Both belong to the
# image (nothing writes them at runtime), so copy them on every start.
# The live state (aramnet-sim.sqlite) stays on the volume and is not touched.
mkdir -p /app/data
echo "[entrypoint] refreshing /app/data/seed.json and recorded-session.json from image"
cp /app/data-seed/seed.json /app/data/seed.json
cp /app/data-seed/recorded-session.json /app/data/recorded-session.json

exec npm run start
