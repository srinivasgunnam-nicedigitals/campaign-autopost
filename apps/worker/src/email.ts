import type { EmailJob } from '@cap/shared';
import { renderInvite } from './templates/invite.js';

export interface Mailer {
  send(msg: { to: string; subject: string; text: string; html: string }): Promise<void>;
}

export interface JobLike {
  id?: string;
  data: EmailJob;
}

export interface JobLogger {
  info(obj: Record<string, unknown>): void;
}

/**
 * Sends one queued email. The invite link is a credential, so logs carry only the job id
 * and the recipient's domain.
 */
export async function handleEmailJob(
  job: JobLike,
  mailer: Mailer,
  log: JobLogger = { info: () => {} },
): Promise<void> {
  const { data } = job;
  switch (data.kind) {
    case 'invite': {
      const { subject, text, html } = renderInvite(data);
      await mailer.send({ to: data.to, subject, text, html });
      log.info({
        msg: 'email sent',
        jobId: job.id,
        kind: data.kind,
        domain: data.to.split('@')[1],
      });
      return;
    }
    default: {
      const kind = (data as { kind?: string }).kind;
      throw new Error(`Unknown email job kind: ${kind}`);
    }
  }
}
