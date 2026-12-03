# Deploying Campaign Autopost

This guide takes a fresh VPS to a running dashboard on its own subdomain, with HTTPS and a
nightly backup copied off the server. Follow it top to bottom the first time. Every command is
run on the VPS, in the repo folder, unless it says otherwise.

What runs where (all in Docker Compose, `infra/docker-compose.prod.yml`):

| Service | What it does | Reachable from the internet? |
|---|---|---|
| `caddy` | HTTPS for `APP_DOMAIN` and `media.APP_DOMAIN`, certificates renewed automatically | Yes, ports 80 and 443 only |
| `web` | the dashboard (Next.js) | Only through Caddy |
| `api` | the backend (Fastify), `/api/*` | Only through Caddy |
| `worker` | publishes due posts, writes AI drafts, sends email | No |
| `postgres`, `redis`, `minio` | database, queue, file storage | No |
| `backup` | nightly backup at 02:30 IST | No |
| `migrate`, `bucket-init` | one-shot jobs (database migrations; creating the storage bucket and the app's storage user) | No |

## 1. The server

- **Location:** an India-region data centre (for example Mumbai, Bengaluru or Hyderabad on your
  provider). Brands' data stays in India, and it keeps latency low for the team.
- **Size:** 2 vCPU, 4 GB RAM, 40 GB disk is enough for Phase 1. Building the images needs about
  3 GB of free memory, so add swap on anything smaller.
- **OS:** Ubuntu 24.04 LTS (any recent Linux with Docker works).
- **This server runs this product only.** Do not reuse a server that hosts anything else.

### Install Docker

Follow Docker's official guide for Ubuntu (docs.docker.com/engine/install/ubuntu), which installs
Docker Engine and the Compose plugin. Then check both:

```bash
docker --version
docker compose version     # must be v2.20 or newer
```

### Firewall: only 22, 80 and 443

```bash
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow 22/tcp
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw allow 443/udp      # HTTP/3; optional but harmless
sudo ufw enable
sudo ufw status
```

If your provider also has a cloud firewall, allow the same ports there. Docker's published ports
bypass `ufw`, which is why the compose file publishes nothing except Caddy's 80 and 443.

## 2. DNS

Pick the subdomain, for example `campaigns.yourcompany.com`, and create **two A records** at your
DNS provider, both pointing at the VPS's public IPv4 address:

| Type | Name | Value |
|---|---|---|
| A | `campaigns` | VPS IP |
| A | `media.campaigns` | VPS IP |

`media.<subdomain>` serves the temporary image links that Instagram downloads from. If you use
Cloudflare, set both records to **DNS only** (grey cloud), so Caddy can get its certificates.

Wait until both resolve before the first start (Caddy asks Let's Encrypt for certificates as
soon as it starts):

```bash
dig +short campaigns.yourcompany.com
dig +short media.campaigns.yourcompany.com
```

## 3. Get the code and create `.env.production`

```bash
git clone <repo-url> campaign-autopost
cd campaign-autopost
cp .env.production.example .env.production
chmod 600 .env.production
```

Generate each secret and paste it into `.env.production`, replacing the placeholder. Never
commit this file (it is in `.gitignore`), never paste it into chat, and keep a copy in the team
password manager: **losing `TOKEN_ENC_KEY` means the Owner has to reconnect Meta.**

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
change the app's secret, edit it and run `dc up -d`. To change its user name, also remove the old
user, which stays valid until you do.

Then set the rest:

- `APP_DOMAIN`: the subdomain only, no `https://`, e.g. `campaigns.yourcompany.com`.
- `TRUST_PROXY_HOPS`: leave at `1` (Caddy is the one proxy in front of the API).
- `SMTP_URL`, `MAIL_FROM`: your email provider's SMTP details. Invites and password resets are
  sent through it.
- `META_GRAPH_VERSION`, `META_BUSINESS_ID`: as used during setup (Task 0).
- `BACKUP_REMOTE`: set in step 6. Leave the placeholder for now.
- `BACKUP_PING_URL` (optional, recommended): the address a "dead man's switch" monitor gives you.
  It is called after each good backup, so the monitor alerts you when a night is missed.
- `AI_PROVIDER`, `AI_API_KEY`, `AI_MODEL`: see "Turning on AI drafts" below. Empty means off.

The placeholder for `TOKEN_ENC_KEY` is deliberately invalid: if it is left unchanged, the API
refuses to start and its log names the setting.

To save typing, define this alias in each shell session on the VPS. Every command below uses it:

```bash
alias dc='docker compose -f infra/docker-compose.prod.yml --env-file .env.production'
```

Check the settings are complete (prints `OK`, or names the missing setting):

```bash
dc config --quiet && echo OK
```

## 4. First deploy

```bash
dc --profile tools build             # builds every image (5-10 minutes the first time)
dc up -d postgres                    # start the database
dc run --rm migrate                  # create the tables; prints "migrations applied"
dc up -d                             # start everything
dc ps                                # all services "Up"; api, web, minio, postgres, redis "healthy"
```

`bucket-init` shows as exited (0): it creates the storage bucket and the app's storage user, then
stops. It fails, and nothing else starts, if a password still has its `change-me` placeholder. The API never
migrates on its own; run `migrate` whenever a release says it has a migration (see step 8).

Check from your laptop:

```bash
curl https://campaigns.yourcompany.com/api/health      # {"ok":true}
```

and open `https://campaigns.yourcompany.com/login` in a browser: the login page loads with a
valid certificate.

If something is not healthy, read its log: `dc logs --tail 100 caddy` (or `api`, `web`, ...).
Caddy keeps no access log on purpose: invite links carry one-time tokens in the URL.

### Turning on AI drafts

Put these in `.env.production`, then run `dc up -d`. This can be done at any time.

| Setting | Value |
|---|---|
| `AI_PROVIDER` | `claude`, `gemini` or `openai` |
| `AI_API_KEY` | that provider's API key |
| `AI_MODEL` | optional for `claude`; **required** for `gemini` and `openai` (the model's API name) |

Then make one post with a photo and check that a draft appears. If `api` or `worker` will not
start after the change, its log names the setting that is wrong.

## 5. Create the Owner

```bash
dc exec -T api ./node_modules/.bin/tsx src/cli/create-owner.ts --email you@yourcompany.com
```

It prints one line, the Owner's invite link. Open it and set a password. No email is sent for
this one, so hand the link over directly; running it again for the same address replaces the
earlier link. (On a development machine the same command is `pnpm -s owner:create --email ...`.)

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
dc stop caddy web api worker                       # nobody can use the app meanwhile
dc run --rm -e FOLDER backup sh -c 'dropdb --force cap && createdb cap && pg_restore --no-owner --exit-on-error -d cap "/backups/restore/$FOLDER/cap.dump"'
dc run --rm -e FOLDER backup sh -c 'mc --config-dir /tmp/mc --quiet alias set src "$S3_ENDPOINT" "$S3_ACCESS_KEY" "$S3_SECRET_KEY" >/dev/null && mc --config-dir /tmp/mc --quiet mirror --overwrite "/backups/restore/$FOLDER/$S3_BUCKET" "src/$S3_BUCKET"'
dc run --rm migrate                                # brings an older backup up to this release
dc up -d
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

## 8. Updating to a new version

```bash
git pull
dc --profile tools build
dc run --rm migrate          # safe to run every time; does nothing if there is nothing new
dc up -d                     # recreates only the services whose image changed
dc ps
docker image prune -f        # removes old image layers
```

If an update goes wrong, `git checkout <previous-commit>` and run the same commands. A release
that ran a migration may need its database restored from the backup taken before it (step 7);
its notes will say so.

### Base images

Every third-party image is pinned to a version and a digest (`sha256:...`), so a build never
changes underneath you. To take security updates, move the pins deliberately, roughly monthly:

- Node, Postgres, Redis, Caddy: change the tag and digest in the Dockerfiles and the compose
  file (`docker pull <image>:<tag>` prints the new digest). Stay on Postgres **16**: the backups
  and `pg_dump` in the backup image must match it.
- MinIO and its client come from Chainguard (`cgr.dev/chainguard/minio`,
  `cgr.dev/chainguard/minio-client`), which publishes only a `latest` tag for free. Run
  `docker pull cgr.dev/chainguard/minio:latest`, then copy the digest from
  `docker inspect --format '{{index .RepoDigests 0}}' cgr.dev/chainguard/minio:latest` into the
  compose file (same for `minio-client` in `infra/backup.Dockerfile`).

Then build, `dc up -d`, and check the health URL and a media link (step 9).

## 9. Phase 1 gate (on the real VPS)

Phase 1 is done when all of these hold. Record the result, with the date, in `docs/progress.md`.

1. **Owner and one Admin can log in.** The Owner logs in (step 5), creates the launch brand's
   workspace under Owner tools, invites one person as Admin from the brand's Settings, and that
   person accepts the email invite and logs in. (The invite arriving by email also proves SMTP.)
2. **The launch brand's three Meta accounts are assigned.** Owner tools: connect the Meta
   system-user token. Brand Settings: assign its Facebook Page, Instagram account and WhatsApp
   number.
3. **Check connection says "Ready to post" for Facebook, Instagram and WhatsApp**, with nothing
   published: afterwards the Page and the Instagram feed show no new post. Instagram passing
   proves Meta could download a media link from `media.<subdomain>`; if only Instagram fails,
   check that host first:
   ```bash
   curl -I https://media.campaigns.yourcompany.com/      # any HTTP status means it is reachable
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

