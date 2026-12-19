"use client";

import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ArrowRight, ShieldCheck, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { BUNDLE_LEVELS, BUNDLE_MODULES, LEVEL_LABELS, MODULE_LABELS, MODULE_STATE_LABELS, legacyModuleFor, selectableLevels } from "@/lib/permissions-v4-bundles";
import type { BundleLevel, BundleModule, BundleSelections, LegacyGrant, ModuleState } from "@/lib/permissions-v4-bundles";
import { bundleGrants, PLANNER_LIMITATIONS, V4_CATALOG } from "@/lib/permissions-v4-catalog";
import type { computePermissionsComparison, DeltaOutcome } from "@/lib/permissions-v4-compare";
import { grantId, OPERATION_LABELS, SCOPE_LABELS } from "@/lib/permissions-v4-policy";
import { CustomRolePlanner } from "./CustomRolePlanner";
import { CrmPilotMemberships } from "./CrmPilotMemberships";
import { apiGet, ApiError } from "./api";
import { errMessage, ROLE_LABEL } from "./contrack-types";
import type { UserListItem } from "./contrack-types";

export type ComparisonData = {
  company: { id: number; name: string }; user: { id: number; username: string; active: boolean; role: string };
  states: Record<BundleModule, ModuleState>; legacy: LegacyGrant[]; localRolePilot?: boolean; localCrmMemberships?: boolean;
  comparison?: ReturnType<typeof computePermissionsComparison>;
};
const selectClass = "min-w-0 max-w-full rounded-md border border-input bg-background px-2 py-2 text-sm text-foreground";

export function PermissionsComparison({ initial, users, companyId, initialModule, onBack, onAuthError }: {
  initial: number; users: UserListItem[]; companyId: number; initialModule?: BundleModule; onBack: () => void; onAuthError: () => void;
}) {
  const [target, setTarget] = useState(initial);
  const [filter, setFilter] = useState<BundleModule | undefined>(initialModule);
  const [showRoles, setShowRoles] = useState(false);
  const [showCrmMemberships, setShowCrmMemberships] = useState(false);
  const query = useQuery({
    queryKey: ["permissions-v4-preview", companyId, target],
    queryFn: async () => {
      try { return await apiGet<ComparisonData>(`/api/permissions-v4/${target}`); }
      catch (error) { if (error instanceof ApiError && error.status === 401) onAuthError(); throw error; }
    },
    staleTime: 0, retry: false,
  });
  if (showRoles && query.data) return <CustomRolePlanner companyId={query.data.company.id} companyName={query.data.company.name} states={query.data.states} pilot={query.data.localRolePilot === true} onBack={() => setShowRoles(false)} />;
  if (showCrmMemberships && query.data?.localCrmMemberships) return <CrmPilotMemberships companyId={query.data.company.id} onBack={() => setShowCrmMemberships(false)} />;
  return <section dir="rtl" className="mx-auto max-w-5xl space-y-4 pb-8" aria-label="مراجعة صلاحيات المستخدم">
    <div className="flex flex-wrap justify-between gap-2">
      <Button variant="ghost" size="sm" onClick={onBack}><ArrowRight className="size-4" /> المستخدمون</Button>
      <div className="flex flex-wrap gap-2">
        {query.data?.localCrmMemberships && <Button variant="outline" id="crm-pilot-memberships" size="sm" onClick={() => setShowCrmMemberships(true)}>حسابات تجربة فرص البيع</Button>}
        <Button variant="outline" id="custom-role-planner" size="sm" onClick={() => setShowRoles(true)} disabled={!query.data}>الأدوار المخصصة · تجربة</Button>
      </div>
    </div>
    <header className="space-y-2">
      <Badge variant="secondary"><ShieldCheck className="size-3" /> مراجعة فقط</Badge>
      <h1 className="text-2xl font-bold sm:text-3xl">صلاحيات المستخدم</h1>
      <p className="text-sm text-muted-foreground">قارن إعدادات هذا المستخدم بالمجموعات المقترحة. لا يُحفظ أي تعديل من هذه الشاشة.</p>
    </header>
    <div className="grid gap-2 sm:grid-cols-2">
      <Card className="gap-1 p-3"><span className="text-xs text-muted-foreground">الشركة</span><span className="font-medium">{query.data?.company.name ?? "…"}</span></Card>
      <Card className="gap-1 p-3"><label className="text-xs text-muted-foreground" htmlFor="permissions-target">المستخدم</label><select id="permissions-target" className={selectClass} value={target} onChange={event => setTarget(Number(event.target.value))}>
        {users.map(user => <option key={user.id} value={user.id}>{user.fullName || user.username} · {ROLE_LABEL[user.role] || user.role}</option>)}
      </select></Card>
    </div>
    {query.isPending && <p role="status" className="text-sm text-muted-foreground">تحميل الصلاحيات…</p>}
    {query.isError && <p role="alert" className="rounded-md border border-destructive p-3 text-sm">{errMessage(query.error)}</p>}
    {filter && <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-card p-3 text-sm" role="status">
      <span>عرض موديول: <strong>{MODULE_LABELS[filter]}</strong></span>
      <Button id="permissions-clear-module-filter" variant="outline" size="sm" onClick={() => setFilter(undefined)}>عرض كل الموديولات</Button>
    </div>}
    {query.data && <ComparisonBody key={`${query.data.company.id}:${query.data.user.id}`} data={query.data} filter={filter} refresh={() => { void query.refetch(); }} updating={query.isFetching} />}
  </section>;
}

function ComparisonBody({ data, filter, refresh, updating }: { data: ComparisonData; filter?: BundleModule; refresh: () => void; updating: boolean }) {
  const [draft, setDraft] = useState<BundleSelections>({});
  const [review, setReview] = useState(false);
  const [adding, setAdding] = useState(false);
  const [highlight, setHighlight] = useState<BundleModule>();
  const reviewQuery = useMutation({ mutationFn: async (query: string) => {
    const result = await apiGet<ComparisonData>(`/api/permissions-v4/${data.user.id}?${query}`);
    if (!result.comparison) throw new Error("لم تصل المقارنة من الخادم");
    return { query, comparison: result.comparison };
  } });
  const protectedRole = data.user.role === "admin" || data.user.role === "developer";
  const other = data.legacy.filter(grant => !legacyModuleFor(grant.key) && (grant.allowed || grant.explicit !== null));
  const configured = (module: BundleModule) => data.legacy.filter(grant => legacyModuleFor(grant.key) === module && (grant.allowed || grant.explicit !== null));
  const selected = (module: BundleModule) => draft[module] && selectableLevels(data.states[module]).includes(draft[module]) ? draft[module] : undefined;
  const visibleModules = filter ? [filter] : BUNDLE_MODULES;
  const activeChoices = visibleModules.filter(code => selected(code) !== undefined);
  const addable = visibleModules.filter(code => selectableLevels(data.states[code]).length > 1 && !selected(code));
  const reviewParams = new URLSearchParams();
  for (const code of activeChoices) reviewParams.append("group", `${code}:${selected(code)}`);
  const reviewKey = reviewParams.toString();
  const serverComparison = reviewQuery.data?.query === reviewKey ? reviewQuery.data.comparison : undefined;
  function change(module: BundleModule, level: BundleLevel | undefined) {
    setDraft(previous => ({ ...previous, [module]: level })); setReview(false);
  }
  return <>
    {protectedRole && <p className="rounded-md border bg-muted p-3 text-sm">دور محمي. يُعرض للمراجعة ولا يتحول تلقائياً إلى مدير كل الموديولات.</p>}
    {!data.user.active && <p className="rounded-md border bg-muted p-3 text-sm">الحساب معطّل. الإعدادات معروضة كما هي، ولا تمنحه وصولاً.</p>}
    <Card className="gap-0 p-3 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
        <h2 className="text-lg font-bold">الموديولات</h2>
        <Button size="sm" variant="outline" disabled={protectedRole || !addable.length} aria-expanded={adding} onClick={() => setAdding(!adding)}><Plus className="size-4" /> إضافة صلاحية موديول</Button>
      </div>
      {adding && <div className="mb-3 rounded-md border bg-muted/60 p-3"><label htmlFor="module-to-add" className="block pb-1 text-sm">اختَر موديولاً للمقارنة</label><select id="module-to-add" value="" className={selectClass} onChange={event => {
        const code = addable.find(item => item === event.target.value);
        if (code) { setHighlight(code); setAdding(false); document.getElementById(`bundle-${code}`)?.focus(); }
      }}><option value="" disabled>اختَر الموديول</option>{addable.map(module => <option key={module} value={module}>{MODULE_LABELS[module]}</option>)}</select></div>}
      <div className="divide-y">
        {visibleModules.map(module => {
          const state = data.states[module];
          const choice = selected(module);
          const current = configured(module);
          return <div key={module} className={`py-3 ${highlight === module ? "bg-muted/50" : ""}`}>
            <div className="grid items-start gap-2 sm:grid-cols-[1fr_auto]">
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor={`bundle-${module}`} className="font-semibold">{MODULE_LABELS[module]}</label>
                <Badge variant={state === "core" || state === "active" ? "outline" : "secondary"}>{MODULE_STATE_LABELS[state]}</Badge>
              </div>
              <select id={`bundle-${module}`} className={selectClass} value={choice ?? ""} disabled={protectedRole || state === "inactive"} onChange={event => change(module, BUNDLE_LEVELS.find(level => level === event.target.value))}>
                <option value="">{state === "inactive" ? "غير قابل للمنح" : "اختر مجموعة للمراجعة"}</option>
                {selectableLevels(state).map(level => <option key={level} value={level}>{LEVEL_LABELS[module][BUNDLE_LEVELS.indexOf(level)]}</option>)}
              </select>
            </div>
            <details className="mt-2 text-sm">
              <summary className="w-fit cursor-pointer text-muted-foreground">تفاصيل الحقوق والمصدر</summary>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                <div className="rounded-md border p-3"><h3 className="mb-1 font-semibold">الإعدادات الحالية</h3><LegacyList grants={current} /></div>
                <div className="rounded-md border p-3"><h3 className="mb-1 font-semibold">المجموعة المقترحة</h3>
                  {choice ? <GrantList module={module} level={choice} /> : <p className="text-muted-foreground">لم تُختر مجموعة للمقارنة.</p>}
                  {PLANNER_LIMITATIONS[module] && <p className="mt-2 text-xs text-muted-foreground">{PLANNER_LIMITATIONS[module]}</p>}
                </div>
              </div>
            </details>
          </div>;
        })}
      </div>
    </Card>
    {!filter && <details className="rounded-md border bg-card p-3 text-sm">
      <summary className="cursor-pointer font-semibold">حقوق عامة أو تخصيص قائم ({other.length})</summary>
      <p className="my-2 text-muted-foreground">هذه مفاتيح مشتركة أو لم تُطابق بموديول واحد بعد.</p><LegacyList grants={other} />
    </details>}
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-xs text-muted-foreground">تفعيل الموديول للشركة منفصل عن صلاحية المستخدم.</p>
      <div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" onClick={() => { setReview(false); reviewQuery.reset(); refresh(); }} disabled={updating}>تحديث الوضع الحالي</Button><Button id="permissions-review-toggle" size="sm" disabled={!activeChoices.length || reviewQuery.isPending || updating} onClick={() => {
        if (review) { setReview(false); reviewQuery.reset(); } else { setReview(true); reviewQuery.mutate(reviewKey); }
      }}>{review ? "رجوع للمقارنة" : "مراجعة التغييرات"}</Button></div>
    </div>
    {review && <Card className="gap-3 p-4" aria-label="مراجعة التغييرات">
      <h2 className="text-xl font-bold">راجع أثر التغييرات</h2>
      <p className="text-sm text-muted-foreground">{data.user.username} · {data.company.name}</p>
      <p className="rounded-md border bg-muted p-3 text-sm"><strong>التحويل غير متاح.</strong> المقارنة تشمل العمليات التي وُثّق مسارها فقط. التوسعة أو الفرق غير المحسوم يوقف النقل.</p>
      {reviewQuery.isPending && <p role="status" className="text-sm">جارٍ مراجعة الوضع الحالي على الخادم…</p>}
      {reviewQuery.isError && <p role="alert" className="rounded-md border p-3 text-sm">{errMessage(reviewQuery.error)}</p>}
      {serverComparison?.modules.map(result => <div key={result.code} className="space-y-2 rounded-md border p-3">
        <h3 className="font-semibold">{MODULE_LABELS[result.code]} · {LEVEL_LABELS[result.code][BUNDLE_LEVELS.indexOf(result.level)]}</h3>
        <p className="text-xs text-muted-foreground">{MODULE_STATE_LABELS[result.state]}{result.moduleVersion ? ` · حالة النشاط من لقطة ${new Date(result.moduleVersion).toLocaleString("ar-KW", { timeZone: "Asia/Kuwait" })}` : ""}</p>
        {!result.valid && <p role="alert" className="text-sm">حالة الموديول تغيّرت أثناء المراجعة. حدّث الوضع الحالي واختر من جديد.</p>}
        {result.note && <p className="text-xs text-muted-foreground">{result.note}</p>}
        <div className="grid gap-3 text-sm sm:grid-cols-2">
          <div><h4 className="font-medium">الأثر: من النطاق الحالي إلى المقترح</h4>
            {result.delta.length > 0 ? <ul className="mt-2 space-y-2 text-xs">{result.delta.map(item => <li key={`${item.entity}:${item.operation}`}>
              <span className="font-semibold">{OPERATION_LABELS[item.operation]} {V4_CATALOG[item.entity].label}</span> · {DELTA_LABELS[item.outcome]}<br />
              <span className="text-muted-foreground">الحالي: {item.beforeBlock === "module" ? "محجوب بسبب حالة الموديول" : item.beforeBlock === "legacy-deny" ? "منع صريح" : item.outcome === "unresolved" && !item.before.length ? "غير محسوم" : item.before.map(scope => SCOPE_LABELS[scope]).join("، ") || "بلا وصول"}. المقترح: {item.grantGenerations?.length && !item.after.length ? "كتابة معلّقة حتى مراجعة الجيل" : item.after.map(scope => SCOPE_LABELS[scope]).join("، ") || "بلا منحة"}.</span><br />
              <span className="text-muted-foreground"><bdi>{item.detail}</bdi>{item.explicitDeny ? " · منع صريح قائم، لا يُستبدل تلقائياً" : item.source === "override" ? " · تخصيص صريح" : item.source === "default" ? " · افتراضي الدور" : ""}</span>
              {item.grantGenerations?.map((grant, index) => <div className="text-muted-foreground" key={`${grant.scope}:${grant.field ?? "base"}:${grant.generation ?? "unknown"}:${index}`}>جيل منحة {SCOPE_LABELS[grant.scope]}{grant.field ? ` · ${V4_CATALOG[item.entity].fields?.[grant.field] ?? grant.field}` : ""}: {grant.generation ?? "غير معلوم"}</div>)}
            </li>)}</ul> : <p className="text-xs text-muted-foreground">لم يُثبت أثر على مسار محدد.</p>}
          </div>
          <div><h4 className="font-medium">تخصيص قائم أو غير محسوم</h4><LegacyList grants={result.unverified} /></div>
        </div>
        {result.unresolvedSurfaces?.length > 0 && <details className="mt-3 rounded-md border bg-muted/40 p-3 text-sm">
          <summary className="cursor-pointer font-semibold">مسارات تحتاج تحققاً مستقلاً</summary>
          <ul className="mt-2 space-y-2 text-xs">{result.unresolvedSurfaces.map(surface => <li key={surface.label}>
            <span className="font-medium">{surface.label}</span><p className="text-muted-foreground">{surface.detail}</p>
          </li>)}</ul>
        </details>}
      </div>)}
      {serverComparison && serverComparison.sharedLegacy.length > 0 && <details><summary className="cursor-pointer text-sm">تخصيص مشترك خارج الموديول ({serverComparison.sharedLegacy.length})</summary><LegacyList grants={serverComparison.sharedLegacy} /></details>}
      <p className="text-xs text-muted-foreground">المعاينة لا تعرض محتوى السجلات، ولا تغيّر صلاحيات المستخدم.</p>
    </Card>}
  </>;
}

const DELTA_LABELS: Record<DeltaOutcome, string> = { same: "مطابق في هذا المسار", reduced: "وصول أضيق", expanded: "توسعة تحتاج مراجعة", unresolved: "غير محسوم" };

function LegacyList({ grants }: { grants: LegacyGrant[] }) {
  if (!grants.length) return <p className="text-xs text-muted-foreground">لا مفاتيح مسموحة أو تخصيصات مُسجّلة هنا.</p>;
  return <ul className="space-y-1 py-1 text-xs">{grants.map(grant => <li key={grant.key} className="break-words">
    {grant.label} <span className="text-muted-foreground">· {grant.explicit === false ? "منع صريح مسجّل" : grant.explicit === true ? "منح صريح مسجّل" : grant.source === "protected" ? "دور محمي" : "افتراضي الدور"}{grant.explicit !== null && grant.source === "protected" ? " (الدور المحمي يتجاوز التخصيص الحالي)" : ""}</span>
  </li>)}</ul>;
}

function GrantList({ module, level }: { module: BundleModule; level: BundleLevel }) {
  const grants = bundleGrants(module, level);
  if (!grants.length) return <p className="text-xs text-muted-foreground">{level === "none" ? "بلا وصول من المجموعة المقترحة." : "لا حقوق قابلة للمقارنة إلى أن يثبت نطاق السجل."}</p>;
  return <ul className="space-y-1 py-1 text-xs">{grants.map(grant => <li key={grantId(grant)}>{OPERATION_LABELS[grant.operation]} {V4_CATALOG[grant.entity].label} · {SCOPE_LABELS[grant.scope]}</li>)}</ul>;
}
