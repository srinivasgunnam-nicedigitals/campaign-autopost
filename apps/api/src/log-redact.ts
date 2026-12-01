/**
 * Path patterns whose second segment is a bearer credential. Logged URLs have that segment
 * replaced, because the default request log line includes the full URL. Add any future
 * `/<thing>/<token>` style route here.
 */
const SECRET_PATH_PATTERNS: RegExp[] = [/(\/invites\/)[^/?#\s]+/g];

export function redactUrl(url: string): string {
  let out = url;
  for (const re of SECRET_PATH_PATTERNS) out = out.replace(re, '$1[redacted]');
  return out;
}

/** Fastify's default req serializer shape, with the URL redacted. */
export function reqSerializer(req: {
  method?: string;
  url?: string;
  host?: string;
  hostname?: string;
  ip?: string;
  socket?: { remotePort?: number };
}) {
  return {
    method: req.method,
    url: req.url ? redactUrl(req.url) : req.url,
    host: req.host ?? req.hostname,
    remoteAddress: req.ip,
    remotePort: req.socket?.remotePort,
  };
}
