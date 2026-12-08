/**
 * جولة 10 R10-1 — اختبارات طلبات الشراء (النقي — بلا DB):
 * • مصفوفة الانتقالات المغلقة: التقديم/الاعتماد/الرفض/الإلغاء بالمسارات الصحيحة
 * • منع الاعتماد/الرفض المكرر: الحالات النهائية بلا أهداف (مصفوفة مغلقة)
 * • سبب الرفض/الإلغاء إلزامي نصيًا — والثوابت ومفاتيح الترقيم
 */
import { describe, expect, test } from "bun:test";

import {
  prAllowedTargets,
  prStatusBadgeClass,
  prTransitionAllowed,
  prTransitionBlockedMessage,
  PR_ITEMS_REQUIRED,
  PR_NUMBER_KEY,
  PR_NUMBER_PREFIX,
  PR_REASON_REQUIRED,
  PR_STATUSES,
  PR_TRANSITIONS,
} from "@/lib/purchase-constants";

describe("جولة 10 R10-1 — طلبات الشراء: مصفوفة الانتقالات", () => {
  test("القائمة المغلقة للحالات ست حالات", () => {
    expect(PR_STATUSES).toEqual(["مسودة", "مقدّم", "معتمد", "مرفوض", "تمت الترسية", "ملغى"]);
    expect(Object.keys(PR_TRANSITIONS).sort()).toEqual([...PR_STATUSES].sort());
  });

  test("مسودة → مقدّم (تقديم) وملغى — لا قفز مباشر للاعتماد", () => {
    expect(prAllowedTargets("مسودة")).toEqual(["مقدّم", "ملغى"]);
    expect(prTransitionAllowed("مسودة", "معتمد")).toBe(false);
    expect(prTransitionAllowed("مسودة", "مرفوض")).toBe(false);
  });

  test("مقدّم → معتمد/مرفوض/ملغى — والاعتماد الصريح هو الحدث", () => {
    expect(prAllowedTargets("مقدّم")).toEqual(["معتمد", "مرفوض", "ملغى"]);
    expect(prTransitionAllowed("مقدّم", "معتمد")).toBe(true);
    expect(prTransitionAllowed("مقدّم", "مرفوض")).toBe(true);
    expect(prTransitionAllowed("مقدّم", "مسودة")).toBe(false); // لا رجوع للخلف
  });

  test("منع الاعتماد المكرر: معتمد لا يقبل معتمد ثانية", () => {
    expect(prTransitionAllowed("معتمد", "معتمد")).toBe(false);
    expect(prTransitionAllowed("معتمد", "مقدّم")).toBe(false);
    expect(prAllowedTargets("معتمد")).toEqual(["تمت الترسية", "ملغى"]);
  });

  test("منع الرفض المكرر ومنع التعديل بعد الرفض: مرفوض نهائي", () => {
    expect(prTransitionAllowed("مرفوض", "مرفوض")).toBe(false);
    expect(prTransitionAllowed("مرفوض", "معتمد")).toBe(false);
    expect(prTransitionAllowed("مرفوض", "مقدّم")).toBe(false);
    expect(prAllowedTargets("مرفوض")).toEqual([]);
  });

  test("تمت الترسية وملغى نهائيتان — لا انتقالات بعدهما", () => {
    expect(prAllowedTargets("تمت الترسية")).toEqual([]);
    expect(prAllowedTargets("ملغى")).toEqual([]);
    expect(prTransitionAllowed("تمت الترسية", "معتمد")).toBe(false);
    expect(prTransitionAllowed("ملغى", "مقدّم")).toBe(false);
  });

  test("تمت الترسية لا تُضبط يدويًا — الاعتماد لا يقفز إليها مباشرة", () => {
    // الترسية تضبطها آليًا آلية الترسية R10-4 حصرًا — زر الاعتماد يوصل لمعتمد فقط
    expect(prTransitionAllowed("مقدّم", "تمت الترسية")).toBe(false);
    expect(prTransitionAllowed("معتمد", "تمت الترسية")).toBe(true); // الآلية فقط تضبطها (يُفحص في R10-4)
  });

  test("رسالة منع الانتقال تسمّي من وإلى", () => {
    expect(prTransitionBlockedMessage("مرفوض", "معتمد")).toContain("مرفوض");
    expect(prTransitionBlockedMessage("مرفوض", "معتمد")).toContain("معتمد");
  });

  test("السبب الإلزامي والمفاتيح والشارات", () => {
    expect(PR_REASON_REQUIRED).toContain("إلزامي");
    expect(PR_NUMBER_KEY).toBe("purchase_request:number");
    expect(PR_NUMBER_PREFIX).toBe("PR");
    expect(PR_ITEMS_REQUIRED).toContain("بند");
    expect(prStatusBadgeClass("مرفوض")).toContain("danger");
    expect(prStatusBadgeClass("معتمد")).toContain("done");
    expect(prStatusBadgeClass("حالة وهمية")).toBeTruthy(); // fallback بلا انفجار
  });
});
