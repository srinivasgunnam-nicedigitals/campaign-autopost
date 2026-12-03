import { AI_QUEUE, type AiDraftJob, type EmailJob } from '@cap/shared';
import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import type { EmailQueue } from './deps.js';

export const EMAIL_QUEUE = 'email';

/** BullMQ producer for the worker's `email` queue: 5 attempts, exponential backoff from 30 s. */
export function createEmailQueue(redisUrl: string): EmailQueue & { close(): Promise<void> } {
  // BullMQ requires maxRetriesPerRequest: null on its connection.
  const connection = new Redis(redisUrl, { maxRetriesPerRequest: null });
  const queue = new Queue<EmailJob>(EMAIL_QUEUE, {
    connection,
    defaultJobOptions: {
      attempts: 5,
      backoff: { type: 'exponential', delay: 30_000 },
      removeOnComplete: 1000,
      removeOnFail: 5000,
    },
  });
  return {
    async enqueue(job) {
      await queue.add(job.kind, job);
    },
    async close() {
      await queue.close();
      connection.disconnect();
    },
  };
}

/** Producer for the worker's `ai` queue. The draft job records its own failures. */
export function createAiQueue(redisUrl: string) {
  const connection = new Redis(redisUrl, { maxRetriesPerRequest: null });
  const queue = new Queue<AiDraftJob>(AI_QUEUE, {
    connection,
    defaultJobOptions: { attempts: 1, removeOnComplete: 1000, removeOnFail: 5000 },
  });
  return {
    async enqueue(postId: string) {
      await queue.add('draft', { postId });
    },
    async close() {
      await queue.close();
      connection.disconnect();
    },
  };
}
