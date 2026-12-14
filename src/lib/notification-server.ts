import "server-only";
import { hasPermission } from "@/lib/auth";
import { db, forCompany } from "@/lib/db";

/**
 * G3 — إشعارات التطبيق (المكتبي workflow_service.py):
 * أنواع الإشعار (112–113) · المستهدفون (442–452) · الدفع (455–463) ·
 * القراءة (2595–2545) · المسح القديم (2697–2712).
 * المستهدفون: مشاركون نشطون من نفس الشركة مع صلاحية حالية لرؤية العقد.
 */

export const NOTIF_STAGE = "stage_change";
export const NOTIF_MESSAGE = "new_message";
// التقرير اليومي الإلزامي للميدان (قرار المالك 2026-11) — «يوجد تقرير من الموقع الفلاني لم يتم اليوم»
export const NOTIF_DAILY_REPORT = "daily_report";

/** companyId comes from the authenticated session, never notification input. */
export async function notifyTransaction(event: {
  companyId: number;
  transactionType: "contract";
  transactionId: number;
  type: string;
  text: string;
  excludeUserId: number;
}): Promise<number> {
  const { companyId, transactionType, transactionId, type, excludeUserId } = event;
  const text = event.text.trim();
  if (!Number.isSafeInteger(companyId) || companyId <= 0 || !text) return 0;

  const client = forCompany(companyId);
  const contract = await client.contract.findFirst({ where: { id: transactionId }, select: { id: true } });
  if (!contract) return 0;

  // Participation controls relevance. The same policy as contract details controls entitlement.
  const participants = await client.user.findMany({
    where: {
      companyId,
      active: true,
      id: { not: excludeUserId },
      participations: { some: { companyId, transactionType, transactionId } },
    },
    select: { id: true, role: true },
  });
  const recipients = await Promise.all(participants.map(async ({ id, role }) => (
    (await hasPermission(id, role, "screen_contracts")) ? id : null
  )));
  const data = recipients.flatMap((id) => id === null ? [] : [{ userId: id, transactionType, transactionId, type, text }]);
  if (!data.length) return 0;
  return (await client.appNotification.createMany({ data })).count;
}
