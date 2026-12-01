import type { InviteEmailJob } from '@cap/shared';

export interface Rendered {
  subject: string;
  text: string;
  html: string;
}

/** User-provided names go into HTML, so every one is escaped. */
export const escapeHtml = (s: string): string =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

export function renderInvite(job: InviteEmailJob): Rendered {
  const { inviterName, workspaceName, link } = job;
  const where = workspaceName === null ? 'Campaign Posting as an Owner' : workspaceName;
  const subject =
    workspaceName === null
      ? "You're invited to Campaign Posting as an Owner"
      : `You're invited to ${workspaceName} on Campaign Posting`;
  const sentence =
    workspaceName === null
      ? `${inviterName} has invited you to Campaign Posting as an Owner.`
      : `${inviterName} has invited you to join ${where} on Campaign Posting.`;
  const text = `${sentence}\n\nAccept the invite here:\n${link}\n\nThis link works for 7 days.\n`;
  const htmlSentence =
    workspaceName === null
      ? `${escapeHtml(inviterName)} has invited you to Campaign Posting as an Owner.`
      : `${escapeHtml(inviterName)} has invited you to join ${escapeHtml(workspaceName)} on Campaign Posting.`;
  const safeLink = escapeHtml(link);
  const html =
    `<p>${htmlSentence}</p>` +
    `<p><a href="${safeLink}">Accept the invite</a></p>` +
    `<p>Or paste this link into your browser:<br>${safeLink}</p>` +
    '<p>This link works for 7 days.</p>';
  return { subject, text, html };
}
