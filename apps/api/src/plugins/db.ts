import type { Db } from '@cap/db';
import type { FastifyInstance } from 'fastify';

declare module 'fastify' {
  interface FastifyInstance {
    db: Db;
  }
}

// The caller owns the connection pool and closes it; the app only borrows it.
export function dbPlugin(app: FastifyInstance, db: Db): void {
  app.decorate('db', db);
}
