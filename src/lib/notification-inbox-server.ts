import "server-only";
import { Prisma } from "@prisma/client";
import { hasPermission, type SessionUser } from "@/lib/auth";
import { db } from "@/lib/db";

type InboxViewer = Pick<SessionUser, "id" | "companyId" | "role">;

type InboxRow = {
  id: number;
  transactionType: string;
  transactionId: number;
  type: string;
  text: string;
  createdAt: Date;
  unreadTotal: bigint;
};

/** This inbox currently links to contracts only. No edits to unresolvable legacy rows. */
async function visibleInbox(user: InboxViewer): Promise<Prisma.Sql> {
  if (user.companyId <= 0 || !(await hasPermission(user.id, user.role, "screen_contracts"))) {
    return Prisma.sql`FALSE`;
  }
  // The recipient owns the notice; the referenced contract supplies the company boundary.
  return Prisma.sql`n.user_id = ${user.id}
    AND n.transaction_type = 'contract'
    AND EXISTS (
      SELECT 1 FROM contracts c WHERE c.id = n.transaction_id AND c.company_id = ${user.companyId}
    )`;
}

export async function notificationInbox(user: InboxViewer) {
  const visible = await visibleInbox(user);
  // A single snapshot computes the badge before applying the 100-item display limit.
  const rows = await db.$queryRaw<InboxRow[]>`
    SELECT n.id, n.transaction_type AS "transactionType", n.transaction_id AS "transactionId",
           n.type, n.text, n.created_at AS "createdAt", COUNT(*) OVER () AS "unreadTotal"
    FROM notifications n
    WHERE ${visible} AND NOT n.is_read
    ORDER BY n.id DESC
    LIMIT 100`;
  return {
    items: rows.map(({ id, transactionType, transactionId, type, text, createdAt }) => ({
      id, transactionType, transactionId, type, text, createdAt,
    })),
    count: Number(rows[0]?.unreadTotal ?? 0),
  };
}

export async function markNotificationRead(id: number, user: InboxViewer): Promise<boolean> {
  const visible = await visibleInbox(user);
  return (await db.$executeRaw`
    UPDATE notifications n SET is_read = TRUE WHERE ${visible} AND n.id = ${id}`) > 0;
}

export async function markAllNotificationsRead(user: InboxViewer): Promise<number> {
  const visible = await visibleInbox(user);
  return db.$executeRaw`
    UPDATE notifications n SET is_read = TRUE WHERE ${visible} AND NOT n.is_read`;
}

/** Only explicit cleanup retains the existing deletion behavior, within the visible inbox. */
export async function clearOldNotifications(user: InboxViewer, days = 30): Promise<number> {
  const visible = await visibleInbox(user);
  const cutoff = new Date(Date.now() - Math.max(1, Math.trunc(days)) * 24 * 60 * 60 * 1000);
  return db.$executeRaw`
    DELETE FROM notifications n WHERE ${visible} AND (n.is_read OR n.created_at < ${cutoff})`;
}
