import "server-only";
import { Prisma, type PrismaClient } from "@prisma/client";
import { db } from "@/lib/db";
import { lockFiscalCalendar } from "@/lib/fiscal-calendar-server";
import { DEFAULT_FISCAL_START_MONTH, fiscalPeriodForDate, fiscalWindow } from "@/lib/fiscal-calendar";
import type { ResolvedAccountCodes } from "@/lib/default-accounts-server";
import {
  buildReversalLines,
  isDateInOpenPeriod,
  isEmployeeAdvanceTerm,
  LEGACY_ACCOUNT_MAP_NORM,
  migrateLegacyJournalRows,
  normalizeMatchAr,
  resolveLegacyAccountName,
  r3,
  SUSPENSE_ACCOUNT,
  validateJournalEntry,
  type JournalEntryInput,
  type JournalLineDims,
  type JournalLineInput,
  type LegacyJournalRow,
} from "@/lib/accounting-journal";

/**
 * journal-server.ts — طبقة خادم نواة القيد المزدوج — Task 104.
 * نشر/إلغاء/عكس القيود عبر محرك واحد يُستخدم من كل المصادر (القيد اليدوي،
 * السندات، العُهد، الرسوم البنكية) — لا مسار كتابة آخر لجداول الأستاذ.
 * كل الكتابة داخل معاملات بمهلة مرتفعة (درس P2028 من Task 102).
 */

type Tx = Prisma.TransactionClient;
type DbClient = Prisma.TransactionClient | PrismaClient;

const TX_OPTS = { timeout: 30_000, maxWait: 10_000 } as const;

/** رقم القيد التالي — ماكس+1 داخل نطاق الشركة (الغلاف يحصر) */
export async function nextEntryNo(tx: DbClient): Promise<number> {
  const agg = await tx.journalEntry.aggregate({ _max: { entryNo: true } });
  return (agg._max.entryNo ?? 0) + 1;
}

/** Drafts count as use but still do not seed periods or change the ledger. */
export async function reserveDraftEntryNo(tx: Tx): Promise<number> {
  await lockFiscalCalendar(tx);
  return nextEntryNo(tx);
}

// ==================== الفترات المالية ====================

/** بذر سنة مالية كاملة (12 فترة شهرية مفتوحة) إن لم توجد */
export async function ensureFiscalYear(tx: DbClient, year: number, startMonth: number): Promise<number> {
  const existing = await tx.fiscalYear.findFirst({ where: { year }, select: { id: true } });
  if (existing) return existing.id;
  const window = fiscalWindow(year, startMonth);
  const fy = await tx.fiscalYear.create({ data: { year, status: "open" } });
  const periods = window.months.map((periodDate) => ({
    fiscalYearId: fy.id,
    periodDate,
    status: "open",
  }));
  await tx.fiscalPeriod.createMany({ data: periods });
  return fy.id;
}

/** ضمان وجود فترة التاريخ (وإلا تُبذر) وإعادة حالتها — يُستدعى قبل النشر */
export async function ensurePeriodForDate(
  tx: DbClient,
  entryDate: string
): Promise<{ open: boolean }> {
  const startMonth = await lockFiscalCalendar(tx);
  const periodDate = fiscalPeriodForDate(entryDate, startMonth);
  if (!periodDate) return { open: false };
  const fiscalYearId = await ensureFiscalYear(tx, periodDate.window.year, startMonth);
  const period = await tx.fiscalPeriod.findFirst({
    where: { periodDate: periodDate.periodKey, fiscalYearId },
    select: { status: true },
  });
  if (startMonth !== DEFAULT_FISCAL_START_MONTH && !period) {
    throw new Error("الفترة غير موجودة ضمن السنة المالية للشركة. لا يمكن الترحيل.");
  }
  return { open: (period?.status ?? "open") !== "closed" };
}

/** خريطة حالة الفترات الموجودة (للتحقق السريع في القراءات) */
export async function loadPeriodStatuses(): Promise<Map<string, string>> {
  const rows = await db.fiscalPeriod.findMany({ select: { periodDate: true, status: true } });
  return new Map(rows.map((r) => [r.periodDate, r.status]));
}

// ==================== حاسم الحسابات ====================

export interface AccountResolver {
  resolve: (name: string) => number | null;
  accountsById: Map<number, { allowPosting: boolean; isActive: boolean }>;
  suspenseId: number;
  unmatchedViaSuspense: (name: string) => number;
}

/** حساب التسوية المؤقت — يُبذر كسجل نظامي مرة واحدة لكل شركة */
export async function ensureSuspenseAccount(tx: DbClient): Promise<number> {
  const found = await tx.account.findFirst({
    where: { code: SUSPENSE_ACCOUNT.code },
    select: { id: true },
  });
  if (found) return found.id;
  const created = await tx.account.create({
    data: {
      code: SUSPENSE_ACCOUNT.code,
      name: SUSPENSE_ACCOUNT.name,
      type: SUSPENSE_ACCOUNT.type,
      nature: SUSPENSE_ACCOUNT.nature,
      isLeaf: true,
      allowPosting: true,
      isActive: true,
      isSystem: true,
      notes: SUSPENSE_ACCOUNT.notes,
      xbrlElement: "kw:SuspenseAccount",
    },
  });
  return created.id;
}

/**
 * بناء حاسم أسماء القيود القديمة لسياق الشركة:
 *  1) مطابقة اسم الدليل/الخريطة الثابتة عبر النواة النقية (snapshots القديمة من النسخ المستعادة)
 *  2) الشك ⇒ حساب التسوية المؤقت (يُعدّ في unmatchedViaSuspense للمراجعة)
 * (جسر شجرة المصروفات أُسقط معها في Task 105 — الحسم الآن على الدليل الواحد مباشرة)
 */
export async function buildAccountResolver(tx: DbClient): Promise<AccountResolver> {
  const accounts = await tx.account.findMany({
    where: { isActive: true },
    select: { id: true, code: true, name: true, allowPosting: true, isActive: true },
  });
  const suspenseId = await ensureSuspenseAccount(tx);
  if (!accounts.some((a) => a.id === suspenseId)) {
    accounts.push({
      id: suspenseId,
      code: SUSPENSE_ACCOUNT.code,
      name: SUSPENSE_ACCOUNT.name,
      allowPosting: true,
      isActive: true,
    });
  }

  const candidates = accounts.map((a) => ({
    id: a.id,
    code: a.code,
    name: a.name,
    allowPosting: a.allowPosting,
    isActive: a.isActive,
  }));
  const suspenseHits: string[] = [];

  const resolve = (name: string): number | null => {
    const raw = String(name || "").trim();
    if (!raw) return null;
    return resolveLegacyAccountName(raw, candidates);
  };

  return {
    resolve,
    accountsById: new Map(
      accounts.map((a) => [a.id, { allowPosting: a.allowPosting, isActive: a.isActive }])
    ),
    suspenseId,
    unmatchedViaSuspense: (name: string) => {
      suspenseHits.push(name);
      return suspenseId;
    },
  };
}

// ==================== بوابة الأسماء القديمة → المحرك ====================

export interface NamedEntrySide {
  /** الاسم العربي الحر (يُحسم بالدليل/الخريطة الثابتة — يبقى وصفًا للسطر) */
  name: string;
  /** الحساب المحسوم من الدليل مباشرة (Task 105: بديل جسر expenseAccountId) — أولوية أعلى من الاسم */
  accountId?: number | null;
}

export interface NamedEntryParams {
  entryDate: string;
  description: string;
  debit: NamedEntrySide;
  credit: NamedEntrySide;
  amount: number;
  dims?: JournalLineDims;
  sourceType: string;
  sourceId?: number | null;
  /** منشئ القيد الآلي — افتراضي «النظام (آلي)» */
  actor?: string;
}

/**
 * ضمان حساب قياسي بالكود (جولة 4 — P0-1): موجود وورقة نشطة ⇒ يعيد كما هو؛
 * أب غير قابل للنشر ⇒ يضمن ورقة «… — عام» تحته؛ مفقود ⇒ يُنشئه بنوعه من بادئة الكود
 * وأطول بادئة موجودة أبًا. يعيد null إن تعذر الحسم النهائي (حساب معطل مثلاً).
 */
export async function ensureAccountByCode(
  tx: DbClient,
  code: string,
  preferredName: string
): Promise<number | null> {
  const found = await tx.account.findFirst({
    where: { code },
    select: { id: true, name: true, type: true, isLeaf: true, allowPosting: true, isActive: true },
  });
  if (found && found.isActive && found.allowPosting) return found.id;
  if (found && found.isActive && !found.allowPosting) {
    // أب غير قابل للنشر — ورقة «… — عام» باسم الأب المطبّع (حتمية بلا غموض الأبناء)
    const leafName = `${found.name} — عام`;
    const leaf = await tx.account.findFirst({
      where: { parentId: found.id, isActive: true, allowPosting: true, name: leafName },
      select: { id: true },
    });
    if (leaf) return leaf.id;
    if (found.isLeaf || found.allowPosting) {
      await tx.account.update({ where: { id: found.id }, data: { isLeaf: false, allowPosting: false } });
    }
    const children = await tx.account.findMany({ where: { parentId: found.id }, select: { code: true } });
    const taken = new Set(children.map((c) => c.code));
    let i = 1;
    let childCode = `${code}01`;
    while (taken.has(childCode)) {
      i += 1;
      childCode = `${code}${String(i).padStart(2, "0")}`;
    }
    const created = await tx.account.create({
      data: {
        code: childCode,
        name: leafName,
        type: found.type,
        nature: found.type === "asset" || found.type === "expense" ? "debit" : "credit",
        parentId: found.id,
        isLeaf: true,
        allowPosting: true,
        isActive: true,
        isSystem: false,
        notes: "ورقة آلية تحت أب غير قابل للنشر (جولة 4 — P0-1)",
      },
    });
    return created.id;
  }
  if (found && !found.isActive) return null; // معطل يدويًا — لا نلمسه
  // مفقود — إنشاء قياسي: النوع من بادئة الكود والأب أطول بادئة موجودة
  const type = code.startsWith("1")
    ? "asset"
    : code.startsWith("2")
      ? "liability"
      : code.startsWith("3")
        ? "equity"
        : code.startsWith("4")
          ? "revenue"
          : "expense";
  let parentId: number | null = null;
  for (let len = code.length - 1; len >= 1 && parentId == null; len -= 1) {
    const anc = await tx.account.findFirst({ where: { code: code.slice(0, len) }, select: { id: true } });
    if (anc) {
      parentId = anc.id;
      const ancFull = await tx.account.findUnique({ where: { id: anc.id }, select: { isLeaf: true, allowPosting: true } });
      if (ancFull && (ancFull.isLeaf || ancFull.allowPosting)) {
        await tx.account.update({ where: { id: anc.id }, data: { isLeaf: false, allowPosting: false } });
      }
    }
  }
  const created = await tx.account.create({
    data: {
      code,
      name: preferredName,
      type,
      nature: type === "asset" || type === "expense" ? "debit" : "credit",
      parentId,
      isLeaf: true,
      allowPosting: true,
      isActive: true,
      isSystem: false,
      notes: `حساب قياسي أُضمن آليًا عند الترحيل (جولة 4 — P0-1): ${preferredName}`,
    },
  });
  return created.id;
}

/**
 * ضمان ورقة أصل السلف «سلف الموظفين» تحت العقدة 1140 (جولة 5 — P0-3-أ):
 * نمط «صندوق» معمم — الاسم المدمج للسلف يُحسم بالكود لا بالمطابقة النصية
 * (كانت تسقط نصيًا على المصروف القديم 530001 «سلف موظفين / قرض راتب»).
 * idempotent: الورقة النشطة القابلة للنشر تُعاد كما هي، وإلا تُنشأ تحت 1140
 * (والأب يتحول لفرع غير قابل للنشر) بنفس مواصفة ensureEmployeeAdvanceAccount —
 * مكتملة هنا ذاتيًا لتفادي دورة الاستيراد مع custody-server.
 * أي فشل يُسجل بالتدقيق ويعيد null — لا يكسر مسار الترحيل (جولة 5 — P1-4).
 */
export async function ensureEmployeeAdvanceLeafAccount(
  tx: DbClient
): Promise<{ id: number; name: string } | null> {
  try {
    const leafName = "سلف الموظفين";
    const parent = await tx.account.findFirst({
      where: { code: "1140" },
      select: { id: true, name: true, type: true, isLeaf: true, allowPosting: true },
    });
    if (!parent) {
      // دليل بلا عقدة 1140 — أنشئ العقدة والورقة معًا
      const createdParent = await tx.account.create({
        data: {
          code: "1140",
          name: "عُهد وسلف الموظفين",
          type: "asset",
          nature: "debit",
          isLeaf: false,
          allowPosting: false,
          isActive: true,
          isSystem: true,
          notes: "عقدة العُهد وسلف الموظفين — أُنشئت آليًا عند الحسم (جولة 5 — P0-3)",
        },
      });
      const createdLeaf = await tx.account.create({
        data: {
          code: "114001",
          name: leafName,
          type: "asset",
          nature: "debit",
          parentId: createdParent.id,
          isLeaf: true,
          allowPosting: true,
          isActive: true,
          isSystem: false,
          includeInProfitability: false,
          notes: "أصل سلف الموظفين — يُضمن آليًا عند الحسم بالاسم (جولة 5 — P0-3)",
        },
      });
      return { id: createdLeaf.id, name: createdLeaf.name };
    }
    // ابن أصل سلف موجود ونشط وقابل للنشر — الأولوية له
    const child = await tx.account.findFirst({
      where: { parentId: parent.id, isActive: true, type: "asset", name: { contains: "سلف" } },
      orderBy: { id: "asc" },
      select: { id: true, name: true, allowPosting: true },
    });
    if (child && child.allowPosting) return { id: child.id, name: child.name };
    const exact = await tx.account.findFirst({
      where: { parentId: parent.id, name: leafName, isActive: true },
      select: { id: true, name: true, allowPosting: true },
    });
    if (exact && exact.allowPosting) return { id: exact.id, name: exact.name };
    if (parent.isLeaf || parent.allowPosting) {
      await tx.account.update({ where: { id: parent.id }, data: { isLeaf: false, allowPosting: false } });
    }
    const children = await tx.account.findMany({ where: { parentId: parent.id }, select: { code: true } });
    const taken = new Set(children.map((c) => c.code));
    let i = 1;
    let childCode = "114001";
    while (taken.has(childCode)) {
      i += 1;
      childCode = `1140${String(i).padStart(2, "0")}`;
    }
    const createdLeaf = await tx.account.create({
      data: {
        code: childCode,
        name: leafName,
        type: "asset",
        nature: "debit",
        parentId: parent.id,
        isLeaf: true,
        allowPosting: true,
        isActive: true,
        isSystem: false,
        includeInProfitability: false,
        notes: "أصل سلف الموظفين — يُضمن آليًا عند الحسم بالاسم (جولة 5 — P0-3)",
      },
    });
    return { id: createdLeaf.id, name: createdLeaf.name };
  } catch (e) {
    // (جولة 5 — P1-4): فشل الضمان لا يمر صامتًا — استثناء مسجل بسبب واضح
    await tx.auditLog
      .create({
        data: {
          username: "النظام (آلي)",
          action: "فشل ضمان حساب أصل السلف",
          entityType: "journal_seed",
          entityId: 0,
          entityName: "سلف الموظفين (1140)",
          reason: e instanceof Error ? e.message : String(e),
        },
      })
      .catch(() => undefined);
    return null;
  }
}

/**
 * ضمان الحساب القياسي لاسم مدمج فشل حسمه النصي (جولة 4 — P0-1):
 * أسماء النقد العامة توحَّد أولًا («الصندوق TEST» ⇒ 1111) ثم الخريطة الثابتة بالكود.
 * (جولة 5 — P0-3-أ): أسماء سلف الموظفين تُحسم بالكود عبر ورقة أصل تحت 1140 —
 * مثل معالجة «صندوق» — لا بالمطابقة النصية التي قد تجد المصروف القديم 530001.
 * يعيد null إن لم يكن الاسم من الأسماء القياسية — والمستدعي يسجل استثناء التسوية.
 * (جولة 5 — P1-4): أي فشل في الضمان يُسجل بالتدقيق — لا فشل صامت.
 * (جولة S2 — إعادة الصياغة): أكواد النقد/البنك تصل محسومة كمعامل (ResolvedAccountCodes)
 * من قبل بدء المعاملة — لا قراءة مخزن داخل المعاملة إطلاقًا.
 */
async function ensureStandardAccountForName(
  tx: DbClient,
  rawName: string,
  accCodes: ResolvedAccountCodes
): Promise<number | null> {
  const norm = normalizeMatchAr(rawName);
  if (!norm) return null;
  // (جولة 5 — P0-3-أ) سلف الموظفين بالكود: ورقة أصل تحت 1140 حصرًا
  if (isEmployeeAdvanceTerm(norm)) {
    const leaf = await ensureEmployeeAdvanceLeafAccount(tx);
    if (leaf) return leaf.id;
  }
  // توحيد حساب النقدية الافتراضي (م11 — S2-2): أي اسم يحوي صندوق/نقد ⇒ حساب المفتاح
  // accounts.cash، وبنك ⇒ accounts.bank — والسقوط على الأكواد القديمة 1111/1112 حرفيًا
  // (بلا إعداد = نفس السلوك القديم) — بقية الأسماء من الخريطة الثابتة كما هي
  // (إعادة الصياغة: الكود واصل محسومًا في accCodes قبل المعاملة — لا قراءة مخزن هنا)
  const term = norm.includes("صندوق") || norm.includes("نقد")
    ? "صندوق"
    : norm.includes("بنك")
      ? "بنك"
      : norm;
  const code =
    term === "صندوق"
      ? accCodes.cash
      : term === "بنك"
        ? accCodes.bank
        : LEGACY_ACCOUNT_MAP_NORM[term];
  if (!code) return null;
  try {
    return await ensureAccountByCode(tx, code, term);
  } catch (ensureErr) {
    // (جولة 5 — P1-4): فشل ضمان الحساب القياسي يُسجل بالتدقيق ولا يكسر الترحيل —
    // يعيد null فيسقط الحسم على استثناء التسوية المسجل في resolveNamedSide
    await tx.auditLog
      .create({
        data: {
          username: "النظام (آلي)",
          action: "فشل ضمان الحساب القياسي بالكود",
          entityType: "journal_seed",
          entityId: 0,
          entityName: `${term} → ${code}`,
          reason: ensureErr instanceof Error ? ensureErr.message : String(ensureErr),
        },
      })
      .catch(() => undefined);
    return null;
  }
}

/**
 * حسم طرف مسمّى إلى حساب فعلي (معرّض للوحدات التي تبني أسطرًا متعددة خارج postNamedEntry —
 * قيد السند بتخصيص الفواتير Task 107): الحساب المباشر → الحاسم النصي → ضمان القياسي →
 * التسوية (استثناء مسجّل بالتدقيق — جولة 4: لا سقوط صامت على 2999).
 */
export async function resolveNamedSide(
  tx: DbClient,
  side: NamedEntrySide,
  resolver: AccountResolver,
  accCodes: ResolvedAccountCodes,
  context?: string
): Promise<number> {
  // الحساب المحسوم مباشرة من الدليل (Task 105) — يُقبل إن كان حسابًا فعليًا نشطًا فقط
  // (جولة 4: الحساب المعطل يُرفض — لا ترحيل على حساب متقاعد بالمعرّف)
  if (side.accountId != null) {
    const st = resolver.accountsById.get(side.accountId);
    if (st && st.isActive) return side.accountId;
  }
  const resolved = resolver.resolve(side.name);
  if (resolved != null) return resolved;
  const ensured = await ensureStandardAccountForName(tx, side.name, accCodes);
  if (ensured != null) return ensured;
  // آخر ملجأ: حساب التسوية المؤقت — استثناء مسجّل بسبب واضح (ممنوع الصمت — P0-1)
  await tx.auditLog.create({
    data: {
      username: "النظام (آلي)",
      action: "ترحيل لحساب التسوية",
      entityType: "journal_suspense",
      entityId: 0,
      entityName: side.name || "—",
      reason: `تعذر حسم الحساب «${side.name || "بلا اسم"}»${context ? ` في «${context}»` : ""} — أُرسل إلى 2999 للمراجعة`,
    },
  }).catch(() => undefined);
  return resolver.suspenseId;
}

/**
 * نشر قيد بطرفين معروفي الحساب (آلية السندات) عبر المحرك الموحد —
 * يحسم كل طرف (الحساب المباشر → الدليل/الخريطة الثابتة → التسوية)
 * ويبنِ سطرين بأبعاد المستند. كل المواضع التشغيلية تستدعي هذا بدل journalEntry.create.
 * (إعادة الصياغة): accCodes الأكواد المحسومة قبل المعاملة — مطلوب لا اختياري.
 */
export async function postNamedEntry(
  tx: Tx,
  params: NamedEntryParams,
  accCodes: ResolvedAccountCodes
): Promise<PostEntryResult> {
  const resolver = await buildAccountResolver(tx);
  const amount = r3(params.amount);
  const debitId = await resolveNamedSide(tx, params.debit, resolver, accCodes, params.description);
  const creditId = await resolveNamedSide(tx, params.credit, resolver, accCodes, params.description);
  // (إصلاح م1-الجولة الثانية — الحارس النهائي): ممنوع قيد طرفاه على الحساب نفسه —
  // متوازن شكلًا وأباطل محاسبيًا (الصندوق لا ينقص والمصروف لا يظهر أثره).
  // المسار الوحيد المتعمد لمطابقة الأطراف هو عكس قيد قديم معطوب (إلغاء/تراجع)
  // فيمر عبر postJournalEntry مباشرة لا من هنا.
  if (amount > 0 && debitId === creditId) {
    const sameName = params.debit.name || params.credit.name || String(debitId);
    throw new Error(
      `قيد مرفوض — حساب المدين والدائن متطابقان («${sameName}») في ${params.description || "القيد"}. تحقق من قاعدة الترحيل وطريقة الدفع قبل الحفظ.`
    );
  }
  return postJournalEntry(
    tx,
    {
      entryDate: params.entryDate,
      description: params.description,
      sourceType: params.sourceType,
      sourceId: params.sourceId ?? null,
      lines: [
        { accountId: debitId, debit: amount, credit: 0, description: params.debit.name, ...(params.dims || {}) },
        { accountId: creditId, debit: 0, credit: amount, description: params.credit.name, ...(params.dims || {}) },
      ],
    },
    params.actor || "النظام (آلي)"
  );
}

// ==================== المحرك — النشر/الإلغاء/العكس ====================

export interface PostEntryResult {
  id: number;
  entryNo: number;
  totalDebit: number;
  totalCredit: number;
}

/**
 * نشر قيد متوازن — المدخل الوحيد لجداول الأستاذ من كل المصادر.
 * يتحقق: فترة مفتوحة، توازن، حسابات أوراق مسموح نشرها — ثم يرقّم وينشر.
 */
export async function postJournalEntry(
  tx: Tx,
  input: JournalEntryInput,
  actor: string
): Promise<PostEntryResult> {
  const period = await ensurePeriodForDate(tx, input.entryDate);
  if (!period.open) {
    throw new Error(`فترة ${input.entryDate.slice(0, 7)} مقفلة — لا يمكن النشر عليها.`);
  }

  const resolver = await buildAccountResolver(tx);
  const check = validateJournalEntry(input, resolver.accountsById);
  if (!check.ok) throw new Error(check.error || "قيد غير صالح.");

  const entryNo = await nextEntryNo(tx);
  const entry = await tx.journalEntry.create({
    data: {
      entryNo,
      entryDate: input.entryDate,
      description: input.description.trim(),
      status: "posted",
      sourceType: input.sourceType || "manual",
      sourceId: input.sourceId ?? null,
      reversalOfId: input.reversalOfId ?? null,
      postedAt: new Date(),
      postedBy: actor,
      createdBy: actor,
    },
  });

  const lineRows = input.lines.map((l, i) => ({
    entryId: entry.id,
    accountId: l.accountId,
    debit: new Prisma.Decimal(r3(l.debit)),
    credit: new Prisma.Decimal(r3(l.credit)),
    description: (l.description || "").trim(),
    customerId: l.customerId ?? null,
    contractId: l.contractId ?? null,
    subContractId: l.subContractId ?? null,
    boqItemId: l.boqItemId ?? null,
    projectId: l.projectId ?? null,
    employeeId: l.employeeId ?? null,
    costCenter: (l.costCenter || "").trim(),
    sort: i,
  }));
  await tx.journalLine.createMany({ data: lineRows });

  return { id: entry.id, entryNo, totalDebit: check.totalDebit, totalCredit: check.totalCredit };
}

/** إلغاء قيد — يُستبعد من الأرصدة مع بيان السبب (للمسودات والمنشورة) */
/**
 * نشر قيد مسودة قائم (Task 112 — وضع الاعتماد): إعادة التحقق كاملًا كالنشر المباشر
 * (توازن/حسابات قابلة/فترة مفتوحة) ثم قلب الحالة مع postedAt/By — القيد يحمل entryNo
 * محجوزًا منذ إنشاء المسودة فلا تسلسل مكرر.
 */
export async function postDraftEntry(tx: Tx, entryId: number, actor: string): Promise<PostEntryResult> {
  const entry = await tx.journalEntry.findFirst({
    where: { id: entryId },
    select: { id: true, status: true, entryDate: true, description: true, lines: { select: { accountId: true, debit: true, credit: true } } },
  });
  if (!entry) throw new Error("القيد غير موجود.");
  if (entry.status !== "draft") throw new Error("النشر للمسودات حصرًا.");

  const period = await ensurePeriodForDate(tx, entry.entryDate);
  if (!period.open) {
    throw new Error(`فترة ${entry.entryDate.slice(0, 7)} مقفلة — لا يمكن النشر عليها.`);
  }
  const resolver = await buildAccountResolver(tx);
  const check = validateJournalEntry(
    {
      entryDate: entry.entryDate,
      description: entry.description,
      lines: entry.lines.map((l) => ({
        accountId: l.accountId,
        debit: Number(l.debit),
        credit: Number(l.credit),
      })),
    },
    resolver.accountsById
  );
  if (!check.ok) throw new Error(check.error || "المسودة غير صالحة للنشر.");

  await tx.journalEntry.update({
    where: { id: entry.id },
    data: { status: "posted", postedAt: new Date(), postedBy: actor },
  });
  return { id: entry.id, entryNo: 0, totalDebit: 0, totalCredit: 0 };
}

export async function cancelJournalEntry(
  tx: Tx,
  entryId: number,
  reason: string
): Promise<void> {
  const entry = await tx.journalEntry.findFirst({
    where: { id: entryId },
    select: { id: true, status: true, reversalOfId: true },
  });
  if (!entry) throw new Error("القيد غير موجود.");
  if (entry.status === "cancelled") throw new Error("القيد ملغى من قبل.");
  await tx.journalEntry.update({
    where: { id: entry.id },
    data: { status: "cancelled", cancelReason: (reason || "").trim() },
  });
}

/** قيد عكسي مرتبط — تصحيح شفاف: الأصل يبقى منشورًا والعكس يصفِ أثره */
export async function reverseJournalEntry(
  tx: Tx,
  entryId: number,
  reason: string,
  actor: string
): Promise<PostEntryResult> {
  const entry = await tx.journalEntry.findFirst({
    where: { id: entryId },
    include: { lines: { orderBy: { sort: "asc" } } },
  });
  if (!entry) throw new Error("القيد غير موجود.");
  if (entry.status !== "posted") throw new Error("العكس يُبنى على قيد منشور فقط.");

  const today = new Date();
  const entryDate = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(
    today.getDate()
  ).padStart(2, "0")}`;

  const lines: JournalLineInput[] = buildReversalLines(
    entry.lines.map((l) => ({
      accountId: l.accountId,
      debit: Number(l.debit),
      credit: Number(l.credit),
      description: l.description,
      customerId: l.customerId,
      contractId: l.contractId,
      subContractId: l.subContractId,
      boqItemId: l.boqItemId,
      projectId: l.projectId,
      employeeId: l.employeeId,
      costCenter: l.costCenter,
    }))
  );

  return postJournalEntry(
    tx,
    {
      entryDate,
      description: `قيد عكسي للقيد #${entry.entryNo} — ${reason || entry.description}`,
      sourceType: "reversal",
      sourceId: entry.id,
      reversalOfId: entry.id,
      lines,
    },
    actor
  );
}

// ==================== ترحيل القيود النصية القديمة ====================

export interface MigrateLegacyOutcome {
  migrated: number;
  suspenseCount: number;
  unmatchedNames: string[];
}

/**
 * ترحيل صفوف قديمة (من أرشيف JSON أو استعادة نسخة قديمة) داخل نطاق الشركة.
 * resolve من buildAccountResolver + الشك لحساب التسوية، بنشر مباشر عبر المحرك.
 */
export async function migrateLegacyRows(
  tx: Tx,
  rows: LegacyJournalRow[],
  actor: string
): Promise<MigrateLegacyOutcome> {
  if (!rows.length) return { migrated: 0, suspenseCount: 0, unmatchedNames: [] };
  const resolver = await buildAccountResolver(tx);
  const suspenseResolved = migrateLegacyJournalRows(
    rows,
    resolver.resolve,
    resolver.suspenseId
  );
  const outcome: MigrateLegacyOutcome = {
    migrated: 0,
    suspenseCount: suspenseResolved.suspenseUsed,
    unmatchedNames: Array.from(new Set(suspenseResolved.unmatched.map((u) => u.name))).filter(Boolean),
  };
  for (const e of suspenseResolved.entries) {
    await postJournalEntry(
      tx,
      {
        entryDate: e.entryDate,
        description: e.description,
        sourceType: e.sourceType,
        sourceId: e.sourceId,
        lines: e.lines,
      },
      actor
    );
    outcome.migrated++;
  }
  return outcome;
}

export { TX_OPTS };
export type { Tx };
export type { JournalEntryInput, JournalLineInput, JournalLineDims } from "@/lib/accounting-journal";
