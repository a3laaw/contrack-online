"use client";

import { useState } from "react";
import { ArrowRight, CopyPlus, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { BUNDLE_LEVELS, BUNDLE_MODULES, LEVEL_LABELS, MODULE_LABELS, MODULE_STATE_LABELS, selectableLevels } from "@/lib/permissions-v4-bundles";
import type { BundleModule, ModuleState } from "@/lib/permissions-v4-bundles";
import { bundleGrants, PLANNER_LIMITATIONS, V4_CATALOG } from "@/lib/permissions-v4-catalog";
import { diffGrants, grantId, OPERATIONS, OPERATION_LABELS, SCOPE_LABELS } from "@/lib/permissions-v4-policy";
import type { Grant, Operation, Scope } from "@/lib/permissions-v4-policy";

const select = "min-w-0 max-w-full rounded-md border border-input bg-background px-2 py-2 text-sm text-foreground";
const active = (state: ModuleState) => state === "core" || state === "active";
const archiveOperations = new Set<Operation>(["read", "print", "export"]);
const sameAction = (grant: Grant, entity: string, operation: Operation, field?: string) => grant.entity === entity && grant.operation === operation && grant.field === field;
const accountant = () => bundleGrants("accounting", "operator");

export function CustomRolePlanner({ companyName, states, onBack }: {
  companyName: string; states: Record<BundleModule, ModuleState>; onBack: () => void;
}) {
  const [mode, setMode] = useState<"empty" | "copy" | null>(null);
  const [name, setName] = useState("");
  const [code, setCode] = useState<BundleModule>("accounting");
  const [grants, setGrants] = useState<Grant[]>([]);
  const [review, setReview] = useState(false);
  const [levels, setLevels] = useState<Partial<Record<BundleModule, string>>>({});
  const state = states[code];
  const selectedLevel = levels[code] ?? "none";
  const entities = Object.entries(V4_CATALOG).filter(([, entity]) => entity.module === code);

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
      setGrants(previous => [...previous.filter(grant => V4_CATALOG[grant.entity]?.module !== code), ...bundleGrants(code, level)]);
    }
    setLevels(previous => ({ ...previous, [code]: next }));
    setReview(false);
  }
  function setGrant(entity: string, operation: Operation, scope: Scope | undefined, field?: string) {
    setGrants(previous => {
      const rest = previous.filter(grant => !sameAction(grant, entity, operation, field)
        && !(field === undefined && grant.entity === entity && grant.operation === operation && grant.field !== undefined));
      return scope === undefined ? rest : [...rest, { entity, operation, scope, ...(field ? { field } : {}) }];
    });
    setReview(false);
  }
  const delta = diffGrants(mode === "copy" ? accountant() : [], grants);
  return <section dir="rtl" className="mx-auto max-w-5xl space-y-4 pb-8" aria-label="محرر الدور المخصص">
    <Button variant="ghost" size="sm" onClick={onBack}><ArrowRight className="size-4" /> مراجعة الصلاحيات</Button>
    <header className="space-y-2"><Badge variant="secondary">تجربة · لا تنشر أدواراً</Badge><h1 className="text-2xl font-bold sm:text-3xl">{mode === "copy" ? "محاسب + صلاحية إضافية" : mode === "empty" ? "إنشاء دور لمهنة جديدة" : "الأدوار المخصصة"}</h1><p className="text-sm text-muted-foreground">{companyName} · اختر طريقة إعداد مسودة الدور.</p></header>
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
                  return <label key={`${field}-${op}`} className="flex items-center gap-2 p-1 text-xs"><input type="checkbox" checked={Boolean(value)} disabled={!scope || !canEdit || (!active(state) && !archiveOperations.has(op))} onChange={event => setGrant(id, op, event.target.checked ? scope : undefined, field)} />{OPERATION_LABELS[op]} {label}</label>;
                }))}
              </fieldset>}
            </div>;
          })}
        </div>
      </Card>
      <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs text-muted-foreground">المسودة لا تعطي صلاحية لأي مستخدم.</p><div className="flex flex-wrap gap-2"><Button variant="outline" onClick={() => { setMode(null); setName(""); setGrants([]); setLevels({}); setCode("accounting"); setReview(false); }}>استبعاد المسودة</Button><Button id="custom-role-review" disabled={!name.trim()} onClick={() => setReview(!review)}>{review ? "رجوع للتعديل" : "معاينة قبل النشر"}</Button></div></div>
      {review && <Card className="gap-2 p-4" aria-label="معاينة الدور"><Badge variant="secondary" className="w-fit">لم يُعيّن لأحد</Badge><h2 className="text-lg font-bold">معاينة: {name.trim()}</h2>
        <div className="grid gap-3 sm:grid-cols-2"><RoleChanges title="سيُضاف" grants={delta.added} /><RoleChanges title="سيُزال" grants={delta.removed} /></div>
        <RoleChanges title="كل المنح المقترحة" grants={grants} />
        <p className="rounded-md border bg-muted p-3 text-sm">النشر والتعيين غير متاحين في دفعة المراجعة. لا تسري أي منحة على حساب فعلي.</p>
      </Card>}
    </>}
  </section>;
}

function RoleChanges({ title, grants }: { title: string; grants: Grant[] }) {
  return <div className="rounded-md border p-3 text-sm"><h3 className="font-semibold">{title}</h3>{grants.length ? <ul className="mt-2 space-y-1">{grants.map(grant => <li key={grantId(grant)}>{OPERATION_LABELS[grant.operation]} · {V4_CATALOG[grant.entity].label} · {SCOPE_LABELS[grant.scope]}{grant.field ? ` · ${V4_CATALOG[grant.entity].fields?.[grant.field]}` : ""}</li>)}</ul> : <p className="mt-1 text-muted-foreground">لا شيء</p>}</div>;
}
