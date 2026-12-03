# syntax=docker/dockerfile:1
# Next.js dashboard image.
# Build from the repo root: docker build -f apps/web/Dockerfile --build-arg API_INTERNAL_URL=http://api:4000 .

ARG NODE_IMAGE=node:22.23.5-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb

FROM ${NODE_IMAGE} AS build
ENV CI=true NEXT_TELEMETRY_DISABLED=1
RUN npm install -g pnpm@9.12.0 && npm cache clean --force
WORKDIR /app
# Every workspace manifest is copied so the lockfile's importers all resolve.
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/worker/package.json apps/worker/
COPY packages/db/package.json packages/db/
COPY packages/core/package.json packages/core/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile --filter "@cap/web..."
COPY packages/shared packages/shared
COPY packages/db packages/db
COPY apps/web apps/web
# next.config.ts reads API_INTERNAL_URL while building: the /api rewrite is serialised into
# .next/routes-manifest.json, so a runtime-only value would be ignored by the rewrite.
ARG API_INTERNAL_URL
RUN test -n "$API_INTERNAL_URL" || (echo "build arg API_INTERNAL_URL is required" >&2 && exit 1)
ENV API_INTERNAL_URL=${API_INTERNAL_URL}
RUN pnpm --filter @cap/web build

FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0
COPY --from=build /app /app
# Next writes its runtime cache (images, fetch cache) under .next/cache; everything else stays
# root-owned and read-only to the app user.
RUN mkdir -p /app/apps/web/.next/cache && chown -R node:node /app/apps/web/.next/cache
WORKDIR /app/apps/web
USER node
EXPOSE 3000
CMD ["./node_modules/.bin/next", "start", "--port", "3000"]
