import type { Db } from '@cap/db';
import type { recordAudit } from './audit.js';
import type { Env } from './env.js';

// Placeholders: later tasks fill these in and refine them in place.
export interface EmailQueue {
  enqueue(job: unknown): Promise<void>;
}
/** Filled in by the Meta Graph client task. */
// biome-ignore lint/suspicious/noEmptyInterface: placeholder, refined by a later task
export interface GraphClient {}
/** Filled in by the S3 storage task. */
// biome-ignore lint/suspicious/noEmptyInterface: placeholder, refined by a later task
export interface Storage {}

export interface AppDeps {
  env: Env;
  db: Db;
  queue: EmailQueue;
  graph: GraphClient;
  storage: Storage;
  now?: () => Date;
  /** Audit writer; tests inject a failing one to prove a mutation rolls back with its audit row. */
  audit?: typeof recordAudit;
  /** Set false to silence logging (tests). */
  logger?: boolean;
  /** Where logs are written (tests capture them); defaults to stdout. */
  logStream?: { write(chunk: string): void };
}
