"use client";

import * as React from "react";
import { X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { PermissionArea, PermissionSourcesSnapshot } from "@/lib/permission-sources";
import { ApiError, apiFetch } from "./api";
import { ROLE_LABEL } from "./contrack-types";

const areas: [PermissionArea, string][] = [
  ["accounting", "المحاسبة"], ["crm", "فرص البيع"], ["contracting", "المقاولات"], ["legacy", "صلاحيات مشتركة أو غير مصنفة"],
];
const archiveLabel = { active: "مفعّلة", archive: "أرشيف حسب الصلاحية", inactive: "غير مفعّلة" };
const sourceLabel = { explicit: "تخصيص للمستخدم", default: "افتراضي من الدور", bypass: "استثناء الدور الإداري" };

type Props = { companyId: number; targetId: number; opener: HTMLButtonElement; onClose: () => void; onAuthError: () => void };
export function PermissionSourcesDialog({ companyId, targetId, opener, onClose, onAuthError }: Props) {
  const [snapshot, setSnapshot] = React.useState<PermissionSourcesSnapshot | null>(null);
  const [error, setError] = React.useState("");
  React.useEffect(() => {
    let current = true;
    apiFetch<PermissionSourcesSnapshot>(`/api/users/${targetId}/permission-sources`, { expectedCompanyId: companyId })
      .then((result) => {
        if (!current) return;
        if (result.companyId !== companyId || result.user.id !== targetId) throw new Error("تغيّر نطاق العرض.");
        setSnapshot(result);
      })
      .catch((e: unknown) => {
        if (!current) return;
        if (e instanceof ApiError && e.status === 401) onAuthError();
        setError("تعذر عرض مصادر الصلاحيات. أغلق العرض وحاول مرة أخرى.");
      });
    return () => { current = false; };
  }, [companyId, targetId, onAuthError]);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent dir="rtl" showCloseButton={false}
        className="flex max-h-[85dvh] w-[calc(100%-1rem)] max-w-2xl flex-col gap-0 overflow-hidden p-0"
        onCloseAutoFocus={(event) => {
          if (!opener.isConnected || opener.getClientRects().length === 0 || opener.disabled) return;
          event.preventDefault();
          opener.focus({ preventScroll: true });
        }}>
        <DialogHeader className="flex shrink-0 flex-row items-start justify-between gap-2 border-b px-4 py-3 text-right sm:px-6">
          <div className="min-w-0 space-y-2">
            <DialogTitle>مصادر الصلاحيات</DialogTitle>
            <DialogDescription>عرض فقط. النتيجة تخص مفتاح الصلاحية، ولا تضمن الوصول لكل السجلات أو الإجراءات.</DialogDescription>
          </div>
          <DialogClose asChild>
            <Button type="button" variant="outline" className="h-11 min-w-11 shrink-0 gap-1 px-2">
              <X className="size-4" aria-hidden="true" />
              إغلاق
            </Button>
          </DialogClose>
        </DialogHeader>
        <div role="region" aria-label="قائمة مصادر الصلاحيات" tabIndex={0}
          className="min-h-0 overflow-y-auto overscroll-contain px-4 py-4 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring sm:px-6">
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : !snapshot ? (
          <p role="status" className="text-sm text-muted-foreground">جارٍ قراءة مصادر الصلاحيات…</p>
        ) : (
          <div className="min-w-0 space-y-4" data-permission-sources>
            <div className="space-y-1 rounded-lg border bg-muted/30 p-3 text-sm">
              <p className="break-words font-medium">{snapshot.user.fullName || snapshot.user.username}</p>
              <p className="text-muted-foreground">{ROLE_LABEL[snapshot.user.role] || snapshot.user.role} · {snapshot.user.active ? "حساب نشط" : "حساب معطّل"}</p>
              <p className="text-xs text-muted-foreground">حالة النشاط مستقلة عن نتيجة المفتاح. السجلات والتقارير تخضع لضوابطها على الخادم.</p>
            </div>
            {areas.map(([id, title]) => {
              const entries = snapshot.entries.filter((entry) => entry.area === id);
              const status = id === "contracting" ? archiveLabel[snapshot.activity.contracting]
                : id === "legacy" ? "تختلف حسب الشاشة أو الإجراء"
                  : snapshot.activity[id] ? "مفعّل للشركة" : "غير مفعّل للشركة";
              return (
                <section key={id} aria-label={title} className="rounded-lg border">
                  <div className="flex flex-wrap items-center justify-between gap-1 rounded-t-lg bg-muted/40 px-3 py-2">
                    <h3 className="text-sm font-semibold">{title}</h3>
                    <span className="text-xs text-muted-foreground">{status}</span>
                  </div>
                  <ul className="divide-y">
                    {entries.map((entry) => (
                      <li key={entry.key} data-permission-key={entry.key} className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 px-3 py-2 text-sm">
                        <span className="min-w-0 break-words">{entry.label}</span>
                        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <Badge variant={entry.allowed ? "secondary" : "outline"}>{entry.allowed ? "مسموح" : "غير مسموح"}</Badge>
                          <span className="text-xs text-muted-foreground">{sourceLabel[entry.source]}</span>
                          {entry.source === "bypass" && entry.stored !== undefined && (
                            <span className="text-xs text-muted-foreground">{entry.stored ? "سماح محفوظ" : "منع محفوظ"} غير مطبّق هنا</span>
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
          </div>
        )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
