"use client";

import * as React from "react";
import { X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { previewPermissionImpact, type PermissionWhatIfChange } from "@/lib/permission-impact-preview";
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
  const [whatIf, setWhatIf] = React.useState(false);
  const [changes, setChanges] = React.useState<PermissionWhatIfChange[]>([]);
  const [changesOnly, setChangesOnly] = React.useState(false);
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

  const scoped = snapshot?.companyId === companyId && snapshot.user.id === targetId ? snapshot : null;
  const impact = whatIf && scoped ? previewPermissionImpact(scoped, { companyId, userId: targetId }, changes) : null;
  const counts = impact?.rows.reduce((n, row) => { n[row.effect] += 1; return n; },
    { gained: 0, lost: 0, "source-only": 0, unchanged: 0 });
  const impactByKey = new Map(impact?.rows.map(row => [row.key, row]));
  const stageByKey = new Map(changes.map(row => [row.key, row.explicit]));
  const effects = { gained: "سماح جديد", lost: "فقدان السماح", "source-only": "تغيّر المصدر فقط", unchanged: "بلا تغيير" };
  function setStage(key: string, value: string) {
    setChanges(previous => {
      const rest = previous.filter(change => change.key !== key);
      return value === "unchanged" ? rest : [...rest, { key, explicit: value === "default" ? null : value === "allow" }];
    });
  }
  function toggleMode() {
    setChanges([]);
    setChangesOnly(false);
    setWhatIf(!whatIf);
  }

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
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : !scoped ? (
          <p role="status" className="text-sm text-muted-foreground">جارٍ قراءة مصادر الصلاحيات…</p>
        ) : (
          <div className="min-w-0 space-y-4" data-permission-sources>
            <div className="space-y-1 rounded-lg border bg-muted/30 p-3 text-sm">
              <p className="break-words font-medium">{scoped.user.fullName || scoped.user.username}</p>
              <p className="text-muted-foreground">{ROLE_LABEL[scoped.user.role] || scoped.user.role} · {scoped.user.active ? "حساب نشط" : "حساب معطّل"}</p>
              <p className="text-xs text-muted-foreground">حالة النشاط مستقلة عن نتيجة المفتاح. السجلات والتقارير تخضع لضوابطها على الخادم.</p>
            </div>
            <section aria-label="محاكاة أثر الصلاحيات" className="space-y-2 rounded-lg border p-3 text-sm">
              <Button type="button" variant="outline" className="min-h-11" aria-pressed={whatIf} onClick={toggleMode}>
                {whatIf ? "الخروج من المحاكاة" : "محاكاة أثر الصلاحيات"}
              </Button>
              {counts && <>
                <p>محاكاة فقط لهذا المستخدم. لا حفظ ولا تغيير للصلاحيات، ولا ضمان للوصول للسجلات.</p>
                <p role="status" data-whatif-summary>سماح جديد: {counts.gained} · فقدان السماح: {counts.lost} · تغيّر المصدر فقط: {counts["source-only"]}</p>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={changesOnly} onChange={e => setChangesOnly(e.target.checked)} /> عرض المقترحات فقط</label>
                  <Button type="button" variant="ghost" className="min-h-11" disabled={!changes.length} onClick={() => { setChanges([]); setChangesOnly(false); }}>مسح المقترحات</Button>
                </div>
                {changesOnly && changes.length === 0 && <p>لا توجد مقترحات لعرضها.</p>}
              </>}
            </section>
            {areas.map(([id, title]) => {
              const entries = scoped.entries.filter((entry) => entry.area === id && (!whatIf || !changesOnly || stageByKey.has(entry.key)));
              if (!entries.length && whatIf && changesOnly) return null;
              const status = id === "contracting" ? archiveLabel[scoped.activity.contracting]
                : id === "legacy" ? "تختلف حسب الشاشة أو الإجراء"
                  : scoped.activity[id] ? "مفعّل للشركة" : "غير مفعّل للشركة";
              return (
                <section key={id} aria-label={title} className="rounded-lg border">
                  <div className="flex flex-wrap items-center justify-between gap-1 rounded-t-lg bg-muted/40 px-3 py-2">
                    <h3 className="text-sm font-semibold">{title}</h3>
                    <span className="text-xs text-muted-foreground">{status}</span>
                  </div>
                  <ul className="divide-y">
                    {entries.map((entry) => {
                      const row = impactByKey.get(entry.key);
                      const staged = stageByKey.get(entry.key);
                      return (
                      <li key={entry.key} data-permission-key={entry.key} className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 px-3 py-2 text-sm">
                        <span className="min-w-0 break-words">{entry.label}</span>
                        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <Badge variant={entry.allowed ? "secondary" : "outline"}>{entry.allowed ? "مسموح" : "غير مسموح"}</Badge>
                          <span className="text-xs text-muted-foreground">{sourceLabel[entry.source]}</span>
                          {entry.source === "bypass" && entry.stored !== undefined && (
                            <span className="text-xs text-muted-foreground">{entry.stored ? "سماح محفوظ" : "منع محفوظ"} غير مطبّق هنا</span>
                          )}
                        </span>
                        {row && <div className="w-full space-y-2 rounded-md bg-muted/30 p-2">
                          <label className="flex flex-wrap items-center gap-2">
                            <span>المقترح</span>
                            <select aria-label={`المقترح: ${entry.label}`} className="min-h-11 min-w-0 max-w-full rounded border bg-background px-2"
                              value={staged === undefined ? "unchanged" : staged === null ? "default" : staged ? "allow" : "deny"}
                              onChange={event => setStage(entry.key, event.target.value)}>
                              <option value="unchanged">بدون مقترح</option>
                              <option value="allow">سماح صريح</option>
                              <option value="deny">منع صريح</option>
                              <option value="default">إزالة التخصيص والرجوع للدور</option>
                            </select>
                          </label>
                          <p data-whatif-effect={row.effect}>المحاكاة: {row.simulated.allowed ? "مسموح" : "غير مسموح"} · {sourceLabel[row.simulated.source]} · {effects[row.effect]}</p>
                        </div>}
                      </li>
                    );})}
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
