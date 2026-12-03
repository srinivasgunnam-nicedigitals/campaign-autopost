import type { AlertEmailJob } from '@cap/shared';
import { escapeHtml, type Rendered } from './invite.js';

export function renderAlert(job: AlertEmailJob): Rendered {
  const subject = `${job.workspaceName}: ${job.subject}`;
  const text = `${job.subject}.\n\n${job.message}\n\nOpen the post:\n${job.link}\n`;
  const link = escapeHtml(job.link);
  const html =
    `<p><strong>${escapeHtml(job.subject)}.</strong></p>` +
    `<p>${escapeHtml(job.message)}</p>` +
    `<p><a href="${link}">Open the post</a></p>`;
  return { subject, text, html };
}
