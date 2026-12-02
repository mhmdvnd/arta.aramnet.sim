# syntax=docker/dockerfile:1
# Test tool: local, and on the development cluster since 2026-11-10 (arta.infra
# apps/arta-aramnet-sim). Never production. Build for linux/amd64.

# better-sqlite3 is a native addon: it needs a toolchain to build, but not to run.
FROM node:26.13.1-bookworm-slim AS deps
WORKDIR /app
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 make g++ ca-certificates \
 && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci

FROM node:26.13.1-bookworm-slim AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

FROM node:26.13.1-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=4200

# The custom server (server.ts, run by tsx) imports src/lib directly, and
# next.config.ts needs TypeScript at runtime, so the whole built tree is carried over.
COPY --from=build /app ./
# Seed kept outside /app/data, which a volume may mount over.
COPY --from=build /app/data/seed.json ./data-seed/seed.json
COPY --from=build /app/data/recorded-session.json ./data-seed/recorded-session.json
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh

EXPOSE 4200
ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
