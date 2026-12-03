# syntax=docker/dockerfile:1
# API image; also runs the one-shot `migrate` service and the owner:create CLI.
# Build from the repo root: docker build -f apps/api/Dockerfile .

ARG NODE_IMAGE=node:22.23.5-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb

FROM ${NODE_IMAGE} AS build
ENV CI=true
RUN npm install -g pnpm@9.12.0 && npm cache clean --force
WORKDIR /app
# Manifests first so the dependency layer is reused until a manifest or the lockfile changes.
# Every workspace manifest is copied so the lockfile's importers all resolve.
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/worker/package.json apps/worker/
COPY packages/db/package.json packages/db/
COPY packages/core/package.json packages/core/
COPY packages/shared/package.json packages/shared/
# Dev dependencies stay: the services run TypeScript source through tsx, and migrate needs it too.
RUN pnpm install --frozen-lockfile --filter "@cap/api..."
COPY packages/shared packages/shared
COPY packages/db packages/db
COPY packages/core packages/core
COPY apps/api apps/api

FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production
# Owned by root and read-only to the app user; tsx writes its transform cache under /tmp.
COPY --from=build /app /app
WORKDIR /app/apps/api
USER node
EXPOSE 4000
CMD ["./node_modules/.bin/tsx", "src/main.ts"]
