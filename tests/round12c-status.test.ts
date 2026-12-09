/**
 * جولة 12C-1 — تثبيت القيم الحرفية لثوابت حالات العقود:
 *  • CONTRACT_STATUS_CANCELLED = «ملغى» — قيمة الكتابة الفعلية لوحدة العقود
 *    (المصدر الحرفي: guards الإلغاء في PATCH /api/contracts/[id] سطرا 126/216).
 *  • CONTRACT_STATUS_DRAFT = «مسودة» — قيمة انتقالات الحالة + إنشاء الملحق
 *    (المصدر الحرفي: addendums/route.ts سطر 132 وCONTRACT_STATUSES).
 *  • CONTRACT_STATUS_CLOSED = «مغلق» — قيمة مسار التسوية
 *    (المصدر الحرفي: settle/route.ts سطرا 50/73).
 * أي تغيير لاحق لهذه الحرفيات يكسر هذا الملف وينبه الجميع قبل أي ترحيل.
 * الملف النقي بلا DB ولا React — لا يستورد أي شيء خادمي.
 */
import { describe, expect, test } from "bun:test";
import {
  CONTRACT_STATUS_CANCELLED,
  CONTRACT_STATUS_CLOSED,
  CONTRACT_STATUS_DRAFT,
} from "../src/lib/contract-status-constants";

describe("ثوابت حالات العقود — القيم الحرفية الحالية (12C-1)", () => {
  test("CONTRACT_STATUS_CANCELLED ⇒ «ملغى» (قيمة الكتابة الفعلية للعقود)", () => {
    expect(CONTRACT_STATUS_CANCELLED).toBe("ملغى");
  });

  test("CONTRACT_STATUS_DRAFT ⇒ «مسودة» (قيمة الانتقالات والملحق)", () => {
    expect(CONTRACT_STATUS_DRAFT).toBe("مسودة");
  });

  test("CONTRACT_STATUS_CLOSED ⇒ «مغلق» (قيمة مسار settle)", () => {
    expect(CONTRACT_STATUS_CLOSED).toBe("مغلق");
  });

  test("الثوابت الثلاثة قيم مفردة نصية (لا مصفوفات كمصفوفات report-server)", () => {
    expect(typeof CONTRACT_STATUS_CANCELLED).toBe("string");
    expect(typeof CONTRACT_STATUS_DRAFT).toBe("string");
    expect(typeof CONTRACT_STATUS_CLOSED).toBe("string");
  });

  test("القيم منضبطة ضمن قائمة الحالات الصالحة للعقد كما في CONTRACT_STATUSES الخادمية", () => {
    // الحرفي نفسه من src/app/api/contracts/[id]/route.ts:13 — تثبيت التوافق لا التكرار
    const CONTRACT_STATUSES = ["مسودة", "تحت المراجعة", "معتمد", "نشط", "متوقف", "منتهي", "مغلق", "ملغى"];
    expect(CONTRACT_STATUSES).toContain(CONTRACT_STATUS_CANCELLED);
    expect(CONTRACT_STATUSES).toContain(CONTRACT_STATUS_DRAFT);
    expect(CONTRACT_STATUSES).toContain(CONTRACT_STATUS_CLOSED);
  });

  test("لا تنحرف عن ثابت الإلغاء الباطني ولا عن صيغة الشهادات المختلفة عمدًا", () => {
    // عمدًا: عقود الباطن تكتب «ملغى» والعقود تكتب «ملغى» — لكن الشهادات «ملغي» مختلفة عمدًا ولا علاقة لها هنا
    // التثبيت هنا يضمن أن ثوابت العقود لا سُيّدت بالخطأ من ملفات وحدة أخرى
    expect(CONTRACT_STATUS_CANCELLED).not.toBe("ملغي");
    expect(CONTRACT_STATUS_CANCELLED).not.toBe("مسودة");
    expect(CONTRACT_STATUS_DRAFT).not.toBe("ملغى");
    expect(CONTRACT_STATUS_CLOSED).not.toBe("ملغى");
  });
});
