# syntax=docker/dockerfile:1
# Backup image: pg_dump 16 (matches the postgres service), mc, rclone and supercronic (cron that
# runs as a non-root user and logs to stdout). Also used once per `up` to create the bucket.
# Build context: infra/

# Chainguard's MinIO client, rebuilt from source and still published; only `latest` is free,
# so it is pinned by digest. mc is a static Go binary and runs on Alpine as is.
FROM cgr.dev/chainguard/minio-client:latest@sha256:955cfc89a3fb595fa4424fbcbc667a3852a49d445c4ce7c67c0bd4a6ac60530e AS mc

FROM postgres:16.16-alpine3.24@sha256:f2f98726820d0342055351c6e9d36e705f5bfffb3dd53ff556325114b08afb6d
RUN apk add --no-cache rclone supercronic tzdata
COPY --from=mc /usr/bin/mc /usr/local/bin/mc
COPY --chmod=0755 backup.sh bucket-init.sh /usr/local/bin/
COPY --chmod=0644 backup.cron /etc/backup.cron
RUN mkdir -p /backups /config/rclone && chown postgres:postgres /backups /config/rclone
ENV TZ=Asia/Kolkata RCLONE_CONFIG=/config/rclone/rclone.conf
USER postgres
WORKDIR /backups
ENTRYPOINT []
CMD ["supercronic", "/etc/backup.cron"]
