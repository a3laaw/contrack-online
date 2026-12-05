import { NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { audit, authGuard, jsonError, normalizeArabic, ok, parseDay, todayStr } from "@/lib/api-utils";
import { subContractsResponse } from "@/lib/sub-contract-response";
import type { SubContractListItem } from "@/components/contrack/contrack-types";
import { forbidden, hasPermission, isSuperRole } from "@/lib/auth";
import { EPS, r3 } from "@/lib/contrack-core";

/** صف القائمة بامتداد حقول التوافق المسطّحة فوق عقد الواجهة SubContractListItem */
type SubContractListRow = SubContractListItem & {
  subcontractorId: number;
  subcontractorName: string;
  subCode: string;
  contractId: number;
  contractNumber: string;
  contractName: string;
  customerName: string;
  startDate: string;
  endDate: string;
  description: string;
  cancelReason: string;
  cancelledAt: string | null;
  planTotal: number;
  itemsCount: number;
  planCount: number;
};

/**
 * قائمة عقود الباطن: فلاتر subcontractorId / contractId / status / q — مع paid وremaining.
 * (إصلاح عطل M5-ج) الاستجابة تحمل الكائنين المتداخلين subcontractor/contract المطابقين
 * للواجهة (s.subcontractor.name) بجانب الحقول المسطّحة القديمة — فتعمل قوائم الاختيار
 * في السندات والمطالبات والأوامر التغييرية وتفاصيل العقد.
 * الحارس: صاحب شاشة المقاولين أو شاشة السندات (منتقي السند يحتاج القائمة) —
 * والفلتر status=نشط يعزل العقود النشطة للمنتقي.
 */
export async function GET(req: NextRequest) {
  const guard = await authGuard(req);
  if ("response" in guard) return guard.response;
  if (!isSuperRole(guard.user.role)) {
    const [hasSubScreen, hasVouchersScreen] = await Promise.all([
      hasPermission(guard.user.id, guard.user.role, "screen_subcontractors"),
      hasPermission(guard.user.id, guard.user.role, "screen_vouchers"),
    ]);
    if (!hasSubScreen && !hasVouchersScreen) return forbidden();
  }

  const sp = req.nextUrl.searchParams;
  const subcontractorId = Number(sp.get("subcontractorId") || 0);
  const contractId = Number(sp.get("contractId") || 0);
  const statusFilter = (sp.get("status") || "").trim();
  const q = (sp.get("q") || "").trim();

  const where: Prisma.SubContractWhereInput = {};
  if (Number.isFinite(subcontractorId) && subcontractorId > 0) where.subcontractorId = subcontractorId;
  if (Number.isFinite(contractId) && contractId > 0) where.contractId = contractId;
  if (statusFilter && !["نشط", "متوقف", "منتهي", "ملغى"].includes(statusFilter)) {
    return jsonError(`فلتر حالة غير صالح: ${statusFilter}`);
  }
  if (statusFilter) where.status = statusFilter;

  const rows = await db.subContract.findMany({
    where,
    include: {
      subcontractor: { select: { id: true, name: true, subCode: true } },
      contract: { select: { id: true, contractNumber: true, contractName: true, customer: { select: { name: true } } } },
      planLines: { select: { amount: true } },
      _count: { select: { items: true, planLines: true } },
    },
    orderBy: { id: "desc" },
    take: 1000,
  });

  const nq = normalizeArabic(q);
  const items: SubContractListRow[] = [];
  for (const sc of rows) {
    if (nq && !normalizeArabic(`${sc.subcontractor.name} ${sc.contract.contractNumber} ${sc.description}`).includes(nq)) continue;
    const paidAgg = await db.voucher.aggregate({
      where: { subContractId: sc.id, vtype: "payment", cancelled: false, allocation: "" },
      _sum: { amount: true },
    });
    const paid = r3(Number(paidAgg._sum.amount || 0));
    const amount = Number(sc.amount);
    items.push({
      id: sc.id,
      // (إصلاح M5-ج) الكائنان المتداخلان المطابقان لعقد الواجهة + الحقول المسطّحة للتوافق
      subcontractor: { id: sc.subcontractor.id, subCode: sc.subcontractor.subCode, name: sc.subcontractor.name },
      contract: { id: sc.contract.id, contractNumber: sc.contract.contractNumber },
      subcontractorId: sc.subcontractorId,
      subcontractorName: sc.subcontractor.name,
      subCode: sc.subcontractor.subCode,
      contractId: sc.contractId,
      contractNumber: sc.contract.contractNumber,
      contractName: sc.contract.contractName,
      customerName: sc.contract.customer.name,
      amount,
      startDate: sc.startDate,
      endDate: sc.endDate,
      status: sc.status,
      description: sc.description,
      cancelReason: sc.cancelReason,
      cancelledAt: sc.cancelledAt,
      planTotal: r3(sc.planLines.reduce((s, p) => s + Number(p.amount), 0)),
      itemsCount: sc._count.items,
      planCount: sc._count.planLines,
      paid,
      remaining: r3(amount - paid),
    });
  }

  // (إصلاح م1 — الجلسة 42) عقد الاستجابة الموحد عبر subContractsResponse (نقية مشتركة
  // مع اختبار العقد) — الواجهة كلها تقرأ items (SubContractsResponse) بينما كان المسار
  // يرجّع subContracts فقط فتظهر قائمة عقد الباطن في سند الصرف فارغة ويقدح السطر 235
  // find على undefined. يُرجَّع المفتاحان معًا: items حكمًا وsubContracts توافقًا مؤقتًا.
  return ok(subContractsResponse(items));
}

/** إنشاء عقد باطن — مع بنود من BOQ أو يدوية، الحالة «نشط» */
export async function POST(req: NextRequest) {
  const guard = await authGuard(req, "screen_subcontractors");
  if ("response" in guard) return guard.response;

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const subcontractorId = Number(body.subcontractorId || 0);
  const contractId = Number(body.contractId || 0);
  if (!subcontractorId) return jsonError("المقاول مطلوب");
  if (!contractId) return jsonError("عقد العميل مطلوب");

  const [sub, contract] = await Promise.all([
    db.subcontractor.findUnique({ where: { id: subcontractorId } }),
    db.contract.findUnique({ where: { id: contractId } }),
  ]);
  if (!sub) return jsonError("المقاول غير موجود", 404);
  if (!contract) return jsonError("عقد العميل غير موجود", 404);

  const amount = Number(body.amount);
  if (!Number.isFinite(amount) || !(amount > 0)) return jsonError("قيمة عقد الباطن يجب أن تكون أكبر من صفر");

  const startDate = parseDay(body.startDate);
  const endDate = parseDay(body.endDate);
  const description = String(body.description || "");
  const itemsIn = Array.isArray(body.items) ? (body.items as Record<string, unknown>[]) : [];

  // سيناريو المالك 2026-11 — الدفعة الأولى عند التعاقد لعقد الباطن: غير مربوطة بمرحلة،
  // تُعتبر مستحقة فورًا (عقد الباطن يُولد بحالة «نشط» = مفعّل لحظة التعاقد)
  const dpIn = body.downPayment && typeof body.downPayment === "object" ? (body.downPayment as Record<string, unknown>) : null;
  const dpAmount = dpIn ? Number(dpIn.amount) : 0;
  if (dpIn && (!Number.isFinite(dpAmount) || !(dpAmount > 0))) return jsonError("مبلغ الدفعة الأولى يجب أن يكون أكبر من صفر");
  if (dpIn && r3(dpAmount) > r3(amount)) return jsonError("الدفعة الأولى تتجاوز قيمة عقد الباطن");
  const dpDueDate = dpIn ? parseDay(dpIn.dueDate) || startDate || todayStr() : "";

  // التحقق من البنود قبل المعاملة
  const preparedItems: { boqItemId: number | null; qty: number; unitPrice: number; amount: number; sourceKind: string; sourceId: number }[] = [];
  for (const it of itemsIn) {
    if (it.boqItemId) {
      const boq = await db.boqItem.findUnique({ where: { id: Number(it.boqItemId) } });
      if (!boq || boq.contractId !== contractId) return jsonError(`بند الكميات ${it.boqItemId} غير موجود في هذا العقد`, 400);
      // (إصلاح M5-د) الكمية والسعر المرسلان يُحترمان لسعر الباطن — الغياب/الصفر يعود لقيم بند الكميات
      const qtySent = Number(it.qty) || 0;
      const priceSent = Number(it.unitPrice) || 0;
      const qty = qtySent > 0 ? qtySent : Number(boq.qty);
      const unitPrice = priceSent > 0 ? priceSent : Number(boq.unitPrice);
      preparedItems.push({
        boqItemId: boq.id,
        qty,
        unitPrice,
        amount: r3(qty * unitPrice),
        sourceKind: "",
        sourceId: 0,
      });
    } else {
      const qty = Number(it.qty);
      const unitPrice = Number(it.unitPrice);
      if (!(qty > 0) || !(unitPrice > 0)) return jsonError("بنود عقد الباطن اليدوية تتطلب كمية وسعر وحدة أكبر من صفر", 400);
      preparedItems.push({ boqItemId: null, qty, unitPrice, amount: r3(qty * unitPrice), sourceKind: "", sourceId: 0 });
    }
  }

  try {
    const created = await db.$transaction(async (tx) => {
      const sc = await tx.subContract.create({
        data: {
          subcontractorId,
          contractId,
          amount,
          startDate,
          endDate,
          description,
          status: "نشط",
        },
      });
      for (const it of preparedItems) {
        await tx.subContractItem.create({
          data: {
            subContractId: sc.id,
            boqItemId: it.boqItemId,
            qty: it.qty,
            unitPrice: it.unitPrice,
            amount: it.amount,
            sourceKind: it.sourceKind,
            sourceId: it.sourceId,
          },
        });
      }
      // سيناريو المالك — الدفعة الأولى عند التعاقد: سطر أول خطة الباطن بلا مرحلة،
      // مستحق فورًا لأن عقد الباطن يُولد بحالة «نشط» (مفعّل لحظة التعاقد)
      if (dpIn) {
        await tx.subPaymentPlanItem.create({
          data: {
            subContractId: sc.id,
            title: "الدفعة الأولى عند التعاقد",
            dueDate: dpDueDate,
            amount: r3(dpAmount),
            sortOrder: -1,
            stageId: null,
            isDownPayment: true,
            triggeredAt: todayStr(),
            notes: "مستحقة عند التعاقد — الدفعة الأولى غير مربوطة بمرحلة",
          },
        });
      }
      await tx.contractEvent.create({
        data: {
          contractId,
          eventType: "إضافة عقد باطن",
          description: `أُضيف عقد باطن للمقاول ${sub.name} بقيمة ${amount}`,
          username: guard.user.username,
        },
      });
      await audit(tx, {
        username: guard.user.username,
        action: "إنشاء",
        entityType: "sub_contract",
        entityId: sc.id,
        entityName: `باطن ${sc.id} — ${sub.name}`,
      });
      return sc;
    });
    return ok({ subContract: { id: created.id, status: created.status } }, 201);
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError) {
      console.error(e);
      return jsonError("تعذر إنشاء عقد الباطن", 500);
    }
    throw e;
  }
}
