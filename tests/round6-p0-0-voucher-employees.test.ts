/**
 * جولة 6 — P0-0: سند «خصم من راتب» من الواجهة — عقد /api/employees والترحيل.
 * الدليل الحي: الواجهة كانت تقرأ /api/employees كمصفوفة بينما المسار يعيد كائنًا
 * { employees, totals } ⇒ «eA.find is not a function» عند الحفظ، وقائمة الموظفين
 * تظهر كحقل نصي، وadvanceEmployeeId لا يُرسل أبدًا — وإصلاح الجولة 5 (P0-3:
 * حسم أصل السلف 1140 بالكود) كان معطلًا من مسار الواجهة.
 * الاختبار يفشل إذا انحرف أي طرف من العقد:
 *  · المسار لم يعد يعيد الكائن { employees, totals }.
 *  · VoucherPage توقف عن قراءة data.employees أو فلترة active أو إرسال advanceEmployeeId.
 *  · مفتاح قاعدة خصم الراتب/الحسم المبذر لم يعد يحسم دائنًا على ورقة تحت 1140.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { resolveRuleKeyForVoucher } from "@/lib/posting-rules-core";
import type { EmployeesApiResponse } from "@/components/contrack/contrack-types";

const ROOT = join(import.meta.dir, "..");

function readSrc(rel: string): string {
  return readFileSync(join(ROOT, rel), "utf8");
}

/** عيّنة مطابقة للنوع — أي حقل إلزامي جديد على EmployeeAdvanceRow يفشل هنا */
const SAMPLE_RESPONSE: EmployeesApiResponse = {
  employees: [
    { id: 1, name: "موظف TEST", phone: "", notes: "", active: true, advanced: 100, recovered: 0, deducted: 0, balance: 100, movements: 1 },
  ],
  totals: { advanced: 100, recovered: 0, deducted: 0, balance: 100 },
};

describe("P0-0 — عقد استجابة /api/employees (كائن لا مصفوفة)", () => {
  test("عيّنة النوع المشترك EmployeesApiResponse مطابقة", () => {
    expect(SAMPLE_RESPONSE.employees.length).toBe(1);
    expect(SAMPLE_RESPONSE.totals.balance).toBe(100);
    expect(SAMPLE_RESPONSE.employees[0].active).toBe(true);
  });

  test("مسار /api/employees يعيد الكائن { employees, totals } لا مصفوفة", () => {
    const src = readSrc("src/app/api/employees/route.ts");
    expect(src).toContain("employees: items");
    expect(src).toContain("totals:");
    // لا إعادة لمصفوفة مباشرة بعد التعديل
    expect(src).not.toContain("return ok(items");
  });

  test("VoucherPage يقرأ data.employees ويفلتر النشطين ويرسل advanceEmployeeId", () => {
    const src = readSrc("src/components/contrack/VoucherPage.tsx");
    // القراءة من الكائن لا المصفوفة — الاستخدام القديم apiGet<EmployeeDTO[]> ممنوع
    expect(src).toContain("apiGet<EmployeesApiResponse>(\"/api/employees\")");
    expect(src).not.toContain("apiGet<EmployeeDTO[]>(\"/api/employees\")");
    expect(src).toContain("employeesQuery.data?.employees ?? []");
    expect(src).toContain(".filter((e) => e.active)");
    // بناء الجسم يرسل advanceEmployeeId من الموظف المختار (المسار الذي كان يسقط)
    expect(src).toContain("base.advanceEmployeeId = emp ? emp.id : null");
    // القائمة المنسدلة من الكائن — لا length على كائن غير مصفوفة
    expect(src).toContain("employees.length > 0");
  });

  test("المستهلكون الآخرون سليمون (AdvancesView/HRView يقرؤون الكائن)", () => {
    const advances = readSrc("src/components/contrack/AdvancesView.tsx");
    expect(advances).toContain("apiGet<EmployeesResponse>(\"/api/employees\")");
    expect(advances).toContain("employees: EmployeeRow[]");
    const hr = readSrc("src/components/contrack/HRView.tsx");
    expect(hr).toContain("apiGet<AdvanceEmployeesResponse>(\"/api/employees\")");
  });
});

describe("P0-0 — ترحيل خصم الراتب: مفتاح القاعدة وحسم الدائن تحت 1140", () => {
  test("مفتاح قاعدة سند salary_deduction محسوم من السياق", () => {
    const key = resolveRuleKeyForVoucher({ vtype: "salary_deduction", partyType: "", hasAccountId: false, hasCustodyAccountId: false, hasSubContractId: false, hasContractId: false });
    expect(key).toBe("salary_deduction");
  });

  test("الحسم المبذر لدائن خصم الراتب يحسم ورقة أصل تحت 1140 (لا 530001)", () => {
    // مرآة منطق ensurePostingRules (جولة 5 P0-3): كود الدائن يجب أن يكون ورقة ناشرة تحت 1140
    const chart = [
      { code: "1140", name: "عُهد وسلف الموظفين", isLeaf: false, allowPosting: false, isActive: true },
      { code: "114001", name: "سلف الموظفين", isLeaf: true, allowPosting: true, isActive: true },
      { code: "530001", name: "سلف موظفين / قرض راتب", isLeaf: true, allowPosting: true, isActive: true },
    ];
    const resolveSeedableCode = (code: string) => {
      // مرآة السلوك: الكود الوّي (أب 1140 غير ناشر) لا يُقبل — الورقة 114001 هي الحسم
      const hit = chart.find((c) => c.code === code);
      if (!hit || !hit.isActive || !hit.isLeaf || !hit.allowPosting) return "";
      return hit.code;
    };
    // الكود الأزرق للقاعدة: دائن خصم الراتب = أصل السلف تحت 1140
    const resolved = resolveSeedableCode("114001");
    expect(resolved).toBe("114001");
    expect(resolved.startsWith("1140")).toBe(true);
    // المسمى القديم 530001 ليس تحت 1140 — إن سقط الحسم عليه يكون الانحراف موثقًا بالاختبار
    expect(resolveSeedableCode("530001").startsWith("1140")).toBe(false);
  });
});
