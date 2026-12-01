import { Worker } from 'bullmq';
import { Redis } from 'ioredis';
import { handleEmailJob } from './email.js';
import { createMailer } from './mailer.js';

function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing environment variable ${name}`);
  return v;
}

const mailer = createMailer(required('SMTP_URL'), required('MAIL_FROM'));
// BullMQ's blocking reads need maxRetriesPerRequest: null.
const connection = new Redis(required('REDIS_URL'), { maxRetriesPerRequest: null });

const log = (obj: Record<string, unknown>) =>
  console.log(JSON.stringify({ ts: new Date(), ...obj }));

const worker = new Worker('email', (job) => handleEmailJob(job, mailer, { info: log }), {
  connection,
  concurrency: 5,
});
worker.on('failed', (job, err) =>
  // The error message never includes the job data, so the link stays out of logs.
  log({ msg: 'email failed', jobId: job?.id, attempt: job?.attemptsMade, error: err.message }),
);
log({ msg: 'worker started', queue: 'email' });

const shutdown = async () => {
  await worker.close();
  connection.disconnect();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
