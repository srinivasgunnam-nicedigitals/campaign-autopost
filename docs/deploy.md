# Deploying Campaign Autopost

Production is `https://scheduler.aivastra.com`, on a VPS managed by CloudPanel that also hosts
other sites (not the main aivastra app). CloudPanel's Nginx serves HTTPS and proxies to the app,
which runs in Docker Compose. Every push to `main` on GitHub is checked, built and deployed by
`.github/workflows/deploy.yml`. Nobody needs to log in to the server for a release.

Follow steps 1–5 once, top to bottom. After that, releasing is `git push`.

What runs where (`infra/docker-compose.prod.yml`, in the deploy folder on the VPS):

| Service | What it does | Reachable from the internet? |
|---|---|---|
| `web` | the dashboard (Next.js), `127.0.0.1:3400` | Through Nginx: everything not below |
| `api` | the backend (Fastify), `127.0.0.1:4400` | Through Nginx: `/api/*` |
| `minio` | file storage, `127.0.0.1:9200` | Through Nginx: `/cap-media/*`, reads only (Instagram fetches media here) |
| `worker` | publishes due posts, writes AI drafts, sends email | No |
| `postgres`, `redis` | database and queue | No (they publish no port at all) |
| `backup` | nightly backup at 02:30 IST | No |
| `migrate`, `bucket-init` | one-shot jobs (database migrations; creating the storage bucket and the app's storage user) | No |

How a release goes out (`infra/deploy.sh`, run by GitHub over SSH):

1. GitHub runs lint, type checks, unit and integration tests. Anything failing stops here.
2. GitHub builds the `web`, `api`, `worker` and `backup` images and pushes them to its container
   registry (private), tagged with the commit SHA.
3. GitHub copies the compose file and `deploy.sh` into the deploy folder and runs
   `./deploy.sh <sha>`: pull, start the data services, run migrations, start the app, then wait
   until `api`, `web` and `worker` are healthy.
4. If they are not healthy within 5 minutes, the previous release is started again and the
   GitHub run fails. Migrations are never undone: they only add, so an older release still runs.

## 1. The server

- **Docker** with the Compose plugin, v2.20 or newer: `docker compose version`.
- **Memory:** the app needs about 1.5 GB while running. The server never builds images, so
  deploys don't add load beyond the restart.
- **Ports:** nothing here listens on 80 or 443 (CloudPanel's Nginx does). The app publishes only
  `127.0.0.1:3400`, `127.0.0.1:4400` and `127.0.0.1:9200`. If another site already uses one of
  them, pick another, set `WEB_PORT`/`API_PORT`/`MINIO_PORT` in `.env.production` and change the
  vhost to match. Check with `sudo ss -ltnp | grep -E ':(3400|4400|9200) '` (no output means free).
- **Firewall:** CloudPanel's firewall should allow only 22, 80 and 443 from outside. Docker's
  published ports bypass `ufw`, which is why every port above binds to `127.0.0.1`.

### The deploy user and folder

GitHub logs in as a user of its own that can only run Docker and write to the deploy folder.
Membership of the `docker` group is effectively root on that server, so the key for this user is
used by GitHub only and kept nowhere else.

```bash
sudo adduser --disabled-password --gecos "" deploy
sudo usermod -aG docker deploy
sudo install -d -o deploy -g deploy -m 750 /home/deploy/scheduler
```

The deploy folder is `/home/deploy/scheduler` below; any folder owned by `deploy` works.

On **your laptop**, make a key pair just for GitHub, and put the public half on the server:

```bash
ssh-keygen -t ed25519 -N "" -C "github-deploy scheduler" -f scheduler_deploy
# copy the one line in scheduler_deploy.pub, then on the server:
sudo -u deploy mkdir -p /home/deploy/.ssh
sudo -u deploy sh -c 'cat >> /home/deploy/.ssh/authorized_keys'   # paste the line, then Ctrl-D
sudo chmod 700 /home/deploy/.ssh && sudo chmod 600 /home/deploy/.ssh/authorized_keys
```

The private half (`scheduler_deploy`) goes into GitHub in step 4, then delete it from your
laptop.

### Let the server pull the images

The images are private on GitHub's registry (`ghcr.io`). On GitHub, create a **classic personal
access token** with only the `read:packages` scope (Settings → Developer settings → Personal
access tokens), from an account that can read this repository. Then, as `deploy`:

```bash
sudo -iu deploy
docker login ghcr.io -u <github-username>     # paste the token when asked; never on the command line
```

Docker keeps the login in `/home/deploy/.docker/config.json`. If the token expires, deploys fail
at "pulling"; log in again with a new one.

## 2. `.env.production`

As `deploy`, in the deploy folder:

```bash
cd /home/deploy/scheduler
# copy .env.production.example from the repo into this folder as .env.production, then:
chmod 600 .env.production
```

Generate each secret **on the server** and paste it into `.env.production`, replacing the
placeholder. Never commit this file, never put it in GitHub, never paste it into chat, and keep a
copy in the team password manager: **losing `TOKEN_ENC_KEY` means the Owner has to reconnect
Meta.**

| Setting | Generate with |
|---|---|
| `POSTGRES_PASSWORD` | `openssl rand -hex 24` |
| `TOKEN_ENC_KEY` | `openssl rand -base64 32` |
| `S3_ACCESS_KEY` | `openssl rand -hex 12` |
| `S3_SECRET_KEY` | `openssl rand -hex 24` |
| `S3_APP_ACCESS_KEY` | `openssl rand -hex 12` |
| `S3_APP_SECRET_KEY` | `openssl rand -hex 24` |

`S3_ACCESS_KEY`/`S3_SECRET_KEY` are the storage administrator, used only by MinIO and the backup.
The app signs with `S3_APP_*`, a user that can only read, write and delete media objects. To
change the app's secret, edit it and redeploy. To change its user name, also remove the old
user, which stays valid until you do.

Then set the rest:

- `APP_DOMAIN`: `scheduler.aivastra.com` (no `https://`).
- `TRUST_PROXY_HOPS`: leave at `1` (Nginx is the one proxy in front of the API).
- `WEB_PORT`, `API_PORT`, `MINIO_PORT`: leave at 3400, 4400, 9200 unless step 1 found one taken.
- `S3_BUCKET`: leave at `cap-media`. It is also the path Nginx sends to storage.
- `SMTP_URL`, `MAIL_FROM`: your email provider's SMTP details. Invites are sent through it.
- `META_GRAPH_VERSION`, `META_BUSINESS_ID`: as used during setup (Task 0).
- `BACKUP_REMOTE`: set in step 6. Until then leave the placeholder; it must not be empty.
- `BACKUP_PING_URL` (optional, recommended): the address a "dead man's switch" monitor gives you.
  It is called after each good backup, so the monitor alerts you when a night is missed.
- `AI_PROVIDER`, `AI_API_KEY`, `AI_MODEL`: see "Turning on AI drafts" below. Empty means off.

The placeholder for `TOKEN_ENC_KEY` is deliberately invalid: if it is left unchanged, the API
refuses to start and its log names the setting, so the first deploy fails and rolls back.

Every command below, run by hand on the server, uses this alias (as `deploy`, in the deploy
folder). It always talks to the release that is live now:

```bash
alias dc='IMAGE_TAG=$(cat .deployed-tag) docker compose -f docker-compose.prod.yml --env-file .env.production'
```

## 3. CloudPanel: the site, HTTPS and the vhost

1. **DNS:** an A record for `scheduler.aivastra.com` pointing at the VPS, **proxied through
   Cloudflare** (orange cloud), which keeps this shared server's address hidden. No `media.`
   record is needed: media is served under the same domain. In Cloudflare, for this host:
   - **SSL/TLS mode "Full (strict)"** once the Let's Encrypt certificate (item 3) is in;
     "Full" until then. Never "Flexible": the app would then be reached over plain HTTP.
   - **A Cache Rule** "URI path starts with `/cap-media/`" → **Bypass cache**, so a signed media
     link is never served from Cloudflare's cache after it has expired.
   - **Bot protection must let Meta through**: Instagram downloads each photo and video from
     `/cap-media/`. If "Bot Fight Mode" or a WAF rule blocks it, the Instagram check fails at the
     gate (step 9). Verified bots, Facebook's included, are allowed by default.
   - Cloudflare refuses uploads over 100 MB, which is why videos are capped at 95 MB in the app.
   - GitHub deploys over SSH to the server's **IP address**, not this name: Cloudflare does not
     carry SSH.
2. **Site:** the Node.js site for `scheduler.aivastra.com` with app port **3400**. Do not start a
   Node app or PM2 process for it in CloudPanel: Docker's `web` container is what listens on 3400.
3. **HTTPS:** SSL/TLS → New Let's Encrypt certificate for `scheduler.aivastra.com`.
4. **Vhost:** Sites → the site → Vhost. Keep CloudPanel's `listen`, `server_name`, certificate
   and `/.well-known/acme-challenge` lines, and replace the rest of the port-443 `server { }`
   block with the contents of `infra/nginx/scheduler.aivastra.com.conf` from the repo. Remove
   CloudPanel's own `location /` proxy, any static-file `location ~* \.(css|js|...)` block (it
   would catch `/_next/` files and media links), and `include /etc/nginx/global_settings` (it
   adds a Referrer-Policy that would override the app's; copy in anything else from it worth
   keeping). Save; CloudPanel checks the config before reloading Nginx and refuses a broken one.

What the vhost does:
- takes the visitor's address from Cloudflare's `CF-Connecting-IP`, only on requests from
  Cloudflare's own ranges (otherwise every visitor shares one login rate limit);
- `/api/*` → the API (uploads up to 110 MB at Nginx; videos are capped at 95 MB in the app);
- `/cap-media/*` → storage, GET and HEAD only, with the path and `Host` passed through unchanged
  (the temporary links are signed over both, so any rewrite breaks them);
- everything else → the web app;
- **no access log**: invite links carry one-time tokens in the URL. Keep it that way.

## 4. GitHub: the `production` environment

Repository → Settings → Environments → New environment `production`. Optionally add yourself as
a required reviewer, so each deploy waits for one click.

**Environment secrets:**

| Secret | Value |
|---|---|
| `DEPLOY_SSH_KEY` | the whole private key file `scheduler_deploy` from step 1 |
| `DEPLOY_KNOWN_HOSTS` | the server's host key line: on your laptop run `ssh-keyscan -t ed25519 <server-ip-or-host>`, check the fingerprint against the server's (`ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub` on the server), then paste the line |

**Environment variables:**

| Variable | Value |
|---|---|
| `DEPLOY_HOST` | the server's IP address (not `scheduler.aivastra.com`, which is Cloudflare's) |
| `DEPLOY_USER` | `deploy` |
| `DEPLOY_PATH` | `/home/deploy/scheduler` |
| `DEPLOY_PORT` | only if SSH is not on 22 |

Nothing else goes to GitHub. The images are pushed with the workflow's own token.

## 5. First deploy and the Owner

Push to `main`, or run the workflow by hand: Actions → Deploy → Run workflow (leave `tag`
empty). The run shows three jobs: `check`, `build` (four images), `deploy`. The `deploy` log
ends with `deployed <sha>`.

Then check from your laptop:

```bash
curl https://scheduler.aivastra.com/api/health      # {"ok":true}
```

and open `https://scheduler.aivastra.com/login`: the login page loads with a valid certificate.

If the deploy fails, its log prints the last lines of each service. On the server:
`dc ps` and `dc logs --tail 100 api` (or `web`, `worker`, `bucket-init`). `bucket-init` fails,
and nothing else starts, if a password still has its `change-me` placeholder.

### Create the Owner

On the server:

```bash
dc exec -T api ./node_modules/.bin/tsx src/cli/create-owner.ts --email you@yourcompany.com
```

It prints one line, the Owner's invite link. Open it and set a password. No email is sent for
this one, so hand the link over directly; running it again for the same address replaces the
earlier link. (On a development machine the same command is `pnpm -s owner:create --email ...`.)

### Turning on AI drafts

Put these in `.env.production`, then redeploy (Actions → Deploy → Run workflow with the live
SHA as `tag`, or on the server `./deploy.sh $(cat .deployed-tag)`). This can be done at any time.

| Setting | Value |
|---|---|
| `AI_PROVIDER` | `claude`, `gemini` or `openai` |
| `AI_API_KEY` | that provider's API key |
| `AI_MODEL` | optional for `claude`; **required** for `gemini` and `openai` (the model's API name) |

Then make one post with a photo and check that a draft appears. If `api` or `worker` will not
start after the change, its log names the setting that is wrong.

## 6. Off-VPS backups

Every night at **02:30 IST** the `backup` service:

1. dumps the database (`pg_dump -Fc`, file `cap.dump`) and copies the media bucket into a dated
   folder, e.g. `2026-12-02_023000/`;
2. copies that folder to `BACKUP_REMOTE` with rclone and checks the copy;
3. deletes remote folders older than 14 days, then the local copy.

Any failure is written to the `backup` log and the run counts as failed; the local folder is then
kept on the VPS for inspection (the newest two, so failed nights cannot fill the disk).

### Set up the remote

Use storage outside this VPS and its provider account if you can, e.g. a Backblaze B2 or
Cloudflare R2 bucket, or another provider's object storage. Create a bucket and an access key
limited to that bucket, then run rclone's setup inside the backup container (the config is kept
in the `rclone-config` volume):

```bash
dc run --rm -it backup rclone config
```

Choose `n` (new remote), name it `offsite`, pick your storage type, and paste the key when asked.
Then set `BACKUP_REMOTE` in `.env.production`, for example `BACKUP_REMOTE=offsite:cap-backups`
(remote name, a colon, then the bucket and an optional folder), and apply it:

```bash
dc up -d backup
dc run --rm backup sh -c 'rclone lsd "$BACKUP_REMOTE" && echo REMOTE-OK'
```

### Run one now and check it

```bash
dc run --rm backup backup.sh                                  # ends with "backup: done <folder>"
dc run --rm backup sh -c 'rclone lsf --dirs-only "$BACKUP_REMOTE"'   # the new folder is listed
```

### Check last night's run

```bash
dc logs --since 24h backup
```

A good night shows `backup: start ...` and `backup: done ...` around 02:30 IST. A failed night
shows `backup: FAILED (exit N)` with the error above it. Also list the remote (command above)
and confirm a folder with today's date exists.

## 7. Restoring a backup

All of this runs through the backup container, which already has the database password, the
storage keys and the rclone remote. Pick the folder to restore first:

```bash
dc run --rm backup sh -c 'rclone lsf --dirs-only "$BACKUP_REMOTE"'
export FOLDER=2026-12-02_023000        # the folder you chose, without the trailing /
```

Download it to the VPS:

```bash
dc run --rm -e FOLDER backup sh -c 'rclone copy "$BACKUP_REMOTE/$FOLDER" "/backups/restore/$FOLDER"'
```

### Check a backup restores (safe; touches nothing live)

Do this once after setting up backups, and every few months after. It restores into a scratch
database, counts the rows, then removes it:

```bash
dc run --rm -e FOLDER backup sh -c 'createdb cap_restore_check && pg_restore --no-owner --exit-on-error -d cap_restore_check "/backups/restore/$FOLDER/cap.dump" && psql -d cap_restore_check -c "select (select count(*) from users) as users, (select count(*) from workspaces) as workspaces, (select count(*) from invites) as invites"'
dc run --rm backup dropdb cap_restore_check
```

The restore prints nothing on success, then the counts table appears. Any error stops it.

### Full restore (replaces live data)

Only when the live data is lost or damaged. Everything written since the backup is lost.

```bash
dc stop web api worker                             # nobody can use the app meanwhile
dc run --rm -e FOLDER backup sh -c 'dropdb --force cap && createdb cap && pg_restore --no-owner --exit-on-error -d cap "/backups/restore/$FOLDER/cap.dump"'
dc run --rm -e FOLDER backup sh -c 'mc --config-dir /tmp/mc --quiet alias set src "$S3_ENDPOINT" "$S3_ACCESS_KEY" "$S3_SECRET_KEY" >/dev/null && mc --config-dir /tmp/mc --quiet mirror --overwrite "/backups/restore/$FOLDER/$S3_BUCKET" "src/$S3_BUCKET"'
dc run --rm migrate                                # brings an older backup up to this release
dc up -d --no-build
```

The restored database must be used with the same `TOKEN_ENC_KEY` it was backed up under, or
the stored Meta access key can't be read and every brand check says to reconnect. The Owner then
reconnects Meta once in Owner tools with the system-user token; that is the only Meta key we
store (Page tokens are fetched from Meta at use), so every brand works again without assigning
any account again.

When finished, remove the downloaded copy:

```bash
dc run --rm -e FOLDER backup sh -c 'rm -rf "/backups/restore/$FOLDER"'
```

## 8. Releases, redeploys and rollback

- **Release:** merge or push to `main`. If `check` fails, nothing is built or deployed.
- **Redeploy the same release** (for example after changing `.env.production`): Actions → Deploy
  → Run workflow with the live commit's full SHA as `tag`; or on the server
  `./deploy.sh "$(cat .deployed-tag)"`.
- **Roll back:** the same, with an earlier commit's full SHA (any commit that went through
  `build`; its images stay in the registry). The run uses that commit's compose file and script.
  Migrations are not undone. A release whose notes say its migration must not run under older
  code needs the database restored from the backup taken before it (step 7) instead.
- **What is live:** `cat .deployed-tag` on the server; `.deployed-history` lists earlier releases.
  The server keeps the images of the last three; older ones are removed after each deploy.

Two deploys never run at once: GitHub queues them (`concurrency: production`), and `deploy.sh`
refuses to start while another holds `.deploy.lock`.

### Base images

Every third-party image is pinned to a version and a digest (`sha256:...`), so a build never
changes underneath you. To take security updates, move the pins deliberately, roughly monthly:

- Node, Postgres, Redis: change the tag and digest in the Dockerfiles and the compose
  file (`docker pull <image>:<tag>` prints the new digest). Stay on Postgres **16**: the backups
  and `pg_dump` in the backup image must match it.
- MinIO and its client come from Chainguard (`cgr.dev/chainguard/minio`,
  `cgr.dev/chainguard/minio-client`), which publishes only a `latest` tag for free. Run
  `docker pull cgr.dev/chainguard/minio:latest`, then copy the digest from
  `docker inspect --format '{{index .RepoDigests 0}}' cgr.dev/chainguard/minio:latest` into the
  compose file (same for `minio-client` in `infra/backup.Dockerfile`).

Then push to `main` (the deploy waits for health) and check a media link (step 9).

## 9. Phase 1 gate (on the real VPS)

Phase 1 is done when all of these hold. Record the result, with the date, in `docs/progress.md`.

1. **Owner and one Admin can log in.** The Owner logs in (step 5), creates the launch brand's
   workspace under Owner tools, invites one person as Admin of it from People, and that
   person accepts the email invite and logs in. (The invite arriving by email also proves SMTP.)
2. **The launch brand's Meta accounts are assigned.** Owner tools: connect the Meta system-user
   token, then assign the brand its Facebook Page and Instagram account (WhatsApp is on hold).
3. **Check connection says "Ready to post" for Facebook and Instagram**, with nothing
   published: afterwards the Page and the Instagram feed show no new post. Instagram passing
   proves Meta could download a media link from `https://scheduler.aivastra.com/cap-media/...`;
   if only Instagram fails, check that route first:
   ```bash
   curl -I https://scheduler.aivastra.com/cap-media/x   # 403 from MinIO (no signature) means the route works; 404 from the app means the vhost is missing it
   ```
4. **A nightly backup has landed off the VPS once.** The morning after the first night, check
   the log and list the remote (step 6, "Check last night's run"), then run the scratch restore
   check (step 7).

## 10. Publishing gate (real accounts)

Do this with a brand you can post to and delete from.

1. Make a photo post for Instagram and Facebook, approve it for a few minutes ahead, and check
   both appear once, with the right words and picture.
2. Repeat with a carousel and with a short video (Reel).
3. Check the failure path: approve a post for a brand with no Instagram account assigned. The post
   shows "Did not go out" with the reason, and approvers and Owners get an email.
4. `dc ps` shows `worker` healthy.

If a post says "We couldn't confirm whether this went out", look at the account before pressing
Try again: the app never resends by itself when it cannot tell.

