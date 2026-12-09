"use client";

/**
 * كارت «النسخ الاحتياطي التلقائي» بعد نقله إلى مربع الكتالوج — الجولة S1.
 * المركّب القديم BackupTab تفكك: كارت النسخ التلقائي والتنبيهات → مربع
 * data.auto-backup (مجال «البيانات») وكارت «النسخ اليدوي والاستعادة» صار
 * مربع رابط data.management يفتح شاشة «إدارة البيانات» المستقلة.
 * الأسلاك الحرفية كما كانت: الحقول الأربعة عبر نموذج /api/settings والحفظ الدفعي
 * من شريط الصفحة الثابت — بلا تغيير في العقود ولا الأسماء المخزنة.
 */

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import type { SettingsFormDTO } from "./shared";

export interface AutoBackupCardProps {
  form: SettingsFormDTO;
  upd: (patch: Partial<SettingsFormDTO>) => void;
}

export function AutoBackupCard({ form, upd }: AutoBackupCardProps) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">النسخ الاحتياطي التلقائي</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <Switch checked={Boolean(form.autoBackupEnabled)} onCheckedChange={(v) => upd({ autoBackupEnabled: v })} />
            <span className="text-sm font-medium">تفعيل النسخ التلقائي كل</span>
          </div>
          <Input
            className="h-9 w-24"
            dir="ltr"
            type="number"
            min="1"
            max="168"
            value={String(form.autoBackupInterval ?? 24)}
            onChange={(e) => upd({ autoBackupInterval: Math.max(1, Math.trunc(Number(e.target.value || 24))) })}
          />
          <span className="text-sm">ساعة</span>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="s-expiry">تنبيهات انتهاء العقود قبل (أيام):</Label>
            <Input
              id="s-expiry"
              className="h-9"
              dir="ltr"
              placeholder="90,60,30,7"
              value={form.expiryAlerts ?? ""}
              onChange={(e) => upd({ expiryAlerts: e.target.value })}
            />
            <p className="text-xs text-muted-foreground">افصل بين الأيام بفاصلة</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="s-collection">تنبيه تحصيل متأخر بعد:</Label>
            <div className="flex items-center gap-2">
              <Input
                id="s-collection"
                className="h-9 w-24"
                dir="ltr"
                type="number"
                min="7"
                max="365"
                value={String(form.collectionAlertDays ?? 30)}
                onChange={(e) => upd({ collectionAlertDays: Math.max(7, Math.trunc(Number(e.target.value || 30))) })}
              />
              <span className="text-sm">يوم</span>
            </div>
            <p className="text-xs text-muted-foreground">بلا سند قبض على عقد عليه متبقٍ</p>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
