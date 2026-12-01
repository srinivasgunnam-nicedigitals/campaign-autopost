# syntax=docker/dockerfile:1
# The official Caddy image, run as a non-root user. Binding 80/443 needs no root: the binary
# carries cap_net_bind_service and Docker lets containers bind low ports unprivileged.
# Build context: infra/
FROM caddy:2.11.9-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0
RUN addgroup -S -g 10001 caddy \
  && adduser -S -D -H -u 10001 -G caddy caddy \
  && mkdir -p /data/caddy /config/caddy \
  && chown -R caddy:caddy /data /config
USER caddy
