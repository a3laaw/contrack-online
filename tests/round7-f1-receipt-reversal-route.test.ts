/**
 * جولة 7 — F-1: عكس استلام أمر الشراء — اختبار المسار نفسه (لا للدالة النقية فقط).
 * الدليل الحي (TEST #27): POST /api/purchase/orders/3/receipts/33/reverse رجع
 * 500 «تعذر تنفيذ العملية — خطأ غير متوقع» بعد 12-22 ثانية مرتين، مع أن الحواجز
 * كلها كانت مسموحة (لا سند صرف ساري، رصيد الصنف 21 يتحمل السحب) — السبب: جسم
 * المعاملة كان يقرأ loadStockMovements() من db العام داخل $transaction (اتصال
 * ثانٍ ينتظر في تجمع pgbouncer connection_limit=1 حتى المهلة)، ورسائل الحواجز
 * لا تطابق DOMAIN_ERROR_PATTERNS فتسقط في 500 العام بدل 400 برسالتها.
 * الإصلاح المختبر هنا (جسم المعاملة الحقيقي reversePurchaseReceiptTx):
 *  • loadStockMovements تستلم tx نفسه (تأكيد بهوية الكائن — لا اتصال ثانٍ).
 *  • كل الفشل المتوقع DomainError ← splitWriteError يعيد 400 برسالة عربية حقيقية.
 *  • الفشل غير المتوقع يبقى 500 برسالة عامة (لا 400 شامل).
 */

import { describe, expect, test, mock } from "bun:test";
import { fiscalDbMockExports } from "./fixtures/fiscal-db-mock-exports";

// عزل طبقة الخادم عن الاختبار: بلا اتصال قاعدة بيانات وبلا حارس server-only.
// الوحدات الحقيقية تُحمَّل كاملة ثم تُنشر صادراتها في المصنع مع استبدال الجاسوس
// فقط — كي لا ينكسر أي استيراد ثابت لملف واقعي آخر مهما كان ترتيب الملفات.
mock.module("server-only", () => ({}));
mock.module("@/lib/db", () => ({
  ...fiscalDbMockExports,
  db: {}, sysDb: {}, forCompany: () => ({}), currentCompanyId: async () => null,
}));

/** سيناريو الحركات الممررة للجاسوس — يغيره كل اختبار قبل الاستدعاء */
let movementsCanned: { itemId: number; warehouseId: number; date: string; qty: number; value: number }[] = [];
let lastMovementsClient: unknown = undefined;

const realWarehouses = await import("@/lib/warehouses-server");
mock.module("@/lib/warehouses-server", () => ({
  ...realWarehouses,
  loadStockMovements: async (client?: unknown) => {
    lastMovementsClient = client;
    return movementsCanned;
  },
}));

/** جاسوس عكس القيد — يتحقق المسار منه بتمرير نفس tx ومعرف القيد الأصلي */
const reverseCalls: unknown[][] = [];
const realJournal = await import("@/lib/journal-server");
mock.module("@/lib/journal-server", () => ({
  ...realJournal,
  reverseJournalEntry: async (tx: unknown, entryId: number, reason: string, actor: string) => {
    reverseCalls.push([tx, entryId, reason, actor]);
    return { id: 990_001, entryNo: 777 };
  },
}));

const { reversePurchaseReceiptTx } = await import("@/lib/purchase-reverse-server");
const { splitWriteError } = await import("@/lib/domain-errors");

// ---------- مصنع tx الزائف ----------

type Scen = {
  po?: Record<string, unknown> | null;
  doc?: Record<string, unknown> | null;
  paidVoucher?: Record<string, unknown> | null;
  lines?: { itemId: number; qty: number; itemName?: string }[];
  items?: { itemId: number; qty: number; receivedQty: number; unitPrice: number }[];
  boomOnStockDocUpdate?: boolean;
};

function makeFakeTx(scen: Scen) {
  const calls = {
    stockDocUpdate: [] as Record<string, unknown>[],
    poUpdate: [] as Record<string, unknown>[],
    poItemUpdate: [] as { itemId: number; receivedQty: number }[],
  };
  const tx = {
    purchaseOrder: {
      findUnique: async () => (scen.po === undefined ? null : scen.po),
      update: async ({ data }: { data: Record<string, unknown> }) => {
        calls.poUpdate.push(data);
        const po = (scen.po ?? {}) as { poNumber?: string };
        return { poNumber: po.poNumber ?? "PO-X", status: data.status, receivedAmount: data.receivedAmount };
      },
    },
    stockDoc: {
      findFirst: async () => (scen.doc === undefined ? null : scen.doc),
      update: async ({ data }: { data: Record<string, unknown> }) => {
        if (scen.boomOnStockDocUpdate) throw new Error("ECONNRESET محاكاة فشل بنية");
        calls.stockDocUpdate.push(data);
      },
    },
    voucher: { findFirst: async () => (scen.paidVoucher === undefined ? null : scen.paidVoucher) },
    stockDocLine: {
      findMany: async () =>
        (scen.lines ?? []).map((l, i) => ({ id: i + 1, itemId: l.itemId, qty: l.qty, item: { name: l.itemName ?? null } })),
    },
    purchaseOrderItem: {
      findFirst: async ({ where }: { where: { itemId: number } }) => {
        const it = (scen.items ?? []).find((i) => i.itemId === where.itemId);
        return it ? { id: where.itemId + 500, receivedQty: it.receivedQty } : null;
      },
      update: async ({ where, data }: { where: { id: number }; data: { receivedQty: number } }) => {
        calls.poItemUpdate.push({ itemId: where.id - 500, receivedQty: data.receivedQty });
        // الانعكاس الواقعي: findMany اللاحق يقرأ القيمة المحدثة
        const it = (scen.items ?? []).find((i) => i.itemId === where.id - 500);
        if (it) it.receivedQty = data.receivedQty;
      },
      findMany: async () => scen.items ?? [],
    },
  };
  return { tx, calls };
}

/** السيناريو المرآة للدليل الحي TEST #27: PO-0003 مستلم بالكامل عبر WI-0002 (قيد #55) */
function liveMirror(): Scen {
  return {
    po: { id: 3, poNumber: "PO-0003", status: "مستلم", supplierId: 8, supplier: { name: "مورد TEST" } },
    doc: {
      id: 33, docNumber: "WI-0002", kind: "entry", status: "posted",
      vdate: "2026-01-10", warehouseId: 1, journalEntryId: 55,
    },
    paidVoucher: null,
    lines: [{ itemId: 21, qty: 1, itemName: "صنف 21 TEST" }],
    items: [{ itemId: 21, qty: 1, receivedQty: 1, unitPrice: 100 }],
  };
}

describe("F-1 — عكس استلام أمر الشراء (المسار نفسه)", () => {
  test("عكس ناجح: الحركات تقرأ عبر tx نفسه (هوية الكائن) والقيد العكسي والإذن والحالة كلها صحيحة", async () => {
    const scen = liveMirror();
    movementsCanned = [{ itemId: 21, warehouseId: 1, date: "2026-01-01", qty: 21, value: 2100 }];
    const { tx, calls } = makeFakeTx(scen);
    reverseCalls.length = 0;
    lastMovementsClient = undefined;

    const r = await reversePurchaseReceiptTx(tx, { poId: 3, docId: 33, reason: "خطأ إدخال TEST", username: "tester" });

    // الفشل المُصلح: قراءة الحركات على اتصال المعاملة — tx نفسه بالهوية
    expect(lastMovementsClient).toBe(tx);
    // القيد العكسي مرتبط بقيد الاستلام الأصلي بنفس tx
    expect(reverseCalls.length).toBe(1);
    expect(reverseCalls[0][0]).toBe(tx);
    expect(reverseCalls[0][1]).toBe(55);
    expect(String(reverseCalls[0][2])).toContain("عكس استلام أمر شراء PO-0003");
    // الإذن يُعلَّم ملغى بسبب العكس
    expect(calls.stockDocUpdate.length).toBe(1);
    expect(calls.stockDocUpdate[0].status).toBe("cancelled");
    expect(String(calls.stockDocUpdate[0].cancelReason)).toContain("خطأ إدخال TEST");
    // المستلم يُنقص اشتقاقيًا (1 → 0)
    expect(calls.poItemUpdate).toEqual([{ itemId: 21, receivedQty: 0 }]);
    // حالة الأمر تعود اشتقاقيًا فيُسمح بإلغائه لاحقًا
    expect(r.orderStatus).toBe("مرسل للمورد");
    expect(r.receivedAmount).toBe(0);
    expect(r.reversalEntryNo).toBe(777);
    expect(r.docNumber).toBe("WI-0002");
    expect(r.auditPayload.entityId).toBe(3);
    expect(r.auditPayload.newStatus).toBe("مرسل للمورد");
    expect(r.auditPayload.reason).toBe("خطأ إدخال TEST");
  });

  test("عكس ثانٍ مرفوض: 400 برسالة حقيقية («لا عكس ثانٍ») لا 500 عام", async () => {
    const scen = liveMirror();
    scen.doc = { ...(scen.doc as Record<string, unknown>), status: "cancelled" };
    const { tx } = makeFakeTx(scen);
    try {
      await reversePurchaseReceiptTx(tx, { poId: 3, docId: 33, reason: "محاولة ثانية TEST", username: "tester" });
      expect.unreachable();
    } catch (e) {
      const split = splitWriteError("po-receipt-reverse", e);
      expect(split.status).toBe(400);
      expect(split.message).toContain("ثانٍ");
    }
  });

  test("المورد مسدد بعد الاستلام: 400 برسالة تسمي المورد وتذكر سند الصرف الساري", async () => {
    const scen = liveMirror();
    scen.paidVoucher = { id: 91 };
    const { tx } = makeFakeTx(scen);
    try {
      await reversePurchaseReceiptTx(tx, { poId: 3, docId: 33, reason: "عكس TEST", username: "tester" });
      expect.unreachable();
    } catch (e) {
      const split = splitWriteError("po-receipt-reverse", e);
      expect(split.status).toBe(400);
      expect(split.message).toContain("سند صرف ساري");
      expect(split.message).toContain("مورد TEST");
    }
  });

  test("الكمية صُرفت من المخزون لاحقًا: 400 برسالة بالأرقام (الرصيد 3 لا يتحمل 10)", async () => {
    const scen = liveMirror();
    scen.lines = [{ itemId: 21, qty: 10, itemName: "صنف مصروف TEST" }];
    scen.items = [{ itemId: 21, qty: 10, receivedQty: 10, unitPrice: 5 }];
    movementsCanned = [
      { itemId: 21, warehouseId: 1, date: "2026-01-01", qty: 13, value: 1300 },
      { itemId: 21, warehouseId: 1, date: "2026-01-05", qty: -10, value: -1000 },
    ]; // الرصيد الاشتقاقي 3 < 10
    const { tx } = makeFakeTx(scen);
    try {
      await reversePurchaseReceiptTx(tx, { poId: 3, docId: 33, reason: "عكس TEST", username: "tester" });
      expect.unreachable();
    } catch (e) {
      const split = splitWriteError("po-receipt-reverse", e);
      expect(split.status).toBe(400);
      expect(split.message).toContain("صُرف");
      expect(split.message).toContain("3");
      expect(split.message).toContain("10");
    }
  });

  test("أمر الشراء غير موجود / ملغى / الإذن ليس استلام: كلها 400 برسالة حقيقية", async () => {
    // أمر غير موجود
    const a = makeFakeTx({});
    try {
      await reversePurchaseReceiptTx(a.tx, { poId: 999, docId: 33, reason: "TEST", username: "tester" });
      expect.unreachable();
    } catch (e) {
      const split = splitWriteError("po-receipt-reverse", e);
      expect(split.status).toBe(400);
      expect(split.message).toContain("أمر الشراء غير موجود");
    }
    // أمر ملغى
    const b = makeFakeTx({ po: { id: 3, poNumber: "PO-0009", status: "ملغى", supplierId: 8, supplier: { name: "مورد TEST" } } });
    try {
      await reversePurchaseReceiptTx(b.tx, { poId: 3, docId: 33, reason: "TEST", username: "tester" });
      expect.unreachable();
    } catch (e) {
      const split = splitWriteError("po-receipt-reverse", e);
      expect(split.status).toBe(400);
      expect(split.message).toContain("أمر الشراء ملغى");
    }
    // الإذن ليس إذن استلام على هذا الأمر
    const c = makeFakeTx({
      po: { id: 3, poNumber: "PO-0003", status: "مستلم", supplierId: 8, supplier: { name: "مورد TEST" } },
      doc: null,
    });
    try {
      await reversePurchaseReceiptTx(c.tx, { poId: 3, docId: 44, reason: "TEST", username: "tester" });
      expect.unreachable();
    } catch (e) {
      const split = splitWriteError("po-receipt-reverse", e);
      expect(split.status).toBe(400);
      expect(split.message).toContain("إذن الاستلام غير موجود");
    }
  });

  test("فشل بنية غير متوقع (انقطاع اتصال): يبقى 500 برسالة عامة — لا 400 شامل", async () => {
    const scen = liveMirror();
    scen.boomOnStockDocUpdate = true;
    movementsCanned = [{ itemId: 21, warehouseId: 1, date: "2026-01-01", qty: 21, value: 2100 }];
    const { tx } = makeFakeTx(scen);
    try {
      await reversePurchaseReceiptTx(tx, { poId: 3, docId: 33, reason: "TEST", username: "tester" });
      expect.unreachable();
    } catch (e) {
      const split = splitWriteError("po-receipt-reverse", e);
      expect(split.status).toBe(500);
      expect(split.message).toContain("تعذر تنفيذ العملية");
    }
  });
});
