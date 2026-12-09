/**
 * جولة 12 — 12-2: ميزان المراجعة بفترة — نواة buildPeriodTrialBalance النقية:
 *  • فترة بدون حركة — افتتاحي فقط.
 *  • حركة قبل الفترة — تظهر افتتاحيًا وختاميًا بلا حركة فترة.
 *  • حركة داخل الفترة — مدين/دائن الفترة والختامي.
 *  • حركة بعد to — لا تصل النواة أصلًا (فلتر الخادم lte to) فلا تظهر.
 *  • قيد بسطرين لنفس الحساب — يُجمع مرة واحدة (التجميع بالحساب لا بالسطر).
 *  • ختامي فترة 1 = افتتاحي فترة 2.
 *  • التنبيه الصريح عند عدم التوازن — لا يُسكت عنه.
 */
import { describe, expect, test } from "bun:test";
import {
  buildPeriodTrialBalance,
  tbPeriodReportTable,
  type PeriodTbAgg,
  type PeriodTbInputAccount,
} from "../src/lib/accounting-reports-core";

// دليل مصغّر متوازن: البنك 1112 والعملاء 1121 (أصول) ورأس المال 3100 (حقوق) والإيرادات 4100
const ACC: PeriodTbInputAccount[] = [
  { id: 1, code: "1112", name: "البنك — الحساب الجاري", type: "asset", openingBalance: 0 },
  { id: 2, code: "1121", name: "العملاء", type: "asset", openingBalance: 1000 },
  { id: 3, code: "3100", name: "رأس المال", type: "equity", openingBalance: -1000 },
  { id: 4, code: "4100", name: "إيرادات العقود", type: "revenue", openingBalance: 0 },
  { id: 5, code: "5100", name: "مصروفات عمومية", type: "expense", openingBalance: 0 },
];

describe("جولة 12 — 12-2: ميزان المراجعة بفترة (buildPeriodTrialBalance)", () => {
  test("فترة بدون حركة: الافتتاحي يظهر وحده والختامي مساوٍ له والميزان متوازن", () => {
    const res = buildPeriodTrialBalance({ from: "2026-02-01", to: "2026-02-28", accounts: ACC, beforeFrom: [], inPeriod: [], hideZero: true });
    expect(res.rows).toHaveLength(2); // العملاء ورأس المال فقط — البنك والإيرادات والمصروفات أصفار مخفية
    const cust = res.rows.find((r) => r.code === "1121");
    expect(cust?.opening).toBe(1000);
    expect(cust?.periodDr).toBe(0);
    expect(cust?.periodCr).toBe(0);
    expect(cust?.closing).toBe(1000);
    expect(res.totals.balanced).toBe(true);
    expect(res.totals.diff).toBe(0);
    expect(res.warning).toBe("");
  });

  test("حركة قبل الفترة: تظهر افتتاحيًا وختاميًا بلا حركة فترة (قيد متوازن قبل from)", () => {
    const before: PeriodTbAgg[] = [
      { accountId: 1, debit: 500, credit: 0 }, // البنك مدين 500
      { accountId: 2, debit: 0, credit: 500 }, // من العملاء دائن 500
    ];
    const res = buildPeriodTrialBalance({ from: "2026-02-01", to: "2026-02-28", accounts: ACC, beforeFrom: before, inPeriod: [], hideZero: true });
    const bank = res.rows.find((r) => r.code === "1112");
    const cust = res.rows.find((r) => r.code === "1121");
    expect(bank?.opening).toBe(500);
    expect(bank?.periodDr).toBe(0);
    expect(bank?.closing).toBe(500);
    expect(cust?.opening).toBe(500);
    expect(cust?.closing).toBe(500);
    expect(res.totals.balanced).toBe(true);
    expect(res.totals.openingDebit).toBe(1000);
    expect(res.totals.openingCredit).toBe(1000);
  });

  test("حركة داخل الفترة: مدين/دائن الفترة يظهران والختامي = افتتاحي + مدين − دائن", () => {
    const before: PeriodTbAgg[] = [{ accountId: 1, debit: 500, credit: 0 }, { accountId: 2, debit: 0, credit: 500 }];
    const period: PeriodTbAgg[] = [
      { accountId: 5, debit: 300, credit: 0 }, // مصروف 300
      { accountId: 1, debit: 0, credit: 300 }, // من البنك 300
    ];
    const res = buildPeriodTrialBalance({ from: "2026-02-01", to: "2026-02-28", accounts: ACC, beforeFrom: before, inPeriod: period, hideZero: true });
    const bank = res.rows.find((r) => r.code === "1112");
    const expense = res.rows.find((r) => r.code === "5100");
    expect(bank?.opening).toBe(500);
    expect(bank?.periodDr).toBe(0);
    expect(bank?.periodCr).toBe(300);
    expect(bank?.closing).toBe(200);
    expect(expense?.periodDr).toBe(300);
    expect(expense?.closing).toBe(300);
    expect(res.totals.periodDebit).toBe(300);
    expect(res.totals.periodCredit).toBe(300);
    expect(res.totals.balanced).toBe(true);
    expect(res.warning).toBe("");
  });

  test("حركة بعد to لا تظهر: النواة لا تستلم تجميعات تتجاوز to (فلتر الخادم lte حصرًا)", () => {
    const before: PeriodTbAgg[] = [{ accountId: 1, debit: 500, credit: 0 }, { accountId: 2, debit: 0, credit: 500 }];
    // حركة مارس (بعد to=2026-02-28) موجودة في القاعدة لكن الخادم لا يمررها للنواة إطلاقًا
    const period: PeriodTbAgg[] = [];
    const res = buildPeriodTrialBalance({ from: "2026-02-01", to: "2026-02-28", accounts: ACC, beforeFrom: before, inPeriod: period, hideZero: true });
    const bank = res.rows.find((r) => r.code === "1112");
    expect(bank?.closing).toBe(500); // بلا أي أثر للحركة اللاحقة
    expect(res.totals.periodDebit).toBe(0);
    expect(res.totals.periodCredit).toBe(0);
  });

  test("قيد بسطرين لنفس الحساب يُجمع مرة واحدة: 500 + 300 على البنك = مدين فترة 800", () => {
    const period: PeriodTbAgg[] = [
      { accountId: 1, debit: 500, credit: 0 }, // سطر أول لنفس الحساب في القيد نفسه
      { accountId: 1, debit: 300, credit: 0 }, // سطر ثانٍ لنفس الحساب في القيد نفسه
      { accountId: 2, debit: 0, credit: 800 }, // الطرف المقابل
    ];
    const res = buildPeriodTrialBalance({ from: "2026-03-01", to: "2026-03-31", accounts: ACC, beforeFrom: [], inPeriod: period, hideZero: true });
    const bank = res.rows.find((r) => r.code === "1112");
    expect(bank?.periodDr).toBe(800); // تجميع بالحساب لا بالسطر — لا احتساب القيد مرتين
    expect(bank?.closing).toBe(800);
    expect(res.totals.balanced).toBe(true);
  });

  test("ختامي فترة 1 = افتتاحي فترة 2 (تسلسل الفترات على نفس الحركة)", () => {
    const movement: PeriodTbAgg[] = [
      { accountId: 1, debit: 700, credit: 0 },
      { accountId: 2, debit: 0, credit: 700 },
    ];
    const p1 = buildPeriodTrialBalance({ from: "2026-01-01", to: "2026-01-31", accounts: ACC, beforeFrom: [], inPeriod: movement, hideZero: true });
    const p2 = buildPeriodTrialBalance({ from: "2026-02-01", to: "2026-02-28", accounts: ACC, beforeFrom: movement, inPeriod: [], hideZero: true });
    for (const r1 of p1.rows) {
      const r2 = p2.rows.find((x) => x.accountId === r1.accountId);
      expect(r2).toBeDefined();
      expect(r2?.opening).toBe(r1.closing); // المطابقة المطلوبة حرفيًا
    }
    expect(p1.totals.balanced).toBe(true);
    expect(p2.totals.balanced).toBe(true);
  });

  test("عدم التوازن لا يُسكت: افتتاحي أحادي الجانب يولّد تنبيهًا صريحًا بالفارق", () => {
    const oneSided: PeriodTbInputAccount[] = [
      { id: 9, code: "9999", name: "حساب تجريبي أحادي", type: "asset", openingBalance: 750 },
    ];
    const res = buildPeriodTrialBalance({ from: "2026-02-01", to: "2026-02-28", accounts: oneSided, beforeFrom: [], inPeriod: [], hideZero: true });
    expect(res.totals.balanced).toBe(false);
    expect(res.totals.diff).toBe(750);
    expect(res.warning).toContain("غير متوازن");
    expect(res.warning).toContain("750.000");
  });

  test("فلتر النوع وإخفاء الأصفار يعملان معًا", () => {
    const before: PeriodTbAgg[] = [{ accountId: 1, debit: 100, credit: 0 }, { accountId: 3, debit: 0, credit: 100 }];
    const res = buildPeriodTrialBalance({
      from: "2026-02-01",
      to: "2026-02-28",
      accounts: ACC,
      beforeFrom: before,
      inPeriod: [],
      hideZero: true,
      typeFilter: "asset",
    });
    expect(res.rows.every((r) => r.type === "asset")).toBe(true);
    expect(res.rows.map((r) => r.code)).toEqual(["1112", "1121"]); // رأس المال (حقوق) مستبعد بالفلتر
  });
});

describe("جولة 12 — 12-2: جدول التصدير tbPeriodReportTable", () => {
  test("نفس أسلوب التنسيق: العناوين الست والأعمدة الرقمية والملاحظة بالفارق", () => {
    const res = buildPeriodTrialBalance({ from: "2026-02-01", to: "2026-02-28", accounts: ACC, beforeFrom: [], inPeriod: [], hideZero: true });
    const table = tbPeriodReportTable({ from: res.from, to: res.to, rows: res.rows, totals: res.totals });
    expect(table.heads).toEqual(["الكود", "الحساب", "افتتاحي", "مدين الفترة", "دائن الفترة", "ختامي"]);
    expect(table.title).toContain("2026-02-01");
    expect(table.title).toContain("2026-02-28");
    expect(table.rows[0]).toHaveLength(6);
    expect(table.rows[0][2]).toBe("1000.000");
    expect(table.note).toContain("متوازن");
  });
});
