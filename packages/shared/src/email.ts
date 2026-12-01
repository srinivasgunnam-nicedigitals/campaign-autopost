/** Jobs on the `email` queue; the API produces them and the worker sends them. */
export interface InviteEmailJob {
  kind: 'invite';
  to: string;
  inviterName: string;
  /** null for an Owner invite (not tied to a brand). */
  workspaceName: string | null;
  link: string;
}
export type EmailJob = InviteEmailJob;
