"use client";

/**
 * كارت تغيير كلمة المرور — الجولة S1: بعد نقله إلى مربع الكتالوج users.password
 * (مجال «المستخدمون»، للجميع كالمكتبي). المركّب القديم SecurityTab (كارت المعلومات
 * بتسميته حسب الدور) أُستبدل بمربعَي الكتالوج: users.password وusers.management
 * (رابط شاشة «المستخدمون» للمدير) — النصوص التوضيحية فيها وفق
 * docs/proposals/settings-s1-map.md.
 * الجلسة 13 — تغيير كلمة المرور الذاتي عبر PATCH /api/auth/credentials كما هو
 * حرفيًا — المسار والعقد بلا أي تغيير.
 */

import * as React from "react";
import { useMutation } from "@tanstack/react-query";
import { KeyRound } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { ApiError, apiPatch } from "../api";
import { errMessage } from "../contrack-types";

/** كارت تغيير كلمة مروري — الجلسة 13 (المسار كان يتيمًا بلا واجهة) — كما هو حرفيًا */
export function PasswordChangeCard({ onAuthError }: { onAuthError: () => void }) {
  const { toast } = useToast();
  const [oldPassword, setOldPassword] = React.useState("");
  const [newPassword, setNewPassword] = React.useState("");
  const [confirm, setConfirm] = React.useState("");

  const valid =
    oldPassword.length > 0 && newPassword.length >= 6 && newPassword === confirm;

  const mutation = useMutation({
    mutationFn: () =>
      apiPatch<{ message: string }>("/api/auth/credentials", { oldPassword, newPassword }),
    onSuccess: (res) => {
      setOldPassword("");
      setNewPassword("");
      setConfirm("");
      toast({ title: "تم تغيير كلمة المرور", description: res.message });
    },
    onError: (e) => {
      if (e instanceof ApiError && e.status === 401) onAuthError();
      toast({ variant: "destructive", title: "تعذر تغيير كلمة المرور", description: errMessage(e) });
    },
  });

  return (
    <Card>
      <CardHeader className="flex-row items-center gap-2 space-y-0 pb-2">
        <KeyRound className="size-4 text-primary-ink" />
        <CardTitle className="text-base">تغيير كلمة المرور</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="pw-old">كلمة المرور الحالية</Label>
            <Input
              id="pw-old"
              className="h-9"
              type="password"
              autoComplete="current-password"
              value={oldPassword}
              onChange={(e) => setOldPassword(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pw-new">الجديدة (6 أحرف على الأقل)</Label>
            <Input
              id="pw-new"
              className="h-9"
              type="password"
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pw-confirm">تأكيد الجديدة</Label>
            <Input
              id="pw-confirm"
              className="h-9"
              type="password"
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
            />
          </div>
        </div>
        {newPassword.length > 0 && newPassword.length < 6 && (
          <p className="text-xs text-destructive">كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل.</p>
        )}
        {confirm.length > 0 && newPassword !== confirm && (
          <p className="text-xs text-destructive">التأكيد لا يطابق كلمة المرور الجديدة.</p>
        )}
        <div>
          <Button
            className="h-9"
            disabled={!valid || mutation.isPending}
            onClick={() => mutation.mutate()}
          >
            {mutation.isPending ? "جارٍ التغيير…" : "تغيير كلمة المرور"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
