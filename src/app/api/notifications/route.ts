import { NextRequest } from "next/server";
import { authGuard, ok } from "@/lib/api-utils";
import { notificationInbox } from "@/lib/notification-inbox-server";

/** GET — إشعاراتي غير المقروءة (آخر 100) + العدد */
export async function GET(req: NextRequest) {
  const guard = await authGuard(req);
  if ("response" in guard) return guard.response;
  const { items, count } = await notificationInbox(guard.user);
  const response = ok({
    items: items.map((n) => ({ ...n, createdAt: n.createdAt.toISOString() })),
    count,
  });
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export const dynamic = "force-dynamic";
