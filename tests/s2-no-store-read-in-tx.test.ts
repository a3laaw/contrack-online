/**
 * اختبارات قاعدة المالك الصارمة — جولة S2 (إعادة الصياغة) على branch s2-schema-dependent:
 *   «ممنوع تمامًا قراءة company_settings أو settings_audit داخل معاملة ترحيل —
 *    الحسم كله قبل بدء المعاملة، ودوال الترحيل تستقبل الأكواد المحسومة كمعاملات.»
 *
 * سبب الإعادة المُختبر هنا: storedMap كانت تنفّذ client.companySetting.findMany داخل
 * معاملة الترحيل؛ الجدول غير مُطبَّق ⇒ Prisma ترمي P2021، والـcatch لا يرجّع معاملة
 * بوستجرس ميتة (25P02) — فكل استعلام بعده في المعاملة يفشل وكل ترحيل يعيد 500.
 *
 * ثلاث مجموعات إثبات — ليست شكلية:
 *  1) التجسس: tx وكيلاً يرمي فورًا عند أي «وصول» لـcompanySetting/settingsAudit —
 *     مسارات الترحيل الحقيقية (قيد محرك الأستاذ بأسماء نقدية، سند قبض بطريقة شيك،
 *     فاتورة بدفعة مقدمة عبر postInvoiceIssueEntry، تحصيل شيك عبر applyChequeTransition،
 *     حساب الرسوم، الفرعيات، حساب المحتجزات من الإقفال) تكتمل بلا أي وصول.
 *  2) الجدول غير الموجود: محاكاة P2021 عند الحسم ⇒ الأكواد الثابتة حرفيًا (جدول S2-0 §1)
 *     والترحيل يكمل عاديًا بعدها لأن الحسم خارج المعاملة — والحسم قرأ المخزن خارجها فعلًا.
 *  3) المخزن يفوز بنوعه المعلن والقيمة المخالفة تسقط آمنًا على الافتراضي.
 */

import { describe, expect, test, mock } from "bun:test";
import { fiscalDbMockExports } from "./fixtures/fiscal-db-mock-exports";

mock.module("server-only", () => ({}));

// ==================== حالة الزوائف المشتركة ====================

/** حالة مخزن الإعدادات في db الزائف — يغيّرها كل اختبار */
const dbState: { storeRows: { key: string; value: unknown }[]; boom: boolean } = { storeRows: [], boom: false };
/** عدّاد قراءات المخزن على الاتصال العادي (خارج المعاملة) — إثبات أن الحسم قرأ خارجها فعلًا */
const storeReads = { count: 0 };

let accountRows: Record<string, unknown>[] = [];
let contractRows: Record<string, unknown>[] = [];
let chequeRows: Record<string, unknown>[] = [];
let journalEntryRows: Record<string, unknown>[] = [];
let journalLineRows: Record<string, unknown>[] = [];
let fiscalYearRows: Record<string, unknown>[] = [];
let fiscalPeriodRows: Record<string, unknown>[] = [];
let postingRuleRows: Record<string, unknown>[] = [];
let auditRows: Record<string, unknown>[] = [];

const ids = { n: 500 };

function resetFakeData(): void {
  accountRows = [];
  contractRows = [];
  chequeRows = [];
  journalEntryRows = [];
  journalLineRows = [];
  fiscalYearRows = [];
  fiscalPeriodRows = [];
  postingRuleRows = [];
  auditRows = [];
  ids.n = 500;
  dbState.storeRows = [];
  dbState.boom = false;
  storeReads.count = 0;
}

/** صف حساب كامل الحقول الافتراضية */
function acc(data: Record<string, unknown>): Record<string, unknown> {
  const row = {
    id: ++ids.n,
    type: "asset",
    nature: "debit",
    isActive: true,
    isLeaf: true,
    allowPosting: true,
    isSystem: false,
    parentId: null,
    xbrlElement: null,
    ...data,
  };
  accountRows.push(row);
  return row;
}

/** مطابق «حيث» مبسّط — المساواة وin/notIn/startsWith/not — وأي حيث أعقد يفشل بصوت عالٍ */
function matchWhere(row: Record<string, unknown>, where?: Record<string, unknown>): boolean {
  if (!where) return true;
  return Object.entries(where).every(([k, cond]) => {
    const v = (row as Record<string, unknown>)[k];
    if (cond !== null && typeof cond === "object") {
      const c = cond as Record<string, unknown>;
      if ("in" in c) return (c.in as unknown[]).includes(v);
      if ("notIn" in c) return !(c.notIn as unknown[]).includes(v);
      if ("startsWith" in c) return String(v).startsWith(String(c.startsWith));
      if ("not" in c) return v !== c.not;
      throw new Error(`fake: حيثية غير مدعومة على «${k}»: ${JSON.stringify(c)}`);
    }
    return v === cond;
  });
}

function first(rows: Record<string, unknown>[], where?: Record<string, unknown>): Record<string, unknown> | null {
  return rows.find((r) => matchWhere(r, where)) ?? null;
}

function maxEntryNo(): number {
  return journalEntryRows.reduce((m, r) => Math.max(m, Number((r as Record<string, unknown>).entryNo ?? 0)), 0);
}

// ==================== مصنع tx التجسس ====================

/**
 * وكيلاً (Proxy) فوق نماذج tx: أي وصول للخاصية companySetting أو settingsAudit يرمي
 * فورًا — «أي محاولة = فشل التست» حرفيًا حتى لو لم يُنادَ تابع عليها. النماذج الناقصة
 * ترمي أيضًا برسالة تسميها (لا فشل صامت).
 */
function makeSpyTx(): { tx: unknown; hits: string[] } {
  const models: Record<string, unknown> = {
    $queryRaw: async (sql: TemplateStringsArray, companyId: number) => {
      expect(sql.join("?")).toContain("FROM public.companies WHERE id = ? FOR UPDATE");
      expect(companyId).toBe(1);
      return [{ month: 1 }];
    },
    account: {
      findFirst: async (a: { where?: Record<string, unknown> }) => first(accountRows, a?.where),
      findMany: async (a: { where?: Record<string, unknown> }) => accountRows.filter((r) => matchWhere(r, a?.where)),
      findUnique: async (a: { where?: Record<string, unknown> }) => first(accountRows, a?.where),
      create: async (a: { data: Record<string, unknown> }) => acc({ ...a.data }),
      createMany: async (a: { data: Record<string, unknown>[] }) => {
        for (const d of a.data) acc({ ...d });
        return { count: a.data.length };
      },
      update: async (a: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        const row = first(accountRows, a.where);
        if (!row) throw new Error("fake: account.update لصف غير موجود");
        Object.assign(row, a.data);
        return row;
      },
      count: async () => accountRows.length,
    },
    contract: {
      findUnique: async (a: { where?: Record<string, unknown> }) => first(contractRows, a?.where),
    },
    invoice: {
      update: async (a: { where: Record<string, unknown>; data: Record<string, unknown> }) => ({ id: (a.where as Record<string, unknown>).id, ...a.data }),
    },
    journalEntry: {
      aggregate: async () => ({ _max: { entryNo: maxEntryNo() } }),
      create: async (a: { data: Record<string, unknown> }) => {
        const row = { id: ++ids.n, ...a.data };
        journalEntryRows.push(row);
        return row;
      },
    },
    journalLine: {
      createMany: async (a: { data: Record<string, unknown>[] }) => {
        for (const d of a.data) journalLineRows.push({ id: ++ids.n, ...d });
        return { count: a.data.length };
      },
    },
    fiscalYear: {
      findFirst: async (a: { where?: Record<string, unknown> }) => first(fiscalYearRows, a?.where),
      create: async (a: { data: Record<string, unknown> }) => {
        const row = { id: ++ids.n, ...a.data };
        fiscalYearRows.push(row);
        return row;
      },
    },
    fiscalPeriod: {
      findFirst: async (a: { where?: Record<string, unknown> }) => first(fiscalPeriodRows, a?.where),
      createMany: async (a: { data: Record<string, unknown>[] }) => {
        for (const d of a.data) fiscalPeriodRows.push({ id: ++ids.n, ...d });
        return { count: a.data.length };
      },
    },
    postingRule: {
      findMany: async () => postingRuleRows,
      findFirst: async (a: { where?: Record<string, unknown> }) => first(postingRuleRows, a?.where),
      createMany: async (a: { data: Record<string, unknown>[] }) => {
        for (const d of a.data) postingRuleRows.push({ id: ++ids.n, ...d });
        return { count: a.data.length };
      },
    },
    auditLog: {
      create: async (a: { data: Record<string, unknown> }) => {
        const row = { id: ++ids.n, ...a.data };
        auditRows.push(row);
        return row;
      },
    },
    cheque: {
      findUnique: async (a: { where?: Record<string, unknown> }) => first(chequeRows, a?.where),
      update: async (a: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        const row = first(chequeRows, a.where);
        if (!row) throw new Error("fake: cheque.update لصف غير موجود");
        Object.assign(row, a.data);
        return row;
      },
    },
  };

  const hits: string[] = [];
  const tx = new Proxy(models, {
    get(target, prop) {
      const name = String(prop);
      if (name === "companySetting" || name === "settingsAudit") {
        hits.push(name);
        throw new Error(`انتهاك القاعدة الصارمة: وصول لـ${name} داخل معاملة ترحيل (25P02 يقتل المعاملة كلها)`);
      }
      if (!(name in target)) {
        throw new Error(`fake tx: نموذج «${name}» غير مدعوم في هذا الاختبار`);
      }
      return target[name];
    },
  });
  return { tx, hits };
}

/** db الزائف: الحسم يقرأ المخزن هنا (اتصال عادي) و$transaction يمرر tx التجسس */
const fakeDb = {
  $transaction: async (fn: (tx: unknown) => unknown, _opts?: unknown) => fn(makeSpyTx().tx),
  companySetting: {
    findMany: async () => {
      storeReads.count++;
      if (dbState.boom) throw Object.assign(new Error("محاكاة: الجدول غير مُطبَّق"), { code: "P2021" });
      return dbState.storeRows.map((r) => ({ ...r, updatedBy: "اختبار", updatedAt: new Date() }));
    },
  },
  account: {
    findFirst: async (a: { where?: Record<string, unknown> }) => first(accountRows, a?.where),
  },
};

mock.module("@/lib/db", () => ({
  ...fiscalDbMockExports,
  db: fakeDb,
  sysDb: {},
  forCompany: () => ({}),
  currentCompanyId: async () => 1,
  scopedCompanyId: async () => 1,
}));

// ==================== استيراد الوحدات الحقيقية (بعد الزوائف) ====================

const { resolvePostingAccountCodes, resolveDefaultAccountCode } = await import("@/lib/default-accounts-server");
const { postNamedEntry } = await import("@/lib/journal-server");
const { insertVoucherJournal } = await import("@/lib/posting-rules-server");
const { ensureBankCommissionAccount } = await import("@/lib/voucher-server");
const { ensureContractSubsidiary } = await import("@/lib/subsidiary-server");
const { postInvoiceIssueEntry } = await import("@/lib/invoice-server");
const { resolveRetainedEarnings } = await import("@/lib/fiscal-close-server");
const { applyChequeTransition } = await import("@/lib/cheque-server");
const { ACCOUNT_FALLBACK_CODES } = await import("@/lib/settings-store-core");
const { CHEQUE_COLLECTED, CHEQUE_DEPOSITED } = await import("@/lib/cheque-constants");

/** أكواد السقوط ككائن محسوم جاهز (كما تمرره المسارات) */
const FALLBACK: Record<string, string> = { ...ACCOUNT_FALLBACK_CODES };

function runTx(): { tx: unknown; hits: string[] } {
  return makeSpyTx();
}

function codeOfAccount(accountId: number): string {
  const row = accountRows.find((r) => (r as Record<string, unknown>).id === accountId) as Record<string, unknown> | undefined;
  expect(row).toBeDefined();
  return String(row!.code);
}

// ==================== 1) التجسس — لا وصول للمخزن داخل معاملة ترحيل ====================

describe("القاعدة الصارمة — لا companySetting/settingsAudit داخل معاملة ترحيل (تجسس Proxy)", () => {
  test("postNamedEntry بأسماء نقدية: أكواد الصندوق/البنك تصل كمعامل محسوم — القيد يُنشر بلا أي وصول للمخزن", async () => {
    resetFakeData();
    acc({ code: "1113", name: "الصندوق — مخصص", type: "asset" });
    acc({ code: "1114", name: "البنك — مخصص", type: "asset" });
    const codes = { ...FALLBACK, cash: "1113", bank: "1114" };
    const { tx, hits } = runTx();
    const res = await postNamedEntry(
      tx as never,
      {
        entryDate: "2026-01-10",
        description: "تحويل نقدي تجريبي",
        debit: { name: "صندوق الشركة" },
        credit: { name: "بنك الرياض" },
        amount: 100,
        sourceType: "manual",
        sourceId: null,
      },
      codes as never
    );
    expect(res.entryNo).toBeGreaterThan(0);
    expect(hits).toEqual([]);
    const lines = journalLineRows as Record<string, unknown>[];
    expect(lines.length).toBe(2);
    expect(codeOfAccount(Number(lines[0].accountId))).toBe("1113"); // المفتاح المخزن يفوز — عبر المعامل لا عبر قراءة داخلية
    expect(codeOfAccount(Number(lines[1].accountId))).toBe("1114");
  });

  test("سند قبض بطريقة شيك (insertVoucherJournal — موضع 500 الإنتاج): يكمل وطرف النقد أوراق قبض 1130 من الكود المحسوم", async () => {
    resetFakeData();
    const { tx, hits } = runTx();
    await insertVoucherJournal(
      tx as never,
      {
        id: 3,
        voucherNumber: "RV-0003",
        vtype: "receipt",
        vdate: "2026-01-05",
        amount: 750,
        account: "",
        method: "شيك",
        contractId: null,
        subContractId: null,
        accountId: null,
        custodyAccountId: null,
        accountSnapshot: "",
        partyType: "customer",
        customerId: 1,
        boqItemId: null,
        employeeId: null,
        costCenter: "",
        invoiceAllocations: [],
        hasChequeRow: true,
      } as never,
      FALLBACK as never
    );
    expect(hits).toEqual([]);
    expect(journalEntryRows.length).toBe(1);
    const lines = journalLineRows as Record<string, unknown>[];
    // مدين أوراق القبض بالكود المحسوم (سقوط 1130) — لا بالاسم ولا بالتسوية
    const debitLine = lines.find((l) => Number(l.debit) > 0);
    expect(codeOfAccount(Number(debitLine!.accountId))).toBe("1130");
    // دائن الذمم من الخريطة القديمة كما هي (سلوك القديم حرفيًا)
    const creditLine = lines.find((l) => Number(l.credit) > 0);
    expect(codeOfAccount(Number(creditLine!.accountId))).toBe("1121");
  });

  test("إصدار فاتورة بدفعة مقدمة (postInvoiceIssueEntry — موضع 500 الإنتاج): القيد بثلاثة أسطر و2140 من الكود المحسوم", async () => {
    resetFakeData();
    acc({ code: "1121", name: "ذمم العملاء", type: "asset" });
    acc({ code: "2140", name: "دفعات مقدمة من العملاء", type: "liability" });
    contractRows.push({ id: 5, contractName: "عقد الاختبار", contractNumber: "CON-0005" });
    const { tx, hits } = runTx();
    const res = await postInvoiceIssueEntry(
      tx as never,
      {
        id: 11,
        invoiceNumber: "INV-0011",
        invoiceDate: "2026-01-08",
        total: 1000,
        customerId: 2,
        contractId: 5,
        retentionAmount: 0,
        advanceRecovered: 150,
      },
      "عميل الاختبار",
      "مدير",
      FALLBACK as never
    );
    expect(res.entryNo).toBeGreaterThan(0);
    expect(hits).toEqual([]);
    const lines = journalLineRows as Record<string, unknown>[];
    expect(lines.length).toBe(3);
    const advanceLine = lines.find((l) => codeOfAccount(Number(l.accountId)) === "2140");
    expect(advanceLine).toBeDefined();
    expect(Number(advanceLine!.debit)).toBe(150);
  });

  test("تحصيل شيك (applyChequeTransition — الحسم الآن قبل db.$transaction مباشرة): القيد يُنشر بلا أي وصول للمخزن", async () => {
    resetFakeData();
    acc({ id: 80, code: "1012", name: "بنك الاختبار", type: "asset" });
    chequeRows.push({
      id: 7,
      status: CHEQUE_DEPOSITED,
      direction: "receipt",
      amount: 500,
      depositAccountId: 80,
      chequeNumber: "CHK-001",
      notes: null,
      voucher: {
        id: 3,
        voucherNumber: "RV-0003",
        cancelled: false,
        vdate: "2026-01-05",
        contractId: null,
        subContractId: null,
        boqItemId: null,
        projectId: null,
        advanceEmployeeId: null,
        costCenter: "",
        partyType: "customer",
        partyId: 1,
      },
    });
    const res = await applyChequeTransition(7, { to: CHEQUE_COLLECTED }, { id: 1, username: "مدير", role: "manager" });
    expect(res.entryNos.length).toBe(1);
    expect(journalEntryRows.length).toBe(1);
    const lines = journalLineRows as Record<string, unknown>[];
    const creditLine = lines.find((l) => Number(l.credit) > 0);
    // دائن أوراق القبض بالكود المحسوم قبل المعاملة (سقوط 1130 حرفيًا)
    expect(codeOfAccount(Number(creditLine!.accountId))).toBe("1130");
    const debitLine = lines.find((l) => Number(l.debit) > 0);
    expect(codeOfAccount(Number(debitLine!.accountId))).toBe("1012");
    const row = chequeRows[0] as Record<string, unknown>;
    expect(row.status).toBe(CHEQUE_COLLECTED);
  });

  test("حساب الرسوم البنكية (ensureBankCommissionAccount): الكود المحسوم يفوز قبل السقوط القديم — بلا وصول للمخزن", async () => {
    resetFakeData();
    acc({ code: "5265", name: "رسوم بنكية مخصصة", type: "expense" });
    const { tx, hits } = runTx();
    const acc5265 = await ensureBankCommissionAccount(tx as never, { ...FALLBACK, bankFees: "5265" } as never);
    expect(hits).toEqual([]);
    expect(codeOfAccount(acc5265.id)).toBe("5265");
    // السقوط الحرفي: بلا حساب بالمفتاح المخصص ⇒ سلسلة 5260 القديمة كما هي (ضمانها idempotent)
    const acc5260 = await ensureBankCommissionAccount(tx as never, FALLBACK as never);
    expect(codeOfAccount(acc5260.id)).toBe("5260");
  });

  test("الفرعي الآلي للعقد (ensureContractSubsidiary): اشتقاق 1121xxxx من الكود المحسوم — بلا وصول للمخزن", async () => {
    resetFakeData();
    acc({ code: "1121", name: "ذمم العملاء", type: "asset" });
    contractRows.push({ id: 9, contractName: "عقد الفرعيات", contractNumber: "CON-0009" });
    const { tx, hits } = runTx();
    const subId = await ensureContractSubsidiary(tx as never, "ar", { id: 9, contractName: "عقد الفرعيات", contractNumber: "CON-0009" } as never, FALLBACK as never);
    expect(subId).not.toBeNull();
    expect(hits).toEqual([]);
    const row = accountRows.find((r) => (r as Record<string, unknown>).id === subId) as Record<string, unknown>;
    expect(String(row.code)).toBe("11210009");
    expect(String(row.parentId ? codeOfAccount(Number(row.parentId)) : "")).toBe("1121");
  });

  test("حساب الأرباح المحتجزة (resolveRetainedEarnings): المفتاح ثم 3300 ثم XBRL ثم خطأ صريح — كل ذلك بلا وصول للمخزن", async () => {
    resetFakeData();
    const { tx, hits } = runTx();
    acc({ code: "3301", name: "محتجزة — مخصص", type: "equity" });
    const byKey = await resolveRetainedEarnings(tx as never, { ...FALLBACK, retainedEarnings: "3301" } as never);
    expect(codeOfAccount(byKey.id)).toBe("3301");
    expect(hits).toEqual([]);
    // السقوط القديم كاملًا: بلا مفتاح مخصص ⇒ 3300
    acc({ code: "3300", name: "الأرباح المحتجزة", type: "equity" });
    const byCode = await resolveRetainedEarnings(tx as never, FALLBACK as never);
    expect(codeOfAccount(byCode.id)).toBe("3300");
    expect(hits).toEqual([]);
  });
});

// ==================== 2) الجدول غير الموجود — P2021 عند الحسم ⇒ سقوط حرفي + الترحيل يكمل ====================

describe("حالة الجدول غير المُطبَّق — P2021 عند الحسم يعيد الأكواد الثابتة والترحيل يكمل عادي", () => {
  test("resolvePostingAccountCodes على جدول غير موجود ⇒ جدول S2-0 §1 حرفيًا للأدوار الثمانية", async () => {
    resetFakeData();
    dbState.boom = true;
    const codes = await resolvePostingAccountCodes();
    expect(codes).toEqual({
      receivable: "1121",
      customerAdvances: "2140",
      cash: "1111",
      bank: "1112",
      chequesReceivable: "1130",
      chequesPayable: "2130",
      bankFees: "5260",
      retainedEarnings: "3300",
    });
    expect(await resolveDefaultAccountCode("cash")).toBe("1111");
  });

  test("بعد P2021: الحسم قرأ المخزن خارج المعاملة (اتصال عادي) ثم سند الشيك يُرحَّل عاديًا — لا وصول داخل المعاملة", async () => {
    resetFakeData();
    dbState.boom = true;
    const codes = await resolvePostingAccountCodes();
    expect(storeReads.count).toBe(1); // الحسم حدث خارج المعاملة فعلًا — قراءة واحدة على الاتصال العادي
    const { tx, hits } = runTx();
    await insertVoucherJournal(
      tx as never,
      {
        id: 4,
        voucherNumber: "RV-0004",
        vtype: "receipt",
        vdate: "2026-01-06",
        amount: 300,
        account: "",
        method: "شيك",
        contractId: null,
        subContractId: null,
        accountId: null,
        custodyAccountId: null,
        accountSnapshot: "",
        partyType: "customer",
        customerId: 1,
        boqItemId: null,
        employeeId: null,
        costCenter: "",
        invoiceAllocations: [],
        hasChequeRow: true,
      } as never,
      codes as never
    );
    expect(hits).toEqual([]);
    const debitLine = (journalLineRows as Record<string, unknown>[]).find((l) => Number(l.debit) > 0);
    expect(codeOfAccount(Number(debitLine!.accountId))).toBe("1130"); // سقوط S2-0 حرفيًا داخل المعاملة
    // والقراءات الإضافية للحسم داخل المعاملة صفر (storeReads بقيت 1)
    expect(storeReads.count).toBe(1);
  });

  test("بعد P2021: فاتورة بدفعة مقدمة تُرحَّل عاديًا بسقوط 2140 — والمعاملة نظيفة من المخزن", async () => {
    resetFakeData();
    dbState.boom = true;
    acc({ code: "1121", name: "ذمم العملاء", type: "asset" });
    acc({ code: "2140", name: "دفعات مقدمة من العملاء", type: "liability" });
    contractRows.push({ id: 6, contractName: "عقد بعد P2021", contractNumber: "CON-0006" });
    const codes = await resolvePostingAccountCodes();
    const { tx, hits } = runTx();
    const res = await postInvoiceIssueEntry(
      tx as never,
      {
        id: 12,
        invoiceNumber: "INV-0012",
        invoiceDate: "2026-01-09",
        total: 800,
        customerId: 3,
        contractId: 6,
        retentionAmount: 0,
        advanceRecovered: 120,
      },
      "عميل بعد P2021",
      "مدير",
      codes as never
    );
    expect(res.entryNo).toBeGreaterThan(0);
    expect(hits).toEqual([]);
    expect(storeReads.count).toBe(1); // الحسم خارج المعاملة حصرًا
  });
});

// ==================== 3) المخزن يفوز بنوعه المعلن — والمخالف يسقط آمنًا ====================

describe("المخزن المطبَّق — القيمة المخزنة تصل المعاملة عبر المعامل لا عبر قراءة داخلية", () => {
  test("قيم مخزنة سليمة تفوز وقيمة بنوع مخالف تسقط آمنًا على الافتراضي", async () => {
    resetFakeData();
    dbState.storeRows = [
      { key: "accounts.cash", value: "1113" },
      { key: "accounts.chequesReceivable", value: "1131" },
      { key: "accounts.bank", value: 99 }, // نوع مخالف (عدد لا نص) — يُرفض ويُسقط
    ];
    const codes = await resolvePostingAccountCodes();
    expect(codes.cash).toBe("1113");
    expect(codes.chequesReceivable).toBe("1131");
    expect(codes.bank).toBe("1112"); // سقوط آمن حرفيًا
    expect(codes.receivable).toBe("1121");
  });

  test("postNamedEntry يستخدم كود الصندوق المخزن داخل المعاملة عبر المعامل — صفر وصول للمخزن داخلها", async () => {
    resetFakeData();
    acc({ code: "1113", name: "الصندوق المخصص", type: "asset" });
    dbState.storeRows = [{ key: "accounts.cash", value: "1113" }];
    const codes = await resolvePostingAccountCodes();
    expect(codes.cash).toBe("1113");
    const { tx, hits } = runTx();
    const res = await postNamedEntry(
      tx as never,
      {
        entryDate: "2026-01-11",
        description: "صرف نقدية بالحساب المخزن",
        debit: { name: "مصروفات أخرى" },
        credit: { name: "صندوق الشركة" },
        amount: 40,
        sourceType: "manual",
        sourceId: null,
      },
      codes as never
    );
    expect(res.entryNo).toBeGreaterThan(0);
    expect(hits).toEqual([]);
    const creditLine = (journalLineRows as Record<string, unknown>[]).find((l) => Number(l.credit) > 0);
    expect(codeOfAccount(Number(creditLine!.accountId))).toBe("1113"); // الإعداد يفوز — والقراءة كانت قبل المعاملة
    expect(storeReads.count).toBe(1);
  });
});
