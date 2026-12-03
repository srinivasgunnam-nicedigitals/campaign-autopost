import type { PostAlert } from '@cap/core';
import { and, type Db, eq, inArray, or, schema } from '@cap/db';
import type { AlertEmailJob } from '@cap/shared';

/** Emails the brand's approvers and admins, and the Owners, about one post. */
export function createAlerter(
  db: Db,
  appUrl: string,
  enqueue: (job: AlertEmailJob) => Promise<void>,
) {
  return async (alert: PostAlert): Promise<void> => {
    const [ws] = await db
      .select()
      .from(schema.workspaces)
      .where(eq(schema.workspaces.id, alert.workspaceId));
    if (!ws) return;
    const people = await db
      .selectDistinct({ email: schema.users.email })
      .from(schema.users)
      .leftJoin(
        schema.workspaceMembers,
        and(
          eq(schema.workspaceMembers.userId, schema.users.id),
          eq(schema.workspaceMembers.workspaceId, ws.id),
        ),
      )
      .where(
        or(
          eq(schema.users.isOwner, true),
          inArray(schema.workspaceMembers.role, ['approver', 'admin']),
        ),
      );
    const link = `${appUrl.replace(/\/+$/, '')}/w/${encodeURIComponent(ws.slug)}/review/${alert.postId}`;
    for (const { email } of people) {
      await enqueue({
        kind: 'alert',
        to: email,
        workspaceName: ws.name,
        subject: alert.subject,
        message: alert.message,
        link,
      });
    }
  };
}
