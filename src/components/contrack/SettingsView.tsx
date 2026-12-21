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
import { ApiError, apiFetch, apiGet, apiPut } from "./api";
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
  SAVE_ENDPOINTS,
  SAVE_PANEL_IDS,
  editFields,
  resolveFieldEdits,
  resolvePostingEdits,
  postingRulesPayload,
  visitsDraftFromData,
  type FieldEdits,
  type PostingRuleEdits,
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
import { CompanyIdentifiersCard } from "./settings/company-identifiers-card";
import { parseCompanyIdentifiers, type CompanyIdentifiers, type CompanyIdentifiersResponse } from "@/lib/company-profile-identifiers-core";
import { PrintIdentityCard } from "./settings/appearance-tab";
import { AutoBackupCard } from "./settings/backup-tab";
import { PasswordChangeCard } from "./settings/security-tab";
import { CompaniesTab } from "./settings/companies-tab";
import { VisitsTab, type VisitConfigDTO } from "./settings/visits-tab";
import { PostingRulesTab, type PostingRulesResponse } from "./settings/posting-rules-tab";
import { DeveloperTab } from "./settings/developer-tab";
import { CompanyFiscalMonth, CompanyLocalizationCard } from "./settings/company-localization-card";
import { FISCAL_START_MONTH_KEY } from "@/lib/fiscal-calendar";
import { COMPANY_TIME_ZONE_KEY, validateCompanyTimeZone } from "@/lib/company-localization";
import type { CompanySettingsResolved } from "@/lib/settings-store-core";
import type { SettingsFormDTO } from "./settings/shared";

type CompanySettingsResponse = CompanySettingsResolved & { companyId: number; written?: number };

function zoneSource(data: CompanySettingsResponse | undefined) {
  const setting = data?.settings.find((row) => row.key === COMPANY_TIME_ZONE_KEY);
  return typeof setting?.value === "string" ? { timeZone: setting.value, source: setting.source } : null;
}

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

  const companyId = user.companyId ?? 0;
  const companySettingsQueryKey = ["company-settings", companyId] as const;
  const localizationBoxShown = panelsRendered && !!shownGroup?.boxes.some((b) => b.key === "accounting.localization");
  const companySettingsQuery = useQuery<CompanySettingsResponse>({
    queryKey: companySettingsQueryKey,
    queryFn: () => apiFetch<CompanySettingsResponse>("/api/company-settings", { expectedCompanyId: companyId }),
    enabled: manager && localizationBoxShown && companyId > 0,
  });

  const identifiersEditable = user.role === "admin" && companyId > 0 && user.homeCompanyId === companyId;
  const identifiersBoxShown = panelsRendered && !!shownGroup?.boxes.some((b) => b.key === "general.company-identity");
  const identifiersKey = ["company-profile-identifiers", companyId, user.id] as const;
  const identifiersQuery = useQuery<CompanyIdentifiersResponse>({
    queryKey: identifiersKey,
    queryFn: () => apiFetch<CompanyIdentifiersResponse>(SAVE_ENDPOINTS[SAVE_PANEL_IDS.companyIdentifiers], { expectedCompanyId: companyId }),
    enabled: identifiersEditable && identifiersBoxShown,
  });
  const [identifierEdits, setIdentifierEdits] = React.useState<FieldEdits<CompanyIdentifiers>>({});
  const storedIdentifiers = identifiersEditable && identifiersQuery.data?.companyId === companyId ? identifiersQuery.data.snapshot : undefined;
  const identifierDraft = storedIdentifiers && resolveFieldEdits(storedIdentifiers.identifiers, identifierEdits);
  const validIdentifiers = identifierDraft && parseCompanyIdentifiers(identifierDraft.value);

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
  const [postingEdits, setPostingEdits] = React.useState<PostingRuleEdits>({});
  const [visitsEdits, setVisitsEdits] = React.useState<FieldEdits<VisitsConfigDraft>>({});
  const posting = resolvePostingEdits(postingRulesQuery.data?.rules ?? [], postingEdits);
  const visitsServer = visitsDraftFromData(visitsConfigQuery.data);
  const visits = visitsServer ? resolveFieldEdits(visitsServer, visitsEdits) : null;
  const [zoneEdits, setZoneEdits] = React.useState<FieldEdits<{ timeZone: string }>>({});
  const zoneServer = zoneSource(companySettingsQuery.data);
  const zoneDraft = zoneServer ? resolveFieldEdits({ timeZone: zoneServer.timeZone }, zoneEdits) : null;
  const zoneEditable = companySettingsQuery.data?.companyId === companyId && companySettingsQuery.data.applied;
  const zone = validateCompanyTimeZone(zoneDraft?.value.timeZone);
  const zoneEdit = zoneEdits.timeZone;
  const fiscalServer = companySettingsQuery.data?.fiscal;
  const [fiscalEdits, setFiscalEdits] = React.useState<FieldEdits<{ month: number }>>({});
  const fiscalDraft = fiscalServer ? resolveFieldEdits({ month: fiscalServer.value }, fiscalEdits) : null;
  const fiscalEdit = fiscalEdits.month;
  const fiscalDirty = fiscalDraft?.count ?? Object.keys(fiscalEdits).length;
  const zoneDirty = zoneDraft?.count ?? Object.keys(zoneEdits).length;
  const companyChanges: Record<string, string | number> = {};
  const companyExpected: Record<string, string | number> = {};
  if (zoneDirty && zone && zoneEdit) {
    companyChanges[COMPANY_TIME_ZONE_KEY] = zone;
    companyExpected[COMPANY_TIME_ZONE_KEY] = zoneEdit.before;
  }
  if (fiscalDirty && fiscalDraft && fiscalEdit) {
    companyChanges[FISCAL_START_MONTH_KEY] = fiscalDraft.value.month;
    companyExpected[FISCAL_START_MONTH_KEY] = fiscalEdit.before;
  }
  const fiscalConflict = !!fiscalDirty && (!fiscalServer?.editable || !!fiscalDraft?.conflict);
  const conflict = posting.conflict || visits?.conflict || zoneDraft?.conflict || fiscalConflict || identifierDraft?.conflict;
  const unified = buildUnifiedSaveState([
    { id: SAVE_PANEL_IDS.settings, ready: !!form, changedCount, payload: changed },
    {
      id: SAVE_PANEL_IDS.companyIdentifiers,
      ready: identifiersEditable && !identifiersQuery.isError && !!validIdentifiers && !identifierDraft?.conflict,
      changedCount: identifierDraft?.count ?? Object.keys(identifierEdits).length,
      payload: { expectedVersion: storedIdentifiers?.version, identifiers: validIdentifiers },
    },
    {
      id: SAVE_PANEL_IDS.postingRules,
      ready: !posting.conflict && !!postingRulesQuery.data && !postingRulesQuery.isError,
      changedCount: posting.count,
      payload: null,
    },
    {
      id: SAVE_PANEL_IDS.visitsConfig,
      ready: !visits?.conflict && !!visitsConfigQuery.data?.editable && !visitsConfigQuery.isError && !!visits && isVisitsConfigValid(visits.value),
      changedCount: visits?.count ?? Object.keys(visitsEdits).length,
      payload: null,
    },
    {
      id: SAVE_PANEL_IDS.companySettings,
      ready: zoneEditable && !companySettingsQuery.isError && !zoneDraft?.conflict && !fiscalConflict && (!zoneDirty || !!zone) && Object.keys(companyChanges).length > 0,
      changedCount: zoneDirty + fiscalDirty,
      payload: { changes: companyChanges, expected: companyExpected },
    },
  ]);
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
  const savingRef = React.useRef(false);

  const saveAll = async () => {
    if (unified.plan.length === 0 || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    let savedFields = 0;
    try {
      for (const entry of unified.plan) {
        try {
          if (entry.id === SAVE_PANEL_IDS.settings) {
            const response = await apiPut<SettingsResponse>(entry.endpoint, entry.payload);
            await qc.cancelQueries({ queryKey: ["settings"], exact: true });
            qc.setQueryData(["settings"], response);
            setForm(response.settings as SettingsFormDTO);
            savedFields += entry.changedCount;
          } else if (entry.id === SAVE_PANEL_IDS.companyIdentifiers) {
            const response = await apiFetch<CompanyIdentifiersResponse>(entry.endpoint, {
              method: "PUT", expectedCompanyId: companyId, body: entry.payload,
            });
            await qc.cancelQueries({ queryKey: identifiersKey, exact: true });
            qc.setQueryData(identifiersKey, response);
            setIdentifierEdits({});
            savedFields += response.written ?? 0;
          } else if (entry.id === SAVE_PANEL_IDS.postingRules) {
            // Fetch explicitly, even when the panel's useQuery observer is disabled/off screen.
            await qc.cancelQueries({ queryKey: ["posting-rules"], exact: true });
            const fresh = await apiGet<PostingRulesResponse>(entry.endpoint);
            qc.setQueryData(["posting-rules"], fresh);
            const pending = resolvePostingEdits(fresh.rules, postingEdits);
            if (pending.conflict) throw new Error("اتغيرت قواعد الترحيل أثناء التعديل. راجع القيم بعد تجاهل المسودة.");
            if (pending.count) {
              await apiPut(entry.endpoint, postingRulesPayload(pending.drafts));
              // Commit acknowledged: refresh independently so a GET failure cannot retry the PUT.
              setPostingEdits({});
              savedFields += pending.count;
              try {
                const current = await apiGet<PostingRulesResponse>(entry.endpoint);
                await qc.cancelQueries({ queryKey: ["posting-rules"], exact: true });
                qc.setQueryData(["posting-rules"], current);
              } catch (error) {
                // Hide the stale snapshot if the server's saved values cannot be confirmed.
                void qc.resetQueries({ queryKey: ["posting-rules"], exact: true });
                fail(error, "حُفظت القواعد، لكن تعذر تحميلها من الخادم");
              }
            } else setPostingEdits({});
          } else if (entry.id === SAVE_PANEL_IDS.visitsConfig) {
            await qc.cancelQueries({ queryKey: ["visits-config"], exact: true });
            const fresh = await apiGet<VisitConfigDTO>(entry.endpoint);
            qc.setQueryData(["visits-config"], fresh);
            const source = visitsDraftFromData(fresh);
            if (!source || !fresh.editable) throw new Error("إعدادات الزيارات غير قابلة للتعديل الآن.");
            const pending = resolveFieldEdits(source, visitsEdits);
            if (pending.conflict || !isVisitsConfigValid(pending.value)) {
              throw new Error("اتغير جدول الزيارات أثناء التعديل. راجع القيم قبل الحفظ.");
            }
            if (pending.count) {
              const saved = await apiPut<VisitConfigDTO>(entry.endpoint, pending.value);
              await qc.cancelQueries({ queryKey: ["visits-config"], exact: true });
              qc.setQueryData(["visits-config"], saved);
              void qc.invalidateQueries({ queryKey: ["visits"] });
              savedFields += pending.count;
            }
            setVisitsEdits({});
          } else if (entry.id === SAVE_PANEL_IDS.companySettings) {
            const response = await apiFetch<CompanySettingsResponse>(entry.endpoint, {
              method: "PUT",
              expectedCompanyId: companyId,
              body: entry.payload,
            });
            await qc.cancelQueries({ queryKey: companySettingsQueryKey, exact: true });
            qc.setQueryData(companySettingsQueryKey, response);
            // Preserve edits typed while the request was in flight.
            if (zoneDirty && zone) setZoneEdits((pending) => !pending.timeZone || pending.timeZone === zoneEdit
              ? {} : editFields({ timeZone: zone }, {}, "timeZone", pending.timeZone.after));
            if (fiscalDirty) {
              setFiscalEdits({});
              void qc.invalidateQueries({ queryKey: ["fiscal-periods"] });
              void qc.invalidateQueries({ queryKey: ["fiscal-opening"] });
              void qc.invalidateQueries({ queryKey: ["financial-statements"] });
              void qc.invalidateQueries({ queryKey: ["tax-declarations"] });
              void qc.invalidateQueries({ queryKey: ["xbrl-coverage"] });
            }
            savedFields += response.written ?? 0;
          }
        } catch (e) {
          if (entry.id === SAVE_PANEL_IDS.companySettings && e instanceof ApiError && (e.status === 409 || e.status === 503)) {
            void qc.invalidateQueries({ queryKey: companySettingsQueryKey, exact: true });
          }
          if (entry.id === SAVE_PANEL_IDS.companyIdentifiers && e instanceof ApiError && (e.status === 409 || e.status === 503)) {
            void qc.invalidateQueries({ queryKey: identifiersKey, exact: true });
          }
          fail(e, SAVE_FAIL_TITLES[entry.id]);
          if (e instanceof ApiError && e.status === 401) break;
        }
      }
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
    if (savedFields > 0) toast({ title: "تم الحفظ", description: `حُفظت الإعدادات — ${savedFields} حقل` });
  };

  const upd = React.useCallback(
    (patch: Partial<SettingsFormDTO>) => setForm((f) => (f ? { ...f, ...patch } : f)),
    []
  );

  const discard = React.useCallback(() => {
    // Clear all unsaved panel drafts.
    if (original) setForm(original);
    setPostingEdits({});
    setVisitsEdits({});
    setZoneEdits({});
    setFiscalEdits({});
    setIdentifierEdits({});
  }, [original]);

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
        return <div className="space-y-3">
          {formError ? <FormErrorCard error={settingsQuery.error} /> : formReady ? <CompanyIdentityCard form={form!} upd={upd} /> : formBox}
          {identifiersEditable && (identifiersQuery.isError ? <FormErrorCard error={identifiersQuery.error} /> : storedIdentifiers && identifierDraft ? (
            <CompanyIdentifiersCard values={identifierDraft.value} invalid={!validIdentifiers} disabled={saving}
              onChange={(key, value) => setIdentifierEdits((edits) => editFields(storedIdentifiers.identifiers, edits, key, value))} />
          ) : formBox)}
        </div>;
      case "general.print-identity":
        return <PrintIdentityCard />;
      case "accounting.localization":
        if (!companyId) return <p className="text-sm text-muted-foreground">اختر شركة لعرض إعدادات المنطقة الزمنية والسنة المالية.</p>;
        if (companySettingsQuery.isError && !zoneServer) return <FormErrorCard error={companySettingsQuery.error} />;
        return zoneServer && zoneDraft ? (
          <div className="space-y-5">
          <CompanyLocalizationCard
            timeZone={zoneDraft.value.timeZone}
            source={zoneServer.source}
            editable={zoneEditable}
            valid={zone !== null}
            conflict={zoneDraft.conflict}
            onChange={(value) => setZoneEdits((prev) => editFields({ timeZone: zoneServer.timeZone }, prev, "timeZone", value))}
          />
          {fiscalServer && fiscalDraft && (
            <CompanyFiscalMonth month={fiscalDraft.value.month} editable={zoneEditable && fiscalServer.editable}
              pending={saving} reason={fiscalServer.reason}
              onChange={(value) => setFiscalEdits((prev) => editFields({ month: fiscalServer.value }, prev, "month", value))} />
          )}
          </div>
        ) : formBox;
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
            draft={posting.drafts}
            onDraftChange={(row, key, value) => setPostingEdits((prev) => ({
              ...prev, [row.ruleKey]: editFields<PostingRuleDraft, typeof key>(row, prev[row.ruleKey] ?? {}, key, value),
            }))}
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
            cfgDraft={visits?.value ?? null}
            onCfgDraftChange={(key, value) => {
              if (visitsServer) setVisitsEdits((prev) => editFields(visitsServer, prev, key, value));
            }}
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

      <div inert={saving}>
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

      </div>
      {conflict && <p role="alert" className="text-sm text-destructive">اتغيرت إعدادات على الخادم أثناء التعديل. تجاهل المسودة وراجع القيم الجديدة قبل إعادة التعديل.</p>}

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
