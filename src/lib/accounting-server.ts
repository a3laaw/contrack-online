import "server-only";
import { db } from "@/lib/db";
import type { Prisma, PrismaClient } from "@prisma/client";
import { ACCOUNT_SEED, type AccountSeedNode } from "@/lib/accounting-core";
import { SUSPENSE_ACCOUNT } from "@/lib/accounting-journal";

/**
 * accounting-server.ts — بذر دليل الحسابات الكويتي القياسي لكل شركة — Task 102.
 *
 * (إصلاح عطل M1 — دليل الحسابات): البذر السابق كان يُطلق فقط لو account.count() === 0،
 * فكان حساب التسوية المؤقت (2999) يُزرع كسولًا عند أول سند قبل البذر فيصبح العدّاد 1
 * ولا يُبذر الدليل أبدًا — والزر اليدوي يرفض بـ409. الجديد:
 *  • «الفارغ عمليًا» = لا حسابات غير النظامية (2999) — البذر يُطلق عندها حصرًا آليًا.
 *  • completeChartOfAccounts: إكمال الناقص بالكود idempotent — يحافظ على كل حساب
 *    موجود (يشمل 2999 ومنشآت العميل) ولا يكرر ولا يحذف شيئًا، ويرجّع عدد المضاف.
 *  • نفس الدالة تخدم البذر الآلي الكسول وزر «بذر الدليل» وشركات الدليل الناقص (TEST).
 *
 * العميل المحمي يحقن companyId آليًا فالشجرة تُنشأ في نطاق الشركة الحالية حصرًا.
 * Task 107: يقبل عميلًا اختياريًا (الغلاف المحصور) ليُبذر بترتيب صحيح قبل
 * قواعد الترحيل في ensureSeedData — فتُحسم أكواد البذرة على دليل موجود.
 */

type DbClient = PrismaClient | Prisma.TransactionClient;

/** ترقيم الترتيب تعاقبي على مستوى الشجرة كاملة */
function nextSort(): { next: () => number } {
  let n = 0;
  return { next: () => n++ };
}

/** هل الدليل «فارغ عمليًا» — لا حسابات غير الحسابات النظامية (2999 تسوية مؤقت)؟ */
async function isChartEffectivelyEmpty(client: DbClient): Promise<boolean> {
  const n = await client.account.count({
    where: { code: { not: SUSPENSE_ACCOUNT.code } },
  });
  return n === 0;
}

/**
 * إنشاء عقدة البذرة إن لم يوجد حساب بالكود (يحافظ على الموجود كليًا) —
 * يعيد { id, added } ويمضي للأبناء وابنًا ابنًا (الأب قبل الأبناء دائمًا).
 */
async function ensureNode(
  client: DbClient,
  node: AccountSeedNode,
  parentId: number | null,
  byCode: Map<string, number>,
  sort: { next: () => number }
): Promise<number> {
  let added = 0;
  let id: number;
  const found = byCode.get(node.code);
  if (found != null) {
    // byCode يحمل معرّفات الحسابات أرقامًا مباشرة (أصل الخطأ النوعي baseline)
    id = found;
  } else {
    const leaf = node.children?.length ? false : node.leaf ?? true;
    const parent = await client.account.create({
      data: {
        code: node.code,
        name: node.name,
        type: node.type,
        nature: node.nature ?? (node.type === "asset" || node.type === "expense" ? "debit" : "credit"),
        parentId,
        isLeaf: leaf,
        allowPosting: node.allowPosting ?? leaf,
        isActive: true,
        isSystem: true,
        notes: node.notes ?? "",
        sortOrder: sort.next(),
        xbrlElement: node.xbrl ?? "",
      },
    });
    byCode.set(node.code, parent.id);
    id = parent.id;
    added += 1;
  }
  for (const child of node.children ?? []) {
    added += await ensureNode(client, child, id, byCode, sort);
  }
  return added;
}

/**
 * إكمال الدليل الكويتي الناقص بالكود — idempotent بلا أي أثر تكراري:
 * يضيف الحسابات الغائبة من البذرة القياسية فقط ويحافظ على كل موجود
 * (يشمل 2999 النظامي وأي حسابات أنشأها العميل) — لا حذف ولا تعديل للموجود.
 * يعيد عدد المضاف وعدد الحسابات بعد الإكمال.
 */
export async function completeChartOfAccounts(
  client?: DbClient
): Promise<{ added: number; count: number }> {
  const c = client || db;
  const existing = await c.account.findMany({ select: { id: true, code: true } });
  const byCode = new Map(existing.map((a) => [a.code, a.id]));
  const sort = nextSort();
  let added = 0;
  for (const node of ACCOUNT_SEED) {
    added += await ensureNode(c, node, null, byCode, sort);
  }
  const count = await c.account.count();
  return { added, count };
}

/**
 * ضمان الدليل القياسي للشركة الحالية — يعيد حالة البذر والعدد وعدد المضاف.
 *  • «مبذور» = يوجد حسابات غير النظامية (2999) — لا يُعاد البذر الكامل، لكن يُكمل
 *    الناقص idempotent (حماية الدليل الناقص يدويًا مثل TEST).
 *  • «فارغ عمليًا» = لا حسابات غير 2999 — يُبذر كاملًا مع الحفاظ على 2999.
 * يُستدعى من GET /api/accounts ومن GET /api/journal-entries (البذر الكسول)
 * ومن زر «بذر الدليل القياسي» ومن ensureSeedData قبل قواعد الترحيل
 * ومن إنشاء الشركة (companies POST واعتماد طلب الانضمام) داخل المعاملة.
 */
export async function ensureChartOfAccounts(
  client?: DbClient
): Promise<{ seeded: boolean; count: number; added: number }> {
  const c = client || db;
  const wasEmpty = await isChartEffectivelyEmpty(c);
  const { added, count } = await completeChartOfAccounts(c);
  return { seeded: wasEmpty && added > 0, count, added };
}
