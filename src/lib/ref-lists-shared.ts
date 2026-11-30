import "server-only";

import type { Prisma } from "@prisma/client";

import { db } from "@/lib/db";

/**
 * أدوات مشتركة للقوائم المرجعية (الجلسة 11) — نقية خادميًا بلا HTTP:
 * route.ts لا تجيز exports إضافية فتعيش هنا، وتستوردَها المسارات الثلاثة.
 * + الهيكل التنظيمي (docs/org-structure-design.md): parentId عابر للقوائم
 *   (قسم ← إدارة، وظيفة ← قسم) مع تحقق نوع الأب وحصر الشركة عبر الغلاف.
 */

/** تعيين بند القائمة (القيمة عشرية اختيارية) — شكل موحد يستلمه العميل */
export function mapRefItem(it: {
  id: number;
  listId: number;
  name: string;
  code: string;
  value: unknown;
  notes: string;
  active: boolean;
  sortOrder: number;
  parentId?: number | null;
  childrenCount?: number;
  stageLinks: { id: number; stageId: number; stage: { stageName: string; transactionType: string } }[];
}) {
  return {
    id: it.id,
    listId: it.listId,
    name: it.name,
    code: it.code,
    value: it.value === null || it.value === undefined ? null : Number(it.value),
    notes: it.notes,
    active: it.active,
    sortOrder: it.sortOrder,
    parentId: it.parentId ?? null,
    childrenCount: it.childrenCount ?? 0,
    stageLinks: it.stageLinks.map((l) => ({
      id: l.id,
      stageId: l.stageId,
      stageName: l.stage.stageName,
      transactionType: l.stage.transactionType,
    })),
  };
}

/** قراءة قائمة معرّفات المراحل الواردة — أرقام صحيحة بلا تكرار */
export function parseStageIds(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  const out: number[] = [];
  for (const x of raw) {
    const n = Number(x);
    if (Number.isInteger(n) && n > 0 && !out.includes(n)) out.push(n);
  }
  return out;
}

/** بنود include بروابط المراحل وعدّاد الأبناء — شكل واحد يعاد استخدامه في القراءة بعد الكتابة
 *  `satisfies` يتحقق من نوع Prisma ويُبقي الشكل الحرفي — ضروري لاستنتاج Payload في findFirst
 *  (التعليق بالنوع كان يُسقط تعزيز الـinclude من النتيجة — بطاقة 1i §1.3-8) */
export const refItemInclude = {
  stageLinks: {
    orderBy: [{ id: "asc" }],
    include: { stage: { select: { stageName: true, transactionType: true } } },
  },
  _count: { select: { children: true } },
} satisfies Prisma.RefItemInclude;

/** تحويل _count.children إلى childrenCount لخريطة mapRefItem */
export function withChildrenCount<T extends { _count?: { children: number } }>(item: T): Omit<T, "_count"> & { childrenCount: number } {
  const { _count, ...rest } = item;
  return { ...rest, childrenCount: _count?.children ?? 0 };
}

/**
 * قواعد أب الهيكل التنظيمي حسب مفتاح قائمة الابن (D1):
 *   الأقسامdepartments ← أبها من الإداراتadmins · الوظائفjobs ← أبها من الأقسامdepartments.
 * + المناطقareas ← أبها من قائمة المناطق نفسها (طلب المالك: «المحافظة ← المدينة ← المنطقة»)
 *   — هرمية ذاتية بثلاثة مستويات لا تتجاوزها، وقواعدها الخاصة في resolveRefParent أدناه.
 * خارج هذه الأنواع لا هرمية — فلا دوران بنيويًا أصلًا.
 */
const PARENT_LIST_KEY: Record<string, string> = {
  departments: "admins",
  jobs: "departments",
  areas: "areas",
};

const PARENT_KIND_MSG: Record<string, string> = {
  departments: "أب القسم يجب أن يكون بندًا من قائمة الإدارات",
  jobs: "أب الوظيفة يجب أن يكون بندًا من قائمة الأقسام",
  areas: "أب المنطقة يجب أن يكون بندًا من قائمة المناطق",
};

/**
 * تحقق parentId الوارد ل بند مرجعي (إضافة أو تعديل):
 * - raw null ⇒ فك الارتباط ({ parentId: null }).
 * - raw رقم ⇒ الأب موجود بنفس الشركة (حصر الغلاف آليًا) ومفعّل، ومن نوع القائمة الصحيح،
 *   وليس البند نفسه. يعيد { parentId } أو رسالة خطأ عربية.
 * - selfId: معرّف البند المعدَّل لمنع الأب عن نفسه (null عند الإضافة).
 *
 * قواعد هرمية المناطق الذاتية (areas←areas — «المحافظة ← المدينة ← المنطقة»):
 * - عمق الأب ≤ 1: الأب إما محافظة (بلا أب) أو مدينة (أبها محافظة) — فلا يتجاوز البنَّاء
 *   المستوى الثالث «منطقة» مهما كان المدخل.
 * - لا دوران: الأب المقترح لا يكون البنَّاء نفسه ولا من سلسلة أجداده (فحص مستويين
 *   يكفي لأن العمق مقيّد بـ2).
 * - البنَّاء الذي عليه أبناء لا يُنقل لمستوى أعمق مما تحتمله شجرته (فحص ارتفاع الشجرة
 *   الفرعية) — كي لا يخرج أي حفيد عن المستويات الثلاثة.
 */
export async function resolveRefParent(
  raw: unknown,
  childListKey: string,
  selfId: number | null
): Promise<{ parentId: number | null } | string> {
  if (raw === null) return { parentId: null };
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) return "معرّف الأب غير صحيح";
  if (selfId !== null && n === selfId) return "لا يمكن ربط البند بنفسه";

  const allowedKey = PARENT_LIST_KEY[childListKey];
  if (!allowedKey) return "هذه القائمة لا تدخل في الهيكل التنظيمي — الارتباط للأقسام والوظائف حصرًا";

  const parent = await db.refItem.findFirst({
    where: { id: n, active: true },
    select: {
      id: true,
      name: true,
      list: { select: { key: true, name: true } },
      // سلسلة الأجداد بمستويين — تكفي لفحص العمق والدوران (العمق الكلي ≤ 2)
      parentId: true,
      parent: { select: { parentId: true } },
    },
  });
  if (!parent) return "البند الأب غير موجود أو غير مفعّل";
  if (parent.list.key !== allowedKey) return PARENT_KIND_MSG[childListKey];

  // قواعد الهرمية الذاتية للمناطق — الأب من القائمة نفسها
  if (childListKey === "areas" && allowedKey === "areas") {
    // 1) عمق الأب ≤ 1: إما محافظة (بلا أب) أو مدينة (أبها بلا أب)
    const grandparentHasParent = parent.parentId !== null && (parent.parent?.parentId ?? null) !== null;
    if (grandparentHasParent) {
      return "لا يمكن تجاوز المستويات الثلاثة — المحافظة ← المدينة ← المنطقة";
    }

    // 2) لا دوران: الأب المقترح ليس البنَّاء ولا أحد أجداده
    if (selfId !== null && (parent.parentId === selfId || parent.parent?.parentId === selfId)) {
      return "لا يمكن ربط البند بأحد أفرعه — فُكّ الارتباط أولًا";
    }

    // 3) ارتفاع شجرة البنَّاء (فقط عند نقل بند قائم — selfId موجود): عمق الأب + ارتفاع الشجرة ≤ 2
    if (selfId !== null) {
      const childrenCount = await db.refItem.count({ where: { parentId: selfId } });
      if (childrenCount > 0) {
        const childIds = (
          await db.refItem.findMany({ where: { parentId: selfId }, select: { id: true } })
        ).map((c) => c.id);
        const grandchildren = await db.refItem.count({ where: { parentId: { in: childIds } } });
        // الارتفاع: بند أوراق=1 · عليه أبناء=2 · عليه أحفاد=3
        const height = grandchildren > 0 ? 3 : 2;
        const parentDepth = parent.parentId === null ? 0 : 1;
        if (parentDepth + height > 2) {
          return "لا يمكن نقل البند — انقل أو احذف بنوده المرتبطة أولًا كي لا تتجاوز الشجرة المستويات الثلاثة";
        }
      }
    }
  }

  return { parentId: parent.id };
}

/**
 * تحقق معرّفات بنود القوائم المرجعية الواردة للربط بسطور الدفعات (RefItemPayment):
 * أرقام صحيحة فريدة موجودة فعلاً ومفعلة وبقوائم مفعلة — محصورة بشركة الجلسة عبر الغلاف.
 * يعيد المصفوفة النظيفة أو نص رسالة خطأ عند وجود معرف غير صالح.
 */
export async function resolveRefItemIds(raw: unknown): Promise<number[] | string> {
  const ids: number[] = [];
  if (Array.isArray(raw)) {
    for (const x of raw) {
      const n = Number(x);
      if (Number.isInteger(n) && n > 0 && !ids.includes(n)) ids.push(n);
    }
  }
  if (ids.length === 0) return [];
  const found = await db.refItem.findMany({
    where: { id: { in: ids }, active: true, list: { active: true } },
    select: { id: true },
  });
  if (found.length !== ids.length) {
    return "أحد بنود القوائم المرجعية غير موجود أو غير مفعّل";
  }
  return ids;
}
