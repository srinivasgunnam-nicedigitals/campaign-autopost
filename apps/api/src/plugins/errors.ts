import type { FastifyError, FastifyInstance } from 'fastify';
import { hasZodFastifySchemaValidationErrors } from 'fastify-type-provider-zod';

export interface ErrorBody {
  error: { code: string; message: string };
}

const body = (code: string, message: string): ErrorBody => ({ error: { code, message } });

const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);

/**
 * What a 500 may log. A failed drizzle query's message, `params` and stack header carry the bound
 * values (password hashes, token ciphertext, emails), and Postgres's own `detail` and message
 * echo them too ("Key (email)=(…) already exists"). So a query error logs its SQL text and the
 * database's error code and names, never a message; any other error keeps its message.
 */
export function safeError(err: unknown): Record<string, unknown> {
  if (!(err instanceof Error)) return { type: typeof err };
  const e = err as Error & Record<string, unknown>;
  const isQuery = typeof e.query === 'string' && Array.isArray(e.params);
  const cause = (isQuery ? e.cause : e) as Record<string, unknown> | undefined;
  // postgres.js errors carry a five-character SQLSTATE and a severity.
  const isPg = (v: Record<string, unknown> | undefined) =>
    typeof v?.code === 'string' && /^[0-9A-Z]{5}$/.test(v.code) && typeof v.severity === 'string';
  const pg = isPg(cause) ? cause : undefined;
  // DrizzleQueryError leaves name as 'Error'; its class name says more.
  const out: Record<string, unknown> = { type: e.name === 'Error' ? e.constructor.name : e.name };
  if (isQuery) out.sql = e.query;
  if (pg) {
    out.code = pg.code;
    out.constraint = str(pg.constraint_name);
    out.table = str(pg.table_name);
    out.column = str(pg.column_name);
  } else if (isQuery) {
    out.code = str((cause as { code?: unknown } | undefined)?.code);
    out.causeType = cause instanceof Error ? cause.name : undefined;
  } else {
    out.message = e.message;
    out.code = str(e.code);
  }
  // The stack's first lines repeat the message; keep only the frames.
  const frames = e.stack?.indexOf('\n    at ') ?? -1;
  if (frames >= 0) out.stack = e.stack?.slice(frames + 1);
  return out;
}

export function errorsPlugin(app: FastifyInstance): void {
  app.setNotFoundHandler((_req, reply) => {
    reply.status(404).send(body('not_found', 'That page or action does not exist.'));
  });

  app.setErrorHandler((err: FastifyError, req, reply) => {
    if (hasZodFastifySchemaValidationErrors(err)) {
      const issues = err.validation.map(
        (v) => `${v.instancePath.replace(/^\//, '') || 'request'}: ${v.message}`,
      );
      return reply
        .status(400)
        .send(
          body(
            'invalid_request',
            `Some of the information sent was not valid (${issues.join('; ')}).`,
          ),
        );
    }
    const status = err.statusCode ?? 500;
    if (status >= 400 && status < 500) {
      // Fastify's own errors (codes FST_ERR_*) carry raw technical text; ours are plain English.
      // Only a 400 is a request we could not read; other statuses keep a code that matches them.
      if (err.code?.startsWith('FST_')) {
        const codeByStatus: Record<number, string> = {
          404: 'not_found',
          413: 'payload_too_large',
          415: 'unsupported_media_type',
          429: 'rate_limited',
        };
        return reply
          .status(status)
          .send(body(codeByStatus[status] ?? 'bad_request', "We couldn't read that request."));
      }
      return reply.status(status).send(body(err.code?.toLowerCase() ?? 'bad_request', err.message));
    }
    req.log.error({ err: safeError(err) }, 'unhandled error');
    return reply
      .status(500)
      .send(body('internal_error', 'Something went wrong on our side. Please try again.'));
  });
}
