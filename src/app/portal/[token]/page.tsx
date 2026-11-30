import type { Metadata } from "next";

import PortalPageView from "@/components/portal/PortalPageView";

/**
 * ر5 المرحلة ب — صفحة بوابة العميل العامة `/portal/[token]`
 * (docs/customer-portal-design.md §7/§9): عامة بلا جلسة — الرمز 256-bit هو الهوية.
 * الخادمية هنا حصرًا لـmetadata noindex (د4 — الرمز في العنوان فلا فهرسة إطلاقًا)
 * والعرض كله بمكوّن العميل الذي يجلب `/api/portal/summary/[token]` (الأنبوب العام).
 */

export const metadata: Metadata = {
  title: "بوابة العميل",
  robots: { index: false, follow: false },
};

export default async function PortalPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return <PortalPageView token={token} />;
}
