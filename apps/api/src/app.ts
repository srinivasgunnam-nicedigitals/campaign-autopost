import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyInstance } from 'fastify';
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod';
import { guardPlugin } from './auth/guard.js';
import { authRoutes } from './auth/routes.js';
import { brandRoutes } from './brand/routes.js';
import type { AppDeps } from './deps.js';
import { inviteRoutes } from './invites/routes.js';
import { reqSerializer } from './log-redact.js';
import { metaRoutes } from './meta/routes.js';
import { peopleRoutes } from './people/routes.js';
import { dbPlugin } from './plugins/db.js';
import { errorsPlugin } from './plugins/errors.js';
import { postRoutes } from './posts/routes.js';
import { healthRoutes } from './routes/health.js';
import { workspaceRoutes } from './workspaces/routes.js';

declare module 'fastify' {
  interface FastifyInstance {
    deps: AppDeps;
  }
}

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  // 0 hops (dev, tests) trusts no proxy header; behind Caddy the env sets 1.
  const hops = deps.env.TRUST_PROXY_HOPS;
  const trustProxy = hops > 0 ? (_addr: string, hop: number) => hop < hops : false;
  const app = Fastify({
    trustProxy,
    logger:
      deps.logger === false
        ? false
        : {
            redact: [
              'password',
              'token',
              'accessToken',
              'authorization',
              'cookie',
              'req.headers.authorization',
              'req.headers.cookie',
              '*.password',
              '*.token',
              '*.accessToken',
              '*.authorization',
              '*.cookie',
              '*.secret',
            ],
            stream: deps.logStream,
            // The default req log line carries the URL, which for invite links is a credential.
            serializers: { req: reqSerializer },
          },
  });
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  app.decorate('deps', deps);
  errorsPlugin(app);
  dbPlugin(app, deps.db);

  await app.register(cookie);
  // In-memory store is fine for one API process (Phase 1); only routes that opt in are limited.
  await app.register(rateLimit, {
    global: false,
    errorResponseBuilder: () =>
      Object.assign(new Error('Too many attempts. Try again in a few minutes.'), {
        statusCode: 429,
        code: 'RATE_LIMITED',
      }),
  });
  guardPlugin(app);

  await app.register(healthRoutes, { prefix: '/api' });
  await app.register(authRoutes, { prefix: '/api' });
  await app.register(workspaceRoutes, { prefix: '/api' });
  await app.register(inviteRoutes, { prefix: '/api' });
  await app.register(peopleRoutes, { prefix: '/api' });
  await app.register(metaRoutes, { prefix: '/api' });
  await app.register(brandRoutes, { prefix: '/api' });
  await app.register(postRoutes, { prefix: '/api' });
  return app;
}
