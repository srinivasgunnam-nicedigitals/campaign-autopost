# Production on the shared CloudPanel VPS, deployed from GitHub — design

Date: 2026-12-04.

The user's request: "deploy this to our vps as production at scheduler.aivastra.com we have to
setup a ci/cd for deploying this on push to github". They have already created a CloudPanel
Node.js site for `scheduler.aivastra.com` on port 3400.

Decided in conversation:
- The VPS has Docker. It is shared with other sites, but not with the main `app.aivastra.com`
  application.
- Media is served from the same domain. There is no `media.` subdomain.
- Approach A: GitHub builds the images, and the server only pulls them.

Built by Claude directly, at the user's request ("do this yourself"), on branch `prod-deploy`.

## Why

The app is code-complete for Instagram and Facebook, but has never run on a real server. The
Phase 1 gate (Pending A in CLAUDE.md) and the publishing gate (`docs/deploy.md` section 10) both
need it live on a public HTTPS address that Meta can reach. Deploying by hand every time is slow
and error-prone. A push to `main` should put the tested code live, with no one logging in to the
server.

## What changes from the earlier decisions

CLAUDE.md "Decisions → Hosting" says "One VPS of its own, Docker Compose, Caddy for HTTPS on its
own subdomain". The user has changed this:
- **Server:** an existing VPS managed by CloudPanel, shared with other sites (not the main
  aivastra app).
- **HTTPS:** CloudPanel's Nginx and its Let's Encrypt certificate. Caddy is removed.
- **Domain:** `scheduler.aivastra.com`. Media goes under the same domain, not `media.<domain>`.
- **Still the same:** Docker Compose for the app's own services. The app has its own database,
  queue, storage and logins, and shares no data with any other site on the server.

CLAUDE.md is updated to say this (Hosting row, Production section, Pending A).

## Goals

- `https://scheduler.aivastra.com` serves the app.
  - CloudPanel's Nginx sends `/api/*` to the API, `/<bucket>/*` (reads only) to MinIO, and
    everything else to the web app.
- A push to `main` runs the checks:
  - `pnpm lint`
  - `pnpm typecheck`
  - `pnpm test`
  - `pnpm test:integration`, against the dev compose stack on the runner.
- Only when the checks pass, GitHub builds the images (web, api, worker, backup), pushes them to
  GitHub's container registry (GHCR, private) tagged with the commit SHA, and deploys over SSH.
- The deploy on the server:
  1. pulls that tag;
  2. runs migrations;
  3. restarts the app;
  4. waits until the API, web and worker are healthy.
  - If they don't come up healthy, it starts the previous tag again and the GitHub run fails.
- **Rollback:** run the workflow by hand with an older SHA. It deploys that tag without
  rebuilding.

## Non-goals

- No staging environment and no preview deploys.
- Browser (Playwright) tests are not part of the gate yet. They need the dev database and hit rate
  limits on repeat runs. They can be added later.
- No change to app code, database schema or migrations.
- No automatic rollback of migrations. They are append-only, so an older image still runs on a
  newer schema.

## Anti-goals (a failure even if it works)

- Postgres, Redis or MinIO reachable from the internet. Docker's published ports bypass `ufw`, so
  every published port binds to `127.0.0.1` only.
- Any production secret in GitHub, in an image or in a log:
  - GitHub holds only the SSH key, the host's known_hosts line, the host name, the user and the
    deploy path.
  - `.env.production` lives only on the server.
- A deploy that slows or breaks the other sites on the VPS. The server never builds, and nothing
  binds to port 80 or 443.
- Invite tokens in a web server log. CloudPanel's Nginx keeps an access log by default, so the
  site's access log is turned off. This matches the Caddy rule it replaces.
- A failing commit going live, or two deploys running at once.

## Approaches considered

- **A. GitHub builds; the server pulls from GHCR (chosen).**
  - The server only runs `docker compose pull` and `up`, so the other sites are untouched.
  - Images are tagged by commit, so rollback is a redeploy of an older tag.
  - Costs: a registry token on the server, and an SSH key in GitHub.
- **B. The server builds.** Simpler (no registry), but each deploy builds Next.js on the shared
  VPS: minutes of CPU and 1–2 GB of memory, which slows the other sites and can fail when memory
  is short.
- **Self-hosted GitHub runner on the VPS: dropped.** It would run repository code with Docker
  access directly on the production server.

## Design

**Compose (`infra/docker-compose.prod.yml`)**
- Remove the `caddy` service and its volumes.
- Every app image becomes
  `${IMAGE_REGISTRY:-ghcr.io/srinivasgunnam-nicedigitals/campaign-autopost}/<name>:${IMAGE_TAG:?set IMAGE_TAG}`,
  where `<name>` is `web`, `api`, `worker` or `backup`.
  - `migrate` uses the `api` image, and `bucket-init` uses the `backup` image.
  - The `build:` sections stay, so `docker compose build` still works locally.
- Published ports, host side `127.0.0.1` only, each overridable:
  - web: `${WEB_PORT:-3400}:3000`
  - api: `${API_PORT:-4400}:4000`
  - MinIO: `${MINIO_PORT:-9200}:9000`
- Internal addresses stay as they are (`http://api:4000`, `http://minio:9000`).
- `S3_PUBLIC_ENDPOINT` becomes `https://${APP_DOMAIN}`.
- `TRUST_PROXY_HOPS` stays at 1: Nginx is the one proxy in front of the API.

**Nginx (`infra/nginx/scheduler.aivastra.com.conf`)**
This is a reference snippet that the user pastes into the site's vhost in CloudPanel. It
replaces the Caddyfile and keeps its rules:
- `location /api/` → `http://127.0.0.1:4400`, with `client_max_body_size 110m` (videos are up to
  100 MB).
- `location /<bucket>/` → `http://127.0.0.1:9200`:
  - GET and HEAD only, anything else 405;
  - `proxy_set_header Host $http_host` (the Host exactly as sent), so the signature still matches;
  - no path rewrite.
- `location /minio/` → 404.
- `location /` → `http://127.0.0.1:3400`.
- `access_log off`.
- Error logs keep their default level.
- Headers: `Strict-Transport-Security max-age=31536000`, `X-Content-Type-Options nosniff`.
  Referrer-Policy is not set at the Nginx level, because the app sets it.
- The forwarded headers (`X-Forwarded-For`, `X-Forwarded-Proto`) are set as CloudPanel's template
  already does.

**Bucket name:** `S3_BUCKET=cap-media` in the server's settings. No app route is `/cap-media`, and
the Nginx snippet uses the same name.

**Workflow (`.github/workflows/deploy.yml`)**
- **Triggers:** `push` to `main`, and `workflow_dispatch` with an optional `tag` input (a commit
  SHA) for redeploys and rollback.
- **`check` job:** pnpm install with cache, then lint, typecheck, `pnpm test`, then
  `pnpm docker:up` and `pnpm test:integration`. It is skipped when a `tag` is given.
- **`build` job:** needs `check`.
  - A matrix over the four images: Docker Buildx with the GitHub Actions layer cache, pushed to
    GHCR as `:<sha>` and `:main`.
  - The web image gets `API_INTERNAL_URL=http://api:4000`.
  - It authenticates with `GITHUB_TOKEN` (`packages: write`). It is skipped when a `tag` is given.
- **`deploy` job:**
  - needs `build` (or runs alone with a `tag`);
  - runs in a GitHub environment `production`;
  - uses `concurrency: production` and does not cancel a deploy in progress.
  - It copies `infra/docker-compose.prod.yml` and `infra/deploy.sh` to `$DEPLOY_PATH` over SSH,
    then runs `infra/deploy.sh <tag>` there.
  - SSH uses the secrets `DEPLOY_SSH_KEY` and `DEPLOY_KNOWN_HOSTS` (strict host checking, no
    trust-on-first-use) and the variables `DEPLOY_HOST`, `DEPLOY_USER` and `DEPLOY_PATH`.
- **Permissions:** least privilege per job. Actions are pinned by full commit SHA.

**Server script (`infra/deploy.sh <tag>`)**
- Runs from `$DEPLOY_PATH`, with `set -euo pipefail`. It refuses a tag that isn't 7–40 hex
  characters.
- It uses `docker compose -f docker-compose.prod.yml --env-file .env.production`, with
  `IMAGE_TAG` exported.
- Steps:
  1. pull;
  2. `up -d postgres redis minio`;
  3. `run --rm migrate`;
  4. `up -d --remove-orphans`;
  5. wait (up to 5 minutes) until `api`, `web` and `worker` report healthy and `bucket-init`
     exited 0.
- **On success:** write the tag to `.deployed-tag`, remove this app's images older than the last
  three tags, and print `deployed <tag>`.
- **On failure:** print the failing services' last 50 log lines. If `.deployed-tag` exists, bring
  that tag back up and wait for health again. Exit non-zero either way.
- It prints no setting values. The previous tag's restart doesn't undo migrations.

**Docs**
- `docs/deploy.md` is rewritten for this setup: the CloudPanel site and SSL, the vhost snippet,
  the deploy user, GHCR login, `.env.production`, first deploy, the GitHub settings, rollback,
  and the existing sections on backups, restore and the gates.
- `.env.production.example` changes:
  - remove `HSTS_MAX_AGE`;
  - add `WEB_PORT`, `API_PORT` and `MINIO_PORT` with their defaults;
  - set `S3_BUCKET=cap-media`;
  - note that `IMAGE_TAG` is supplied by the deploy script.
- CLAUDE.md is updated as listed above.

## Left to the user (one-time, on the server, in GitHub and in CloudPanel)

These involve credentials or the user's accounts, so Claude and Codex don't do them. The deploy
guide gives the exact steps.
- A `deploy` user on the VPS:
  - in the `docker` group (which is effectively root; the guide says so);
  - a new SSH key pair used only by GitHub;
  - `DEPLOY_PATH` owned by that user.
- `.env.production` in `DEPLOY_PATH`, with secrets generated on the server.
- `docker login ghcr.io` on the server as `deploy`, with a fine-grained token that can only read
  packages.
- The vhost snippet and Let's Encrypt in CloudPanel for `scheduler.aivastra.com`, with DNS
  pointing at the VPS.
- No Node app started from CloudPanel (no PM2 process) for this site. Docker's web container is
  the only thing listening on 3400, and CloudPanel only proxies to it.
- GitHub: the `production` environment, its secrets and variables, and (optionally) required
  reviewers for deploys.
- The first `owner:create` after the first deploy, and the Phase 1 and publishing gates.

## Left to the builder

- Exact action versions (pinned by SHA), and the Buildx cache settings.
- The health-wait loop's details, and the image-pruning command.
- How integration tests get their databases on the runner (they use the dev compose stack and
  `withTestDb`).

## How we'll know

- `actionlint` passes on the workflow.
- `bash -n` and `shellcheck` pass on `infra/deploy.sh`.
- `docker compose config` resolves with the example env.
- A dry run of `deploy.sh` against a local Docker, using images built locally under the same
  names, deploys, then restores the previous tag when a broken tag is given.
- On the real server: a push to `main` goes live, `https://scheduler.aivastra.com/api/health`
  returns `{"ok":true}`, a photo's signed link opens from outside, and a manual run with the
  previous SHA rolls back.
