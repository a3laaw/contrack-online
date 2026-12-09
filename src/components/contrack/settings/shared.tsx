"use client";

/**
 * مشتركات تبويبات الإعدادات — أنماط موحدة نقلتها من SettingsView القديم
 * (خيارات غير متاحة · بطاقة «خاص بنسخة سطح المكتب») + نموذج الإعدادات.
 * صف الحفظ القديم SaveRow استُبدل في الجولة S1 بشريط الحفظ/تجاهل الثابت
 * أسفل صفحة الإعدادات (settings-parts.tsx) — الحفظ الدفعي دفعة واحدة.
 * النصوص الحرفية للمكتبي تُنقل كما هي في كل كارت على حدة.
 */

import * as React from "react";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { SettingsDTO } from "../contrack-types";

/** إعدادات النموذج — تشمل حقول النسخ التلقائي الموجودة في الخادم */
export type SettingsFormDTO = SettingsDTO & {
  autoBackupEnabled?: boolean;
  autoBackupInterval?: number;
};

// ==================== خيار غير متاح (نمط شفاف واضح) ====================

export function UnavailableOption({ title, desc }: { title: string; desc: string }) {
  return (
    <div className="flex items-start justify-between gap-3 rounded-lg border border-dashed p-3 opacity-60">
      <div>
        <div className="text-sm font-medium">{title}</div>
        <div className="text-xs text-muted-foreground">{desc}</div>
      </div>
      <span className="shrink-0 rounded-md bg-muted px-2 py-1 text-xs text-muted-foreground">غير متاح في نسخة الويب الحالية</span>
    </div>
  );
}

/**
 * بطاقة «خاص بنسخة سطح المكتب» — للتبويبات المكتبية بلا مقابل ويب
 * (قاعدة: لا يُحذف تبويب مكتبي، يُعرض بنصوصه الحرفية ومؤشر وضوح).
 */
export function DesktopOnlyCard({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <Card className="opacity-80">
      <CardHeader className="pb-1">
        <CardTitle className="flex flex-wrap items-center gap-2 text-sm">
          {title}
          <span className="shrink-0 rounded-md bg-muted px-2 py-1 text-xs font-normal text-muted-foreground">
            خاص بنسخة سطح المكتب — غير متاح في الويب
          </span>
        </CardTitle>
      </CardHeader>
      {children ? <CardContent className="space-y-1.5 text-xs text-muted-foreground">{children}</CardContent> : null}
    </Card>
  );
}
