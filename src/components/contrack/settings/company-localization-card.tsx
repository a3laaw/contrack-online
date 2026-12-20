"use client";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DEFAULT_COMPANY_TIME_ZONE } from "@/lib/company-localization";

export function CompanyLocalizationCard({
  timeZone, source, editable, valid, conflict, onChange,
}: {
  timeZone: string;
  source: "default" | "stored";
  editable: boolean;
  valid: boolean;
  conflict: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <div className="max-w-lg space-y-2">
      <Label htmlFor="company-time-zone">اسم المنطقة الزمنية</Label>
      <Input id="company-time-zone" dir="ltr" autoComplete="off" spellCheck={false} maxLength={64}
        value={timeZone} placeholder={DEFAULT_COMPANY_TIME_ZONE} disabled={!editable}
        aria-invalid={!valid || conflict} aria-describedby="company-time-zone-help"
        onChange={(e) => onChange(e.target.value)} />
      <div id="company-time-zone-help" className="space-y-1 text-xs text-muted-foreground">
        <p>يُستخدم هذا الإعداد فقط في توقيت إصدار PDF دفتر الأستاذ. لا يغيّر تواريخ القيود أو الفترات.</p>
        <p>مصدر القيمة الحالية: {source === "stored" ? "إعداد الشركة المحفوظ" : "الافتراضي"}.</p>
        {!editable && <p role="status">التعديل غير متاح حتى تفعيل مخزن إعدادات الشركة وسجل التدقيق.</p>}
        {editable && !valid && <p role="alert" className="text-destructive">أدخل اسمًا صالحًا مثل <bdi>Asia/Kuwait</bdi> أو <bdi>UTC</bdi>.</p>}
        {editable && conflict && <p role="alert" className="text-destructive">تغيّرت القيمة في جلسة أخرى. تجاهل المسودة لمراجعة القيمة الحالية.</p>}
      </div>
    </div>
  );
}
