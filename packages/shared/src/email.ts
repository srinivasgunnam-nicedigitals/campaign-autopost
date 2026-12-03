/** Jobs on the `email` queue; the API produces them and the worker sends them. */
export interface InviteEmailJob {
  kind: 'invite';
  to: string;
  inviterName: string;
  /** null for an Owner invite (not tied to a brand). */
  workspaceName: string | null;
  link: string;
}
/** Tells a brand's approvers and admins that something about a post needs them. */
export interface AlertEmailJob {
  kind: 'alert';
  to: string;
  workspaceName: string;
  subject: string;
  message: string;
  link: string;
}
export type EmailJob = InviteEmailJob | AlertEmailJob;

/** Jobs on the `ai` queue: write a draft for one post. */
export const AI_QUEUE = 'ai';
export interface AiDraftJob {
  postId: string;
}
