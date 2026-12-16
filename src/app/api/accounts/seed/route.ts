import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { audit, authGuard, jsonError, ok } from "@/lib/api-utils";
import { isReadOnlyUser } from "@/lib/auth";
import { completeChartOfAccounts } from "@/lib/accounting-server";

/**
 * بذر الدليل الكويتي القياسي — Task 102 (إصلاح عطل M1).
 * POST: إكمال الدليل الناقص idempotent بالكود — يضيف الحسابات الغائبة فقط
 * ويحافظ على كل موجود (يشمل 2999 التسوية ومنشآت العميل) — لا رفض 409 لأي شركة.
 * يعيد عدد المضاف (0 = الدليل مكتمل مسبقًا) وعدد الحسابات بعد الإكمال.
 */
export async function POST(req: NextRequest) {
  const guard = await authGuard(req, "screen_chart_of_accounts");
  if ("response" in guard) return guard.response;
  if (await isReadOnlyUser(guard.user.id, guard.user.role)) {
    return jsonError("حسابك للقراءة فقط (مراجع) — لا يمكن بذر دليل الحسابات", 403);
  }

  const result = await db.$transaction(async (tx) => {
    const r = await completeChartOfAccounts(tx as unknown as Parameters<typeof completeChartOfAccounts>[0]);
    await audit(tx, {
      username: guard.user.username,
      action: "بذر دليل الحسابات الكويتي القياسي",
      entityType: "account",
      entityName: `دليل الحسابات (أُضيف ${r.added} · الإجمالي ${r.count})`,
      newStatus: r.added > 0 ? "seeded" : "already-complete",
    });
    return r;
  }, { timeout: 30_000, maxWait: 10_000 });

  return ok({
    seeded: true,
    added: result.added,
    count: result.count,
    message:
      result.added > 0
        ? `تم إكمال الدليل الكويتي — أُضيف ${result.added} حسابًا`
        : "الدليل مكتمل مسبقًا — لا حسابات ناقصة",
  });
}
