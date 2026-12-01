import type { FastifyError, FastifyInstance } from 'fastify';
import { hasZodFastifySchemaValidationErrors } from 'fastify-type-provider-zod';

export interface ErrorBody {
  error: { code: string; message: string };
}

const body = (code: string, message: string): ErrorBody => ({ error: { code, message } });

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
    req.log.error({ err }, 'unhandled error');
    return reply
      .status(500)
      .send(body('internal_error', 'Something went wrong on our side. Please try again.'));
  });
}
