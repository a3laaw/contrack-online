"use client";

/**
 * شاشة الإعدادات — الجولة R1: التوزيع على نمط Odoo طبق الأصل (هيكل فقط بلا حفظ ولا schema).
 *   - صف «الإعدادات العامة» (وحدة settings): الشريط الجانبي (يمين RTL) بمجالاته
 *     الأربعة (عام · المستخدمون · البيانات · المطور)؛ المجالان غير الجاهزين
 *     (الموارد البشرية · المخازن والمشتريات) مخفيان بخاصية hidden حتى تجهزا.
 *   - لوحات الوحدات المنتقلة: المجال ذو الوحدة المالكة (المحاسبة/العقود والمقاولات/
 *     العمليات) يُعرض لوحته وحدها كقسم «الإعدادات» داخل شريط وحدته — بلا شريط
 *     جانبي ولا بحث، ببنية الأقسام نفسها.
 *   - خانة البحث في رأس صف «الإعدادات العامة» تطابق العنوان والوصف والكلمات
 *     المفتاحية متجاهلة التشكيل والهمزات (settings-catalog.ts).
 *   - شريط حفظ/تجاهل ثابت أسفل الصفحة، والجولة R2 توحّد الحفظ فيه لكل لوحات
 *     الإعدادات: مسودة /api/settings (تجميع الحقول المتغيرة عبر settings-diff.ts)
 *     ومسودة قواعد الترحيل ومسودة جدول الزيارات ترفع للشريط نفسه (save-hub.ts)،
 *     و«حفظ» يوزّع على نقطة نهاية كل لوحة كما هي حرفيًا بندًا بندًا، و«تجاهل»
 *     يصفّر المسودات الثلاث، والحفظ معطّل بلا تغييرات، وتنبيه الخروج بتغيير غير
 *     محفوظ (beforeunload + حارس تنقل الشل onDirtyChange) على المجموع الموحد.
 *   - الروابط المباشرة القديمة (initialSection من الشل) تظل تعمل وتحوّل للمكان
 *     الجديد عبر resolveDomainFromLegacySection — وقيمة section قد تكون معرف مجال
 *     صريح (accounting/contracts/operations) لأقسام الوحدات الجديدة.
 * كل الأسلاك القائمة محفوظة حرفيًا: /api/settings (الحفظ الدفعي بنفس شكل
 * الـpayload حقليًا) · /api/payment-methods · /api/visits/* · /api/posting-rules ·
 * /api/auth/credentials · /api/feature-flags — الجرد الحرفي في
 * docs/proposals/settings-s1-map.md، وتوقيت استعلامي اللوحتين الموحدتين يطابق
 * ظهور مربعيهما كما كان قبل R2 (كان الاستعلام يشتغل عند تركيب التاب).
 */

import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { ApiError, apiGet, apiPut } from "./api";
import type { PaymentMethodsResponse, SettingsResponse, User } from "./contrack-types";
import { errMessage } from "./contrack-types";
import {
  type SettingsBoxDef,
  type SettingsDomainId,
  type SettingsRoles,
  SETTINGS_DOMAINS,
  moduleSettingsPanel,
  resolveDomainFromLegacySection,
  searchSettingsCatalog,
  visibleDomains,
} from "./settings/settings-catalog";
import { collectChangedFields } from "./settings/settings-diff";
import {
  buildUnifiedSaveState,
  isVisitsConfigValid,
  SAVE_FAIL_TITLES,
  SAVE_PANEL_IDS,
  postingDraftFromData,
  postingRulesChangedCount,
  postingRulesPayload,
  visitsConfigChangedCount,
  visitsDraftFromData,
  type PostingRuleDraft,
  type VisitsConfigDraft,
} from "./settings/save-hub";
import {
  SettingsBoxShell,
  SettingsSaveBar,
  SettingsSearchBar,
  SettingsSearchResults,
  SettingsSidebar,
} from "./settings/settings-parts";
import { navModuleLabel } from "./nav-structure";
import { CompanyIdentityCard, EvmThresholdsCard, FinancialSettingsCard, PaymentMethodsCard } from "./settings/company-tab";
import { PrintIdentityCard } from "./settings/appearance-tab";
import { AutoBackupCard } from "./settings/backup-tab";
import { PasswordChangeCard } from "./settings/security-tab";
import { CompaniesTab } from "./settings/companies-tab";
import { VisitsTab, type VisitConfigDTO } from "./settings/visits-tab";
import { PostingRulesTab, type PostingRulesResponse } from "./settings/posting-rules-tab";
import { DeveloperTab } from "./settings/developer-tab";
import type { SettingsFormDTO } from "./settings/shared";

interface SettingsViewProps {
  user: User;
  onAuthError: () => void;
  /** القسم المبدئي من القائمة الجانبية (قيمة الشل القديمة: company/appearance/…) — تحوّل للمجال الجديد */
  initialSection?: string;
  /** رفع حالة «تغييرات غير محفوظة» إلى الشل — لتنبيه الخروج عند مغادرة الإعدادات */
  onDirtyChange?: (dirty: boolean) => void;
  /** فتح شاشة إدارة البيانات المستقلة — مربع data.management */
  onOpenDataManagement?: () => void;
  /** فتح شاشة المستخدمين المستقلة — مربع users.management */
  onOpenUsers?: () => void;
  /** فتح قسم الإعدادات داخل الوحدة المالكة — نتيجة البحث الموحد لمربع منتقل (R1) */
  onOpenModuleSettings?: (domainId: SettingsDomainId, focusBox?: string) => void;
  /** مفتاح مربع يُفتح ويُمرَّر إليه بعد الانتقال (رابط عميق داخلي — R1) */
  focusBox?: string;
  /** استهلاك قيمة focusBox بعد تبنيها — نمط presetQ المعتاد */
  onConsumeFocusBox?: () => void;
}

export function SettingsView({
  user,
  onAuthError,
  initialSection,
  onDirtyChange,
  onOpenDataManagement,
  onOpenUsers,
  onOpenModuleSettings,
  focusBox,
  onConsumeFocusBox,
}: SettingsViewProps) {
  const { toast } = useToast();
  const qc = useQueryClient();
  // is_admin() المكتبية تشمل المدير والمطور — وis_developer للمطور وحده
  const manager = user.role === "admin" || user.role === "developer";
  const isDeveloper = user.role === "developer";
  const roles: SettingsRoles = React.useMemo(() => ({ manager, developer: isDeveloper }), [manager, isDeveloper]);

  // ===== الكتالوج: المجالات المرئية + المجال النشط + البحث =====
  const groups = React.useMemo(() => visibleDomains(roles), [roles]);

  const [domain, setDomain] = React.useState<SettingsDomainId>(() =>
    resolveDomainFromLegacySection(initialSection, roles)
  );
  React.useEffect(() => {
    setDomain(resolveDomainFromLegacySection(initialSection, roles));
  }, [initialSection, roles]);

  // R1 — وضع لوحة الوحدة: المجال النشط ذو وحدة مالكة (المحاسبة/العقود/العمليات)
  // يُعرض لوحته وحدها كقسم «الإعدادات» داخل وحدته — بلا شريط جانبي ولا بحث،
  // والمجالات العامة تبقى صف «الإعدادات العامة» بشريطها الجانبي كاملًا.
  const domainDef = React.useMemo(() => SETTINGS_DOMAINS.find((d) => d.id === domain) ?? null, [domain]);
  const ownerModule = domainDef?.ownerModule ?? null;
  const modulePanel = React.useMemo(
    () => (ownerModule ? moduleSettingsPanel(domain, roles) : null),
    [ownerModule, domain, roles]
  );
  const isModulePanel = !!ownerModule && !!modulePanel;

  const [query, setQuery] = React.useState("");
  const searching = query.trim().length > 0;
  const searchGroups = React.useMemo(() => searchSettingsCatalog(query, roles), [query, roles]);
  const searchCount = React.useMemo(() => searchGroups.reduce((n, g) => n + g.hits.length, 0), [searchGroups]);
  const resultCounts = React.useMemo(() => {
    const m = new Map<string, number>();
    for (const g of searchGroups) m.set(g.domain.id, g.hits.length);
    return m;
  }, [searchGroups]);

  const activeGroup = groups.find((g) => g.domain.id === domain) ?? groups[0] ?? null;
  // المجموعة المعروضة: لوحة الوحدة المنتقلة أو مجال صف الإعدادات العامة
  const shownGroup = isModulePanel ? modulePanel : activeGroup;

  // أقسام المجال النشط — تجميع المربعات حسب section بترتيب الكتالوج
  const activeSections = React.useMemo(() => {
    if (!shownGroup) return [];
    const order: string[] = [];
    const map = new Map<string, SettingsBoxDef[]>();
    for (const b of shownGroup.boxes) {
      if (!map.has(b.section)) {
        map.set(b.section, []);
        order.push(b.section);
      }
      map.get(b.section)!.push(b);
    }
    return order.map((title) => ({ title, boxes: map.get(title)! }));
  }, [shownGroup]);

  // ===== نموذج /api/settings — نفس المسار والاستعلام كما كان حرفيًا =====
  const settingsQuery = useQuery<SettingsResponse>({
    queryKey: ["settings"],
    queryFn: () => apiGet<SettingsResponse>("/api/settings"),
    enabled: manager,
  });

  const methodsQuery = useQuery<PaymentMethodsResponse>({
    queryKey: ["payment-methods"],
    queryFn: () => apiGet<PaymentMethodsResponse>("/api/payment-methods"),
    enabled: manager,
  });

  // ===== R2 — استعلاما لوحتي المسودة الموحدة بتوقيت ظهور مربعيهما كما كان قبل التوحيد =====
  // قبل R2 كان كل تاب يشغل استعلامه عند تركيبه داخل مربعه — فالتفعيل هنا بحساب ظهور
  // المربع نفسه (المحتوى لا يُرسم أثناء البحث في صف الإعدادات العامة).
  const panelsRendered = isModulePanel || !searching;
  const postingBoxShown = panelsRendered && !!shownGroup?.boxes.some((b) => b.key === "accounting.posting-rules");
  const visitsBoxShown = panelsRendered && !!shownGroup?.boxes.some((b) => b.key === "operations.visits");

  const postingRulesQuery = useQuery<PostingRulesResponse>({
    queryKey: ["posting-rules"],
    queryFn: () => apiGet<PostingRulesResponse>("/api/posting-rules"),
    enabled: manager && postingBoxShown,
  });

  const visitsConfigQuery = useQuery<VisitConfigDTO>({
    queryKey: ["visits-config"],
    queryFn: () => apiGet<VisitConfigDTO>("/api/visits/config"),
    enabled: manager && visitsBoxShown,
  });

  const [form, setForm] = React.useState<SettingsFormDTO | null>(null);
  React.useEffect(() => {
    if (settingsQuery.data?.settings) setForm(settingsQuery.data.settings as SettingsFormDTO);
  }, [settingsQuery.data]);

  const original = settingsQuery.data?.settings as SettingsFormDTO | undefined;
  // الحفظ الدفعي — تجميع الحقول المتغيرة فقط، لا إرسال غير المتغير (settings-diff)
  const changed = React.useMemo(
    () => (form && original ? collectChangedFields(original, form) : {}),
    [form, original]
  );
  const changedCount = Object.keys(changed).length;

  // ===== R2 — مسودتا لوحتي قواعد الترحيل وجدول الزيارات مرفوعتان للشريط الموحد =====
  const [postingDraft, setPostingDraft] = React.useState<Record<string, PostingRuleDraft>>({});
  const [visitsDraft, setVisitsDraft] = React.useState<VisitsConfigDraft | null>(null);

  // تهيئة المسودة من بيانات الخادم عند وصولها أو تحديثها — وتُحترم التعديلات غير
  // المحفوظة فلا تُستبدل صامتةً (الشريط الموحد يجعل المسودة حيّة عبر التنقل بين
  // اللوحات، والتجاهل وحده يصفّرها، والحفظ يُعيد مزامنتها مع الخادم عبر الإبطال)
  React.useEffect(() => {
    const data = postingRulesQuery.data;
    if (!data?.rules) return;
    setPostingDraft((prev) =>
      postingRulesChangedCount(data.rules, prev) > 0 ? prev : postingDraftFromData(data.rules)
    );
  }, [postingRulesQuery.data]);

  React.useEffect(() => {
    const cfg = visitsConfigQuery.data;
    if (!cfg) return;
    setVisitsDraft((prev) =>
      visitsConfigChangedCount(cfg, prev) > 0 ? prev : visitsDraftFromData(cfg)
    );
  }, [visitsConfigQuery.data]);

  // إسهامات اللوحات الثلاث في الشريط الموحد — عدّاد واحد وخطة توزيع واحدة (save-hub)
  const unified = React.useMemo(
    () =>
      buildUnifiedSaveState([
        {
          id: SAVE_PANEL_IDS.settings,
          ready: !!form,
          changedCount,
          payload: changed,
        },
        {
          id: SAVE_PANEL_IDS.postingRules,
          ready: !!postingRulesQuery.data?.rules,
          changedCount: postingRulesChangedCount(postingRulesQuery.data?.rules, postingDraft),
          payload: postingRulesPayload(postingDraft),
        },
        {
          id: SAVE_PANEL_IDS.visitsConfig,
          ready: !!visitsDraft && isVisitsConfigValid(visitsDraft),
          changedCount: visitsConfigChangedCount(visitsConfigQuery.data, visitsDraft),
          payload: visitsDraft,
        },
      ]),
    [form, changed, changedCount, postingRulesQuery.data, postingDraft, visitsConfigQuery.data, visitsDraft]
  );
  const dirty = unified.dirty;

  // رفع حالة الاتساخ للشل + تنبيه الخروج بتغيير غير محفوظ (إغلاق/تحديث الصفحة)
  React.useEffect(() => {
    onDirtyChange?.(dirty);
    return () => onDirtyChange?.(false);
  }, [dirty, onDirtyChange]);
  React.useEffect(() => {
    if (!dirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);

  const fail = React.useCallback(
    (e: unknown, title: string) => {
      if (e instanceof ApiError && e.status === 401) onAuthError();
      toast({ variant: "destructive", title, description: errMessage(e) });
    },
    [onAuthError, toast]
  );

  // نفس المسار ونفس شكل الـpayload — جزئي من نفس الـDTO (الخادم يعالج الحقليًا)
  // R2: الحفظ الموحد — تنفيذ خطة الشريط بندًا بندًا: كل لوحة تُرسل لنقطة نهايتها
  // كما هي حرفيًا (نفس الجسم الذي كان يرسله زرها الخاص)، وفشل لوحة لا يمنع البقية،
  // والتغذية الراجعة موحدة النمط «تم الحفظ — N حقل» بمجموع المحفوظ فعلاً
  const [saving, setSaving] = React.useState(false);

  const saveAll = React.useCallback(async () => {
    if (unified.plan.length === 0 || saving) return;
    setSaving(true);
    let savedFields = 0;
    try {
      for (const entry of unified.plan) {
        try {
          await apiPut(entry.endpoint, entry.payload);
          savedFields += entry.changedCount;
          // إبطال استعلام اللوحة المحفوظة — نفس ما كان يفعله مسار كل لوحة قبل التوحيد
          if (entry.id === SAVE_PANEL_IDS.settings) {
            qc.invalidateQueries({ queryKey: ["settings"] });
          } else if (entry.id === SAVE_PANEL_IDS.postingRules) {
            qc.invalidateQueries({ queryKey: ["posting-rules"] });
          } else {
            qc.invalidateQueries({ queryKey: ["visits-config"] });
            qc.invalidateQueries({ queryKey: ["visits"] });
          }
        } catch (e) {
          fail(e, SAVE_FAIL_TITLES[entry.id]);
        }
      }
    } finally {
      setSaving(false);
    }
    if (savedFields > 0) {
      toast({ title: "تم الحفظ", description: `حُفظت الإعدادات — ${savedFields} حقل` });
    }
  }, [unified.plan, saving, qc, fail, toast]);

  const upd = React.useCallback(
    (patch: Partial<SettingsFormDTO>) => setForm((f) => (f ? { ...f, ...patch } : f)),
    []
  );

  const discard = React.useCallback(() => {
    // R2 — التجاهل يصفّر مسودات اللوحات الثلاث: النموذج ولوحة القواعد ولوحة الزيارات
    if (original) setForm(original);
    setPostingDraft(postingDraftFromData(postingRulesQuery.data?.rules));
    setVisitsDraft(visitsDraftFromData(visitsConfigQuery.data));
  }, [original, postingRulesQuery.data, visitsConfigQuery.data]);

  const formReady = manager && !settingsQuery.isLoading && !!form;
  const formError = manager && settingsQuery.isError;

  const openLink = React.useCallback(
    (view: string, section?: string) => {
      if (view === "data-mgmt") onOpenDataManagement?.();
      else if (view === "users") onOpenUsers?.();
      else if (section) setDomain(resolveDomainFromLegacySection(section, roles));
    },
    [onOpenDataManagement, onOpenUsers, roles]
  );

  // ===== الرابط العميق الداخلي من البحث الموحد (R1) =====
  const [focusKey, setFocusKey] = React.useState<string | null>(null);

  // نتيجة بحث مربع منقول — قسم الإعدادات داخل الوحدة المالكة ويُفتح المربع نفسه
  const openSearchBox = React.useCallback(
    (box: SettingsBoxDef) => {
      const def = SETTINGS_DOMAINS.find((d) => d.id === box.domain);
      if (def?.ownerModule) {
        onOpenModuleSettings?.(box.domain, box.key);
      } else {
        setDomain(box.domain);
        setQuery("");
        setFocusKey(box.key);
      }
    },
    [onOpenModuleSettings]
  );

  // رابط عميق من الشل — تُستهلك قيمة focusBox بعد تبنيها (نمط presetQ المعتاد)
  React.useEffect(() => {
    if (focusBox) {
      setFocusKey(focusBox);
      onConsumeFocusBox?.();
    }
  }, [focusBox, onConsumeFocusBox]);

  // تمرير إلى المربع المفتوح وتظليله مؤقتًا بعد الرسم
  React.useEffect(() => {
    if (!focusKey) return;
    const scroll = window.setTimeout(() => {
      document.getElementById(`settings-box-${focusKey}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 80);
    const clear = window.setTimeout(() => setFocusKey(null), 2200);
    return () => {
      window.clearTimeout(scroll);
      window.clearTimeout(clear);
    };
  }, [focusKey]);

  // ===== محتوى المربع — المكوّن المنقول حرفيًا حسب مفتاح الكتالوج =====
  const renderBoxContent = (box: SettingsBoxDef): React.ReactNode => {
    const formBox = <BoxSkeleton />;
    switch (box.key) {
      case "general.company-identity":
        return formError ? <FormErrorCard error={settingsQuery.error} /> : formReady ? <CompanyIdentityCard form={form!} upd={upd} /> : formBox;
      case "general.print-identity":
        return <PrintIdentityCard />;
      case "accounting.financial":
        return formError ? <FormErrorCard error={settingsQuery.error} /> : formReady ? <FinancialSettingsCard form={form!} upd={upd} methodsQuery={methodsQuery} /> : formBox;
      case "accounting.payment-methods":
        return <PaymentMethodsCard methodsQuery={methodsQuery} onAuthError={onAuthError} />;
      case "accounting.posting-rules":
        return (
          <PostingRulesTab
            isDeveloper={isDeveloper}
            data={postingRulesQuery.data}
            isLoading={postingRulesQuery.isLoading}
            isError={postingRulesQuery.isError}
            error={postingRulesQuery.error}
            onRefresh={() => postingRulesQuery.refetch()}
            refreshing={postingRulesQuery.isFetching}
            draft={postingDraft}
            onDraftChange={setPostingDraft}
          />
        );
      case "contracts.evm":
        return formError ? <FormErrorCard error={settingsQuery.error} /> : formReady ? <EvmThresholdsCard form={form!} upd={upd} /> : formBox;
      case "operations.visits":
        return (
          <VisitsTab
            onAuthError={onAuthError}
            configData={visitsConfigQuery.data}
            configLoading={visitsConfigQuery.isLoading}
            configError={visitsConfigQuery.error}
            cfgDraft={visitsDraft}
            onCfgDraftChange={setVisitsDraft}
          />
        );
      case "users.password":
        return <PasswordChangeCard onAuthError={onAuthError} />;
      case "data.auto-backup":
        return formError ? <FormErrorCard error={settingsQuery.error} /> : formReady ? <AutoBackupCard form={form!} upd={upd} /> : formBox;
      case "developer.companies":
        return <CompaniesTab />;
      case "developer.tools":
        return <DeveloperTab onAuthError={onAuthError} />;
      default:
        return null;
    }
  };

  return (
    <div className="space-y-4 pb-4">
      {isModulePanel && modulePanel ? (
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-lg font-bold whitespace-nowrap">إعدادات {modulePanel.domain.label}</h1>
          <span className="hidden xl:inline text-xs text-muted-foreground">
            قسم «الإعدادات» داخل وحدة {navModuleLabel(ownerModule!)} على نمط Odoo — والحفظ الدفعي بالشريط الثابت
          </span>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-lg font-bold whitespace-nowrap">الإعدادات العامة</h1>
          <span className="hidden xl:inline text-xs text-muted-foreground">
            عام والمستخدمون والبيانات والمطور — وإعدادات المحاسبة والعقود والعمليات داخل وحداتها على نمط Odoo
          </span>
        </div>
      )}

      {/* البحث في الإعدادات — رأس صف «الإعدادات العامة» وحده؛ لوحات الوحدات بلا بحث */}
      {!isModulePanel && <SettingsSearchBar query={query} onQueryChange={setQuery} resultCount={searchCount} />}

      {!isModulePanel && searching ? (
        <SettingsSearchResults groups={searchGroups} query={query} onOpenLink={openLink} onOpenBox={openSearchBox} focusedBox={focusKey} />
      ) : isModulePanel && modulePanel ? (
        // لوحة الوحدة المنتقلة — أقسام مجالها بترتيب الكتالوج وبنيتها نفسها
        <div className="space-y-5">
          {activeSections.map((s) => (
            <div key={s.title} className="space-y-2.5">
              <h2 className="text-xs font-bold uppercase tracking-wide text-muted-foreground">{s.title}</h2>
              <div className="space-y-3">
                {s.boxes.map((box) => (
                  <SettingsBoxShell key={box.key} box={box} onOpenLink={openLink} focused={focusKey === box.key}>
                    {renderBoxContent(box)}
                  </SettingsBoxShell>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
          {/* الشريط الجانبي يمين RTL — أول عنصر في flex-row داخل dir=rtl */}
          <SettingsSidebar groups={groups} activeId={domain} onSelect={(id) => setDomain(id as SettingsDomainId)} />
          <div className="min-w-0 flex-1 space-y-5">
            {activeGroup && activeGroup.empty ? (
              <div className="rounded-xl border border-dashed p-8 text-center">
                <p className="text-sm font-bold">{activeGroup.domain.label}</p>
                <p className="mt-1 text-xs text-muted-foreground">{activeGroup.domain.description}</p>
                <Badge variant="outline" className="mt-3">قريبًا</Badge>
              </div>
            ) : (
              activeSections.map((s) => (
                <div key={s.title} className="space-y-2.5">
                  <h2 className="text-xs font-bold uppercase tracking-wide text-muted-foreground">{s.title}</h2>
                  <div className="space-y-3">
                    {s.boxes.map((box) => (
                      <SettingsBoxShell key={box.key} box={box} onOpenLink={openLink} focused={focusKey === box.key}>
                        {renderBoxContent(box)}
                      </SettingsBoxShell>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* شريط الحفظ/تجاهل الثابت الموحد — R2: مسودات اللوحات الثلاث فيه، والحفظ يوزّع
          على نقطة نهاية كل لوحة كما هي (settings/posting-rules/visits/config) */}
      <SettingsSaveBar
        dirty={unified.dirty}
        changedCount={unified.changedCount}
        savable={unified.savable}
        onSave={() => saveAll()}
        onDiscard={discard}
        pending={saving}
      />
    </div>
  );
}

// ==================== حالات التحميل والخطأ لكروت النموذج ====================

function BoxSkeleton() {
  return (
    <div className="space-y-2">
      <Skeleton className="h-5 w-40" />
      <Skeleton className="h-28 rounded-lg" />
    </div>
  );
}

function FormErrorCard({ error }: { error: unknown }) {
  return (
    <Card className="border-status-danger/40">
      <CardContent className="p-6 text-center text-sm text-muted-foreground">{errMessage(error)}</CardContent>
    </Card>
  );
}
