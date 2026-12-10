"use client";

/**
 * كارت «الطباعة والعرض» المنقول إلى مربع الكتالوج — الجولة S1، ونقّاه S3-1:
 * مربع general.print-options (خيارات الطباعة والعرض) ومركّبه PrintOptionsCard
 * حُذفا نهائيًا بقرار المالك — «وضع الطباعة الاقتصادي» و«الوضع السريع» كانا موسومين
 * في الواجهة نفسها «غير متاح في نسخة الويب الحالية» فكان مربعًا ميتًا، والتحقق بـgrep
 * قبل الحذف أثبت أن PrintOptionsCard لم يكن مستوردًا سوى SettingsView لمربع هذا.
 * مربع «هوية المطبوعات» (general.print-identity) يبقى كما هو حرفيًا — لمسه لاحقًا
 * قرار مالك (docs/proposals/settings-s1-map.md).
 */

import { DesktopOnlyCard } from "./shared";

export function PrintIdentityCard() {
  return (
    <DesktopOnlyCard title="هوية المطبوعات: الهيدر والفوتر والختم">
      <p>ارفع الهيدر والفوتر والتوقيع والختم وحدد موضع الختم.</p>
      <p>صورة الهيدر · صورة الفوتر · التوقيع · صورة الختم · مكان الختم (يمين/يسار · أعلى/أسفل · الحجم)</p>
    </DesktopOnlyCard>
  );
}
