"use client";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MONTH_NAMES_AR } from "@/lib/fiscal-close-core";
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

export function CompanyFiscalMonth({ month, editable, pending, reason, onChange }: {
  month: number;
  editable: boolean;
  pending: boolean;
  reason: string;
  onChange: (month: number) => void;
}) {
  return (
    <div className="max-w-lg space-y-2 border-t pt-4">
      <Label htmlFor="company-fiscal-start-month">شهر بداية السنة المالية</Label>
      <select id="company-fiscal-start-month" value={month} disabled={!editable || pending}
        aria-describedby="company-fiscal-start-help"
        className="block w-full rounded-md border bg-background px-3 py-2 text-sm disabled:opacity-70"
        onChange={(e) => onChange(Number(e.target.value))}>
        {MONTH_NAMES_AR.map((name, i) => <option key={name} value={i + 1}>{name}</option>)}
      </select>
      <div id="company-fiscal-start-help" className="space-y-1 text-xs text-muted-foreground">
        <p>السنة تبدأ من أول يوم في الشهر المختار، وتُسمى بسنة بدايتها.</p>
        {editable ? <p>اختيار شهر غير يناير يُحفظ مرة واحدة للشركة قبل بدء العمل، ويوقف الإقرارات السنوية الحالية.</p>
          : <p role="status">{reason}</p>}
      </div>
    </div>
  );
}
