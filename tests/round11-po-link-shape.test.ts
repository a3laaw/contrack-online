/**
 * جولة 11 R11-2 — اختبار عقد الربط العكسي requestId/rfqId في أوامر الشراء (النقي — بلا DB):
 * • القائمة (GET /api/purchase/orders) والتفصيل (GET /api/purchase/orders/[id])
 *   يختاران الحقلين requestId/rfqId + أرقام الأصل للعرض (request.requestNumber / rfq.rfqNumber).
 * • الواجهة تعرض «من PR-#### / RFQ-####» للأمر المولّد من الترسية في لوحة أوامر الشراء.
 * هذا الاختبار يفشل إذا انحرف أي طرف من العقد:
 *   · select القائمة أو التفصيل فقد أحد الحقلين أو أرقام الأصل.
 *   · خلية رقم الأمر في الواجهة توقفت عن عرض أصل السلسلة.
 * نمط عقد الشكل المتبع في الريبو (sub-contracts-shape.test.ts حرفيًا).
 */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");

function readSrc(rel: string): string {
  return readFileSync(join(ROOT, rel), "utf8");
}

describe("جولة 11 R11-2 — الربط العكسي requestId/rfqId في القائمة والتفصيل", () => {
  test("select القائمة (GET /api/purchase/orders) يحتوي requestId/rfqId وأرقام الأصل", () => {
    const src = readSrc("src/app/api/purchase/orders/route.ts");
    // القائمة كتلة واحدة — نتحقق داخل كتلة findMany الأولى (findUnique لا يوجد في هذا المسار)
    expect(src).toContain("db.purchaseOrder.findMany");
    expect(src).toContain("requestId: true, rfqId: true,");
    expect(src).toContain('request: { select: { id: true, requestNumber: true } }');
    expect(src).toContain('rfq: { select: { id: true, rfqNumber: true } }');
  });

  test("select التفصيل (GET /api/purchase/orders/[id]) يحتوي الحقلين وأرقام الأصل في loadDetail نفسها", () => {
    const src = readSrc("src/app/api/purchase/orders/[id]/route.ts");
    // كتلة loadDetail تحديدًا — findMany غير موجود هنا والحقلان ضمن findUnique/select
    const detail = src.slice(src.indexOf("async function loadDetail"));
    expect(detail).toContain("db.purchaseOrder.findUnique");
    expect(detail).toContain("requestId: true, rfqId: true,");
    expect(detail).toContain('request: { select: { id: true, requestNumber: true } }');
    expect(detail).toContain('rfq: { select: { id: true, rfqNumber: true } }');
    // الرد يجري row كما هو — الحقلان يصلان الاستجابة (لا تحويل يفقدهما)
    expect(src).toContain("return ok({ order: row });");
  });

  test("لوحة أوامر الشراء تعرض «من PR-#### / RFQ-####» للأمر المولّد — خلية رقم الأمر", () => {
    const src = readSrc("src/components/contrack/PurchaseView.tsx");
    // النوع يعلن الربط العكسي
    expect(src).toMatch(/requestId\?: number \| null;/);
    expect(src).toMatch(/rfqId\?: number \| null;/);
    expect(src).toMatch(/request\?: \{ id: number; requestNumber: string \} \| null;/);
    expect(src).toMatch(/rfq\?: \{ id: number; rfqNumber: string \} \| null;/);
    // العرض «من …» مشروط بأرقام الأصل داخل خلية رقم الأمر
    expect(src).toContain("من {row.request?.requestNumber");
    expect(src).toContain("row.rfq?.rfqNumber");
  });
});
