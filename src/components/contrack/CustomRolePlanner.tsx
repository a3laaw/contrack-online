"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, CopyPlus, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { BUNDLE_LEVELS, BUNDLE_MODULES, LEVEL_LABELS, MODULE_LABELS, MODULE_STATE_LABELS, selectableLevels } from "@/lib/permissions-v4-bundles";
import type { BundleModule, ModuleState } from "@/lib/permissions-v4-bundles";
import { bundleGrants, PLANNER_LIMITATIONS, V4_CATALOG } from "@/lib/permissions-v4-catalog";
import { diffGrants, grantId, operationEditImpact, OPERATIONS, OPERATION_LABELS, SCOPE_LABELS } from "@/lib/permissions-v4-policy";
import type { Grant, Operation, Scope } from "@/lib/permissions-v4-policy";
import { apiGet, apiPost, apiPut, ApiError } from "./api";
import { errMessage } from "./contrack-types";

type PilotRole = { id: string; name: string; revision: number; grants: Grant[] };
type ServerPreview = { token: string; change: { added: Grant[]; removed: Grant[] }; previousRevision: number; nextRevision: number; expiresAt: string; moduleSnapshot: { code: string; status: string; version: string }[] };
const kuwaitTime = (value: string) => new Date(value).toLocaleString("ar-KW", { timeZone: "Asia/Kuwait" });

const select = "min-w-0 max-w-full rounded-md border border-input bg-background px-2 py-2 text-sm text-foreground";
const active = (state: ModuleState) => state === "core" || state === "active";
const archiveOperations = new Set<Operation>(["read", "print", "export"]);
const sameAction = (grant: Grant, entity: string, operation: Operation, field?: string) => grant.entity === entity && grant.operation === operation && grant.field === field;
const accountant = () => bundleGrants("accounting", "operator");

export function CustomRolePlanner({ companyId, companyName, states, pilot, onBack }: {
  companyId: number; companyName: string; states: Record<BundleModule, ModuleState>; pilot: boolean; onBack: () => void;
}) {
  const [mode, setMode] = useState<"empty" | "copy" | "edit" | null>(null);
  const [editingRole, setEditingRole] = useState<PilotRole>();
  const [name, setName] = useState("");
  const [code, setCode] = useState<BundleModule>("accounting");
  const [grants, setGrants] = useState<Grant[]>([]);
  const [review, setReview] = useState(false);
  const [pendingImpact, setPendingImpact] = useState<(ReturnType<typeof operationEditImpact> & { level?: string }) | null>(null);
  const [levels, setLevels] = useState<Partial<Record<BundleModule, string>>>({});
  const state = states[code];
  const selectedLevel = levels[code] ?? "none";
  const entities = Object.entries(V4_CATALOG).filter(([, entity]) => entity.module === code);
  const queryClient = useQueryClient();
  const pilotKey = ["permissions-v4-local-roles", companyId];
  const pilots = useQuery({ queryKey: pilotKey, queryFn: () => apiGet<{ roles: PilotRole[] }>("/api/permissions-v4/role-pilot"), enabled: pilot, retry: false });
  const payload = { ...(editingRole ? { roleId: editingRole.id, expectedRevision: editingRole.revision } : {}), name: name.trim(), grants };
  const signature = JSON.stringify(payload);
  const server = useMutation({ mutationFn: async (draft: typeof payload) => ({
    draft, signature: JSON.stringify(draft), preview: await apiPost<ServerPreview>("/api/permissions-v4/role-pilot", draft),
  }), onSuccess: () => setReview(true) });
  const publish = useMutation({ mutationFn: (checked: NonNullable<typeof server.data>) => apiPut<{ role: { name: string; revision: number } }>("/api/permissions-v4/role-pilot", { draft: checked.draft, previewToken: checked.preview.token }),
    onSuccess: () => { void queryClient.invalidateQueries({ queryKey: pilotKey }); clearDraft(); },
    onError: () => { server.reset(); setReview(false); },
  });
  const checked = server.data?.signature === signature ? server.data : undefined;
  const busy = server.isPending || publish.isPending;
  function clearDraft() { setMode(null); setEditingRole(undefined); setName(""); setGrants([]); setLevels({}); setCode("accounting"); setReview(false); setPendingImpact(null); server.reset(); }
  function openExisting(role: PilotRole) {
    if (mode) return;
    setMode("edit"); setEditingRole(role); setName(role.name); setGrants(role.grants);
    const modules = role.grants.map(grant => V4_CATALOG[grant.entity]?.module).filter(Boolean);
    setLevels(Object.fromEntries(modules.map(code => [code, "custom"]))); setReview(false);
  }

  function start(choice: "empty" | "copy") {
    // Changing the entry path would silently discard work. Reset is always explicit.
    if (mode) return;
    setMode(choice); setReview(false); setName(choice === "copy" ? "محاسب مخصص" : "");
    setGrants(choice === "copy" ? accountant() : []);
    setLevels(choice === "copy" ? { accounting: "operator" } : {});
  }
  function changeLevel(next: string) {
    if (next !== "custom") {
      const level = selectableLevels(state).find(value => value === next);
      if (level === undefined) return;
      const removed = grants.filter(grant => V4_CATALOG[grant.entity]?.module === code && grant.field !== undefined);
      const plan = { retained: [], removed, next: [...grants.filter(grant => V4_CATALOG[grant.entity]?.module !== code), ...bundleGrants(code, level)], level: next };
      if (removed.length) { setPendingImpact(plan); return; }
      setGrants(plan.next);
    }
    setLevels(previous => ({ ...previous, [code]: next }));
    setReview(false);
  }
  function setGrant(entity: string, operation: Operation, scope: Scope | undefined, field?: string) {
    if (field === undefined) {
      const plan = operationEditImpact(grants, entity, operation, scope);
      if (plan.retained.length || plan.removed.length) { setPendingImpact(plan); return; }
      setGrants(plan.next);
    } else {
      setGrants(previous => {
        const rest = previous.filter(grant => !sameAction(grant, entity, operation, field));
        return scope === undefined ? rest : [...rest, { entity, operation, scope, field }];
      });
    }
    setReview(false);
  }
  const delta = diffGrants(mode === "copy" ? accountant() : editingRole?.grants ?? [], grants);
  const conflict = [server.error, publish.error].some(error => error instanceof ApiError && error.body?.code === "ROLE_REVISION_CHANGED");
  const staleDraft = conflict && editingRole && pilots.data?.roles.find(role => role.id === editingRole.id && role.revision > editingRole.revision);
  const shownPreview = review && (!pilot || Boolean(checked));
  return <section dir="rtl" className="mx-auto max-w-5xl space-y-4 pb-8" aria-label="محرر الدور المخصص">
    <Button variant="ghost" size="sm" onClick={onBack}><ArrowRight className="size-4" /> مراجعة الصلاحيات</Button>
    <header className="space-y-2"><Badge variant="secondary">{pilot ? "قاعدة اختبار محلية · لا تعيين" : "تجربة · لا تنشر أدواراً"}</Badge><h1 className="text-2xl font-bold sm:text-3xl">{mode === "copy" ? "محاسب + صلاحية إضافية" : mode === "empty" ? "إنشاء دور لمهنة جديدة" : mode === "edit" ? "تعديل دور تجريبي" : "الأدوار المخصصة"}</h1><p className="text-sm text-muted-foreground">{companyName} · اختر طريقة إعداد مسودة الدور.</p></header>
    {pilot && <Card className="gap-2 p-4"><h2 className="font-bold">أدوار الاختبار المحلية</h2>
      {pilots.isError && <p role="alert" className="text-sm">{errMessage(pilots.error)}</p>}
      {publish.isSuccess && <p role="status" className="text-sm">تم حفظ «{publish.data.role.name}» (إصدار {publish.data.role.revision}). لم يُعيّن الدور لأي مستخدم.</p>}
      {pilots.data?.roles.map(role => <div key={role.id} className="flex flex-wrap justify-between gap-2 rounded-md border p-2 text-sm">
        <span>{role.name} · إصدار {role.revision}</span><Button id={`edit-pilot-${role.id}`} size="sm" variant="outline" disabled={mode !== null} onClick={() => { publish.reset(); openExisting(role); }}>تعديل الدور</Button>
      </div>)}
    </Card>}
    <div className="grid gap-2 md:grid-cols-2">
      <Card className="gap-2 p-4"><h2 className="font-bold">دور جاهز: محاسب</h2><p className="text-sm text-muted-foreground">ابدأ بحقوق قالب المحاسب المقترح. القالب الأصلي لا يتغير.</p><Button variant="outline" className="w-fit" disabled={mode !== null} onClick={() => start("copy")}><CopyPlus className="size-4" /> نسخ كدور مخصص</Button></Card>
      <Card className="gap-2 p-4"><h2 className="font-bold">المهنة مش موجودة؟</h2><p className="text-sm text-muted-foreground">ابدأ من غير أي صلاحيات.</p><Button variant="outline" className="w-fit" disabled={mode !== null} onClick={() => start("empty")}><Plus className="size-4" /> إضافة دور مخصص</Button></Card>
    </div>
    <p className="text-xs text-muted-foreground">الأدوار الإدارية المحمية منفصلة. لا يمكن نسخها أو منحها من هنا.</p>
    {mode && <>
      <Card className="gap-2 p-4"><label htmlFor="draft-name" className="font-semibold">اسم الدور</label><Input id="draft-name" value={name} maxLength={80} onChange={event => { setName(event.target.value); setReview(false); }} /></Card>
      <Card className="gap-3 p-4">
        <div className="flex flex-wrap items-center gap-2"><h2 className="me-auto text-lg font-bold">صلاحيات الموديول</h2>
          <label htmlFor="draft-module" className="sr-only">الموديول</label><select id="draft-module" className={select} value={code} onChange={event => { const next = BUNDLE_MODULES.find(item => item === event.target.value); if (next) setCode(next); }}>
            {BUNDLE_MODULES.map(item => <option key={item} value={item}>{MODULE_LABELS[item]}</option>)}
          </select>
          <label htmlFor="draft-level" className="sr-only">المستوى</label><select id="draft-level" className={select} value={selectedLevel} disabled={state === "inactive"} onChange={event => changeLevel(event.target.value)}>
            {selectableLevels(state).map(level => <option key={level} value={level}>{LEVEL_LABELS[code][BUNDLE_LEVELS.indexOf(level)]}</option>)}
            {state !== "inactive" && <option value="custom">مخصص</option>}
          </select>
        </div>
        <p className="text-xs text-muted-foreground">{MODULE_STATE_LABELS[state]}{PLANNER_LIMITATIONS[code] ? ` · ${PLANNER_LIMITATIONS[code]}` : ""}</p>
        <div className="grid gap-2">
          {entities.map(([id, item]) => {
            const allOperations = OPERATIONS.filter(op => item.operations[op]?.length);
            const canEdit = selectedLevel === "custom" && state !== "inactive";
            return <div key={id} className="rounded-md border p-3">
              <h3 className="mb-2 font-semibold">{item.label}</h3>
              <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-4">
                {allOperations.map(op => {
                  const selected = grants.find(grant => sameAction(grant, id, op));
                  const scopes = item.operations[op] ?? [];
                  const disabled = !canEdit || (!active(state) && !archiveOperations.has(op));
                  return <div key={op} className="min-w-0 space-y-2 rounded-md bg-muted/35 p-2 text-sm">
                    <label className="flex items-center gap-2"><input type="checkbox" aria-label={`${OPERATION_LABELS[op]} ${item.label}`} checked={Boolean(selected)} disabled={disabled} onChange={event => setGrant(id, op, event.target.checked ? scopes[0] : undefined)} />{OPERATION_LABELS[op]}</label>
                    {selected && <select className={select} aria-label={`نطاق ${OPERATION_LABELS[op]} ${item.label}`} value={selected.scope} disabled={disabled} onChange={event => { const scope = scopes.find(option => option === event.target.value); if (scope) setGrant(id, op, scope); }}>
                      {scopes.map(scope => <option key={scope} value={scope}>{SCOPE_LABELS[scope]}</option>)}
                    </select>}
                  </div>;
                })}
              </div>
              {allOperations.length < OPERATIONS.length && <p className="mt-2 text-xs text-muted-foreground">العمليات الأخرى غير متاحة لهذا الكيان.</p>}
              {item.fields && <fieldset className="mt-3 rounded-md border border-dashed p-2"><legend className="px-1 text-xs font-semibold">البيانات الحساسة</legend>
                {Object.entries(item.fields).flatMap(([field, label]) => allOperations.flatMap(op => {
                  if (!(["read", "update", "create", "export", "print"] as Operation[]).includes(op)) return [];
                  const base = grants.find(grant => sameAction(grant, id, op));
                  const value = grants.find(grant => sameAction(grant, id, op, field));
                  const scope = base?.scope;
                  if (!scope && op !== "read") return [];
                  return <label key={`${field}-${op}`} className="flex items-center gap-2 p-1 text-xs"><input type="checkbox" checked={Boolean(value)} disabled={!scope || !canEdit || (!active(state) && !archiveOperations.has(op))} onChange={event => setGrant(id, op, event.target.checked ? scope : undefined, field)} />{OPERATION_LABELS[op]} {label}{value ? ` · ${SCOPE_LABELS[value.scope]}` : ""}</label>;
                }))}
              </fieldset>}
            </div>;
          })}
        </div>
      </Card>
      <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs text-muted-foreground">المسودة لا تعطي صلاحية لأي مستخدم.</p><div className="flex flex-wrap gap-2"><Button variant="outline" disabled={busy} onClick={clearDraft}>استبعاد المسودة</Button><Button id="custom-role-review" disabled={!name.trim() || busy} onClick={() => {
        if (shownPreview) { setReview(false); server.reset(); return; }
        if (pilot) { publish.reset(); server.mutate(payload); } else setReview(true);
      }}>{shownPreview ? "رجوع للتعديل" : server.isPending ? "جارٍ إعداد المعاينة…" : "معاينة قبل النشر"}</Button></div></div>
      {(server.isError || publish.isError) && <div className="space-y-2 rounded-md border p-3 text-sm"><p role="alert">{errMessage(server.error ?? publish.error)}</p>{editingRole && conflict && <Button variant="outline" size="sm" onClick={() => { void pilots.refetch(); }}>جلب أحدث إصدار للمقارنة</Button>}{staleDraft && <><p>مسودتك محفوظة على هذه الشاشة ولم تُدمج تلقائياً.</p><RoleChanges title={`منح الإصدار الأحدث (${staleDraft.revision})`} grants={staleDraft.grants} /></>}</div>}
      {shownPreview && <Card className="gap-2 p-4" aria-label="معاينة الدور"><Badge variant="secondary" className="w-fit">لم يُعيّن لأحد</Badge><h2 className="text-lg font-bold">معاينة: {name.trim()}</h2>
        <div className="grid gap-3 sm:grid-cols-2"><RoleChanges title="سيُضاف" grants={checked?.preview.change.added ?? delta.added} /><RoleChanges title="سيُزال" grants={checked?.preview.change.removed ?? delta.removed} /></div>
        <RoleChanges title="كل المنح المقترحة" grants={grants} />
        {pilot && checked ? <>
          <p className="rounded-md border bg-muted p-3 text-sm">إصدار اختباري {checked.preview.nextRevision}{checked.preview.previousRevision > 0 ? ` بعد الإصدار ${checked.preview.previousRevision}` : ""}. لا تعيين ولا أثر على المستخدمين. المعاينة صالحة حتى {kuwaitTime(checked.preview.expiresAt)} بتوقيت الكويت ما لم تتغير حالة الموديولات أو الإصدار.</p>
          <details className="text-xs"><summary className="cursor-pointer">مصدر حالة الموديولات: لقطة الخادم وقت المعاينة</summary>
            {checked.preview.moduleSnapshot.map(item => <p key={item.code} className="py-0.5 text-muted-foreground">{MODULE_LABELS[item.code as BundleModule] ?? item.code}: {item.status === "active" ? "مفعّل" : "متوقف"} · {kuwaitTime(item.version)}</p>)}
          </details>
          <Button id="publish-local-role" className="w-fit" disabled={busy} onClick={() => publish.mutate(checked)}>{publish.isPending ? "جارٍ الحفظ…" : "تأكيد حفظ إصدار الاختبار"}</Button>
        </> : <p className="rounded-md border bg-muted p-3 text-sm">النشر والتعيين غير متاحين في دفعة المراجعة. لا تسري أي منحة على حساب فعلي.</p>}
      </Card>}
    </>}
    <AlertDialog open={pendingImpact !== null} onOpenChange={open => { if (!open) setPendingImpact(null); }}>
      <AlertDialogContent dir="rtl">
        <AlertDialogHeader><AlertDialogTitle>راجع أثر تغيير النطاق على الحقول الحساسة</AlertDialogTitle><AlertDialogDescription>حق الحقل لا يتوسع تلقائياً مع العملية. أكّد التغيير بعد مراجعة الحقول.</AlertDialogDescription></AlertDialogHeader>
        {pendingImpact && <div className="max-h-60 space-y-2 overflow-y-auto"><RoleChanges title="يبقى بنفس النطاق" grants={pendingImpact.retained} /><RoleChanges title="سيُزال من المسودة" grants={pendingImpact.removed} /></div>}
        <AlertDialogFooter><AlertDialogCancel>إلغاء</AlertDialogCancel><AlertDialogAction onClick={() => {
          if (!pendingImpact) return;
          setGrants(pendingImpact.next);
          if (pendingImpact.level) setLevels(previous => ({ ...previous, [code]: pendingImpact.level }));
          setReview(false); setPendingImpact(null);
        }}>تأكيد تغيير النطاق</AlertDialogAction></AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </section>;
}

function RoleChanges({ title, grants }: { title: string; grants: Grant[] }) {
  return <div className="rounded-md border p-3 text-sm"><h3 className="font-semibold">{title}</h3>{grants.length ? <ul className="mt-2 space-y-1">{grants.map(grant => <li key={grantId(grant)}>{OPERATION_LABELS[grant.operation]} · {V4_CATALOG[grant.entity].label} · {SCOPE_LABELS[grant.scope]}{grant.field ? ` · ${V4_CATALOG[grant.entity].fields?.[grant.field]}` : ""}{V4_CATALOG[grant.entity].module === "contracting" && !archiveOperations.has(grant.operation) ? grant.archiveReview === undefined ? " · لم تُربط بجيل تشغيل" : ` · جيل المنحة ${grant.archiveReview}` : ""}</li>)}</ul> : <p className="mt-1 text-muted-foreground">لا شيء</p>}</div>;
}
