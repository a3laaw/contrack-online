"use client";

/**
 * كروت «الطباعة والعرض» القديمة بعد نقلها إلى مربعات الكتالوج — الجولة S1.
 * المركّب القديم AppearanceTab تفكك إلى كارتين يوزعهما مربعا الكتالوج:
 *   general.print-identity (هوية المطبوعات — خاص بالمكتبي) وgeneral.print-options
 *   (خيارات الطباعة والعرض) داخل مجال «عام / الطباعة والعرض» حسب
 * docs/proposals/settings-s1-map.md — النصوص الحرفية كما هي بلا أي تغيير.
 */

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DesktopOnlyCard, UnavailableOption } from "./shared";

export function PrintIdentityCard() {
  return (
    <DesktopOnlyCard title="هوية المطبوعات: الهيدر والفوتر والختم">
      <p>ارفع الهيدر والفوتر والتوقيع والختم وحدد موضع الختم.</p>
      <p>صورة الهيدر · صورة الفوتر · التوقيع · صورة الختم · مكان الختم (يمين/يسار · أعلى/أسفل · الحجم)</p>
    </DesktopOnlyCard>
  );
}

export function PrintOptionsCard() {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">خيارات الطباعة والعرض</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-xs text-muted-foreground">إعدادات الطباعة هنا؛ تبويب المطور للترخيص والترحيل.</p>
        <UnavailableOption
          title="🖨 وضع الطباعة الاقتصادي"
          desc="طباعة أبيض وأسود لتوفير الحبر."
        />
        <UnavailableOption
          title="⚡ الوضع السريع"
          desc="يسرّع الأجهزة القديمة بإيقاف ظلال البطاقات. يُطبق بعد إعادة التشغيل."
        />
      </CardContent>
    </Card>
  );
}
