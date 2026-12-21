"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { COMPANY_IDENTIFIER_FIELDS, MAX_COMPANY_IDENTIFIER_LENGTH, type CompanyIdentifierField, type CompanyIdentifiers } from "@/lib/company-profile-identifiers-core";

const LABELS: Record<CompanyIdentifierField, string> = {
  commercialRegistration: "رقم السجل التجاري",
  businessCivilNumber: "الرقم المدني للجهة",
  taxRegistrationNumber: "رقم التسجيل الضريبي",
};

export function CompanyIdentifiersCard({ values, onChange, disabled, invalid }: {
  values: CompanyIdentifiers;
  onChange: (field: CompanyIdentifierField, value: string) => void;
  disabled: boolean;
  invalid: boolean;
}) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">أرقام تسجيل الشركة</CardTitle>
        <p className="text-sm text-muted-foreground">حقول اختيارية داخل ملف الشركة فقط، ولا تظهر في المطبوعات. الرقم المدني هنا للجهة، وليس لشخص.</p>
      </CardHeader>
      <CardContent className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {COMPANY_IDENTIFIER_FIELDS.map((key) => (
          <div className="space-y-1.5" key={key}>
            <Label htmlFor={`company-id-${key}`}>{LABELS[key]} (اختياري)</Label>
            <Input id={`company-id-${key}`} autoComplete="off" spellCheck={false} dir="auto" maxLength={MAX_COMPANY_IDENTIFIER_LENGTH}
              value={values[key]} onChange={(e) => onChange(key, e.target.value)} disabled={disabled}
              aria-describedby={key === "businessCivilNumber" ? "company-id-businessCivilNumber-hint" : undefined} />
            {key === "businessCivilNumber" && (
              <p id="company-id-businessCivilNumber-hint" className="text-sm text-muted-foreground">
                أدخل الرقم المدني للشركة أو الجهة فقط، وليس الرقم المدني لأي شخص.
              </p>
            )}
          </div>
        ))}
        {invalid && <p role="alert" className="text-sm text-destructive sm:col-span-2">استخدم أحرفًا أو أرقامًا أو فواصل بسيطة في أرقام التسجيل.</p>}
      </CardContent>
    </Card>
  );
}
