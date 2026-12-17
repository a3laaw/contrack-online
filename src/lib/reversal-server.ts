/**
 * reversal-server.ts — تسمية قيد العكس وقت القراءة (بند الدفعة 3):
 * قيد العكس المبني من عكس سند أو عكس قيد يأخذ أسطره ووصف سطره من الأصل، فيُقرأ في
 * الكشوف وتفاصيل الأستاذ بعبارة الأصل («سداد …») وكأنه حركة سداد جديدة مدينًا.
 * هنا نشتق التسمية من نوع الحركة الموجود (sourceType) ومرجعها (sourceId / reversalOfId)
 * ونظهر رقم السند الأصلي — بلا أي تحديث للقيود التاريخية وبلا أثر مالي إضافي.
 */
import { db } from "@/lib/db";
import { voucherTypeLabel } from "@/lib/format";

/** الشكل الأدنى المطلوب من القيد لاكتقاف تسمية العكس */
export interface ReversalEntryProbe {
  id: number;
  sourceType: string;
  sourceId: number | null;
  reversalOfId: number | null;
  entryNo: number;
  cancelReason?: string | null;
}

/** خريطة قيد→تسمية عكس للقيود العكسية فقط (voucher_cancel / reversal / voucher_restore) */
export async function buildReversalLabels(entries: ReversalEntryProbe[]): Promise<Map<number, string>> {
  const labels = new Map<number, string>();
  const cancelVoucherIds = entries.filter((e) => e.sourceType === "voucher_cancel" && e.sourceId).map((e) => e.sourceId as number);
  const reversalOfIds = entries.filter((e) => e.sourceType === "reversal" && e.reversalOfId).map((e) => e.reversalOfId as number);

  const vouchers = cancelVoucherIds.length
    ? await db.voucher.findMany({ where: { id: { in: cancelVoucherIds } }, select: { id: true, vtype: true, voucherNumber: true, cancelReason: true } })
    : [];
  const voucherById = new Map(vouchers.map((v) => [v.id, v]));

  const originals = reversalOfIds.length
    ? await db.journalEntry.findMany({ where: { id: { in: reversalOfIds } }, select: { id: true, entryNo: true, description: true } })
    : [];
  const originalById = new Map(originals.map((e) => [e.id, e]));

  for (const e of entries) {
    if (e.sourceType === "voucher_cancel" && e.sourceId) {
      const v = voucherById.get(e.sourceId);
      if (v) {
        const reason = (v.cancelReason || e.cancelReason || "").trim();
        labels.set(e.id, `عكس ${voucherTypeLabel(v.vtype)} ${v.voucherNumber}${reason ? ` · سبب الإلغاء: ${reason}` : ""}`);
      }
    } else if (e.sourceType === "reversal" && e.reversalOfId) {
      const orig = originalById.get(e.reversalOfId);
      if (orig) {
        const reason = (e.cancelReason || "").trim();
        labels.set(e.id, `قيد عكسي للقيد #${orig.entryNo}${reason ? ` · السبب: ${reason}` : ""}`);
      }
    }
  }
  return labels;
}
