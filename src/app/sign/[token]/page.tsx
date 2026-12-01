import type { Metadata } from "next";

import SignPageView from "@/components/sign/SignPageView";

/**
 * ر6-أ — صفحة التوقيع الإلكتروني العامة `/sign/[token]`
 * (docs/e-signature-design.md §1): عامة بلا جلسة — الرمز 256-bit هو الهوية
 * (نمط `/portal/[token]` حرفيًا). الخادمية هنا حصرًا لـmetadata noindex (د4 —
 * الرمز في العنوان فلا فهرسة إطلاقًا) والعرض كله بمكوّن العميل الذي يجلب
 * `/api/sign/[token]` (الأنبوب العام) ويسجل القرار.
 */

export const metadata: Metadata = {
  title: "التوقيع الإلكتروني للعقود",
  robots: { index: false, follow: false },
};

export default async function SignPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return <SignPageView token={token} />;
}
