import Fastify, { type FastifyInstance } from 'fastify';
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod';
import type { AppDeps } from './deps.js';
import { dbPlugin } from './plugins/db.js';
import { errorsPlugin } from './plugins/errors.js';
import { healthRoutes } from './routes/health.js';

declare module 'fastify' {
  interface FastifyInstance {
    deps: AppDeps;
  }
}

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({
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
          },
  });
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  app.decorate('deps', deps);
  errorsPlugin(app);
  dbPlugin(app, deps.db);

  await app.register(healthRoutes, { prefix: '/api' });
  return app;
}
