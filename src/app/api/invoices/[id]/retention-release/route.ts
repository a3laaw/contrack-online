import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { adminGuard, audit, jsonError, ok, parseDay, todayStr } from "@/lib/api-utils";
import { invoiceHistoryWriteGuard } from "@/lib/invoice-module-server";
import { r3 } from "@/lib/contrack-core";
import { canReleaseRetention } from "@/lib/phase-a-core";
import { canInvoiceReleaseRetention } from "@/lib/invoice-state-core";
import { ensurePeriodForDate, buildAccountResolver, postNamedEntry, resolveNamedSide } from "@/lib/journal-server";
import { resolveContractSubsidiary } from "@/lib/subsidiary-server";
import { resolveInvoiceIssueSides, resolveRetentionSide } from "@/lib/invoice-server";
import { resolvePostingAccountCodes } from "@/lib/default-accounts-server";
import { splitWriteError } from "@/lib/domain-errors";

type P = { params: Promise<{ id: string }> };

/**
 * الإفراج عن محتجزات مستخلص العميل (المرحلة أ — docs/retention-subipc-advance-design.md §1.4):
 *  • حواجز: غير ملغاة · محتجز > 0 · غير مفرج عنه · فترة التاريخ مفتوحة.
 *  • القيد: مدين ذمم/فرعي العقد · دائن 1122 بمبلغ R — نقل الالتزام من محتجز
 *    إلى ذمم قابلة للتحصيل، ثم يُحصَّل بسند قبض عادي (لا تغيير على منطق القبض).
 *  • حدث عقد + تدقيق. مدير حصرًا (adminGuard).
 */
export async function POST(req: NextRequest, { params }: P) {
  const guard = await adminGuard(req);
  if ("response" in guard) return guard.response;
  const { id: idStr } = await params;
  const id = Number(idStr);
  if (!Number.isFinite(id)) return jsonError("معرف غير صالح");

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const releaseDate = parseDay(body.releaseDate) || todayStr();

  try {
    // (إعادة الصياغة — قاعدة المالك): الحسم قبل بدء المعاملة — لا قراءة companySetting داخلها.
    const accCodes = await resolvePostingAccountCodes();
    const result = await db.$transaction(
      async (tx) => {
        const inv = await tx.invoice.findUnique({
          where: { id },
          select: {
            id: true,
            invoiceNumber: true,
            invoiceDate: true,
            status: true,
            state: true,
            total: true,
            retentionAmount: true,
            retentionReleased: true,
            customerId: true,
            contractId: true,
            customer: { select: { name: true } },
            contract: { select: { id: true, contractNumber: true } },
          },
        });
        if (!inv) throw new Error("الفاتورة غير موجودة");
        const historical = await invoiceHistoryWriteGuard(tx, guard.user, inv);
        if (historical) return { historical };

        // ز2 — الإفراج عن المحتجزات على المعتمد حصرًا (docs/boq-state-timeline-design.md §3:
        // «لا إفراج محتجزات إلا على state=معتمد») — المحتجز لقطة اعتماد لا لقطة إعداد
        if (!canInvoiceReleaseRetention(inv.state)) {
          throw new Error(`الفاتورة بحالة ولاية «${inv.state}» — الإفراج عن المحتجزات على المعتمد حصرًا`);
        }

        const retentionAmount = r3(Number(inv.retentionAmount));
        const gate = canReleaseRetention({
          status: inv.status,
          retentionAmount,
          retentionReleased: inv.retentionReleased,
        });
        if (!gate.ok) throw new Error(gate.error);

        // بوابة الفترة المالية — قبل أي كتابة
        const period = await ensurePeriodForDate(tx, releaseDate);
        if (!period.open) throw new Error(`فترة ${releaseDate.slice(0, 7)} مقفلة — لا يمكن النشر عليها.`);

        // مدين الإفراج: الفرعي الآلي للعقد (اتساقًا مع قيد الإصدار) وإلا طرف العملاء المعلن
        let debitSide: { name: string; accountId: number | null } | null = null;
        if (inv.contractId) {
          try {
            const sub = await resolveContractSubsidiary(tx, inv.contractId, "ar", accCodes);
            if (sub) debitSide = { accountId: sub.id, name: sub.name };
          } catch {
            // الفرعي غير متاح — الطرف المعلن كما هو
          }
        }
        if (!debitSide) {
          const sides = await resolveInvoiceIssueSides(tx);
          debitSide = sides.debit;
        }
        const creditSide = await resolveRetentionSide(tx, accCodes);

        // (إصلاح عطل M2) بوابة الحسابات الحقيقية — لا سقوط صامت على 2999: رسالة تسمي الحساب الناقص
        const resolver = await buildAccountResolver(tx);
        const creditId = await resolveNamedSide(tx, { name: creditSide.name, accountId: creditSide.accountId }, resolver, accCodes);
        if (creditId === resolver.suspenseId) {
          throw new Error("حساب محتجزات العملاء (1122) غير موجود في دليل الحسابات — بذِر الدليل القياسي من شاشة دليل الحسابات أولًا.");
        }
        const debitId = await resolveNamedSide(tx, { name: debitSide.name, accountId: debitSide.accountId }, resolver, accCodes);
        if (debitId === resolver.suspenseId) {
          throw new Error("حساب ذمم العملاء (1121) غير موجود في دليل الحسابات — بذِر الدليل القياسي من شاشة دليل الحسابات أولًا.");
        }

        const entry = await postNamedEntry(tx, {
          entryDate: releaseDate,
          description: `إفراج عن محتجزات الفاتورة ${inv.invoiceNumber} — ${inv.customer.name}`,
          debit: { name: debitSide.name, accountId: debitId },
          credit: { name: creditSide.name, accountId: creditId },
          amount: retentionAmount,
          dims: { customerId: inv.customerId, contractId: inv.contractId ?? null },
          sourceType: "invoice_retention_release",
          sourceId: inv.id,
          actor: guard.user.username,
        }, accCodes);

        await tx.invoice.update({
          where: { id: inv.id },
          data: {
            retentionReleased: true,
            retentionReleasedAt: releaseDate,
            retentionReleaseEntryId: entry.id,
          },
        });

        if (inv.contractId) {
          await tx.contractEvent.create({
            data: {
              contractId: inv.contractId,
              eventType: "إفراج عن محتجزات",
              description: `إفراج عن محتجزات الفاتورة ${inv.invoiceNumber} بمبلغ ${retentionAmount} (قيد #${entry.entryNo}) — العقد ${inv.contract?.contractNumber ?? ""}`,
              username: guard.user.username,
            },
          });
        }
        await audit(tx, {
          username: guard.user.username,
          action: "إفراج محتجزات",
          entityType: "invoice",
          entityId: inv.id,
          entityName: inv.invoiceNumber,
        });
        return {
          invoiceNumber: inv.invoiceNumber,
          retentionAmount,
          entryNo: entry.entryNo,
          releasedAt: releaseDate,
        };
      },
      { timeout: 30_000, maxWait: 10_000 }
    );
    if (result.historical) return result.historical;
    return ok({ released: true, ...result });
  } catch (e) {
    const split = splitWriteError("retention-release", e);
    return jsonError(split.message, split.status);
  }
}
