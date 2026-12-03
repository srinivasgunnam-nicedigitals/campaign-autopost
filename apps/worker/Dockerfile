# syntax=docker/dockerfile:1
# Background worker image (publishing, AI drafts, email).
# Build from the repo root: docker build -f apps/worker/Dockerfile .

ARG NODE_IMAGE=node:22.23.5-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb

FROM ${NODE_IMAGE} AS build
ENV CI=true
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
# Dev dependencies stay: the worker runs TypeScript source through tsx.
RUN pnpm install --frozen-lockfile --filter "@cap/worker..."
COPY packages/shared packages/shared
COPY packages/db packages/db
COPY packages/core packages/core
COPY apps/worker apps/worker

FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production
# AI drafts for video take frames with ffmpeg.
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*
COPY --from=build /app /app
WORKDIR /app/apps/worker
USER node
CMD ["./node_modules/.bin/tsx", "src/main.ts"]
