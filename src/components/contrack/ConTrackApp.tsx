"use client";

import * as React from "react";
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { canOpenPermissionsPreview, permissionsModuleForNav, type BundleModule } from "@/lib/permissions-v4-bundles";
import { CRM_PILOT_ROLE } from "@/lib/permissions-v4-pilot-config";
import { CrmPilotShell } from "./CrmPilotShell";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

import { apiGet, apiPost, setStoredToken, clearStoredToken, ApiError, SUBSCRIPTION_EXPIRED_EVENT } from "./api";
import type { ArchiveSearchTarget, StatementTarget, User, ViewName, ProjectsSection } from "./contrack-types";
import { isManagerRole } from "./contrack-types";
import type { NavChild } from "./nav-structure";
import { NAV_MODULES } from "./nav-structure";
import { LEGACY_SECTION_TO_DOMAIN, type SettingsDomainId } from "./settings/settings-catalog";
import { NAVIGATE_DENIED_MSG, canOpenView, contractingEnabledPerms, isChildVisible, permAllows, type PermsMap } from "./nav-perms";
import { useToast } from "@/hooks/use-toast";
import { DueItemsView } from "./DueItemsView";
import { FeatureFlagsProvider } from "./FeatureFlagsProvider";
import { AppShell } from "./AppShell";
import { LoginView } from "./LoginView";
import { DashboardView, type DashboardQuickAction } from "./DashboardView";
import { CustomersView } from "./CustomersView";
import { CustomerFilePage } from "./CustomerFilePage";
import { ContractsView } from "./ContractsView";
import { ContractProgressView } from "./ContractProgressView";
import { ContractGroupsView } from "./ContractGroupsView";
import { StagePaymentsView } from "./StagePaymentsView";
import { FormsCenterView } from "./FormsCenterView";
import { ContractDetailView } from "./ContractDetailView";
import { VouchersView } from "./VouchersView";
import { CustodyView } from "./CustodyView";
import { AdvancesView } from "./AdvancesView";
import { InvoicesView } from "./InvoicesView";
import { GatewayView } from "./GatewayView";
import { OtherCompanyView } from "./OtherCompanyView";
import { ChartOfAccountsView } from "./ChartOfAccountsView";
import { JournalEntriesView } from "./JournalEntriesView";
import { LedgerView } from "./LedgerView";
import { FiscalPeriodsView } from "./FiscalPeriodsView";
import { FinancialStatementsView } from "./FinancialStatementsView";
import { BankReconView } from "./BankReconView";
import { ZakatXbrlView } from "./ZakatXbrlView";
import { SubcontractorsView } from "./SubcontractorsView";
import { ConsultingView, type ConsultingSection } from "./ConsultingView";
import { HRView, type HRSection } from "./HRView";
import { WarehousesView, type WarehousesSection } from "./WarehousesView";
import { PurchaseView, type PurchaseSection } from "./PurchaseView";
import { SalesView } from "./SalesView";
import { QuotationsContractsView } from "./QuotationsContractsView";
import { OpportunitiesView } from "./OpportunitiesView";
import type { QuotationContractPreset, QuotationRow } from "@/lib/quotes-core";
// ر3 — فرص البيع: حمولة إصدار العرض من الفرصة (د4)
import type { OpportunityQuotePreset } from "@/lib/opportunities-core";
import { MaintenanceView, type MaintenanceSection } from "./MaintenanceView";
import { ProjectsView } from "./ProjectsView";
import { RefListsView, type RefListsSection } from "./RefListsView";
import { ReportsView } from "./ReportsView";
import { ReportsHomeView } from "./ReportsHomeView";
import { DEFAULT_REPORT_KEY } from "./reports-list";
import { StatementView } from "./StatementView";
import { FollowupView } from "./FollowupView";
import { ClaimsView } from "./ClaimsView";
import { TasksView } from "./TasksView";
import { VisitsView } from "./VisitsView";
import { CommentsView } from "./CommentsView";
import { SearchDialog } from "./SearchDialog";
import { SettingsView } from "./SettingsView";
import { UsersView } from "./UsersView";
import { ModulePermissionsShortcut } from "./ModulePermissionsShortcut";
import { DataManagementView } from "./DataManagementView";
import { DevConsoleView } from "./DevConsoleView";

/** جذر التطبيق: مزوّد React-Query فقط — الـQueryClient يُنشأ مرة واحدة */
export default function ConTrackApp() {
  const [queryClient] = React.useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            retry: false,
            staleTime: 15_000,
            refetchOnWindowFocus: false,
          },
          mutations: { retry: false },
        },
      })
  );

  return (
    <QueryClientProvider client={queryClient}>
      <FeatureFlagsProvider>
        <AppRoot />
      </FeatureFlagsProvider>
    </QueryClientProvider>
  );
}

type AuthData = { user: User | null; perms: PermsMap };

function AppRoot() {
  const { toast } = useToast();
  const qc = useQueryClient();

  const authQuery = useQuery<AuthData>({
    queryKey: ["auth", "me"],
    queryFn: async () => {
      try {
        // /api/auth/me يعيد أصلًا { user, perms } — بند 5: نستغل الاستجابة نفسها بلا نداء إضافي
        const res = await apiGet<{ user: User; perms: Record<string, boolean> }>("/api/auth/me");
        return { user: res.user, perms: res.perms ?? null };
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return { user: null, perms: null };
        throw e;
      }
    },
  });

  // لوحة المطور (Task 97): علامة فتح اللوحة بعد الدخول/العودة من شركة — تُقرأ مرة ثم تُمسح
  const [view, setView] = React.useState<ViewName>(() => {
    if (typeof window !== "undefined" && sessionStorage.getItem("ctrk_open_view") === "dev-console") {
      return "dev-console";
    }
    return "dashboard";
  });
  React.useEffect(() => {
    sessionStorage.removeItem("ctrk_open_view");
  }, []);
  const [contractId, setContractId] = React.useState<number | null>(null);
  const [customerFileId, setCustomerFileId] = React.useState<number | null>(null);
  const [newContractCustomerId, setNewContractCustomerId] = React.useState<number | null>(null);

  // ===== حالات الشاشات الجديدة (المهمة 10-b) =====
  const [searchOpen, setSearchOpen] = React.useState(false);
  const [statementTarget, setStatementTarget] = React.useState<StatementTarget | null>(null);
  const [archivePreset, setArchivePreset] = React.useState<ArchiveSearchTarget | null>(null);
  const clearArchivePreset = React.useCallback(() => setArchivePreset(null), []);
  const [invoicePresetId, setInvoicePresetId] = React.useState<number | null>(null);
  const clearInvoicePreset = React.useCallback(() => setInvoicePresetId(null), []);
  const [vouchersPresetQ, setVouchersPresetQ] = React.useState<string | null>(null);
  // (جولة 9 — R9-b) فتح سندات الصرف بلا عقد (5xxx) من رابط تقرير الربحية
  const [vouchersPresetUnlinked, setVouchersPresetUnlinked] = React.useState(false);
  // Task 106 — فتح قيد سند في القيود اليومية بالبحث برقمه
  const [journalPresetQ, setJournalPresetQ] = React.useState<string | null>(null);

  // ===== وضع السندات وأقسام الإعدادات وإدارة البيانات والتقارير والاستشارات (هيكل التنقل المعتمد) =====
  const [vouchersMode, setVouchersMode] = React.useState<"receipt" | "payment">("receipt");
  const [settingsSection, setSettingsSection] = React.useState<string>("company");
  // جولة R1 — مربع الإعداد الذي يُفتح بعد الانتقال إلى لوحة الوحدة المالكة من
  // نتيجة البحث الموحد (رابط عميق داخلي) — تُستهلك قيمته بعد التمرير إليه
  const [settingsFocusBox, setSettingsFocusBox] = React.useState<string | null>(null);
  // جولة S1 — تنبيه الخروج بتغيير غير محفوظ في الإعدادات: الصفحة ترفع حالة الاتساخ
  // (onDirtyChange) وحارس selectChild يوقف مغادرة الإعدادات لنافذة تأكيد قبل التبديل
  const [settingsDirty, setSettingsDirty] = React.useState(false);
  const [pendingNavChild, setPendingNavChild] = React.useState<{ child: NavChild; permissionsFilter?: BundleModule } | null>(null);
  const [permissionsFilter, setPermissionsFilter] = React.useState<BundleModule | null>(null);
  const settingsDirtyRef = React.useRef(false);
  React.useEffect(() => {
    settingsDirtyRef.current = settingsDirty;
  }, [settingsDirty]);
  // انعكاس العرض الحالي للقراءة داخل selectChild دون إعادة إنشاء الكولباك في كل تبديل
  const viewRef = React.useRef<ViewName>(view);
  React.useEffect(() => {
    viewRef.current = view;
  }, [view]);
  // قسم إدارة البيانات — بند شل وحيد (الجلسة 14) يفتح شاشة الحوكمة بتاب «النسخ» الافتراضي
  const [dmSection, setDmSection] = React.useState<string>("backup");
  const [reportsKey, setReportsKey] = React.useState<string>(DEFAULT_REPORT_KEY);
  const [consultingSection, setConsultingSection] = React.useState<ConsultingSection>("team");
  const [hrSection, setHrSection] = React.useState<HRSection>("team");
  // المخازن — قسم الشاشة الموحدة (مرآة أقسام HR/الاستشارات)
  const [warehousesSection, setWarehousesSection] = React.useState<WarehousesSection>("items");
  // ر4 — الشراء: لوحتا الموديول (أوامر الشراء/الموردون)
  const [purchaseSection, setPurchaseSection] = React.useState<PurchaseSection>("orders");
  // المبيعات — نقاط البيع حصرًا بعد نقل العروض إلى وحدة qc (قرار المالك)
  // وحدة «العقود وعروض الأسعار» — عرض مقبول يتحول إلى عقد: معالج العقد يُفتح معبأً في تبويب العقود
  const [quoteContractPreset, setQuoteContractPreset] = React.useState<QuotationContractPreset | null>(null);
  // ر3 — فرص البيع: حمولة إصدار العرض من الفرصة تفتح معالج العرض القائم معبأً (د4)
  const [opportunityQuotePreset, setOpportunityQuotePreset] = React.useState<OpportunityQuotePreset | null>(null);
  // الصيانة والتشغيل — قسم الشاشة الموحدة (عقود/جدول/أوامر)
  const [maintenanceSection, setMaintenanceSection] = React.useState<MaintenanceSection>("contracts");
  // المشاريع — قسم مركز عمليات الموقع (لوحة/تقرير يومي/تنفيذ بنود)
  const [projectsSection, setProjectsSection] = React.useState<ProjectsSection>("hub");
  // القوائم المرجعية — قسم الشاشة الموحدة الافتراضي (الأنواع والمراحل والدفعات) ثم بقية الأقسام
  const [refListsSection, setRefListsSection] = React.useState<RefListsSection>("types-stages-payments");

  // معرّف البند النشط في القائمة الجانبية (يحدد الوحدة والبند المُبرز)
  const activeNav =
    view === "vouchers"
      ? vouchersMode === "payment"
        ? "vouchers-payment"
        : "vouchers-receipt"
      : view === "reports"
        ? `report-${reportsKey}`
        : view === "settings"
        ? // R1 — قسم الشل يُحل بمالكه: أقسام «الإعدادات» الجديدة داخل الوحدات بقيم
          // معرفات المجالات (accounting/contracts/operations)، وروابط الأقسام القديمة
          // (visits/posting-rules/…) تُحوَّل عبر LEGACY_SECTION_TO_DOMAIN إلى لوحة
          // مجالها داخل الوحدة المالكة فيتميَّز قسم شريطها الصحيح.
          (NAV_MODULES.flatMap((m) => m.children).find((c) => c.view === "settings" && c.section === settingsSection)?.id ??
            (LEGACY_SECTION_TO_DOMAIN[settingsSection]
              ? NAV_MODULES.flatMap((m) => m.children).find(
                  (c) => c.view === "settings" && c.section === LEGACY_SECTION_TO_DOMAIN[settingsSection]
                )?.id
              : undefined) ??
            "settings-printing")
        : view === "consulting"
        ? (NAV_MODULES.flatMap((m) => m.children).find((c) => c.view === "consulting" && c.section === consultingSection)?.id ??
          "consulting-team")
        : view === "hr"
        ? (NAV_MODULES.flatMap((m) => m.children).find((c) => c.view === "hr" && c.section === hrSection)?.id ??
          "hr-team")
        : view === "warehouses"
        ? (NAV_MODULES.flatMap((m) => m.children).find((c) => c.view === "warehouses" && c.section === warehousesSection)?.id ??
          "wh-items")
        : view === "sales"
        ? "sales-pos"
        // ر3 — فرص البيع: بند شل وحيد
        : view === "opportunities"
        ? "crm-pipeline"
        // ر4 — الشراء — القسمان يُحلان بمطابقة view+section
        : view === "purchase"
        ? (NAV_MODULES.flatMap((m) => m.children).find((c) => c.view === "purchase" && c.section === purchaseSection)?.id ??
          "pu-orders")
        // وحدة «العقود وعروض الأسعار» — قسم العروض (العقود/التقدم/المجموعات تُحلّ بمطابقة view نفسه)
        : view === "quotes-contracts"
        ? "qc-quotes"
        : view === "maintenance"
        ? (NAV_MODULES.flatMap((m) => m.children).find((c) => c.view === "maintenance" && c.section === maintenanceSection)?.id ??
          "mt-contracts")
        : view === "projects"
        ? (NAV_MODULES.flatMap((m) => m.children).find((c) => c.view === "projects" && c.section === projectsSection)?.id ??
          "projects-hub")
        : view === "ref-lists"
        ? (NAV_MODULES.flatMap((m) => m.children).find((c) => c.view === "ref-lists" && c.section === refListsSection)?.id ??
          "ref-lists")
        : view === "data-mgmt"
          ? "data-mgmt"
          : view;

  const user = authQuery.data?.user ?? null;
  const perms = authQuery.data?.perms ?? null;
  const manager = isManagerRole(user?.role);
  const isDeveloper = user?.role === "developer";
  // بند 5: مرآة has_permission المكتبي — الدور أولًا (المدير/المطور الكل دائمًا) ثم
  // الخريطة (الممنوع=false فقط يُرفض) والمفتاح المجهول/غير المحمّل لا يقيّد
  const permOn = React.useCallback((k: string) => permAllows(perms, k, manager), [perms, manager]);

  // تطبيق التنقل — الجزء المشترك بين selectChild ونافذة تأكيد الخروج بتغييرات غير محفوظة (S1)
  const applyChildNavigation = React.useCallback(
    (child: NavChild, filter?: BundleModule) => {
      setPermissionsFilter(child.view === "users" ? filter ?? null : null);
      if (child.view === "vouchers" && child.mode) setVouchersMode(child.mode);
      if (child.view === "settings" && child.section) setSettingsSection(child.section);
      if (child.view === "data-mgmt" && child.section) setDmSection(child.section);
      if (child.view === "reports" && child.report) setReportsKey(child.report);
      if (child.view === "consulting" && child.section) setConsultingSection(child.section as ConsultingSection);
      if (child.view === "hr" && child.section) setHrSection(child.section as HRSection);
      if (child.view === "warehouses" && child.section) setWarehousesSection(child.section as WarehousesSection);
      if (child.view === "maintenance" && child.section) setMaintenanceSection(child.section as MaintenanceSection);
      // ر4 — الشراء: لوحتا الموديول
      if (child.view === "purchase" && child.section) setPurchaseSection(child.section as PurchaseSection);
      if (child.view === "projects" && child.section) setProjectsSection(child.section as ProjectsSection);
      if (child.view === "ref-lists" && child.section) setRefListsSection(child.section as RefListsSection);
      setView(child.view);
      if (child.view !== "contract") setContractId(null);
      if (child.view !== "customer-file") setCustomerFileId(null);
    },
    []
  );

  // اختيار بند من القائمة الجانبية — حرس التنقل الحرفي أولًا (مرآة _navigate: main_window.py:1984-1988):
  // بند شل بلا صلاحية لا يُفتح ويظهر توست المكتبي الحرفي — والميزات لا تمنع الفتح (تخفي الزر فقط)
  // جولة S1 — الخروج من الإعدادات بتغييرات غير محفوظة يوقف لنافذة تأكيد قبل التبديل
  const selectChild = React.useCallback(
    (child: NavChild, filter?: BundleModule) => {
      if (!isChildVisible(child, { isAdmin: manager, isDeveloper, flagOn: () => true, permOn })) {
        toast({ title: NAVIGATE_DENIED_MSG });
        return;
      }
      if (viewRef.current === "settings" && child.view !== "settings" && settingsDirtyRef.current) {
        setPendingNavChild({ child, permissionsFilter: filter });
        return;
      }
      applyChildNavigation(child, filter);
    },
    [manager, isDeveloper, permOn, toast, applyChildNavigation]
  );

  // أي 401 في أي شاشة ⇒ إعادة فحص الجلسة ⇒ عرض شاشة الدخول
  const onAuthError = React.useCallback(() => {
    qc.invalidateQueries({ queryKey: ["auth"] });
  }, [qc]);

  // جولة S1 — كولباك مستقر لرفع حالة «تغييرات غير محفوظة» من صفحة الإعدادات
  const handleSettingsDirty = React.useCallback((d: boolean) => setSettingsDirty(d), []);
  // جولة S1 — مربعا الرابط داخل الإعدادات يفتحان الشاشتين المستقلتين بنفس بند الشل
  const openDataManagementFromSettings = React.useCallback(() => {
    setDmSection("backup");
    setView("data-mgmt");
  }, []);
  const openUsersFromSettings = React.useCallback(() => {
    setPermissionsFilter(null);
    setView("users");
  }, []);
  // جولة R1 — نتيجة البحث الموحد لمربع منتقل: فتح قسم الإعدادات داخل الوحدة
  // المالكة (معرف المجال) مع المربع نفسه يُفتح ويُمرَّر إليه بعد الرسم
  const openModuleSettingsFromSearch = React.useCallback((domainId: SettingsDomainId, focusBoxKey?: string) => {
    setSettingsSection(domainId);
    setSettingsFocusBox(focusBoxKey ?? null);
  }, []);
  const consumeSettingsFocusBox = React.useCallback(() => setSettingsFocusBox(null), []);

  // (إصلاح عطل M7) أي 402 من الخادم ⇒ شاشة «انتهت الفترة التجريبية» بدل أخطاء API المتفرقة
  const [subscriptionExpiredMsg, setSubscriptionExpiredMsg] = React.useState<string | null>(null);
  React.useEffect(() => {
    const onExpired = (e: Event) => {
      const msg = (e as CustomEvent<string>).detail || "انتهت الفترة التجريبية لشركتكم — يرجى التواصل معنا لتجديد الاشتراك.";
      setSubscriptionExpiredMsg(msg);
    };
    window.addEventListener(SUBSCRIPTION_EXPIRED_EVENT, onExpired);
    return () => window.removeEventListener(SUBSCRIPTION_EXPIRED_EVENT, onExpired);
  }, []);

  const handleLoggedIn = React.useCallback(
    (u: User, token: string, userPerms?: Record<string, boolean>) => {
      setStoredToken(token);
      // الدخول يعيد الصلاحيات معه (بند 5) — فتُعرض الشل مفلترة من أول لحظة بلا وميض
      qc.setQueryData<AuthData>(["auth", "me"], { user: u, perms: userPerms ?? null });
      // Task 100: المطور غير مربوط بأي شركة — لوحته هي بوابة الدخول الوحيدة، يُفتتح بها مباشرة؛
      // البقية يُفتتحون بشركتهم كالسابق
      setView(u.role === "developer" ? "dev-console" : "dashboard");
      setContractId(null);
    },
    [qc]
  );

  const handleLogout = React.useCallback(async () => {
    clearStoredToken(); // أولاً — أي طلب لاحق يخرج بلا توكن
    try {
      await apiPost("/api/auth/logout");
    } catch {
      /* الجلسة قد تكون منتهية أصلًا */
    }
    // إصلاح الخروج: qc.clear() كان يفصل مراقب استعلام auth المُركَّب عن الكاش فيكتب
    // setQueryData التالي {user:null} في مدخل لا يراقبه أحد — فتبقى الواجهة «داخل النظام»
    // رغم موت الجلسة. الصواب: إلغاء الجلبات الجارية، إزالة كل استعلامات التطبيق عدا auth
    // (يبقى المراقب مرتبطًا بمدخله)، ثم تصفير بيانات auth مباشرة فتتحول الشاشة للدخول فورًا.
    qc.cancelQueries();
    qc.removeQueries({ predicate: (q) => q.queryKey[0] !== "auth" });
    qc.setQueryData<AuthData>(["auth", "me"], { user: null, perms: null });
    setView("dashboard");
    setContractId(null);
    setCustomerFileId(null);
    setNewContractCustomerId(null);
    setReportsKey(DEFAULT_REPORT_KEY);
  }, [qc]);

  // حرس فتح الـviews مباشرة (مسارات جانبية: بحث/رجوع/فتح كشف من عقد) — كحرس _navigate المكتبي
  const navigate = React.useCallback(
    (v: ViewName) => {
      if (!canOpenView(v, { isAdmin: manager, isDeveloper: user?.role === "developer", permOn })) {
        toast({ title: NAVIGATE_DENIED_MSG });
        return false;
      }
      setView(v);
      if (v !== "contract") setContractId(null);
      if (v !== "customer-file") {
        setCustomerFileId(null);
        clearArchivePreset();
      }
      if (v !== "invoices") clearInvoicePreset();
      return true;
    },
    [clearArchivePreset, clearInvoicePreset, manager, permOn, toast, user?.role]
  );

  const openContract = React.useCallback(
    (id: number) => {
      setContractId(id);
      navigate("contract");
    },
    [navigate]
  );

  // فتح ملف العميل كصفحة داخلية (كالمكتبي dealings._open_customer — استبدال المحتوى لا تكدس نوافذ)
  const openCustomerFile = React.useCallback(
    (id: number) => {
      setCustomerFileId(id);
      navigate("customer-file");
    },
    [navigate]
  );

  // إجراءات الرئيسية السريعة — تفتح الشاشة المقابلة بوضعها (المحروس بنفس حرس navigate)
  const handleDashboardQuickAction = React.useCallback(
    (action: DashboardQuickAction) => {
      if (action === "new_customer") navigate("customers");
      else if (action === "new_contract") navigate("contracts");
      else if (action === "new_receipt") {
        setVouchersMode("receipt");
        navigate("vouchers");
      } else if (action === "new_payment") {
        setVouchersMode("payment");
        navigate("vouchers");
      } else if (action === "new_subcontractor") navigate("subcontractors");
    },
    [navigate]
  );

  // فتح شاشة الكشوفات بهدف مسبق (من تبويب كشف الحساب بتفاصيل العقد)
  const openStatement = React.useCallback(
    (target: StatementTarget) => {
      setStatementTarget(target);
      navigate("statement");
    },
    [navigate]
  );

  // (جولة 9 — R9-b) فتح سندات الصرف بلا عقد (5xxx) من رابط تقرير الربحية
  const openVouchersUnlinked = React.useCallback(() => {
    setVouchersMode("payment");
    setVouchersPresetUnlinked(true);
    navigate("vouchers");
  }, [navigate]);

  // نتيجة بحث: عميل ⇒ فتح ملف العميل مباشرة (صفحة داخلية كالمكتبي)
  const openCustomerDetail = openCustomerFile;

  // نتيجة بحث: سند ⇒ شاشة السندات مع فلتر q
  const openVouchersWithQ = React.useCallback(
    (q: string) => {
      setVouchersPresetQ(q);
      navigate("vouchers");
    },
    [navigate]
  );

  const openInvoice = React.useCallback((id: number) => {
    if (navigate("invoices")) setInvoicePresetId(id);
  }, [navigate]);

  const openArchive = React.useCallback((target: ArchiveSearchTarget) => {
    const archiveOn = user?.contractingArchive === true && !contractingEnabledPerms(user.modules);
    if (!archiveOn || (!manager && (!permOn("screen_contracts") ||
      (target.kind === "certificate" && !permOn("screen_subcontractors"))))) {
      toast({ title: NAVIGATE_DENIED_MSG });
      return;
    }
    if (navigate("customer-file")) {
      setCustomerFileId(target.customerId);
      setArchivePreset(target);
    }
  }, [navigate, user, manager, permOn, toast]);

  // Task 106 — فتح قيد مرتبط بسند في القيود اليومية بالبحث برقمه
  const openJournalWithQ = React.useCallback(
    (entryNo: string) => {
      setJournalPresetQ(entryNo);
      navigate("journal-entries");
    },
    [navigate]
  );

  // زر «عقد جديد» من شاشة العملاء ⇒ فتح معالج العقد مع العميل محددًا مسبقًا
  const startNewContractForCustomer = React.useCallback(
    (customerId: number) => {
      setNewContractCustomerId(customerId);
      navigate("contracts");
    },
    [navigate]
  );

  // وحدة «العقود وعروض الأسعار» — تحويل عرض مقبول إلى عقد (قرار المالك):
  // يُبنى التعبئة المسبقة (العميل + الاسم من وصف العرض + القيمة من الإجمالي) ويُفتح
  // تبويب العقود حيث يفتح ContractsView معالج العقد معبأً — ويُوسم العرض آليًا بعد الإنشاء
  const convertQuoteToContract = React.useCallback(
    (q: QuotationRow) => {
      setQuoteContractPreset({
        quotationId: q.id,
        quotationNumber: q.quotationNumber,
        customerId: q.customerId,
        customerName: q.customerName,
        name: q.description?.trim() ? q.description.trim() : `عقد من عرض السعر ${q.quotationNumber}`,
        amount: String(q.totalAmount ?? ""),
      });
      navigate("contracts");
    },
    [navigate]
  );

  // ر3 — إصدار عرض من فرصة بيع (د4): الشل يستلم الحمولة من الخادم ويفتح معالج العرض القائم معبأً
  const issueQuoteFromOpportunity = React.useCallback(
    (preset: OpportunityQuotePreset) => {
      setOpportunityQuotePreset(preset);
      navigate("quotes-contracts");
    },
    [navigate]
  );

  // لوحة المطور (Task 97/100): «رجوع للوحة» من شريط التمييز أو زر الدرع —
  // المطور بلا شركة: إن كان داخل شركة يُعاد إصدار التوكن بسياق 0 (بلا شركة) ثم إعادة تحميل
  // بعلامة فتح اللوحة؛ وإن كان بلا شركة أصلًا فتح مباشر
  const returnToDevConsole = React.useCallback(() => {
    sessionStorage.setItem("ctrk_open_view", "dev-console");
    if (!user?.companyId) {
      setView("dev-console");
      return;
    }
    apiPost<{ token: string }>("/api/companies/switch", { companyId: 0 })
      .then((res) => {
        setStoredToken(res.token);
        window.location.reload();
      })
      .catch(() => setView("dev-console"));
  }, [user]);

  if (authQuery.isLoading) return <AuthSplash />;
  if (authQuery.isError) return <AuthSplash error />;

  if (!user) return <LoginView onLoggedIn={handleLoggedIn} />;

  // (إصلاح M7) شاشة انتهاء الفترة التجريبية — تغطي الشل كله وتمنع الأخطاء المتفرقة
  if (subscriptionExpiredMsg) {
    return (
      <div dir="rtl" className="flex min-h-screen items-center justify-center bg-muted/40 p-4">
        <div className="w-full max-w-md space-y-4 rounded-xl border bg-background p-6 text-center shadow-sm">
          <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-status-warn-bg text-status-warn">
            <svg className="size-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          </div>
          <h1 className="text-lg font-extrabold">انتهت الفترة التجريبية</h1>
          <p className="text-sm text-muted-foreground" role="alert">{subscriptionExpiredMsg}</p>
          <button
            type="button"
            className="mx-auto block rounded-md border px-4 py-2 text-sm font-medium hover:bg-muted"
            onClick={async () => {
              clearStoredToken();
              try {
                await apiPost("/api/auth/logout");
              } catch {
                /* الجلسة قد تكون منتهية أصلًا */
              }
              qc.cancelQueries();
              qc.removeQueries({ predicate: (q) => q.queryKey[0] !== "auth" });
              qc.setQueryData<AuthData>(["auth", "me"], { user: null, perms: null });
              setSubscriptionExpiredMsg(null);
            }}
          >
            تسجيل الخروج
          </button>
        </div>
      </div>
    );
  }

  // The isolated account has no legacy dashboard, menus, search, or quote actions.
  // This is presentation only; the server still checks every CRM request.
  if (user.role === CRM_PILOT_ROLE) {
    return <CrmPilotShell user={user} onLogout={handleLogout} onAuthError={onAuthError} />;
  }

  const navModuleId = NAV_MODULES.find(item => item.children.some(child => child.id === activeNav))?.id;
  const shortcutModule = permissionsModuleForNav(navModuleId ?? (view === "contract" ? "qc" : view === "customer-file" ? "clients" : undefined));
  const usersNavChild = NAV_MODULES.find(item => item.id === "settings")?.children.find(child => child.id === "users");
  const showPermissionShortcut = process.env.NEXT_PUBLIC_PERMISSIONS_V4_PREVIEW === "1" && canOpenPermissionsPreview(user);

  return (
    <AppShell
      user={user}
      activeNav={activeNav}
      onSelectChild={selectChild}
      onLogout={handleLogout}
      onOpenSearch={() => setSearchOpen(true)}
      perms={perms}
      onOpenTransaction={(txType, txId) => {
        if (txType === "contract") openContract(txId);
      }}
      onOpenDevConsole={user.role === "developer" ? returnToDevConsole : undefined}
      onReturnToDevConsole={returnToDevConsole}
    >
      {showPermissionShortcut && shortcutModule && usersNavChild && <ModulePermissionsShortcut code={shortcutModule} onOpen={code => selectChild(usersNavChild, code)} />}
      {view === "dashboard" && (
        <DashboardView user={user} onAuthError={onAuthError} perms={perms} onQuickAction={handleDashboardQuickAction} onOpenContract={openContract} onOpenCustomerFile={openCustomerFile} onOpenTasks={() => navigate("tasks")} />
      )}
      {view === "due" && (
        <DueItemsView user={user} onAuthError={onAuthError} onOpenContract={openContract} />
      )}
      {view === "customers" && (
        <CustomersView
          user={user}
          onAuthError={onAuthError}
          onNewContract={startNewContractForCustomer}
          onOpenCustomerFile={openCustomerFile}
          perms={perms}
        />
      )}
      {view === "customer-file" && customerFileId !== null && (
        <CustomerFilePage
          key={customerFileId}
          customerId={customerFileId}
          archivePreset={archivePreset}
          onConsumeArchivePreset={clearArchivePreset}
          user={user}
          perms={perms}
          onBack={() => navigate("customers")}
          onAuthError={onAuthError}
          onNewContract={startNewContractForCustomer}
          onOpenStatement={openStatement}
          onOpenCommentsCenter={() => navigate("comments")}
        />
      )}
      {view === "contracts" && (
        <ContractsView
          user={user}
          onAuthError={onAuthError}
          onOpenContract={openContract}
          presetCustomerId={newContractCustomerId}
          onConsumePreset={() => setNewContractCustomerId(null)}
          presetFromQuote={quoteContractPreset}
          onConsumeQuotePreset={() => setQuoteContractPreset(null)}
        />
      )}
      {/* وحدة «العقود وعروض الأسعار» المستقلة (قرار المالك) — قسم العروض مع التحويل إلى عقد */}
      {view === "quotes-contracts" && (
        <QuotationsContractsView
          user={user}
          onAuthError={onAuthError}
          onConvertToContract={convertQuoteToContract}
          presetFromOpportunity={opportunityQuotePreset}
          onConsumeOpportunityPreset={() => setOpportunityQuotePreset(null)}
        />
      )}
      {/* ر3 — شاشة فرص البيع: خط الأنابيب قبل التسعير — الإصدار عبر معالج العروض القائم (د4) */}
      {view === "opportunities" && (
        <OpportunitiesView user={user} onAuthError={onAuthError} onIssueQuote={issueQuoteFromOpportunity} />
      )}
      {/* ر4 — شل الشراء: لوحتا أوامر الشراء والموردون (د1) */}
      {view === "purchase" && <PurchaseView user={user} onAuthError={onAuthError} section={purchaseSection} />}
      {/* لوحة «أين وصلنا» — ربط العقود بمراحل العمل وموقع التقدم (قرار المالك 2026-11) */}
      {view === "contract-progress" && (
        <ContractProgressView user={user} perms={perms} onAuthError={onAuthError} onOpenContract={openContract} />
      )}
      {view === "contract-groups" && <ContractGroupsView user={user} onAuthError={onAuthError} />}
      {/* الشاشة الموحدة «المراحل والدفعات» — قرار المالك: عقد ← مرحلة ← دفعاتها في صفحة واحدة */}
      {view === "stage-payments" && <StagePaymentsView user={user} onAuthError={onAuthError} />}
      {view === "forms" && <FormsCenterView user={user} onAuthError={onAuthError} />}
      {view === "contract" && contractId !== null && (
        <ContractDetailView
          contractId={contractId}
          user={user}
          onBack={() => navigate("contracts")}
          onAuthError={onAuthError}
          onOpenStatement={openStatement}
          onOpenCustomerFile={openCustomerFile}
        />
      )}
      {view === "vouchers" && (
        <VouchersView
          user={user}
          onAuthError={onAuthError}
          perms={perms}
          presetQ={vouchersPresetQ}
          onConsumePresetQ={() => setVouchersPresetQ(null)}
          presetUnlinkedExpense={vouchersPresetUnlinked}
          onConsumePresetUnlinkedExpense={() => setVouchersPresetUnlinked(false)}
          initialMode={vouchersMode}
          onOpenJournal={openJournalWithQ}
        />
      )}
      {view === "custody" && <CustodyView user={user} onAuthError={onAuthError} />}
      {view === "advances" && <AdvancesView user={user} onAuthError={onAuthError} />}
      {view === "invoices" && <InvoicesView user={user} onAuthError={onAuthError} perms={perms} onOpenJournal={openJournalWithQ} presetInvoiceId={invoicePresetId} onConsumeInvoicePreset={clearInvoicePreset} />}
      {view === "gateway" && <GatewayView user={user} onAuthError={onAuthError} />}
      {view === "other-company" && <OtherCompanyView user={user} onAuthError={onAuthError} />}
      {view === "chart-of-accounts" && <ChartOfAccountsView user={user} onAuthError={onAuthError} perms={perms} />}
      {view === "journal-entries" && (
        <JournalEntriesView user={user} onAuthError={onAuthError} perms={perms} presetQ={journalPresetQ} onConsumePresetQ={() => setJournalPresetQ(null)} />
      )}
      {view === "ledger" && <LedgerView user={user} onAuthError={onAuthError} />}
      {view === "fiscal-close" && <FiscalPeriodsView user={user} onAuthError={onAuthError} />}
      {view === "financial-statements" && <FinancialStatementsView onAuthError={onAuthError} />}
      {view === "bank-recon" && <BankReconView user={user} onAuthError={onAuthError} />}
      {view === "zakat-xbrl" && <ZakatXbrlView user={user} onAuthError={onAuthError} />}
      {view === "subcontractors" && <SubcontractorsView user={user} onAuthError={onAuthError} />}
      {view === "consulting" && (
        <ConsultingView
          user={user}
          onAuthError={onAuthError}
          section={consultingSection}
          onSectionChange={setConsultingSection}
        />
      )}
      {view === "hr" && <HRView user={user} onAuthError={onAuthError} section={hrSection} onSectionChange={setHrSection} />}
      {view === "warehouses" && (
        <WarehousesView user={user} onAuthError={onAuthError} section={warehousesSection} />
      )}
      {view === "sales" && <SalesView onAuthError={onAuthError} onOpenQuotes={() => navigate("quotes-contracts")} />}
      {view === "maintenance" && (
        <MaintenanceView
          user={user}
          onAuthError={onAuthError}
          section={maintenanceSection}
          onOpenContract={openContract}
        />
      )}
      {view === "projects" && (
        <ProjectsView
          user={user}
          onAuthError={onAuthError}
          section={projectsSection}
          onSectionChange={setProjectsSection}
          onOpenContract={openContract}
        />
      )}
      {view === "ref-lists" && (
        <RefListsView
          user={user}
          onAuthError={onAuthError}
          section={refListsSection}
          onSectionChange={setRefListsSection}
          onOpenDocTemplates={() => {
            navigate("ref-lists");
            setRefListsSection("doc-templates");
          }}
        />
      )}
      {view === "reports-home" && (
        <ReportsHomeView
          user={user}
          perms={perms}
          onOpenReport={(key) => {
            setReportsKey(key);
            navigate("reports");
          }}
          onOpenView={(v) => navigate(v as ViewName)}
        />
      )}
      {view === "reports" && (
        <ReportsView user={user} perms={perms} onAuthError={onAuthError} selected={reportsKey} onSelect={setReportsKey} onOpenUnlinkedVouchers={openVouchersUnlinked} />
      )}
      {view === "statement" && (
        <StatementView
          user={user}
          onAuthError={onAuthError}
          perms={perms}
          presetTarget={statementTarget}
          onConsumePreset={() => setStatementTarget(null)}
        />
      )}
      {view === "followup" && <FollowupView user={user} onAuthError={onAuthError} onOpenContract={openContract} />}
      {view === "claims" && <ClaimsView user={user} onAuthError={onAuthError} />}
      {view === "tasks" && <TasksView user={user} onAuthError={onAuthError} />}
      {view === "visits" && <VisitsView user={user} onAuthError={onAuthError} />}
      {view === "comments" && (
        <CommentsView
          user={user}
          onAuthError={onAuthError}
          onOpenCustomer={openCustomerDetail}
          onOpenContract={openContract}
        />
      )}
      {view === "settings" && (
        <SettingsView
          user={user}
          onAuthError={onAuthError}
          initialSection={settingsSection}
          onDirtyChange={handleSettingsDirty}
          onOpenDataManagement={openDataManagementFromSettings}
          onOpenUsers={openUsersFromSettings}
          onOpenModuleSettings={openModuleSettingsFromSearch}
          focusBox={settingsFocusBox ?? undefined}
          onConsumeFocusBox={consumeSettingsFocusBox}
        />
      )}
      {view === "users" && <UsersView user={user} onAuthError={onAuthError} permissionsFilter={permissionsFilter} />}
      {view === "data-mgmt" && (
        <DataManagementView user={user} onAuthError={onAuthError} initialSection={dmSection} />
      )}
      {view === "dev-console" && user.role === "developer" && (
        <DevConsoleView user={user} onAuthError={onAuthError} />
      )}

      {/* جولة S1 — نافذة تأكيد الخروج من الإعدادات بتغييرات غير محفوظة */}
      <AlertDialog open={pendingNavChild !== null} onOpenChange={(open) => !open && setPendingNavChild(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>تغييرات غير محفوظة في الإعدادات</AlertDialogTitle>
            <AlertDialogDescription>
              لديك تعديلات لم تُحفظ بعد. «متابعة بلا حفظ» ستهجرها وتبدّل الشاشة، و«البقاء» يعيدك للإعدادات لحفظها أو تجاهلها من الشريط الثابت.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="h-9">البقاء في الإعدادات</AlertDialogCancel>
            <AlertDialogAction
              className="h-9"
              onClick={(e) => {
                e.preventDefault();
                if (pendingNavChild) {
                  setSettingsDirty(false);
                  settingsDirtyRef.current = false;
                  setPendingNavChild(null);
                  applyChildNavigation(pendingNavChild.child, pendingNavChild.permissionsFilter);
                }
              }}
            >
              متابعة بلا حفظ
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* البحث الشامل — Ctrl+K أو زر الشريط العلوي */}
      <SearchDialog
        open={searchOpen}
        onOpenChange={setSearchOpen}
        onNavigate={navigate}
        onOpenContract={openContract}
        onOpenArchive={openArchive}
        onOpenInvoice={openInvoice}
        onOpenCustomerDetail={openCustomerDetail}
        user={user}
        onOpenVouchersWithQ={openVouchersWithQ}
      />
    </AppShell>
  );
}

function AuthSplash({ error }: { error?: boolean }) {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-4 bg-background">
      <div className="text-2xl font-extrabold text-primary-ink tracking-tight">ConTrack</div>
      {error ? (
        <p className="text-sm text-destructive">تعذر الاتصال بالخادم — حاول تحديث الصفحة</p>
      ) : (
        <div className="flex items-center gap-2 text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />
          <span className="text-sm">جارٍ التحقق من الجلسة…</span>
        </div>
      )}
    </div>
  );
}
