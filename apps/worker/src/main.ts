import { writeFile } from 'node:fs/promises';
import {
  createAiProvider,
  createGraphClient,
  createStorage,
  refreshMetrics,
  runDraft,
  runDuePublishes,
} from '@cap/core';
import { createDb, sql } from '@cap/db';
import { AI_QUEUE, type AiDraftJob, type EmailJob, METRICS } from '@cap/shared';
import { Queue, Worker } from 'bullmq';
import { Redis } from 'ioredis';
import { createAlerter } from './alerts.js';
import { describeFailure, handleEmailJob } from './email.js';
import { createMailer } from './mailer.js';

function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing environment variable ${name}`);
  return v;
}

const PUBLISH_EVERY_MS = 30_000;
// Touched after each successful tick; the container healthcheck reads its age.
const HEARTBEAT = process.env.HEARTBEAT_FILE ?? '';

const mailer = createMailer(required('SMTP_URL'), required('MAIL_FROM'));
const db = createDb(required('DATABASE_URL'));
const storage = createStorage({
  S3_ENDPOINT: required('S3_ENDPOINT'),
  S3_PUBLIC_ENDPOINT: required('S3_PUBLIC_ENDPOINT'),
  S3_ACCESS_KEY: required('S3_ACCESS_KEY'),
  S3_SECRET_KEY: required('S3_SECRET_KEY'),
  S3_BUCKET: required('S3_BUCKET'),
});
const graph = createGraphClient({
  baseUrl: process.env.META_GRAPH_BASE_URL || 'https://graph.facebook.com',
  version: required('META_GRAPH_VERSION'),
  timeoutMs: 120_000,
});
const encKey = required('TOKEN_ENC_KEY');
const ai = createAiProvider(process.env);
// BullMQ's blocking reads need maxRetriesPerRequest: null.
const connection = new Redis(required('REDIS_URL'), { maxRetriesPerRequest: null });

const log = (obj: Record<string, unknown>) =>
  console.log(JSON.stringify({ ts: new Date(), ...obj }));

const emailQueue = new Queue<EmailJob>('email', {
  connection,
  defaultJobOptions: {
    attempts: 5,
    backoff: { type: 'exponential', delay: 30_000 },
    removeOnComplete: 1000,
    removeOnFail: 5000,
  },
});
const alert = createAlerter(db, required('APP_URL'), async (job) => {
  // With Redis down, add() waits for ever. Give up so publishing carries on.
  let timeout: NodeJS.Timeout | undefined;
  await Promise.race([
    emailQueue.add(job.kind, job),
    new Promise((_, reject) => {
      timeout = setTimeout(() => reject(new Error('alert queue timed out')), 10_000);
    }),
  ]).finally(() => clearTimeout(timeout));
});

const emailWorker = new Worker('email', (job) => handleEmailJob(job, mailer, { info: log }), {
  connection,
  concurrency: 5,
});
emailWorker.on('failed', (job, err) => log(describeFailure(job, err)));

const aiWorker = ai
  ? new Worker<AiDraftJob>(
      AI_QUEUE,
      (job) => runDraft({ db, storage, ai, log }, job.data.postId),
      // A draft with video can take minutes.
      { connection, concurrency: 2, lockDuration: 300_000 },
    )
  : null;
aiWorker?.on('failed', (job, err) =>
  log({ msg: 'ai job failed', jobId: job?.id, errorName: err.name }),
);

let stopping = false;
let metricsCheckedAt = 0;
let ticking: Promise<void> = Promise.resolve();
let timer: NodeJS.Timeout | undefined;

// One tick at a time: the next is scheduled only after this one finishes.
async function tick() {
  try {
    await db.execute(sql`select 1`);
    await runDuePublishes({
      db,
      graph,
      storage,
      encKey,
      alert,
      log,
      stopping: () => stopping,
    });
    // Numbers are read after publishing, in the same loop, so they never hold a post up for long.
    if (!stopping && Date.now() - metricsCheckedAt >= METRICS.checkEveryMinutes * 60_000) {
      metricsCheckedAt = Date.now();
      const read = await refreshMetrics({ db, graph, encKey, log });
      if (read > 0) log({ msg: 'metrics read', platforms: read });
    }
    if (HEARTBEAT) await writeFile(HEARTBEAT, new Date().toISOString());
  } catch (err) {
    // Never the message: a query error carries bound values.
    log({ msg: 'publish tick failed', errorName: err instanceof Error ? err.name : 'unknown' });
  }
}
function loop() {
  ticking = tick().finally(() => {
    if (!stopping) timer = setTimeout(loop, PUBLISH_EVERY_MS);
  });
}
loop();
log({ msg: 'worker started', ai: ai ? 'on' : 'off' });

const shutdown = async () => {
  stopping = true;
  clearTimeout(timer);
  await ticking;
  await aiWorker?.close();
  await emailWorker.close();
  await emailQueue.close();
  connection.disconnect();
  await db.$client.end();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
