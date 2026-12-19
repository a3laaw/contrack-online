"use client";

/**
 * شاشة الفواتير — Task 107 (منهج النواة الواحدة):
 * فاتورة ببنود تُصدر قيدًا آليًا (مدين ذمم العملاء / دائن إيراد العقود)،
 * وحالة السداد مشتقة من سندات القبض (تخصيص FIFO آلي) — لا حذف بل إلغاء بقيد عكسي.
 * فلاتر الخادم (حالة/عميل/عقد/بحث) + KPI + جدول سطح مكتب وبطاقات موبايل +
 * تفاصيل بالبنود وسندات السداد والقيد المرتبط (فتح القيود اليومية) + طباعة PDF برأس الشركة.
 * زر «فاتورة جديدة» يعرض صفحة كاملة (InvoiceNewPage) مكان القائمة.
 */

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BadgeCheck,
  Ban,
  CheckCheck,
  Eye,
  FileStack,
  Loader2,
  Pencil,
  Plus,
  Printer,
  ReceiptText,
  ScrollText,
  Send,
  TriangleAlert,
  Wallet,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { InvoiceNewPage } from "./InvoiceNewPage";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { ApiError, apiGet, apiPatch, apiPost } from "./api";
import { SearchableSelect } from "./SearchableSelect";
import type {
  InvoiceDetailResponse,
  InvoiceRow,
  InvoiceStatus,
  InvoicesResponse,
  User,
} from "./contrack-types";
import { errMessage, isManagerRole } from "./contrack-types";
import { canCancelAccountingPerms, canWriteAccountingPerms, contractingEnabledPerms, type PermsMap } from "./nav-perms";
import { fmtDate, formatKWD, round3 } from "@/lib/format";
import { invoicePrintHref } from "@/lib/pdf/invoice-trial";
import { INV_STATE_APPROVED, INV_STATE_DRAFT, INV_STATE_SUBMITTED } from "@/lib/invoice-state-core";

interface InvoicesViewProps {
  user: User;
  /** بند ب — صلاحيات المستخدم (فاتورة جديدة/الإلغاء تختفيان لمن بلا إجرارهما) */
  perms?: PermsMap;
  onAuthError: () => void;
  /** فتح القيد المرتبط في شاشة القيود اليومية (نمط Task 106) */
  onOpenJournal?: (entryNo: string) => void;
  presetInvoiceId?: number | null;
  onConsumeInvoicePreset?: () => void;
}

const STATUS_LABEL: Record<InvoiceStatus, string> = {
  unpaid: "غير مسددة",
  partial: "جزئية",
  paid: "مسددة",
  void: "ملغاة",
};

const STATUS_BADGE_CLS: Record<InvoiceStatus, string> = {
  unpaid: "bg-status-warn-bg text-status-warn",
  partial: "bg-status-info-bg text-status-info",
  paid: "bg-status-done-bg text-status-done",
  void: "bg-muted text-muted-foreground",
};

function KpiCard({
  icon: Icon,
  label,
  value,
  sub,
  tone,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
  sub?: string;
  tone?: string;
}) {
  return (
    <Card className="gap-1 p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">{label}</span>
        <Icon className="size-4 shrink-0 text-primary-ink/70" />
      </div>
      <p className={`text-base font-bold tabular-nums sm:text-lg ${tone || ""}`}>{value}</p>
      {sub && <p className="text-[11px] text-muted-foreground">{sub}</p>}
    </Card>
  );
}

function StatusBadge({ status, legacy }: { status: InvoiceStatus; legacy?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1">
      <Badge className={`border-0 ${STATUS_BADGE_CLS[status]}`}>{STATUS_LABEL[status]}</Badge>
      {legacy && <Badge className="border-0 bg-muted text-[10px] text-muted-foreground">مرحَّلة</Badge>}
    </span>
  );
}

// Draft and submitted invoices are not posted; cancellation outranks both.
function isUnpostedInvoice(invoice: { state?: string; status: InvoiceStatus }) {
  return invoice.status !== "void" && (invoice.state === INV_STATE_DRAFT || invoice.state === INV_STATE_SUBMITTED);
}

function InvoiceStateBadges({ invoice }: { invoice: { state?: string; status: InvoiceStatus; legacy?: boolean } }) {
  if (invoice.status === "void") {
    return (
      <>
        {invoice.state !== INV_STATE_DRAFT && invoice.state !== INV_STATE_SUBMITTED && <StateBadge state={invoice.state} />}
        <StatusBadge status={invoice.status} legacy={invoice.legacy} />
      </>
    );
  }
  if (invoice.state === INV_STATE_SUBMITTED) {
    return <Badge className="border-0 bg-status-info-bg text-status-info">بانتظار الاعتماد</Badge>;
  }
  return (
    <>
      <StateBadge state={invoice.state} />
      {isUnpostedInvoice(invoice) ? <UnpostedDraftBadge /> : <StatusBadge status={invoice.status} legacy={invoice.legacy} />}
    </>
  );
}

/** إصلاح مسودة الخدمة — المسودة غير المرحّلة لا تُعرض كغير مسددة/مستحقة للتحصيل:
 * إجمالها ظاهر لكن شارة الحالة توضح أنها مسودة بلا قيد، والمتبقي يُعرض «—» (لا مستحق).
 * الفاتورة المعتمدة فقط تستمر في عرض حالة السداد العادية. */
function UnpostedDraftBadge() {
  return (
    <Badge
      className="border-0 bg-muted text-[10px] text-muted-foreground"
      title="مسودة بلا قيد محاسبي — لا تُعد غير مسددة ولا مستحقة للتحصيل حتى تُقدَّم وتُعتمد"
    >
      مسودة غير مرحّلة
    </Badge>
  );
}

// ===== ز2 — ولاية الاعتماد (docs/boq-state-timeline-design.md §3) =====
/** شارة الولاية: مسودة رمادية · مقدم تحذيرية · معتمد خضراء — المعتمد هو الافتراضي فتُعرض بصمت هادئ */
const STATE_BADGE_CLS: Record<string, string> = {
  مسودة: "bg-muted text-muted-foreground",
  مقدم: "bg-status-info-bg text-status-info",
  معتمد: "bg-status-done/15 text-status-done",
};

function StateBadge({ state }: { state?: string }) {
  if (!state) return null;
  return (
    <Badge
      className={`border-0 text-[11px] ${STATE_BADGE_CLS[state] ?? "bg-muted text-muted-foreground"}`}
      title={
        state === INV_STATE_DRAFT
          ? "مسودة بلا قيد — تُحرَّر ثم تُقدَّم فتُعتمد لنشر قيدها"
          : state === "مقدم"
            ? "مقدمة مقفلة التحرير — بانتظار الاعتماد (لحظة الحقيقة)"
            : "معتمدة — القيد منشور واللقطات مجمدة ولا تُعدَّل"
      }
    >
      {state}
    </Badge>
  );
}

/** المرحلة (أ) — شارة المحتجزات: المبلغ مع حالة الإفراج (معلّق/مُفرج عنه) */
function RetentionBadge({ amount, released }: { amount: number; released?: boolean }) {
  if (!(amount > 0)) return null;
  return (
    <Badge
      className={`border-0 text-[11px] ${released ? "bg-status-done/15 text-status-done" : "bg-status-warn/15 text-status-warn"}`}
      title={released ? "مُفرج عنه — يُحصّل بسند قبض عادي" : "معلّق — يُفرج عنه من صفحة الدفعات (مدير)"}
    >
      محتجز {formatKWD(amount)}
      {released ? " · مُفرج" : " · معلّق"}
    </Badge>
  );
}

export function InvoicesView({ user, onAuthError, perms, onOpenJournal, presetInvoiceId, onConsumeInvoicePreset }: InvoicesViewProps) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const manager = isManagerRole(user.role);
  // بند ب — الكتابة (فاتورة جديدة) والإلغاء خلف إجراءيهما
  const canWrite = canWriteAccountingPerms(perms, manager);
  const canCancel = canCancelAccountingPerms(perms, manager);
  // بند ج — فلتر العقود لوحدة المقاولات المفعّلة حصرًا
  const contractingOn = contractingEnabledPerms(user.modules);
  // بند الدفعة 2 — أعمدة وعبارات المقاولات على نطاق الموديولات؛ تسمية الوثيقة «مستخلص» للمقاولات و«فاتورة» للأساس
  const invNoun = contractingOn ? "المستخلص" : "الفاتورة";

  // ===== الفلاتر (خادمية عبر مفاتيح الاستعلام) =====
  const [statusFilter, setStatusFilter] = React.useState("all");
  const [stateFilter, setStateFilter] = React.useState("all");
  const [customerFilter, setCustomerFilter] = React.useState("all");
  const [contractFilter, setContractFilter] = React.useState("all");
  const [q, setQ] = React.useState("");

  // "Unpaid" means a posted receivable on this screen. Incompatible workflow
  // and financial filters have no intersection, without changing other API callers.
  const unpaid = statusFilter === "unpaid";
  const conflictingFilters = unpaid && stateFilter !== "all" && stateFilter !== INV_STATE_APPROVED;
  const filtersQs = React.useMemo(() => {
    const p = new URLSearchParams();
    if (statusFilter !== "all") p.set("status", statusFilter);
    if (unpaid) p.set("state", INV_STATE_APPROVED);
    else if (stateFilter !== "all") p.set("state", stateFilter);
    if (customerFilter !== "all") p.set("customerId", customerFilter);
    if (contractingOn && contractFilter !== "all") p.set("contractId", contractFilter);
    if (q.trim()) p.set("q", q.trim());
    return p.toString();
  }, [statusFilter, unpaid, stateFilter, customerFilter, contractingOn, contractFilter, q]);

  const invoicesQuery = useQuery<InvoicesResponse>({
    queryKey: ["invoices", filtersQs],
    queryFn: () => apiGet<InvoicesResponse>(`/api/invoices${filtersQs ? `?${filtersQs}` : ""}`),
    enabled: !conflictingFilters,
  });

  React.useEffect(() => {
    const e = invoicesQuery.error;
    if (e instanceof ApiError && e.status === 401) onAuthError();
  }, [invoicesQuery.error, onAuthError]);

  const allInvoices = conflictingFilters ? [] : invoicesQuery.data?.invoices ?? [];
  // (إصلاح M2) «السارية» للإجماليات = غير ملغاة ومعتمدة حصرًا — المسودة/المقدم
  // لا تستهلك المفوتر ولا المحصل ولا المتبقي (تتحسب لحظة الاعتماد — ز2 §3) —
  // والقائمة تعرض كل الفواتير بما فيها المسودات بشارات ولايتها.
  const items = allInvoices.filter((i) => i.status !== "void" && i.state === "معتمد");
  const voided = allInvoices.filter((i) => i.status === "void");

  // خيارات العملاء/العقود من كل النتائج (بغض الفلتر نفسه لتظل متاحة)
  const allForOptions = useQuery<InvoicesResponse>({
    queryKey: ["invoices", "options-base"],
    queryFn: () => apiGet<InvoicesResponse>("/api/invoices"),
    staleTime: 60_000,
  });
  const optionRows = allForOptions.data?.invoices ?? [];
  const customerOptions = (() => {
    const map = new Map<number, string>();
    for (const i of optionRows) map.set(i.customerId, i.customerName);
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1], "ar"));
  })();
  const contractOptions = (() => {
    const map = new Map<number, string>();
    for (const i of optionRows) if (i.contractId && i.contractNumber) map.set(i.contractId, i.contractNumber);
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1], "ar"));
  })();

  // ===== KPI (على نتائج الفلتر — الملغاة خارج الإجماليات) =====
  const totalInvoiced = round3(items.reduce((s, i) => s + i.total, 0));
  const totalPaid = round3(items.reduce((s, i) => s + i.paidAmount, 0));
  // (جولة 4 — P1-7): المؤشر والمتبقي المعروض = المستحق الآن بعد استبعاد المحتجز المعلق
  const totalOutstanding = round3(items.reduce((s, i) => s + Math.max(0, i.remainingNow ?? i.remaining), 0));
  const totalPendingRetention = round3(items.reduce((s, i) => s + Math.max(0, i.pendingRetention ?? 0), 0));
  const lastInvoice = [...items].sort((a, b) =>
    (b.invoiceDate + String(b.invoiceNo)).localeCompare(a.invoiceDate + String(a.invoiceNo))
  )[0] ?? null;

  // ===== تفاصيل =====
  const [detailId, setDetailId] = React.useState<number | null>(null);
  React.useEffect(() => {
    if (presetInvoiceId == null) return;
    setDetailId(presetInvoiceId);
    onConsumeInvoicePreset?.();
  }, [presetInvoiceId, onConsumeInvoicePreset]);
  const detailQuery = useQuery<InvoiceDetailResponse>({
    queryKey: ["invoice-detail", detailId],
    queryFn: () => apiGet<InvoiceDetailResponse>(`/api/invoices/${detailId}`),
    enabled: detailId !== null,
  });

  // ===== إلغاء (مدير) — بقيد عكسي =====
  const [voidTarget, setVoidTarget] = React.useState<InvoiceRow | null>(null);
  const [voidReason, setVoidReason] = React.useState("");
  const [voidError, setVoidError] = React.useState("");

  const voidMutation = useMutation({
    mutationFn: ({ id, reason }: { id: number; reason: string }) =>
      apiPatch(`/api/invoices/${id}?action=void`, { reason }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["invoices"] });
      qc.invalidateQueries({ queryKey: ["invoice-detail"] });
      qc.invalidateQueries({ queryKey: ["contract"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      setVoidTarget(null);
      setVoidReason("");
      toast({
        title: "أُلغيت الفاتورة",
        description: "نُشر قيد عكسي مرتبط يصفِ أثرها من الأستاذ العام",
      });
    },
    onError: (e) => {
      if (e instanceof ApiError && e.status === 401) onAuthError();
      setVoidError(errMessage(e));
      toast({ variant: "destructive", title: "تعذر إلغاء الفاتورة", description: errMessage(e) });
    },
  });

  // ===== ز2 — آلة الاعتماد: تقديم (مسودة←مقدم) واعتماد (مقدم←معتمد بنشر القيد وتجميد اللقطات) =====
  const stateMutation = useMutation({
    mutationFn: ({ id, action }: { id: number; action: "submit" | "approve" }) =>
      apiPost<{ state?: string; entryNo?: number }>(`/api/invoices/${id}/${action}`, {}),
    onSuccess: (res, vars) => {
      qc.invalidateQueries({ queryKey: ["invoices"] });
      qc.invalidateQueries({ queryKey: ["invoice-detail"] });
      qc.invalidateQueries({ queryKey: ["contract"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      toast({
        title: vars.action === "submit" ? `قُدّمت المسودة` : `اعتُمدت ${invNoun}`,
        description:
          vars.action === "submit"
            ? "انتقلت من «مسودة» إلى «مقدم» — مقفلة التحرير بانتظار الاعتماد"
            : `«لحظة الحقيقة»: نُشر قيد الإصدار ${res.entryNo ? `#${res.entryNo}` : ""} وجُمدت اللقطات — لا تعديل بعدها`,
      });
    },
    onError: (e) => {
      if (e instanceof ApiError && e.status === 401) onAuthError();
      toast({ variant: "destructive", title: "تعذر تنفيذ العملية", description: errMessage(e) });
    },
  });

  // ===== فاتورة جديدة — صفحة كاملة بدل النافذة =====
  const [newPage, setNewPage] = React.useState<{ presetCustomerId: string | null; editInvoiceId?: number | null } | null>(null);
  const openNew = () => {
    setNewPage({ presetCustomerId: customerFilter !== "all" ? customerFilter : null });
  };
  // بند الدفعة 6 — تعديل مسودة عبر المسار الموجود invoices/[id] (PATCH) — بلا قيد حتى الاعتماد
  const openEditDraft = (id: number) => {
    setNewPage({ presetCustomerId: null, editInvoiceId: id });
  };

  // صفحة «فاتورة جديدة» تُعرض مكان القائمة (بعد كل الـhooks — بلا مسار جديد) —
  // إصلاح 2: المفتاح يعيد تركيب المحرر لكل فتح فتنظف حالة تحميل/تحقق البنود بين المسودات
  if (newPage) {
    return (
      <InvoiceNewPage
        key={newPage.editInvoiceId ?? "new"}
        onAuthError={onAuthError}
        presetCustomerId={newPage.presetCustomerId}
        editInvoiceId={newPage.editInvoiceId ?? null}
        contractingOn={contractingOn}
        onSaved={() => setNewPage(null)}
        onCancel={() => setNewPage(null)}
      />
    );
  }

  const detail = detailQuery.data;
  const dInv = detail?.invoice;

  const isReadOnlyContractInvoice = (inv: InvoiceRow) => inv.contractHistoryReadOnly ?? (!contractingOn && inv.contractId != null);
  const renderRowActions = (inv: InvoiceRow) => (
    <div className="flex flex-wrap items-center justify-end gap-1">
      {isReadOnlyContractInvoice(inv) && <span className="text-xs text-muted-foreground">للقراءة فقط</span>}
      <Button
        variant="ghost"
        size="sm"
        className="h-7 gap-1 px-2 text-xs text-muted-foreground"
        onClick={() => setDetailId(inv.id)}
        aria-label={`تفاصيل الفاتورة ${inv.invoiceNumber}`}
      >
        <Eye className="size-3.5" />
        تفاصيل
      </Button>
      <Button
        variant="ghost"
        size="sm"
        className="h-7 gap-1 px-2 text-xs text-muted-foreground"
        onClick={() => window.open(invoicePrintHref(inv.id, inv.r3aTrialPreview), "_blank", "noopener")}
        aria-label={`طباعة الفاتورة ${inv.invoiceNumber}`}
      >
        <Printer className="size-3.5" />
        طباعة
      </Button>
      {!isReadOnlyContractInvoice(inv) && inv.status !== "void" && inv.state === INV_STATE_DRAFT && (
        <Button
          variant="outline"
          size="sm"
          className="h-7 gap-1 px-2 text-xs"
          onClick={() => openEditDraft(inv.id)}
          aria-label={`تعديل المسودة ${inv.invoiceNumber}`}
        >
          <Pencil className="size-3.5" />
          تعديل
        </Button>
      )}
      {!isReadOnlyContractInvoice(inv) && inv.status !== "void" && inv.state === INV_STATE_DRAFT && (
        <Button
          variant="outline"
          size="sm"
          className="h-7 gap-1 border-status-info/40 px-2 text-xs text-status-info hover:bg-status-info-bg hover:text-status-info"
          disabled={stateMutation.isPending}
          onClick={() => stateMutation.mutate({ id: inv.id, action: "submit" })}
          aria-label={`تقديم المسودة ${inv.invoiceNumber}`}
        >
          {stateMutation.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />}
          تقديم
        </Button>
      )}
      {!isReadOnlyContractInvoice(inv) && inv.status !== "void" && inv.state === "مقدم" && (
        <Button
          variant="outline"
          size="sm"
          className="h-7 gap-1 border-status-done/40 px-2 text-xs text-status-done hover:bg-status-done-bg hover:text-status-done"
          disabled={stateMutation.isPending}
          onClick={() => stateMutation.mutate({ id: inv.id, action: "approve" })}
          aria-label={`اعتماد ${invNoun} ${inv.invoiceNumber}`}
        >
          {stateMutation.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <CheckCheck className="size-3.5" />}
          اعتماد
        </Button>
      )}
      {canCancel && !isReadOnlyContractInvoice(inv) && inv.status !== "void" && (
        <Button
          variant="outline"
          size="sm"
          className="h-7 gap-1 border-status-danger/40 px-2 text-xs text-status-danger hover:bg-status-danger-bg hover:text-status-danger"
          onClick={() => {
            setVoidError("");
            setVoidReason("");
            setVoidTarget(inv);
          }}
        >
          <Ban className="size-3.5" />
          إلغاء
        </Button>
      )}
    </div>
  );

  return (
    <div className="space-y-4">
      {/* العنوان */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="flex items-center gap-2 text-lg font-extrabold sm:text-xl">
            <FileStack className="size-5 text-primary-ink" />
            الفواتير
          </h1>
          <p className="text-xs text-muted-foreground">
            فاتورة ببنود تُصدر قيدًا آليًا (ذمم/إيراد) — السداد عبر سندات القبض يحدّث حالتها آليًا.
          </p>
        </div>
        {canWrite && (
          <Button size="sm" className="h-9 gap-1.5" onClick={openNew}>
            <Plus className="size-4" />
            فاتورة جديدة
          </Button>
        )}
      </div>

      {/* KPI */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard
          icon={FileStack}
          label="إجمالي المفوتر"
          value={formatKWD(totalInvoiced)}
          sub={`${items.length} فاتورة سارية`}
          tone="text-status-done"
        />
        <KpiCard icon={Wallet} label="المحصّل من الفواتير" value={formatKWD(totalPaid)} sub="من سندات القبض المرتبطة" />
        <KpiCard
          icon={ReceiptText}
          label="المتبقي المستحق الآن"
          value={formatKWD(totalOutstanding)}
          sub={totalPendingRetention > 0 ? `بعد استبعاد محتجز معلق ${formatKWD(totalPendingRetention)}` : "صافي غير المسدد القابل للتحصيل"}
          tone={totalOutstanding > 0 ? "text-status-warn" : ""}
        />
        <KpiCard
          icon={BadgeCheck}
          label="آخر فاتورة"
          value={lastInvoice ? lastInvoice.invoiceNumber : "—"}
          sub={
            lastInvoice
              ? `${fmtDate(lastInvoice.invoiceDate)} · ${formatKWD(lastInvoice.total)} · ${lastInvoice.customerName}`
              : voided.length
                ? `الملغاة: ${voided.length}`
                : "لا فواتير بعد"
          }
        />
      </div>

      {/* الفلاتر */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
        <SearchableSelect
          value={statusFilter}
          onValueChange={setStatusFilter}
          options={[
            { value: "all", label: "كل الحالات المالية" },
            { value: "unpaid", label: "غير مسددة" },
            { value: "partial", label: "مسددة جزئيًا" },
            { value: "paid", label: "مسددة" },
            { value: "void", label: "ملغاة" },
            { value: "legacy", label: "المرحَّلة (أرشيف)" },
          ]}
          placeholder="الحالة المالية"
          searchPlaceholder="ابحث بالحالة…"
          emptyText="لا نتائج مطابقة"
        />
        {/* ز2 — فلتر ولاية الاعتماد (مسودة/مقدم/معتمد) */}
        <SearchableSelect
          value={stateFilter}
          onValueChange={setStateFilter}
          options={[
            { value: "all", label: "كل الولايات" },
            { value: INV_STATE_DRAFT, label: "مسودة (بلا قيد)" },
            { value: "مقدم", label: "مقدم (بانتظار الاعتماد)" },
            { value: "معتمد", label: "معتمد (القيد منشور)" },
          ]}
          placeholder="ولاية الاعتماد"
          searchPlaceholder="ابحث بالولاية…"
          emptyText="لا نتائج مطابقة"
        />
        <SearchableSelect
          value={customerFilter}
          onValueChange={(v) => {
            setCustomerFilter(v);
            setContractFilter("all");
          }}
          options={[
            { value: "all", label: "كل العملاء" },
            ...customerOptions.map(([id, name]) => ({ value: String(id), label: name })),
          ]}
          placeholder="العميل"
          searchPlaceholder="ابحث بالاسم…"
          emptyText="لا نتائج مطابقة"
        />
        {/* بند ج — فلتر العقود لوحدة المقاولات المفعّلة حصرًا */}
        {contractingOn && (
          <SearchableSelect
            value={contractFilter}
            onValueChange={setContractFilter}
            options={[
              { value: "all", label: "كل العقود" },
              ...contractOptions.map(([id, num]) => ({ value: String(id), label: num })),
            ]}
            placeholder="العقد"
            searchPlaceholder="ابحث برقم العقد…"
            emptyText="لا نتائج مطابقة"
          />
        )}
        <Input
          className="h-9"
          placeholder="بحث برقم الفاتورة/العميل/الوصف…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </div>

      {/* القائمة */}
      {invoicesQuery.isLoading || allForOptions.isLoading ? (
        <div className="space-y-2">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-14 w-full" />
          ))}
        </div>
      ) : invoicesQuery.isError ? (
        <Card>
          <CardContent className="py-8 text-center text-sm text-destructive">
            تعذر تحميل الفواتير — {errMessage(invoicesQuery.error)}
          </CardContent>
        </Card>
      ) : allInvoices.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-2 p-8 text-center">
            <FileStack className="size-8 text-muted-foreground/50" />
            <p className="text-sm font-medium">
              {filtersQs ? "لا نتائج مطابقة للفلاتر" : "لا فواتير بعد"}
            </p>
            <p className="text-xs text-muted-foreground">
              {contractingOn
                ? "أصدر مستخلصًا ببنوده — ينشر قيدًا آليًا (مدين ذمم العملاء / دائن إيراد العقود)."
                : "أصدر فاتورة ببنودها — تنشر قيدًا آليًا (مدين ذمم العملاء / دائن إيرادات الخدمات)."}
            </p>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* سطح المكتب */}
          <Card className="hidden md:block">
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="text-start">الرقم</TableHead>
                    <TableHead className="text-start">التاريخ</TableHead>
                    <TableHead className="text-start">العميل</TableHead>
                    {contractingOn && <TableHead className="text-start">العقد</TableHead>}
                    <TableHead className="text-start">الصافي</TableHead>
                    <TableHead className="text-start">المسدد</TableHead>
                    <TableHead className="text-start">المتبقي</TableHead>
                    {contractingOn && <TableHead className="text-start">المحتجزات</TableHead>}
                    <TableHead className="text-start">الحالة</TableHead>
                    <TableHead className="text-start">القيد</TableHead>
                    <TableHead className="text-start">إجراءات</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {allInvoices.map((inv) => (
                    <TableRow key={inv.id}>
                      <TableCell className="whitespace-nowrap font-mono text-xs font-bold">
                        {inv.invoiceNumber}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-xs">{fmtDate(inv.invoiceDate)}</TableCell>
                      <TableCell className="max-w-44">
                        <div className="truncate text-xs font-semibold" title={inv.customerName}>
                          {inv.customerName}
                        </div>
                      </TableCell>
                      {contractingOn && (
                        <TableCell className="whitespace-nowrap font-mono text-xs">
                          {inv.contractNumber ?? "—"}
                        </TableCell>
                      )}
                      <TableCell className="whitespace-nowrap text-xs font-bold tabular-nums">
                        {formatKWD(inv.total)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-xs tabular-nums text-status-done">
                        {formatKWD(inv.paidAmount)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-xs tabular-nums">
                        {isUnpostedInvoice(inv) ? (
                          // إصلاح مسودة الخدمة — المسودة بلا قيد: لا «مستحق للتحصيل»
                          <span className="text-muted-foreground" title="لم تُعتمد — لا مستحق للتحصيل">—</span>
                        ) : (inv.pendingRetention ?? 0) > 0 ? (
                          <div>
                            <div className="text-sm font-bold tabular-nums" dir="ltr">{formatKWD(inv.remainingNow ?? inv.remaining)}</div>
                            <div className="text-[10px] text-muted-foreground" dir="ltr">محتجز معلق {formatKWD(inv.pendingRetention ?? 0)}</div>
                          </div>
                        ) : (
                          formatKWD(inv.remainingNow ?? inv.remaining)
                        )}
                      </TableCell>
                      {contractingOn && (
                        <TableCell>
                          {(inv.retentionAmount ?? 0) > 0 ? (
                            <RetentionBadge amount={inv.retentionAmount ?? 0} released={inv.retentionReleased} />
                          ) : (
                            <span className="text-xs text-muted-foreground">—</span>
                          )}
                        </TableCell>
                      )}
                      <TableCell>
                        <span className="inline-flex items-center gap-1">
                          <InvoiceStateBadges invoice={inv} />
                        </span>
                      </TableCell>
                      <TableCell>
                        {inv.entryNo ? (
                          <button
                            type="button"
                            className="inline-flex items-center gap-1 rounded-full border border-primary/30 px-2 py-0.5 font-mono text-[11px] text-primary-ink hover:bg-primary/10"
                            onClick={() => onOpenJournal?.(String(inv.entryNo))}
                            aria-label={`فتح القيد رقم ${inv.entryNo}`}
                            title="فتح القيد في القيود اليومية"
                          >
                            <ScrollText className="size-3" />
                            <span dir="ltr">#{inv.entryNo}</span>
                          </button>
                        ) : (
                          <span className="text-xs text-muted-foreground">—</span>
                        )}
                      </TableCell>
                      <TableCell>{renderRowActions(inv)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          {/* موبايل */}
          <div className="space-y-2 md:hidden">
            {allInvoices.map((inv) => (
              <Card key={inv.id}>
                <CardContent className="space-y-2 p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-bold">{inv.invoiceNumber}</span>
                    <InvoiceStateBadges invoice={inv} />
                    <span className="ms-auto text-sm font-bold tabular-nums">{formatKWD(inv.total)}</span>
                  </div>
                  <div className="text-xs">
                    <span className="font-semibold">{inv.customerName}</span>
                    {(contractingOn || inv.contractId != null) && <span className="text-muted-foreground"> · {inv.contractNumber ?? "—"}</span>}
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-[11px] text-muted-foreground">
                    <span>{fmtDate(inv.invoiceDate)}</span>
                    <span>
                      مسدد <span className="tabular-nums text-status-done">{formatKWD(inv.paidAmount)}</span>
                    </span>
                    <span>
                      {isUnpostedInvoice(inv) ? (
                        // إصلاح مسودة الخدمة — المسودة بلا مستحق للتحصيل
                        <>متبقي <span className="text-muted-foreground">—</span></>
                      ) : (
                        <>متبقي <span className="tabular-nums">{formatKWD(inv.remaining)}</span></>
                      )}
                    </span>
                    {(inv.retentionAmount ?? 0) > 0 && (
                      <span>
                        محتجز <span className="tabular-nums text-status-warn">{formatKWD(inv.retentionAmount ?? 0)}</span>
                        {inv.retentionReleased ? " · مُفرج" : " · معلّق"}
                      </span>
                    )}
                    {inv.description && <span className="truncate">{inv.description}</span>}
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    {inv.entryNo && (
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 rounded-full border border-primary/30 px-2 py-0.5 text-[11px] text-primary-ink"
                        onClick={() => onOpenJournal?.(String(inv.entryNo))}
                        aria-label={`فتح القيد رقم ${inv.entryNo}`}
                      >
                        <ScrollText className="size-3" />
                        <span dir="ltr">قيد #{inv.entryNo}</span>
                      </button>
                    )}
                  </div>
                  {renderRowActions(inv)}
                </CardContent>
              </Card>
            ))}
          </div>
        </>
      )}

      {/* ===== حوار تفاصيل الفاتورة ===== */}
      <Dialog open={detailId !== null} onOpenChange={(o) => !o && setDetailId(null)}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex flex-wrap items-center gap-2">
              فاتورة {dInv?.invoiceNumber ?? ""}
              {dInv && <InvoiceStateBadges invoice={dInv} />}
            </DialogTitle>
            <DialogDescription>
              الإصدار ينشر قيدًا آليًا للذمم والإيراد، والسداد عبر سندات القبض.
            </DialogDescription>
          </DialogHeader>
          {detailQuery.isLoading ? (
            <div className="space-y-2">
              <Skeleton className="h-24 w-full" />
              <Skeleton className="h-32 w-full" />
            </div>
          ) : detailQuery.isError || !dInv ? (
            <p className="py-4 text-center text-sm text-destructive">{errMessage(detailQuery.error)}</p>
          ) : (
            <div className="space-y-4 text-sm">
              {/* بطاقة المعلومات */}
              <div className="grid grid-cols-2 gap-2 rounded-lg border bg-muted/30 p-3 text-xs sm:grid-cols-4">
                <div>
                  <div className="text-muted-foreground">العميل</div>
                  <div className="font-bold">{dInv.customerName}</div>
                  {dInv.customerCode && <div className="font-mono text-[10px] text-muted-foreground">{dInv.customerCode}</div>}
                </div>
                {(contractingOn || dInv.contractNumber) && <div>
                  <div className="text-muted-foreground">العقد</div>
                  <div className="font-mono font-bold">{dInv.contractNumber ?? "—"}</div>
                </div>}
                <div>
                  <div className="text-muted-foreground">التاريخ / الاستحقاق</div>
                  <div className="font-bold">
                    {fmtDate(dInv.invoiceDate)}
                    {dInv.dueDate ? ` → ${fmtDate(dInv.dueDate)}` : ""}
                  </div>
                </div>
                <div>
                  <div className="text-muted-foreground">القيد المرتبط</div>
                  {detail.entry ? (
                    <button
                      type="button"
                      className="inline-flex items-center gap-1 font-mono font-bold text-primary-ink hover:underline"
                      onClick={() => {
                        setDetailId(null);
                        onOpenJournal?.(String(detail.entry!.entryNo));
                      }}
                    >
                      <ScrollText className="size-3" />
                      <span dir="ltr">#{detail.entry.entryNo}</span>
                      <span className="text-[10px] font-normal text-muted-foreground">
                        {detail.entry.status === "posted" ? "منشور" : detail.entry.status}
                      </span>
                    </button>
                  ) : (
                    <div className="font-bold text-muted-foreground">{dInv.legacy ? "أرشيفية" : "—"}</div>
                  )}
                </div>
              </div>

              {dInv.status === "void" && dInv.voidReason && (
                <p className="rounded-lg border border-status-danger/40 bg-status-danger-bg p-2 text-xs font-semibold text-status-danger">
                  أُلغيت — السبب: {dInv.voidReason}
                </p>
              )}

              {/* البنود */}
              <div className="overflow-hidden rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="text-start">البيان</TableHead>
                      <TableHead className="text-start">الكمية</TableHead>
                      <TableHead className="text-start">السعر</TableHead>
                      <TableHead className="text-start">خصم%</TableHead>
                      <TableHead className="text-start">الإجمالي</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {detail.items.map((it, i) => (
                      <TableRow key={it.id ?? i}>
                        <TableCell className="text-xs">{it.description}</TableCell>
                        <TableCell className="text-xs tabular-nums">{it.quantity}</TableCell>
                        <TableCell className="text-xs tabular-nums">{formatKWD(it.unitPrice)}</TableCell>
                        <TableCell className="text-xs tabular-nums">{it.discountPct || "—"}</TableCell>
                        <TableCell className="text-xs font-bold tabular-nums">{formatKWD(it.lineTotal)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              {/* الإجماليات */}
              <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-5">
                {dInv.discountTotal > 0 && (
                  <div className="rounded-lg border bg-muted/30 p-2">
                    <div className="text-muted-foreground">قبل الخصم</div>
                    <div className="font-bold tabular-nums">{formatKWD(dInv.subtotal)}</div>
                  </div>
                )}
                {dInv.discountTotal > 0 && (
                  <div className="rounded-lg border bg-muted/30 p-2">
                    <div className="text-muted-foreground">الخصم</div>
                    <div className="font-bold tabular-nums text-status-danger">−{formatKWD(dInv.discountTotal)}</div>
                  </div>
                )}
                <div className="rounded-lg border bg-primary/5 p-2">
                  <div className="text-muted-foreground">الصافي</div>
                  <div className="text-sm font-extrabold tabular-nums text-primary-ink">{formatKWD(dInv.total)}</div>
                </div>
                <div className="rounded-lg border bg-muted/30 p-2">
                  <div className="text-muted-foreground">المسدد</div>
                  <div className="font-bold tabular-nums text-status-done">{formatKWD(dInv.paidAmount)}</div>
                </div>
                <div className="rounded-lg border bg-muted/30 p-2">
                  <div className="text-muted-foreground">المتبقي</div>
                  {isUnpostedInvoice(dInv) ? (
                    // إصلاح مسودة الخدمة — المسودة بلا قيد: لا مستحق للتحصيل
                    <div className="font-bold text-muted-foreground" title="لم تُعتمد — لا مستحق للتحصيل">—</div>
                  ) : (
                    <div className="font-bold tabular-nums">{formatKWD(dInv.remaining)}</div>
                  )}
                </div>
              </div>

              {/* سندات السداد */}
              <div>
                <h3 className="mb-1.5 text-xs font-bold text-primary-ink">
                  سندات السداد المرتبطة ({detail.payments.length})
                </h3>
                {detail.payments.length === 0 ? (
                  <p className="rounded-lg border bg-muted/20 p-2 text-xs text-muted-foreground">
                    لا سندات سداد مرتبطة بعد — يُخصص القبض آليًا FIFO عند تسجيل سندات القبض للعميل.
                  </p>
                ) : (
                  <div className="max-h-40 overflow-y-auto rounded-lg border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead className="text-start">السند</TableHead>
                          <TableHead className="text-start">التاريخ</TableHead>
                          <TableHead className="text-start">الطريقة</TableHead>
                          <TableHead className="text-start">المبلغ</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {detail.payments.map((p) => (
                          <TableRow key={p.id} className={p.cancelled ? "opacity-50" : ""}>
                            <TableCell className="font-mono text-xs" dir="ltr">
                              {p.voucherNumber}
                              {p.cancelled && <span className="ms-1 text-[10px] text-muted-foreground">(ملغى)</span>}
                            </TableCell>
                            <TableCell className="text-xs">{fmtDate(p.vdate)}</TableCell>
                            <TableCell className="text-xs">{p.method || "—"}</TableCell>
                            <TableCell className="text-xs font-bold tabular-nums">{formatKWD(p.amount)}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </div>

              {dInv.notes && (
                <div>
                  <div className="text-[11px] text-muted-foreground">ملاحظات</div>
                  <div className="whitespace-pre-wrap text-xs">{dInv.notes || "—"}</div>
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* ===== حوار إلغاء الفاتورة (مدير) — بقيد عكسي ===== */}
      <Dialog open={voidTarget !== null} onOpenChange={(o) => !o && setVoidTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <TriangleAlert className="size-4 text-status-danger" />
              إلغاء الفاتورة {voidTarget?.invoiceNumber ?? ""}
            </DialogTitle>
            <DialogDescription>
              يُنشر قيد عكسي مرتبط يصفِ أثر الفاتورة من الأستاذ (ذمم/إيراد) — لا حذف نهائي، وسبب الإلغاء إلزامي.
            </DialogDescription>
          </DialogHeader>
          <div className="rounded-lg border bg-muted/30 p-3 text-xs">
            <div className="flex justify-between">
              <span className="text-muted-foreground">{contractingOn ? "العميل / العقد" : "العميل"}</span>
              <span className="font-bold">
                {voidTarget?.customerName ?? "—"}{contractingOn ? ` · ${voidTarget?.contractNumber ?? "—"}` : ""}
              </span>
            </div>
            <div className="mt-1 flex justify-between">
              <span className="text-muted-foreground">الصافي</span>
              <span className="font-extrabold tabular-nums">{formatKWD(voidTarget?.total ?? 0)}</span>
            </div>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="void-reason" className="text-xs font-semibold">
              سبب الإلغاء *
            </label>
            <Textarea
              id="void-reason"
              rows={2}
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
              placeholder="مثال: خطأ في الإصدار — تصحيح بالفاتورة الجديدة"
            />
          </div>
          {voidError && (
            <p className="rounded-lg border border-destructive/40 bg-destructive/5 p-2 text-xs font-semibold text-destructive">
              {voidError}
            </p>
          )}
          <DialogFooter>
            <Button variant="outline" className="h-9" onClick={() => setVoidTarget(null)}>
              رجوع
            </Button>
            <Button
              variant="destructive"
              className="h-9"
              disabled={voidMutation.isPending || !voidReason.trim()}
              onClick={() => voidTarget && voidMutation.mutate({ id: voidTarget.id, reason: voidReason.trim() })}
            >
              {voidMutation.isPending && <Loader2 className="size-4 animate-spin" />}
              إلغاء الفاتورة
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
