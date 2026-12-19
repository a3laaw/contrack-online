import { NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { audit, authGuard, contractHistoryReadOnly, jsonError, moduleGuard, nextNumber, ok, parseDay } from "@/lib/api-utils";
import { needsMaintenanceInvoiceOwner } from "@/lib/invoice-module-server";
import { isReadOnlyUser } from "@/lib/auth";
import { isInvoiceTrialEligible } from "@/lib/pdf/invoice-trial";
import { getInvoiceTrialScope } from "@/lib/pdf/invoice-trial-server";
import { EPS, r3 } from "@/lib/contrack-core";
import { intOr, loadContractCore } from "@/lib/contrack-server";
import { computeNetDue, computeRemainingNow, validateRetentionRate } from "@/lib/phase-a-core";
import {
  buildInvoiceItems,
  buildBoqCumulativeSnapshots,
  computeInvoiceAdvanceRecoveryForContract,
  guardInvoiceBoqAvailability,
  invoicedTotalForContract,
  postInvoiceIssueEntry,
} from "@/lib/invoice-server";
import { resolvePostingAccountCodes } from "@/lib/default-accounts-server";
import { INV_STATE_APPROVED, INV_STATE_DRAFT, INV_STATE_SUBMITTED, isInvoiceState } from "@/lib/invoice-state-core";
import { isDomainError, splitWriteError } from "@/lib/domain-errors";

/**
 * الفواتير — Task 107 (استبدال كامل — منهج النواة الواحدة):
 *  • فاتورة ببنود (وصف/كمية/سعر/خصم%) وإجماليات Decimal(18,3) محصلة على الرأس محركًا.
 *  • الإصدار يولد قيدًا posted متوازنًا إلزاميًا عبر قاعدة invoice_issue
 *    (مدين ذمم العملاء / دائن إيراد العقود) داخل نفس المعاملة — لا فاتورة بلا قيد.
 *  • حالة السداد مصدرها سندات القبض عبر InvoicePaymentLink (تخصيص آلي عند تسجيل السند).
 *  • سقف الفوترة: صافي الفاتورة ≤ القيمة الحالية − مفوتر العقد (لغير الملغاة) عند الربط بعقد.
 */

/** GET: فواتير بفلاتر q/status/customerId/contractId/from/to مع الأسماء ورقم القيد المرتبط */
export async function GET(req: NextRequest) {
  const guard = await authGuard(req, "screen_invoices");
  if ("response" in guard) return guard.response;

  const sp = req.nextUrl.searchParams;
  const q = (sp.get("q") || "").trim();
  const customerId = intOr(sp.get("customerId"), 0);
  const contractId = intOr(sp.get("contractId"), 0);
  if (sp.get("view") === "contract-capacity") {
    if (contractId <= 0) return jsonError("معرف العقد غير صالح");
    const moduleResponse = await moduleGuard(guard.user.companyId, "contracting", "المقاولات");
    if (moduleResponse) return moduleResponse;
    const core = await loadContractCore(contractId);
    if (!core) return jsonError("العقد غير موجود", 404);
    const current = r3(core.current);
    const invoiced = await invoicedTotalForContract(db, contractId);
    return ok({ current, invoiced, remaining: r3(current - invoiced) });
  }
  const statusFilter = (sp.get("status") || "all").trim();
  const stateFilter = (sp.get("state") || "all").trim();
  const from = parseDay(sp.get("from"));
  const to = parseDay(sp.get("to"));

  const where: Prisma.InvoiceWhereInput = {};
  if (customerId) where.customerId = customerId;
  if (contractId) where.contractId = contractId;
  if (stateFilter !== "all") {
    // ز2 — فلتر ولاية الاعتماد (مسودة/مقدم/معتمد) — القيمة الدخيلة تُرفض صريحًا لا تُسقط
    if (!isInvoiceState(stateFilter)) return jsonError(`ولاية غير معروفة: ${stateFilter}`);
    where.state = stateFilter;
  }
  if (from || to) {
    where.invoiceDate = {};
    if (from) where.invoiceDate.gte = from;
    if (to) where.invoiceDate.lte = to;
  }
  if (statusFilter === "legacy") where.legacy = true;
  else if (["unpaid", "partial", "paid", "void"].includes(statusFilter)) where.status = statusFilter;

  const rows = await db.invoice.findMany({
    where,
    include: {
      customer: { select: { id: true, name: true, phone: true } },
      contract: { select: { id: true, contractNumber: true, contractName: true, status: true } },
      entry: { select: { id: true, entryNo: true, status: true } },
      ...(needsMaintenanceInvoiceOwner(guard.user) ? {
        workOrders: { where: { companyId: guard.user.companyId }, select: { contractId: true } },
      } : {}),
    },
    orderBy: [{ invoiceDate: "desc" }, { invoiceNo: "desc" }],
    take: 2000,
  });

  const nq = q.toLowerCase().replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي");
  const trialScope = getInvoiceTrialScope(guard.user.companyId);
  const invoices = rows
    .filter((r) => {
      if (!nq) return true;
      const hay = `${r.invoiceNumber} ${r.description} ${r.notes} ${r.customer.name} ${r.contract?.contractNumber ?? ""}`
        .toLowerCase()
        .replace(/[أإآ]/g, "ا")
        .replace(/ة/g, "ه")
        .replace(/ى/g, "ي");
      return hay.includes(nq);
    })
    .map((r) => {
      const total = Number(r.total);
      const paid = Number(r.paidAmount);
      const retentionAmount = r3(Number(r.retentionAmount));
      const advanceRecovered = r3(Number(r.advanceRecovered));
      return {
        id: r.id,
        invoiceNo: r.invoiceNo,
        invoiceNumber: r.invoiceNumber,
        ...(isInvoiceTrialEligible(r, trialScope) ? { r3aTrialPreview: true } : {}),
        customerId: r.customerId,
        customerName: r.customer.name,
        contractId: r.contractId,
        contractHistoryReadOnly: contractHistoryReadOnly(guard.user, r.contractId,
          r.workOrders?.some((order) => order.contractId === r.contractId)),
        contractNumber: r.contract?.contractNumber ?? null,
        contractName: r.contract?.contractName ?? null,
        invoiceDate: r.invoiceDate,
        dueDate: r.dueDate,
        description: r.description,
        subtotal: r3(Number(r.subtotal)),
        discountTotal: r3(Number(r.discountTotal)),
        total: r3(total),
        paidAmount: r3(paid),
        remaining: r3(r.status === "void" ? 0 : total - paid),
        // (جولة 4 — P1-7): المحتجز المعلق والمتبقي المستحق الآن —
        // (جولة 6 — P1-3): remainingNow تطرح أيضًا advanceRecovered عبر الدالة النقية المشتركة
        pendingRetention: r.status === "void" ? 0 : r3(Math.max(0, retentionAmount - (r.retentionReleased ? retentionAmount : 0))),
        remainingNow: computeRemainingNow({
          status: r.status,
          total,
          paidAmount: paid,
          retentionAmount,
          retentionReleased: r.retentionReleased,
          advanceRecovered,
        }),
        // المرحلة (أ) — المحتجزات والدفعة المقدمة (docs/retention-subipc-advance-design.md §1/§2)
        retentionRate: r3(Number(r.retentionRate)),
        retentionAmount,
        retentionReleased: r.retentionReleased,
        advanceRecovered,
        netDue: r.status === "void" ? 0 : computeNetDue(total, retentionAmount, advanceRecovered),
        status: r.status,
        // ز2 — ولاية الاعتماد وتفاصيلها (docs/boq-state-timeline-design.md §3)
        state: r.state,
        submitBy: r.submitBy,
        submitAt: r.submitAt,
        approveBy: r.approveBy,
        approveAt: r.approveAt,
        legacy: r.legacy,
        entryId: r.entry?.id ?? null,
        entryNo: r.entry?.entryNo ?? null,
        notes: r.notes,
        createdAt: r.createdAt,
      };
    });

  return ok({ invoices });
}

/** POST: إصدار فاتورة — بنود + قيد إصدار آلي في نفس المعاملة + سقف الفوترة + حدث العقد */
export async function POST(req: NextRequest) {
  const guard = await authGuard(req, "screen_invoices");
  if ("response" in guard) return guard.response;
  // جولة الأساس ③ — المراجع للقراءة فقط: لا إصدار فواتير خادميًا (المحاسب والبقية كما هم)
  if (await isReadOnlyUser(guard.user.id, guard.user.role)) {
    return jsonError("حسابك للقراءة فقط (مراجع) — لا يمكن إصدار الفواتير", 403);
  }

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const customerId = intOr(body.customerId, 0);
  const contractId = intOr(body.contractId, 0) || null;
  if (contractId) {
    const moduleResponse = await moduleGuard(guard.user.companyId, "contracting", "المقاولات");
    if (moduleResponse) return moduleResponse;
  }
  // جسر الإنجاز إلى الفوترة (docs/revisions-ipc-design.md §2.4) — ربط اختياري بدفعة خطة السداد
  const paymentId = intOr(body.paymentId, 0) || null;
  if (!customerId) return jsonError("العميل مطلوب");
  const invoiceDate = parseDay(body.invoiceDate);
  if (!invoiceDate) return jsonError("تاريخ الفاتورة مطلوب بصيغة YYYY-MM-DD");
  const dueDate = parseDay(body.dueDate) || "";
  const notes = String(body.notes || "").trim();
  const description = String(body.description || "").trim();
  // ز2 — «حفظ كمسودة» خيار صريح: بلا قيد ولا لقطات مجمدة حتى الاعتماد (§3) —
  // أي قيمة أخرى غير «مسودة» ترفض صريحًا (المفردات مقفلة) والغياب يعني الإصدار الفوري معتمدًا كما اليوم
  const requestedState = String(body.state || INV_STATE_APPROVED).trim();
  if (!isInvoiceState(requestedState)) {
    return jsonError(`ولاية غير معروفة: ${requestedState} — المسموح «مسودة» فقط عند الإنشاء`);
  }
  if (requestedState === INV_STATE_SUBMITTED) {
    return jsonError("الإنشاء معتمدًا أو كمسودة — التقديم عملية صريحة بعد الإنشاء (مسودة ← مقدم)");
  }
  const asDraft = requestedState === INV_STATE_DRAFT;

  const built = buildInvoiceItems(body.items);
  if (!built.ok) return jsonError(built.error);

  // المرحلة (أ) — المحتجزات: نسبة 0-25% على مستخلص عقد حصرًا (docs/retention-subipc-advance-design.md §1)
  const rateCheck = validateRetentionRate(body.retentionRate);
  if (!rateCheck.ok) return jsonError(rateCheck.error);
  const retentionRate = contractId ? rateCheck.rate : 0;
  if (rateCheck.rate > 0 && !contractId) {
    return jsonError("المحتجزات مفهوم تعاقدي — تُحدد على فاتورة مرتبطة بعقد فقط");
  }

  const [customer, contract] = await Promise.all([
    db.customer.findUnique({ where: { id: customerId }, select: { id: true, name: true } }),
    contractId ? db.contract.findUnique({ where: { id: contractId }, select: { id: true, customerId: true, contractNumber: true, status: true } }) : Promise.resolve(null),
  ]);
  if (!customer) return jsonError("العميل غير موجود", 404);
  if (contractId && !contract) return jsonError("العقد غير موجود", 404);
  if (contract && contract.customerId !== customerId) {
    return jsonError("الفاتورة يجب أن تخص عميل العقد");
  }

  // جسر الإنجاز إلى الفوترة — تحقق الربط: الدفعة بنفس العقد + بلا فاتورة نشطة مرتبطة بها
  if (paymentId) {
    if (!contractId) return jsonError("الربط بدفعة الخطة يتطلب عقدًا");
    const pay = await db.paymentPlanItem.findUnique({ where: { id: paymentId }, select: { id: true, contractId: true, title: true } });
    if (!pay) return jsonError("دفعة الخطة غير موجودة", 404);
    if (pay.contractId !== contractId) return jsonError("دفعة الخطة لا تنتمي لهذا العقد");
    const linked = await db.invoice.findFirst({
      where: { paymentId, status: { not: "void" } },
      select: { invoiceNumber: true },
    });
    if (linked) return jsonError(`دفعة الخطة مرتبطة بفاتورة سارية (${linked.invoiceNumber})`);
  }

  // م2 §10.2 — علامة التحويل من التنبؤ (opt-in — كل المسارات القائمة بلا علم بها):
  // مسودة واحدة نشطة لكل عقد في مسار التحويل — المسودات لا تستهلك الفجوة (ز2)
  // فتحويل ثانٍ كان سيقترح الفجوات نفسها مرتين
  const fromForecast = body.fromForecast === true;
  if (fromForecast && contractId) {
    const existingDraft = await db.invoice.findFirst({
      where: { contractId, state: INV_STATE_DRAFT, status: { not: "void" } },
      select: { invoiceNumber: true },
    });
    if (existingDraft) {
      return jsonError(
        `لديك مسودة مستخلص قائمة (${existingDraft.invoiceNumber}) — حرّرها أو ألغِها قبل التحويل من جديد`,
        409
      );
    }
  }

  // سقف الفوترة: المفوتر **المعتمد** (ز2) + هذه الفاتورة ≤ القيمة الحالية
  // المسودة/المقدم لا تستهلكان القيمة — والمنافسة تُحسم لحظة الاعتماد (§3)
  let core: Awaited<ReturnType<typeof loadContractCore>> | null = null;
  let invoicedBefore = 0;
  if (contractId) {
    core = await loadContractCore(contractId);
    if (!core) return jsonError("العقد غير موجود", 404);
    const invoicedAgg = await db.invoice.aggregate({
      where: { contractId, status: { not: "void" }, state: INV_STATE_APPROVED },
      _sum: { total: true },
    });
    invoicedBefore = r3(Number(invoicedAgg._sum.total || 0));
    const remaining = r3(core.current - invoicedBefore);
    if (built.total > remaining + EPS) {
      return jsonError(`الفاتورة تتجاوز المتبقي من العقد (${remaining} د.ك)`);
    }
    // ز1 — حارس المتاح الكمي (مرآة SubIPC §3.4): أسطر بنود BOQ لا تتجاوز متاح كل بند
    // (ز2: الخريطة معتمد حصرًا — المسودات المنافسة لا تستهلك المتاح، والتحسم لحظة الاعتماد)
    const boqGuard = await guardInvoiceBoqAvailability(db, contractId, built.items);
    if (!boqGuard.ok) return jsonError(boqGuard.error);
  }

  // مزامنة عدّاد INV مع أعلى invoiceNo قائمة (الفواتير المرحَّلة من أرشيف ما قبل
  // Task 107 حملت الأرقام نفسها والعدّاد قد يكون أدنى منها أو غير موجود أصلًا —
  // والتراجع داخل المعاملة الفاشلة كان يُعيد نفس الرقم في كل محاولة)
  const maxNoAgg = await db.invoice.aggregate({ _max: { invoiceNo: true } });
  const maxInvoiceNo = maxNoAgg._max.invoiceNo ?? 0;
  if (maxInvoiceNo > 0) {
    const seqRow = await db.numberSequence.findFirst({ where: { name: "voucher:INV" } });
    if (!seqRow) {
      await db.numberSequence.create({ data: { name: "voucher:INV", lastNo: maxInvoiceNo } });
    } else if (Number(seqRow.lastNo) < maxInvoiceNo) {
      await db.numberSequence.update({
        where: { companyId_name: { companyId: seqRow.companyId, name: "voucher:INV" } },
        data: { lastNo: maxInvoiceNo },
      });
    }
  }

  let lastError: unknown = null;
  // (إعادة الصياغة — قاعدة المالك): الحسم قبل بدء أي معاملة — قراءة مخزن واحدة ثم تمرير الأكواد.
  const accCodes = await resolvePostingAccountCodes();
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const created = await db.$transaction(
        async (tx) => {
          // INV-#### عدّاد لا يتراجع — invoiceNo التسلسلي من الرقم نفسه
          const invoiceNumber = await nextNumber("INV", 4, tx);
          const invoiceNo = intOr(invoiceNumber.replace(/^INV-/, ""), 0);
          // المرحلة (أ) — المحتجز الفعلي + لقطة استرداد الدفعة المقدمة (محسوبة خادميًا داخل المعاملة)
          // ز2 — المسودة: بلا لقطة استرداد ولا لقطات تراكمي — تُجمّد كلها لحظة الاعتماد
          const retentionAmount = contractId ? r3((built.total * retentionRate) / 100) : 0;
          // (جولة 5 — P0-1) اللقطة تشمل تصفية المقبوضات غير المُصفّاة على 2140 مع آلية advanceAmount
          const advanceRecovered =
            contractId && !asDraft
              ? await computeInvoiceAdvanceRecoveryForContract(tx, contractId, built.total, retentionAmount, accCodes)
              : 0;
          // ز1 — حارس المتاح لحظة الحقيقة داخل المعاملة (سباق متوازي يتراجع كليًا)
          let boqTxMap = new Map<number, number>();
          if (contractId) {
            const boqGuard = await guardInvoiceBoqAvailability(tx, contractId, built.items);
            if (!boqGuard.ok) throw new Error(boqGuard.error);
            boqTxMap = boqGuard.invoicedBeforeByBoqItem;
          }
          const invoice = await tx.invoice.create({
            data: {
              invoiceNumber,
              invoiceNo,
              customerId,
              contractId,
              paymentId,
              invoiceDate,
              dueDate,
              description,
              subtotal: built.subtotal,
              discountTotal: built.discountTotal,
              total: built.total,
              retentionRate,
              retentionAmount,
              advanceRecovered,
              notes,
              state: requestedState, // ز2 — الافتراضي معتمد (المسارات القائمة حرفيًا) والمسودة خيار صريح
            },
          });
          await tx.invoiceItem.createMany({
            data: built.items.map((it, i) => ({
              invoiceId: invoice.id,
              description: it.description,
              quantity: it.quantity,
              unitPrice: it.unitPrice,
              discountPct: it.discountPct,
              lineTotal: it.lineTotal,
              sortOrder: i,
              boqItemId: it.boqItemId ?? null,
              // ز1 — لقطة التراكمي: تُجمّد لحظة الإصدار للمعتمد الفوري، ولحظة الاعتماد للمسودة (ز2 §3)
              cumulativeQty: contractId && !asDraft ? buildBoqCumulativeSnapshots(built.items, boqTxMap)[i] ?? 0 : 0,
            })),
          });

          // قيد الإصدار الآلي — فشله يتراجع عن الإصدار كله (لا فاتورة معتمدة بلا قيد)
          // ز2 — المسودة بلا قيد: النشر ينتقل إلى لحظة الاعتماد مع تحقق الفترة المفتوحة وقتها (§3)
          // المرحلة (أ) — مع محتجزات: 3 أسطر (ذمم total−R · محتجزات R · إيراد total)
          const entry = asDraft
            ? null
            : await postInvoiceIssueEntry(
            tx,
            {
              id: invoice.id,
              invoiceNumber,
              invoiceDate,
              total: built.total,
              customerId,
              contractId,
              retentionAmount,
              advanceRecovered,
            },
            customer.name,
            guard.user.username,
            accCodes
          );

          if (contractId && contract) {
            // ز2 — صيغة الحدث تميز المسودة عن الإصدار الفوري
            const retentionNote = retentionAmount > 0 ? ` — محتجزات ${retentionAmount} (${retentionRate}%)` : "";
            const advanceNote = advanceRecovered > 0 ? ` — استرداد دفعة مقدمة ${advanceRecovered}` : "";
            const eventText = asDraft
              ? `إنشاء مسودة المستخلص ${invoiceNumber} بمبلغ ${built.total} — بلا قيد حتى الاعتماد${retentionNote} — العقد ${contract.contractNumber}`
              : `إصدار فاتورة ${invoiceNumber} بمبلغ ${built.total} (قيد #${entry?.entryNo ?? ""})${retentionNote}${advanceNote} — العقد ${contract.contractNumber}`;
            await tx.contractEvent.create({
              data: {
                contractId,
                eventType: asDraft ? "إنشاء مسودة مستخلص" : "إصدار فاتورة",
                description: eventText,
                username: guard.user.username,
              },
            });
          }
          await audit(tx, {
            username: guard.user.username,
            action: "إنشاء",
            entityType: "invoice",
            entityId: invoice.id,
            entityName: invoiceNumber,
          });
          return { invoice, entryNo: entry?.entryNo ?? null };
        },
        { timeout: 30_000, maxWait: 10_000 }
      );
      return ok(
        {
          invoice: {
            id: created.invoice.id,
            invoiceNumber: created.invoice.invoiceNumber,
            customerId,
            customerName: customer.name,
            contractId,
            contractNumber: contract?.contractNumber ?? null,
            invoiceDate,
            total: built.total,
            state: requestedState,
            retentionRate,
            retentionAmount: created.invoice.retentionAmount ? r3(Number(created.invoice.retentionAmount)) : 0,
            advanceRecovered: created.invoice.advanceRecovered ? r3(Number(created.invoice.advanceRecovered)) : 0,
            netDue: computeNetDue(built.total, Number(created.invoice.retentionAmount), Number(created.invoice.advanceRecovered)),
            entryNo: asDraft ? null : created.entryNo ?? null,
          },
          financials: core
            ? {
                current: core.current,
                invoiced: r3(invoicedBefore + (asDraft ? 0 : built.total)),
                remaining: r3(core.current - invoicedBefore - (asDraft ? 0 : built.total)),
              }
            : undefined,
        },
        201
      );
    } catch (e) {
      const msg = e instanceof Error ? e.message : "";
      if (isDomainError(msg)) {
        return jsonError(msg, 400); // أخطاء التحقق الدلالي/المحاسبي — رسالة السبب الحقيقية لا إعادة محاولة
      }
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002" && attempt < 4) {
        lastError = e; // تضارب رقم الفاتورة — أعِد المحاولة
        continue;
      }
      lastError = e;
      break;
    }
  }
  const split = splitWriteError("invoice-create", lastError);
  return jsonError(split.message, split.status);
}
