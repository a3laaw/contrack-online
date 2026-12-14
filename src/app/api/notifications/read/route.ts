import { NextRequest } from "next/server";
import { authGuard, jsonError, ok } from "@/lib/api-utils";
import { markNotificationRead } from "@/lib/notification-inbox-server";

/** POST {id} — تعليم إشعار واحد كمقروء (لصاحبه فقط) */
export async function POST(req: NextRequest) {
  const guard = await authGuard(req);
  if ("response" in guard) return guard.response;
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const id = Number(body.id);
  if (!Number.isSafeInteger(id) || id <= 0) return jsonError("معرف غير صالح");
  const done = await markNotificationRead(id, guard.user);
  return ok({ marked: done });
}
