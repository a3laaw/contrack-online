/**
 * جولة 12D-1 — تثبيت ثوابت حالة «مسودة» لوحدتي الملاحق والفواتير:
 *  • ADDENDUM_STATUS_DRAFT (lib/addendum-constants.ts — ملف نقي جديد) = «مسودة»
 *    مصدر الكتابة الفعلي: إنشاء الملحق يكتب status:"مسودة" في
 *    app/api/contracts/[id]/addendums/route.ts (سطر 132) — القيمة المخزنة كما هي.
 *  • INV_STATE_DRAFT موجودة أصلًا في lib/invoice-state-core.ts (سطر 20) — مُعاد
 *    استخدامها في InvoicesView كما نص البند (أ) «لو موجودة استخدمها» ولا ملف جديد للفواتير.
 *  • بند (ب): قيمة الثوابت الثلاثة (عقود/ملاحق/فواتير) واحدة اليوم لكن كل وحدة
 *    ثابتها المستقل — لا دمج ولا اشتقاق بينها.
 *  • ملاحظة توثيقية: ADDENDUM_STATUSES في addendum-server.ts صارت [ADDENDUM_STATUS_DRAFT,
 *    «تحت المراجعة»,«معتمد»,«ملغى»] as const — الملف server-only فمساواتها
 *    بالحرفي القديم مضمونة بالبناء وتحليل الأنواع (نمط 12B) ولا تُختبر بالاستيراد عمدًا.
 */
import { describe, expect, test } from "bun:test";
import { ADDENDUM_STATUS_DRAFT } from "../src/lib/addendum-constants";
import { INV_STATE_DRAFT, INVOICE_STATES } from "../src/lib/invoice-state-core";
import { CONTRACT_STATUS_DRAFT } from "../src/lib/contract-status-constants";

describe("addendum-constants — ثابت «مسودة» الملاحق (12D-1)", () => {
  test("ADDENDUM_STATUS_DRAFT = «مسودة» حرفيًا", () => {
    expect(ADDENDUM_STATUS_DRAFT).toBe("مسودة");
    expect(typeof ADDENDUM_STATUS_DRAFT).toBe("string");
  });
});

describe("invoice-state-core — ثابت «مسودة» الفواتير المُعاد استخدامه (12D-1)", () => {
  test("INV_STATE_DRAFT = «مسودة» حرفيًا وINV_STATE_DRAFT أول ولايات INVOICE_STATES", () => {
    expect(INV_STATE_DRAFT).toBe("مسودة");
    expect(INVOICE_STATES[0]).toBe(INV_STATE_DRAFT);
    expect([...INVOICE_STATES]).toEqual(["مسودة", "مقدم", "معتمد"]);
  });
});

describe("قاعدة فصل الوحدات — القيمة واحدة لكن الثوابت مستقلة بتعريفها (12D-1-ب)", () => {
  test("قيمة «مسودة» واحدة للعقود والملاحق والفواتير عمدًا — كل ثابت وحدته ولا يُدمج", () => {
    // التوثيق المتعمد: تساوي القيمة لا يعني وحدة الثوابت — ثلاثة تعريفات مستقلة
    // لثلاث وحدات (عقود/ملاحق/فواتير) ولا يُشتق واحد من الآخر ولا يُستبدل بآخر.
    expect(ADDENDUM_STATUS_DRAFT).toBe("مسودة");
    expect(INV_STATE_DRAFT).toBe("مسودة");
    expect(CONTRACT_STATUS_DRAFT).toBe("مسودة");
    expect(ADDENDUM_STATUS_DRAFT).toBe(INV_STATE_DRAFT); // تساوي قيمة لا هوية ثابت
    expect(ADDENDUM_STATUS_DRAFT).toBe(CONTRACT_STATUS_DRAFT); // تساوي قيمة لا هوية ثابت
  });
});
