import "server-only";
import { db } from "@/lib/db";
import { audit, normalizeArabic } from "@/lib/api-utils";
import type { Prisma } from "@prisma/client";
import type { QuotationItemRow, QuotationRow } from "@/lib/quotes-core";
import {
  cleanQuotationCustomerId,
  cleanQuotationDate,
  cleanQuotationItems,
  cleanQuotationProjectId,
  cleanQuotationText,
  computeItemsTotal,
  QUOTATION_CUSTOMER_REQUIRED,
  QUOTATION_ITEMS_REQUIRED,
} from "@/lib/quotes-core";

/**
 * عروض الأسعار — طبقة الخادم (بند 12).
 * مرآة lifecycle_service.list_quotations/get_quotation: ربط اسم العميل والمشروع،
 * البنود بترتيبها، الإجمالي مخزَّن من البنود، بحث مطبَّع على
 * (رقم العرض · اسم العميل · اسم المشروع) + فلتر الحالة + ORDER BY id DESC.
 */

const QUOTATION_SELECT = {
  id: true,
  quotationNumber: true,
  customerId: true,
  projectId: true,
  description: true,
  totalAmount: true,
  status: true,
  validUntil: true,
  notes: true,
  createdBy: true,
  createdAt: true,
  updatedAt: true,
  customer: { select: { name: true } },
  project: { select: { name: true } },
  createdByUser: { select: { fullName: true, username: true } },
  _count: { select: { items: true } },
} satisfies Prisma.QuotationSelect;

const ITEMS_SELECT = {
  id: true,
  description: true,
  unit: true,
  quantity: true,
  unitPrice: true,
  totalPrice: true,
  sortOrder: true,
} satisfies Prisma.QuotationItemSelect;

type QuotationWithJoins = Prisma.QuotationGetPayload<{ select: typeof QUOTATION_SELECT }>;
type ItemWithTotal = Prisma.QuotationItemGetPayload<{ select: typeof ITEMS_SELECT }>;

export function toQuotationItemRow(i: ItemWithTotal): QuotationItemRow {
  return {
    id: i.id,
    description: i.description || "",
    unit: i.unit || "",
    quantity: Number(i.quantity),
    unitPrice: Number(i.unitPrice),
    totalPrice: Number(i.totalPrice),
    sortOrder: i.sortOrder,
  };
}

export function toQuotationRow(
  q: QuotationWithJoins,
  items?: QuotationItemRow[]
): QuotationRow {
  return {
    id: q.id,
    quotationNumber: q.quotationNumber,
    customerId: q.customerId,
    customerName: q.customer?.name || "",
    projectId: q.projectId,
    projectName: q.project?.name || "",
    description: q.description || "",
    totalAmount: Number(q.totalAmount),
    status: q.status || QUOTATION_STATUS_DEFAULT_VALUE,
    validUntil: q.validUntil || "",
    notes: q.notes || "",
    createdBy: q.createdBy,
    createdByName: q.createdByUser?.fullName || q.createdByUser?.username || "",
    itemsCount: q._count.items,
    ...(items !== undefined ? { items } : {}),
    createdAt: q.createdAt.toISOString(),
    updatedAt: q.updatedAt.toISOString(),
  };
}

const QUOTATION_STATUS_DEFAULT_VALUE = "جديد";

/** القائمة: فلاتر customerId/status/q — بحث مطبَّع (رقم العرض · العميل · المشروع) الأحدث أولًا */
export async function listQuotations(opts: {
  customerId?: number;
  status?: string;
  q?: string;
}): Promise<QuotationRow[]> {
  const where: Prisma.QuotationWhereInput = {};
  if (opts.customerId && opts.customerId > 0) where.customerId = opts.customerId;
  if (opts.status) where.status = opts.status;

  const q = (opts.q || "").trim();
  let rows = await db.quotation.findMany({
    where,
    select: QUOTATION_SELECT,
    orderBy: { id: "desc" },
    take: 2000,
  });

  const nq = normalizeArabic(q);
  if (nq.length >= 1) {
    rows = rows.filter((row) => {
      const hay = normalizeArabic(
        [row.quotationNumber, row.description, row.customer?.name, row.project?.name]
          .filter(Boolean)
          .join(" ")
      );
      return hay.includes(nq);
    });
  }
  return rows.map((row) => toQuotationRow(row));
}

/** عرض واحد ببنوده الكاملة (مرآة get_quotation) */
export async function getQuotationRow(id: number): Promise<QuotationRow | null> {
  const q = await db.quotation.findUnique({ where: { id }, select: QUOTATION_SELECT });
  if (!q) return null;
  const items = await db.quotationItem.findMany({
    where: { quotationId: id },
    select: ITEMS_SELECT,
    orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
  });
  return toQuotationRow(q, items.map(toQuotationItemRow));
}

// ==================== تعديل العرض (منطق PUT المستخرج للاختبار — إصلاح تعديل عرض السعر) ====================

/** خطأ تعديل عرض السعر برسالة/حالة جاهزة للـroute (نمط VoucherError) */
export class QuotationError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "QuotationError";
    this.status = status;
  }
}

/**
 * تعديل عرض + استبدال بنوده — نفس منطق PUT /api/quotes/[id] حرفيًا مع إصلاح واحد:
 * **غِياب حقل items في الجسم كليًا ⇒ تعديل ترويسة حصرًا** — البنود لا تُمس (حتى
 * معرّفاتها، بلا delete/create) ولا totalAmount، فتعديل الملاحظات/الوصف/التاريخ
 * لا يغيّر البنود أو الأسعار أو الإجمالي. مصفوفة صريحة (حتى []) ⇒ استبدال كامل
 * كما كان، والمصفوفة الفارغة تُرفض (بنود مطلوبة). الحالة لا تُعدَّل هنا — لمسار
 * الانتقال المخصص وحده (مرآة انفصال set_quotation_status).
 */
export async function updateQuotation(
  id: number,
  body: Record<string, unknown>,
  username: string
): Promise<{ id: number; quotationNumber: string }> {
  const existing = await db.quotation.findUnique({ where: { id } });
  if (!existing) throw new QuotationError("عرض السعر غير موجود", 404);

  const customerId = cleanQuotationCustomerId(body.customerId);
  if (!customerId) throw new QuotationError(QUOTATION_CUSTOMER_REQUIRED);
  const customer = await db.customer.findUnique({ where: { id: customerId }, select: { id: true } });
  if (!customer) throw new QuotationError("العميل غير موجود.");

  const projectId = cleanQuotationProjectId(body.projectId);
  if (projectId) {
    const project = await db.project.findUnique({ where: { id: projectId }, select: { id: true } });
    if (!project) throw new QuotationError("المشروع غير موجود.");
  }

  const headerData = {
    customerId,
    projectId,
    description: cleanQuotationText(body.description),
    validUntil: cleanQuotationDate(body.validUntil),
    notes: cleanQuotationText(body.notes),
  };

  const hasItemsField = body.items !== undefined;
  const items = hasItemsField ? cleanQuotationItems(body.items) : null;
  if (items && items.length === 0) throw new QuotationError(QUOTATION_ITEMS_REQUIRED);

  return db.$transaction(async (tx) => {
    if (items) {
      // (إصلاح م2/3 — الجلسة 42) نمط م4: البنود createMany على المستوى الأعلى حصرًا —
      // الـcreate المتداخل كان يبني بنود العرض بـcompany_id الافتراضي 1 لأي شركة أخرى.
      await tx.quotationItem.deleteMany({ where: { quotationId: id } });
    }
    const row = await tx.quotation.update({
      where: { id },
      data: items ? { ...headerData, totalAmount: computeItemsTotal(items) } : headerData,
      select: { id: true, quotationNumber: true },
    });
    if (items) {
      await tx.quotationItem.createMany({
        data: items.map((it) => ({
          quotationId: id,
          description: it.description,
          unit: it.unit,
          quantity: it.quantity,
          unitPrice: it.unitPrice,
          totalPrice: it.totalPrice,
          sortOrder: it.sortOrder,
        })),
      });
    }
    await audit(tx, {
      username,
      action: "تعديل عرض سعر",
      entityType: "quotation",
      entityId: row.id,
      entityName: row.quotationNumber,
      oldStatus: existing.status,
      newStatus: existing.status,
    });
    return row;
  });
}
