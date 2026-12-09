/**
 * جولة 12 — 12-1 دورة حياة الشيك — نواة cheque-core + خريطة انتقالات cheque-constants:
 *  • كل انتقال مسموح في الخريطة يُقبل، وكل زوج خارجها مرفوض برسالة عربية (بما فيه تخطي الحالة).
 *  • سطور القيود المالية للانتقالات متوازنة مدين = دائن حصرًا (التحصيل والصرف ورسوم الارتجاع).
 *  • قرار عكسيات الارتجاع حسب المرحلة (قبل الإيداع / بعد الإيداع / بعد التحصيل).
 */
import { describe, expect, test } from "bun:test";
import {
  CHEQUE_UNDER_COLLECTION,
  CHEQUE_DEPOSITED,
  CHEQUE_COLLECTED,
  CHEQUE_ISSUED,
  CHEQUE_SPENT,
  CHEQUE_RETURNED,
  CHEQUE_CANCELLED,
  CHEQUE_SETTLED_STATUSES,
  CHEQUE_RECEIVABLE_CODE,
  CHEQUE_PAYABLE_CODE,
  CHEQUE_BANK_COMMISSION_CODE,
  CHEQUE_TRANSITIONS,
  chequeAllowedTargets,
  chequeTransitionAllowed,
  chequeTransitionBlockedMessage,
  isChequeStateOnlyTransition,
  isChequeMethod,
  chequeStatusBadgeClass,
} from "../src/lib/cheque-constants";
import {
  buildChequeTransitionLines,
  buildChequeReturnFeeLines,
  chequeReturnReversalKinds,
  chequeLinesBalanced,
  type ChequeCoreLine,
} from "../src/lib/cheque-core";

const RECEIVABLE_ID = 101; // يقف 1130 في الاختبار
const PAYABLE_ID = 202; // يقف 2130 في الاختبار
const BANK_ID = 303; // يقف حساب البنك في الاختبار

describe("جولة 12 — 12-1: خريطة انتقالات الشيك المغلقة", () => {
  test("كل زوج موجود في الخريطة يُقبل (تمشي القائمة المعلنة)", () => {
    for (const [direction, byStatus] of Object.entries(CHEQUE_TRANSITIONS)) {
      for (const [from, targets] of Object.entries(byStatus)) {
        for (const to of targets) {
          expect(chequeTransitionAllowed(direction, from, to)).toBe(true);
          expect(chequeAllowedTargets(direction, from)).toContain(to);
        }
      }
    }
  });

  test("ممنوع تخطي حالة: التحصيل مباشرة من تحت التحصيل مرفوض — الإيداع أولًا", () => {
    expect(chequeTransitionAllowed("receipt", CHEQUE_UNDER_COLLECTION, CHEQUE_COLLECTED)).toBe(false);
    expect(chequeTransitionBlockedMessage(CHEQUE_UNDER_COLLECTION, CHEQUE_COLLECTED)).toContain("غير مسموح");
  });

  test("ممنوع تخطي حالة: الصرف إلى مصروف من صادر فقط — ولا مرتجع على شيك صادر", () => {
    expect(chequeTransitionAllowed("payment", CHEQUE_ISSUED, CHEQUE_SPENT)).toBe(true);
    expect(chequeTransitionAllowed("payment", CHEQUE_ISSUED, CHEQUE_DEPOSITED)).toBe(false);
    expect(chequeTransitionAllowed("payment", CHEQUE_ISSUED, CHEQUE_RETURNED)).toBe(false);
    expect(chequeTransitionAllowed("payment", CHEQUE_SPENT, CHEQUE_RETURNED)).toBe(false);
  });

  test("النهائيات بلا أهداف: محصَّل لا يفتح إلا ارتجاعًا، ومرتجع/ملغى/مصروف مغلقة", () => {
    expect(chequeAllowedTargets("receipt", CHEQUE_COLLECTED)).toEqual([CHEQUE_RETURNED]);
    expect(chequeAllowedTargets("receipt", CHEQUE_RETURNED)).toEqual([]);
    expect(chequeAllowedTargets("receipt", CHEQUE_CANCELLED)).toEqual([]);
    expect(chequeAllowedTargets("payment", CHEQUE_SPENT)).toEqual([]);
    expect(chequeAllowedTargets("payment", CHEQUE_CANCELLED)).toEqual([]);
    expect(chequeTransitionAllowed("receipt", CHEQUE_COLLECTED, CHEQUE_DEPOSITED)).toBe(false);
    expect(chequeTransitionAllowed("receipt", CHEQUE_COLLECTED, CHEQUE_COLLECTED)).toBe(false);
  });

  test("اتجاه أو حالة دخيل ترفض بلا استثناء (لا قراءة عابرة للخريطة)", () => {
    expect(chequeTransitionAllowed("unknown", CHEQUE_UNDER_COLLECTION, CHEQUE_DEPOSITED)).toBe(false);
    expect(chequeTransitionAllowed("receipt", "حالة دخيل", CHEQUE_DEPOSITED)).toBe(false);
    expect(chequeAllowedTargets("receipt", "حالة دخيل")).toEqual([]);
  });

  test("الإيداع انتقال حالي بلا قيد مالي — والحالات المستقرة الثلاث محسوبة", () => {
    expect(isChequeStateOnlyTransition(CHEQUE_DEPOSITED)).toBe(true);
    expect(isChequeStateOnlyTransition(CHEQUE_COLLECTED)).toBe(false);
    expect(isChequeStateOnlyTransition(CHEQUE_SPENT)).toBe(false);
    expect(CHEQUE_SETTLED_STATUSES).toEqual([CHEQUE_COLLECTED, CHEQUE_SPENT, CHEQUE_RETURNED]);
  });

  test("حرفيات الحسابات القياسية وأسلوب الشيك والشارات", () => {
    expect(CHEQUE_RECEIVABLE_CODE).toBe("1130");
    expect(CHEQUE_PAYABLE_CODE).toBe("2130");
    expect(CHEQUE_BANK_COMMISSION_CODE).toBe("5260");
    expect(isChequeMethod("شيك")).toBe(true);
    expect(isChequeMethod("نقدًا")).toBe(false);
    expect(chequeStatusBadgeClass(CHEQUE_RETURNED)).toContain("status-danger");
    expect(chequeStatusBadgeClass("دخيل")).toBe("bg-secondary text-secondary-foreground");
  });
});

describe("جولة 12 — 12-1: سطور قيود انتقالات الشيك متوازنة", () => {
  test("محصَّل (قبض): مدين البنك / دائن أوراق القبض 1130 — متوازن بالقيمة نفسها", () => {
    const res = buildChequeTransitionLines("receipt", CHEQUE_COLLECTED, {
      amount: 1500,
      receivableAccId: RECEIVABLE_ID,
      payableAccId: PAYABLE_ID,
      bankAccId: BANK_ID,
      bankLabel: "البنك — الحساب الجاري",
      chequeNumber: "CH-001",
      voucherNumber: "RV-0001",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.lines).toHaveLength(2);
    expect(chequeLinesBalanced(res.lines)).toBe(true);
    expect(res.lines[0].accountId).toBe(BANK_ID);
    expect(res.lines[0].debit).toBe(1500);
    expect(res.lines[0].credit).toBe(0);
    expect(res.lines[1].accountId).toBe(RECEIVABLE_ID);
    expect(res.lines[1].debit).toBe(0);
    expect(res.lines[1].credit).toBe(1500);
  });

  test("مصروف (صرف): مدين أوراق الدفع 2130 / دائن البنك — متوازن بالقيمة نفسها", () => {
    const res = buildChequeTransitionLines("payment", CHEQUE_SPENT, {
      amount: 2500.5,
      receivableAccId: RECEIVABLE_ID,
      payableAccId: PAYABLE_ID,
      bankAccId: BANK_ID,
      chequeNumber: "CH-002",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.lines).toHaveLength(2);
    expect(chequeLinesBalanced(res.lines)).toBe(true);
    expect(res.lines[0].accountId).toBe(PAYABLE_ID);
    expect(res.lines[0].debit).toBe(2500.5);
    expect(res.lines[1].accountId).toBe(BANK_ID);
    expect(res.lines[1].credit).toBe(2500.5);
  });

  test("الأزواج المعكوسة مرفوضة: صرف بذيل محصَّل وقبض بذيل مصروف — لا قيد مباشر", () => {
    const wrong1 = buildChequeTransitionLines("payment", CHEQUE_COLLECTED, {
      amount: 100,
      receivableAccId: RECEIVABLE_ID,
      payableAccId: PAYABLE_ID,
      bankAccId: BANK_ID,
    });
    expect(wrong1.ok).toBe(false);
    const wrong2 = buildChequeTransitionLines("receipt", CHEQUE_SPENT, {
      amount: 100,
      receivableAccId: RECEIVABLE_ID,
      payableAccId: PAYABLE_ID,
      bankAccId: BANK_ID,
    });
    expect(wrong2.ok).toBe(false);
  });

  test("القيمة الصفرية/السالبة وحساب بنك مفقود ترفض قبل أي بناء", () => {
    expect(
      buildChequeTransitionLines("receipt", CHEQUE_COLLECTED, {
        amount: 0,
        receivableAccId: RECEIVABLE_ID,
        payableAccId: PAYABLE_ID,
        bankAccId: BANK_ID,
      }).ok
    ).toBe(false);
    expect(
      buildChequeTransitionLines("receipt", CHEQUE_COLLECTED, {
        amount: -5,
        receivableAccId: RECEIVABLE_ID,
        payableAccId: PAYABLE_ID,
        bankAccId: BANK_ID,
      }).ok
    ).toBe(false);
    expect(
      buildChequeTransitionLines("payment", CHEQUE_SPENT, {
        amount: 100,
        receivableAccId: RECEIVABLE_ID,
        payableAccId: PAYABLE_ID,
        bankAccId: 0,
      }).ok
    ).toBe(false);
  });

  test("رسوم الارتجاع: مدين عمولات بنكية / دائن البنك — متوازنة، وصفرها بلا قيد", () => {
    const res = buildChequeReturnFeeLines({
      fee: 7.5,
      feeAccId: 404,
      bankAccId: BANK_ID,
      bankLabel: "البنك",
      chequeNumber: "CH-003",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.lines).toHaveLength(2);
    expect(chequeLinesBalanced(res.lines)).toBe(true);
    expect(res.lines[0].accountId).toBe(404);
    expect(res.lines[0].debit).toBe(7.5);
    expect(res.lines[1].accountId).toBe(BANK_ID);
    expect(res.lines[1].credit).toBe(7.5);
    expect(buildChequeReturnFeeLines({ fee: 0, feeAccId: 404, bankAccId: BANK_ID }).ok).toBe(false);
    expect(buildChequeReturnFeeLines({ fee: 5, feeAccId: 404, bankAccId: 0 }).ok).toBe(false);
  });
});

describe("جولة 12 — 12-1: قرار عكسيات الارتجاع حسب المرحلة", () => {
  test("من تحت التحصيل أو مودَع: عكس قيد السند فقط (دائن 1130 في المرآة)", () => {
    expect(chequeReturnReversalKinds(CHEQUE_UNDER_COLLECTION)).toEqual(["voucher"]);
    expect(chequeReturnReversalKinds(CHEQUE_DEPOSITED)).toEqual(["voucher"]);
  });

  test("من محصَّل: عكس قيد التحصيل ثم قيد السند — صافي الأثر مدين العميل / دائن البنك", () => {
    expect(chequeReturnReversalKinds(CHEQUE_COLLECTED)).toEqual(["collection", "voucher"]);
  });

  test("من حالات غير قابلة للارتجاع: لا عكسيات", () => {
    expect(chequeReturnReversalKinds(CHEQUE_RETURNED)).toEqual([]);
    expect(chequeReturnReversalKinds(CHEQUE_ISSUED)).toEqual([]);
    expect(chequeReturnReversalKinds(CHEQUE_CANCELLED)).toEqual([]);
    expect(chequeReturnReversalKinds("دخيل")).toEqual([]);
  });
});

describe("جولة 12 — 12-1: حارس التوازن العام للسطور", () => {
  test("سطور غير متوازنة ترفض، وسطور أصفار ترفض", () => {
    const bad: ChequeCoreLine[] = [
      { accountId: 1, debit: 100, credit: 0, description: "" },
      { accountId: 2, debit: 0, credit: 90, description: "" },
    ];
    expect(chequeLinesBalanced(bad)).toBe(false);
    const zeros: ChequeCoreLine[] = [
      { accountId: 1, debit: 0, credit: 0, description: "" },
      { accountId: 2, debit: 0, credit: 0, description: "" },
    ];
    expect(chequeLinesBalanced(zeros)).toBe(false);
  });
});
