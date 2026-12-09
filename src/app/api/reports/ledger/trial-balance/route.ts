import { NextRequest } from "next/server";
import { authGuard, jsonError, ok } from "@/lib/api-utils";
import { buildPeriodTrialBalanceServer, buildTrialBalance } from "@/lib/accounting-reports-server";

/**
 * ميزان المراجعة حتى تاريخ — Task 108 + بفترة — جولة 12 (12-2).
 * GET /api/reports/ledger/trial-balance?asOf=YYYY-MM-DD          ← الوضع القديم كما هو حرفيًا
 * GET /api/reports/ledger/trial-balance?from=YYYY-MM-DD&to=YYYY-MM-DD[&type=][&hideZero=0]
 * التجميع بالـSQL حصرًا (groupBy على journal_line) — لا إعادة حساب في JS،
 * مع ملخّص بالنوع (أصول/التزامات/…) وبمركز التكلفة (حتى تاريخ) وإظهار التوازن العام،
 * وبفترة: افتتاحي + مدين/دائن الفترة + ختامي لكل حساب وتنبيه صريح عند عدم التوازن.
 */
export async function GET(req: NextRequest) {
  const guard = await authGuard(req, "screen_ledger");
  if ("response" in guard) return guard.response;

  const sp = req.nextUrl.searchParams;

  // جولة 12 — 12-2: وضع «بفترة» من/إلى — والمسار القديم asOf يعمل كما هو بلا أي كسر
  const from = (sp.get("from") || "").trim();
  const to = (sp.get("to") || "").trim();
  if (from || to) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
      return jsonError("فترة الميزان مطلوبة بصيغة YYYY-MM-DD (من وإلى معًا).", 400);
    }
    if (from > to) {
      return jsonError("تاريخ البداية يجب أن يسبق تاريخ النهاية.", 400);
    }
    const type = (sp.get("type") || "").trim();
    const hideZero = sp.get("hideZero") !== "0";
    const result = await buildPeriodTrialBalanceServer({ from, to, type: type || undefined, hideZero });
    return ok(result);
  }

  const asOf = (sp.get("asOf") || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(asOf)) {
    return jsonError("تاريخ الميزان (حتى) مطلوب بصيغة YYYY-MM-DD.", 400);
  }

  const result = await buildTrialBalance({ asOf });
  return ok(result);
}
