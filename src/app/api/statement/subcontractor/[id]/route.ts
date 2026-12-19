import { NextRequest } from "next/server";
import { authGuard, jsonError, ok } from "@/lib/api-utils";
import { contractingOperationGuard } from "@/lib/contracting-operation-server";
import { buildSubcontractorStatement } from "@/lib/report-server";
import { kwTodayStr } from "@/lib/format";
import { isSubcontractorStatementDay } from "@/lib/subcontractor-statement-core";

type P = { params: Promise<{ id: string }> };

/** كشف حساب مقاول الباطن — GET /api/statement/subcontractor/[id]?from=&to= */
export async function GET(req: NextRequest, { params }: P) {
  const guard = await authGuard(req, "screen_subcontractors");
  if ("response" in guard) return guard.response;
  const entitlement = await contractingOperationGuard(guard.user, "history");
  if (entitlement) return entitlement;
  const { id: idStr } = await params;
  const id = Number(idStr);
  if (!Number.isFinite(id) || id <= 0) return jsonError("معرف المقاول غير صالح");

  const sp = req.nextUrl.searchParams;
  const from = sp.get("from") ?? "";
  const to = sp.get("to") ?? "";
  if (from !== "" && !isSubcontractorStatementDay(from)) {
    return jsonError("تاريخ بداية الفترة غير صالح. استخدم تاريخًا صحيحًا بصيغة YYYY-MM-DD.");
  }
  if (to !== "" && !isSubcontractorStatementDay(to)) {
    return jsonError("تاريخ نهاية الفترة غير صالح. استخدم تاريخًا صحيحًا بصيغة YYYY-MM-DD.");
  }
  const asOf = to || kwTodayStr();
  if (from && from > asOf) {
    return jsonError(to
      ? "تاريخ بداية الفترة يجب ألا يتجاوز تاريخ نهايتها."
      : "تاريخ بداية الفترة يجب ألا يتجاوز اليوم عند عدم تحديد تاريخ النهاية.");
  }

  const result = await buildSubcontractorStatement(id, { from, to, asOf });
  if (!result) return jsonError("المقاول غير موجود", 404);
  return ok(result);
}
