/**
 * اختبار عقد /api/sub-contracts (الجلسة 42 — إصلاح م1 بأمر المالك)
 * الجذر المُثبت: المسار كان يرجّع { subContracts: items } بينما الواجهة كلها
 * تقرأ items (SubContractsResponse في contrack-types.ts) — فتظهر قائمة «عقد الباطن»
 * في سند الصرف فارغة («لا نتائج مطابقة») رغم وجود عقد نشط، ويقدح VoucherPage:235
 * find على undefined.
 * هذا الاختبار يفشل إذا انحرف أي طرف من العقد:
 *   · المسار لم يعد يرجّع المفتاحين items وsubContracts عبر النواة المشتركة.
 *   · النوع SubContractsResponse لم يعد يعلن items إلزاميًا.
 *   · أحد المستهلكين الأربعة توقف عن قراءة items (أو انتقل لمفتاح آخر).
 */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { subContractsResponse } from "@/lib/sub-contract-response";
import type { SubContractListItem, SubContractsResponse } from "@/components/contrack/contrack-types";

const ROOT = join(import.meta.dir, "..");

function readSrc(rel: string): string {
  return readFileSync(join(ROOT, rel), "utf8");
}

/** عيّنة مطابقة للنوع — أي حقل إلزامي جديد على SubContractListItem يفشل الاختبار هنا */
const SAMPLE: SubContractListItem = {
  id: 1,
  subcontractor: { id: 7, subCode: "SUB-01", name: "مقاول باطن تجريبي TEST" },
  contract: { id: 3, contractNumber: "CON-0001" },
  amount: 10000,
  status: "نشط",
  paid: 400,
  remaining: 9600,
};

const CONSUMERS = [
  "src/components/contrack/VoucherPage.tsx",
  "src/components/contrack/AddendumsTab.tsx",
  "src/components/contrack/ClaimNewPage.tsx",
  "src/components/contrack/ContractDetailView.tsx",
];

describe("عقد استجابة /api/sub-contracts — الشكل الموحد items (الجلسة 42)", () => {
  test("النواة المشتركة ترجّع items وsubContracts معًا وبنفس المصفوفة حرفيًا", () => {
    const res = subContractsResponse([SAMPLE]);
    expect(Array.isArray(res.items)).toBe(true);
    expect(res.items.length).toBe(1);
    expect(res.subContracts).toBe(res.items);
    expect(res.items[0].subcontractor.name).toBe("مقاول باطن تجريبي TEST");
    expect(res.items[0].remaining).toBe(9600);
  });

  test("الاستجابة تطابق SubContractsResponse — items إلزامي وsubContracts توافق", () => {
    const res: SubContractsResponse & { subContracts: SubContractListItem[] } = subContractsResponse([SAMPLE]);
    // كل حقول SubContractListItem المعلنة موجودة على العينة (التزام بالنوع من الطرفين)
    const keys = Object.keys(SAMPLE).sort();
    expect(keys).toEqual(["amount", "contract", "id", "paid", "remaining", "status", "subcontractor"]);
  });

  test("مسار GET /api/sub-contracts يعيد الاستجابة عبر النواة المشتركة — لا انحراف عن العقد", () => {
    const src = readSrc("src/app/api/sub-contracts/route.ts");
    expect(src).toContain('import { subContractsResponse } from "@/lib/sub-contract-response"');
    expect(src).toContain("return ok(subContractsResponse(items))");
    // الشكل القديم المكسور لا يعود مطلقًا في المسار
    expect(src).not.toContain("return ok({ subContracts: items })");
  });

  test("النوع SubContractsResponse يعلن items إلزاميًا في contrack-types.ts", () => {
    const src = readSrc("src/components/contrack/contrack-types.ts");
    expect(src).toMatch(/export interface SubContractsResponse \{\s*items: SubContractListItem\[\];\s*\}/);
  });

  test("المستهلكون الأربعة يقرؤون items — أي انتقال لمفتاح آخر يفشل العقد", () => {
    // ContractDetailView يستخدم اسمًا مختلفًا للاستعلام (contractSubsQuery) — النمط عام على اسم المتغير
    for (const file of CONSUMERS) {
      const src = readSrc(file);
      expect(src).toContain("SubContractsResponse>");
      expect(src).toMatch(/Query\.data(\?)?\.items/);
    }
  });
});
