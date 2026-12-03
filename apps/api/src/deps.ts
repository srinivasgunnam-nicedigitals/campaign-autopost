import type { Db } from '@cap/db';
import type { EmailJob } from '@cap/shared';
import type { recordAudit } from './audit.js';
import type { Env } from './env.js';
import type { GraphClient } from './meta/graph.js';
import type { Storage } from './storage.js';

export type { GraphClient, Storage };

export interface EmailQueue {
  enqueue(job: EmailJob): Promise<void>;
}

export interface AiQueue {
  enqueue(postId: string): Promise<void>;
}

export interface AppDeps {
  env: Env;
  db: Db;
  queue: EmailQueue;
  graph: GraphClient;
  storage: Storage;
  /** Absent when no AI provider and key are configured. */
  aiQueue?: AiQueue;
  now?: () => Date;
  /** Audit writer; tests inject a failing one to prove a mutation rolls back with its audit row. */
  audit?: typeof recordAudit;
  /** Set false to silence logging (tests). */
  logger?: boolean;
  /** Where logs are written (tests capture them); defaults to stdout. */
  logStream?: { write(chunk: string): void };
}
