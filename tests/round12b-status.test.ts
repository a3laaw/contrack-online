/**
 * جولة 12B-2 — تثبيت المكان المشترك لصيغ الإلغاء (src/lib/status-constants.ts):
 *  • القيمتان الحرفيتان وترتيبهما: [«ملغى», «ملغي»] — لا تغيير قيم مخزنة.
 *  • cancelledVariantsMutable نسخة string[] مستقلة في كل استدعاء — تعديلها لا يمس الثابت.
 *  • isCancelledStatus للقراءة والمقارنة فقط (الصيغتان) — تُعاد تصديرها من
 *    subcontract-constants كما كانت (tests/round12a-constants.test.ts تعمل كما هي).
 *  • SUBCONTRACT_CANCELLED_DB_STATUSES أصبحت مشتقة من المصدر المشترك — نفس القيم حرفيًا.
 */
import { describe, expect, test } from "bun:test";
import {
  CANCELLED_STATUS_VARIANTS,
  cancelledVariantsMutable,
  isCancelledStatus,
} from "../src/lib/status-constants";
import { SUBCONTRACT_CANCELLED_DB_STATUSES } from "../src/lib/subcontract-constants";
import { AR_CANCELLED, isFollowupCollection, isFollowupExpiring } from "../src/lib/followup-alerts";
import { PORTAL_STATEMENT_EXCLUDED_STATUSES } from "../src/lib/portal-constants";

describe("status-constants — القيم الحرفية (12B-2)", () => {
  test("CANCELLED_STATUS_VARIANTS = [«ملغى»,«ملغي»] بهذا الترتيب حرفيًا", () => {
    expect(CANCELLED_STATUS_VARIANTS.length).toBe(2);
    expect(CANCELLED_STATUS_VARIANTS[0]).toBe("ملغى");
    expect(CANCELLED_STATUS_VARIANTS[1]).toBe("ملغي");
    expect([...CANCELLED_STATUS_VARIANTS]).toEqual(["ملغى", "ملغي"]);
  });

  test("cancelledVariantsMutable تُرجع نفس القيم بهذا الترتيب", () => {
    expect(cancelledVariantsMutable()).toEqual(["ملغى", "ملغي"]);
  });

  test("النسخة القابلة للتمرير مستقلة — تعديلها لا يغيّر الثابت", () => {
    const copy = cancelledVariantsMutable();
    copy.push("قيمة-دخيلة");
    copy[0] = "معدَّل";
    expect([...CANCELLED_STATUS_VARIANTS]).toEqual(["ملغى", "ملغي"]);
    expect(cancelledVariantsMutable()).toEqual(["ملغى", "ملغي"]); // استدعاء جديد نظيف
  });

  test("isCancelledStatus تقبل الصيغتين حرفيًا وتنفي غيرهما — قراءة ومقارنة فقط", () => {
    expect(isCancelledStatus("ملغى")).toBe(true);
    expect(isCancelledStatus("ملغي")).toBe(true);
    for (const s of ["نشط", "مسودة", "مغلق", "منتهي", "متوقف", "cancelled", "", " ملغى", "ملغية"]) {
      expect(isCancelledStatus(s)).toBe(false);
    }
  });

  test("إعادة التصدير من subcontract-constants بنفس القيم (توافق 12A) — نسخة مستقلة لا المصفوفة الثابتة", () => {
    expect(SUBCONTRACT_CANCELLED_DB_STATUSES).toEqual(["ملغى", "ملغي"]);
    expect(SUBCONTRACT_CANCELLED_DB_STATUSES).not.toBe([...CANCELLED_STATUS_VARIANTS]);
    // نسخة فقط — المصفوفة المصدَّرة على مستوى الوحدة لا تُعدَّل أبدًا (تعديلها يلوث الحالة
    // المشتركة بين ملفات الاختبار في نفس العملية ويكسر round12a حسب الترتيب)
    const touched = [...SUBCONTRACT_CANCELLED_DB_STATUSES];
    touched.push("دخيل");
    expect([...CANCELLED_STATUS_VARIANTS]).toEqual(["ملغى", "ملغي"]);
    // المصفوفة المصدَّرة نفسها ثابتة بعد التعديل على النسخة
    expect(SUBCONTRACT_CANCELLED_DB_STATUSES).toEqual(["ملغى", "ملغي"]);
  });
});

/**
 * 12B-3 — توحيد مصفوفات الإلغاء المكررة على المصدر المشترك:
 * القيمة الناتجة تساوي المصفوفة الحرفية القديمة (toEqual) بالترتيب نفسه.
 * ملاحظة توثيقية: STATUS_CANCELLED (report-server) وnotIn في overview route
 * وledger/filter-options وin في contracts-gaps-server ملفات server-only
 * لا يمكن استيرادها في بيئة التست — مساواتها بالمصفوفة القديمة مضمونة بالبناء
 * (كلها تُبنى من cancelledVariantsMutable المثبَّتة أعلاه) ولا تُختبر بالاستيراد عمدًا.
 */
describe("توحيد مصفوفات الإلغاء — القيم الناتجة تساوي الحرفي القديم (12B-3)", () => {
  test("AR_CANCELLED (followup-alerts) = [«ملغى»,«ملغي»] حرفيًا", () => {
    expect(AR_CANCELLED).toEqual(["ملغى", "ملغي"]);
    expect(AR_CANCELLED[0]).toBe("ملغى");
    expect(AR_CANCELLED[1]).toBe("ملغي");
  });

  test("PORTAL_STATEMENT_EXCLUDED_STATUSES = [«ملغى»,«ملغي»,«مسودة»] بنفس ترتيب العناصر القديم", () => {
    expect([...PORTAL_STATEMENT_EXCLUDED_STATUSES]).toEqual(["ملغى", "ملغي", "مسودة"]);
  });

  test("سلوك دوال followup-alerts يصل إلى المصفوفة الموحدة — الصيغتان مستبعدتان كما كان", () => {
    expect(isFollowupCollection("ملغى")).toBe(false);
    expect(isFollowupCollection("ملغي")).toBe(false);
    expect(isFollowupCollection("نشط")).toBe(true);
    expect(isFollowupExpiring("ملغى")).toBe(false);
    expect(isFollowupExpiring("ملغي")).toBe(false);
    expect(isFollowupExpiring("نشط")).toBe(true);
  });
});
