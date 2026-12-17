"use client";

/**
 * «فاتورة جديدة» — صفحة كاملة (بدل النافذة السابقة) — Task 107:
 * العميل إجباري والعقد اختياري (بدون عقد = فاتورة خدمات مباشرة)، محرر بنود
 * (وصف/كمية/سعر/خصم%) بإجماليات حية محصلة على الرأس، تاريخ/استحقاق، ملاحظات.
 * الإصدار ينشر قيدًا آليًا (مدين ذمم العملاء / دائن إيراد العقود) داخل معاملة واحدة.
 * تُعرض مكان شاشة الفواتير (بلا مسار جديد)، والشريط السفلي sticky.
 * ز1 (docs/boq-state-timeline-design.md §2): مع عقد — منتقي بند BOQ لكل سطر:
 * السعر والوصف يُملآن من البند، والمتاح الكمي (كمية البند − المفوتر) يُحارس آليًا.
 */

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Plus, ScrollText, Trash2, TriangleAlert } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { ApiError, apiGet, apiPatch, apiPost } from "./api";
import { SearchableSelect } from "./SearchableSelect";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type {
  ContractDetailResponse,
  CustomerDetailResponse,
  CustomersResponse,
  InvoicesResponse,
} from "./contrack-types";
import { errMessage } from "./contrack-types";
import { formatKWD, round3 } from "@/lib/format";
import { INV_STATE_APPROVED } from "@/lib/invoice-state-core";

interface InvoiceNewPageProps {
  onAuthError: () => void;
  /** عميل محدد مسبقًا من فلتر الشاشة */
  presetCustomerId?: string | null;
  /** بند الدفعة 6 — معرف مسودة للتحرير عبر PATCH /api/invoices/[id] (مسودة حصرًا) */
  editInvoiceId?: number | null;
  /** بند الدفعة 2 — هل وحدة المقاولات مفعّلة؟ (عناصر العقد/BOQ/المحتجزات) — الافتراضي مفعّلة للتوافق */
  contractingOn?: boolean;
  /** بعد الإصدار الناجح — تُغلق الصفحة من الشاشة المستدعية */
  onSaved?: () => void;
  /** العودة لقائمة الفواتير */
  onCancel: () => void;
}

interface DraftItem {
  description: string;
  quantity: string;
  unitPrice: string;
  discountPct: string;
  /** ز1 — بند BOQ المرتبط ("none" = سطر حر) */
  boqItemId: string;
}

/** بند BOQ كما تعيده /api/contracts/[id]/boq (ز1 — مع المفوتر والمتاح) */
interface BoqOption {
  id: number;
  itemNo: string;
  divisionCode: string;
  description: string;
  qty: number;
  unit: string;
  unitPrice: number;
  invoicedQty: number;
  availableQty: number;
}

const EMPTY_ITEM: DraftItem = { description: "", quantity: "1", unitPrice: "", discountPct: "0", boqItemId: "none" };

type SavedDraftItem = { description: string; quantity: number; unitPrice: number; discountPct: number; boqItemId: number | null };

function isSavedDraftItems(value: unknown): value is SavedDraftItem[] {
  return Array.isArray(value) && value.length > 0 && value.every((row: unknown) => {
    if (typeof row !== "object" || row === null || Array.isArray(row)) return false;
    const { description, quantity, unitPrice, discountPct, boqItemId } = row as Record<string, unknown>;
    return typeof description === "string" && description.trim().length > 0 &&
      typeof quantity === "number" && Number.isFinite(quantity) && quantity > 0 &&
      typeof unitPrice === "number" && Number.isFinite(unitPrice) && unitPrice >= 0 &&
      typeof discountPct === "number" && Number.isFinite(discountPct) && discountPct >= 0 && discountPct <= 100 &&
      (boqItemId === null || (typeof boqItemId === "number" && Number.isSafeInteger(boqItemId) && boqItemId > 0));
  });
}

function parseDraftNumber(value: string): number {
  const text = value.replace(/,/g, "").trim();
  return text === "" ? NaN : Number(text);
}

function todayStr(): string {
  return new Date().toISOString().slice(0, 10);
}

const num = (s: string): number => {
  const n = Number(String(s).replace(/,/g, "").trim());
  return Number.isFinite(n) ? n : 0;
};

const r3 = (n: number): number => round3(n);

export function InvoiceNewPage({ onAuthError, presetCustomerId, onSaved, onCancel,
  editInvoiceId = null,
  contractingOn = true,
}: InvoiceNewPageProps) {
  const { toast } = useToast();
  const qc = useQueryClient();

  // ===== الرأس =====
  const [nCustomerId, setNCustomerId] = React.useState(presetCustomerId ?? "none");
  const [nContractId, setNContractId] = React.useState("none"); // none = بدون عقد
  const [nDate, setNDate] = React.useState(todayStr());
  const [nDueDate, setNDueDate] = React.useState("");
  const [nDescription, setNDescription] = React.useState("");
  const [nNotes, setNNotes] = React.useState("");
  const [newError, setNewError] = React.useState("");
  // ز2 — «حفظ كمسودة» خيار صريح (docs/boq-state-timeline-design.md §3):
  // المسودة بلا قيد ولا لقطات مجمدة — تُحرَّر ثم تُقدَّم فتُعتمد لنشر قيدها — الغياب يعني الإصدار الفوري كما اليوم
  const [nAsDraft, setNAsDraft] = React.useState(false);
  // بند الدفعة 6 — وضع التعديل: مسودة موجودة تُحمَّل وتُحفظ عبر PATCH — بلا قيد حتى الاعتماد
  const isEdit = editInvoiceId != null;
  const invNoun = contractingOn ? "المستخلص" : "الفاتورة";

  // ===== البنود =====
  const [items, setItems] = React.useState<DraftItem[]>([{ ...EMPTY_ITEM, description: "" }]);

  const totals = React.useMemo(() => {
    let subtotal = 0;
    let total = 0;
    for (const it of items) {
      const q = num(it.quantity);
      const p = num(it.unitPrice);
      const d = Math.min(100, Math.max(0, num(it.discountPct)));
      const gross = r3(q * p);
      subtotal = r3(subtotal + gross);
      total = r3(total + r3(gross * (1 - d / 100)));
    }
    return { subtotal, discountTotal: r3(subtotal - total), total };
  }, [items]);

  const customersQuery = useQuery<CustomersResponse>({
    queryKey: ["customers", ""],
    queryFn: () => apiGet<CustomersResponse>("/api/customers"),
  });
  const nCustomers = (customersQuery.data?.customers ?? []).map((c) => ({ id: c.id, name: c.name }));

  const nCustomerIdNum = nCustomerId !== "none" ? Number(nCustomerId) : null;
  const custContractsQuery = useQuery<CustomerDetailResponse>({
    queryKey: ["customer", nCustomerIdNum],
    queryFn: () => apiGet<CustomerDetailResponse>(`/api/customers/${nCustomerIdNum}`),
    enabled: nCustomerIdNum !== null,
  });
  const nContracts = (custContractsQuery.data?.contracts ?? []).filter((c) => c.status !== "ملغى");

  const nContractIdNum = nContractId !== "none" ? Number(nContractId) : null;
  const contractDetailQuery = useQuery<ContractDetailResponse>({
    queryKey: ["contract", nContractIdNum],
    queryFn: () => apiGet<ContractDetailResponse>(`/api/contracts/${nContractIdNum}`),
    enabled: nContractIdNum !== null,
    retry: false,
  });
  const nCurrent = contractDetailQuery.data ? Number(contractDetailQuery.data.current || 0) : null;
  // المرحلة (أ) — الدفعة المقدمة على العقد (للاسترداد التقديري)
  const nAdvance = contractDetailQuery.data?.contract?.advanceAmount ?? 0;
  const nAdvancePct = contractDetailQuery.data?.contract?.advanceRecoveryPct ?? 0;

  // ز1 — بنود BOQ للعقد (منتقي البند + حارس المتاح على الواجهة — الخادم يُحارس حصرًا)
  const contractBoqQuery = useQuery<{ items: BoqOption[] }>({
    queryKey: ["contract", nContractIdNum, "boq"],
    queryFn: () => apiGet<{ items: BoqOption[] }>(`/api/contracts/${nContractIdNum}/boq`),
    enabled: nContractIdNum !== null,
  });
  const nBoqItems = contractBoqQuery.data?.items ?? [];
  const boqById = new Map(nBoqItems.map((b) => [b.id, b]));
  const boqOptions = nBoqItems.map((b) => ({
    value: String(b.id),
    label: `${b.itemNo ? `${b.itemNo} · ` : ""}${b.description.length > 55 ? `${b.description.slice(0, 55)}…` : b.description}`,
  }));

  // The approval total is server-calculated for existing drafts; creation
  // uses the same approved-only filter on its contract invoice query.
  const approvedQuery = `contractId=${nContractIdNum}&state=${encodeURIComponent(INV_STATE_APPROVED)}`;
  const contractInvoicesQuery = useQuery<InvoicesResponse>({
    queryKey: ["invoices", approvedQuery],
    queryFn: () => apiGet<InvoicesResponse>(`/api/invoices?${approvedQuery}`),
    enabled: !isEdit && nContractIdNum !== null,
  });

  // Validate the current response during render. A refetch must not leave a window
  // where Save is enabled by the previous response while an effect catches up.
  const editQuery = useQuery<{
    invoice?: {
      id: number; invoiceNumber: string; customerId: number; customerName: string;
      contractId: number | null; contractNumber: string | null; contractName: string | null;
      invoiceDate: string; dueDate: string; description: string; notes?: string | null;
      state: string; status: string; revision: string; retentionRate: number; retentionAmount: number;
    };
    items?: unknown;
    financials?: { current: number; invoiced: number; remaining: number } | null;
  }>({
    queryKey: ["invoice-edit", editInvoiceId],
    queryFn: () => apiGet(`/api/invoices/${editInvoiceId}`),
    enabled: isEdit,
    refetchOnMount: "always",
  });
  const savedInvoice = editQuery.data?.invoice;
  const editFinancials = editQuery.data?.financials;
  const nInvoiced = isEdit ? editFinancials?.invoiced ?? null : contractInvoicesQuery.data
    ? round3(contractInvoicesQuery.data.invoices.filter((i) => i.status !== "void" && i.state === INV_STATE_APPROVED).reduce((s, i) => s + i.total, 0))
    : null;
  const capCurrent = isEdit ? editFinancials?.current ?? null : nCurrent;
  const nRemaining = isEdit ? editFinancials?.remaining ?? null
    : capCurrent !== null && nInvoiced !== null ? round3(capCurrent - nInvoiced) : null;
  const nExceeds = nRemaining !== null && totals.total > nRemaining + 0.001;

  // Draft edits keep the saved retention snapshot, never recompute it from edited lines.
  const [nRetentionRate, setNRetentionRate] = React.useState("0");
  const retentionRateNum = isEdit ? savedInvoice?.retentionRate ?? 0 : Math.min(25, Math.max(0, num(nRetentionRate)));
  const retentionAmount = isEdit ? savedInvoice?.retentionAmount ?? 0 : round3((totals.total * retentionRateNum) / 100);
  const advanceRecoveryEstimate = round3(Math.min((totals.total * nAdvancePct) / 100, nAdvance));
  const netDue = round3(totals.total - retentionAmount);
  const savedItems = editQuery.data?.items;
  const editReady = savedInvoice?.state === "مسودة" && savedInvoice.status !== "void" &&
    savedInvoice.id === editInvoiceId && typeof savedInvoice.revision === "string" && !!savedInvoice.revision && isSavedDraftItems(savedItems);
  const [editHydrated, setEditHydrated] = React.useState(false);
  const originalDraftLines = React.useRef<DraftItem[] | null>(null);
  const originalRevision = React.useRef<string | null>(null);
  const [saveConflict, setSaveConflict] = React.useState(false);
  const originalDraftHeader = React.useRef<{ dueDate: string; description: string; notes: string } | null>(null);
  React.useEffect(() => {
    if (!isEdit || editHydrated || editQuery.isLoading || editQuery.isFetching || editQuery.isError || !editReady) return;
    setNCustomerId(String(savedInvoice.customerId));
    setNContractId(savedInvoice.contractId != null ? String(savedInvoice.contractId) : "none");
    setNDate(savedInvoice.invoiceDate || "");
    const initialHeader = {
      dueDate: savedInvoice.dueDate || "",
      description: (savedInvoice.description || "").trim(),
      notes: (savedInvoice.notes || "").trim(),
    };
    originalDraftHeader.current = initialHeader;
    originalRevision.current = savedInvoice.revision;
    setNDueDate(initialHeader.dueDate);
    setNDescription(savedInvoice.description || "");
    setNNotes(savedInvoice.notes || "");
    setNAsDraft(true);
    const initialLines = savedItems.map((it) => ({
      description: it.description,
      quantity: String(it.quantity),
      unitPrice: String(it.unitPrice),
      discountPct: String(it.discountPct),
      boqItemId: it.boqItemId === null ? "none" : String(it.boqItemId),
    }));
    originalDraftLines.current = initialLines;
    setItems(initialLines);
    setEditHydrated(true);
  }, [isEdit, editHydrated, editQuery.isLoading, editQuery.isFetching, editQuery.isError, editReady, savedInvoice, savedItems]);
  const editRevisionChanged = isEdit && editHydrated && savedInvoice != null && savedInvoice.revision !== originalRevision.current;
  const editConflict = saveConflict || editRevisionChanged;
  const editLoadBlocked = isEdit && (editQuery.isLoading || editQuery.isFetching || editQuery.isError || !editHydrated || !editReady || editConflict);

  // ===== الإصدار — ينشر القيد الآلي داخل المعاملة (المسودة تُحفظ بلا قيد — ز2) =====
  // بند الدفعة 6 — الحفظ: POST للإنشاء، PATCH للمسودة المعدَّلة (بلا قيد — الاعتماد يرحّل مرة واحدة)
  const createMutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      isEdit
        ? apiPatch<{ invoice?: { invoiceNumber?: string; entryNo?: number | null } }>(`/api/invoices/${editInvoiceId}`, body)
        : apiPost<{ invoice?: { invoiceNumber?: string; entryNo?: number | null } }>("/api/invoices", body),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ["invoices"] });
      qc.invalidateQueries({ queryKey: ["contract"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      onSaved?.();
      const isDraft = !res.invoice?.entryNo;
      toast({
        title: isDraft ? "حُفظت كمسودة" : "صدرت الفاتورة",
        description: isDraft
          ? `${res.invoice?.invoiceNumber ?? ""} — بلا قيد حتى التقديم والاعتماد (لحظة الحقيقة) — قابلة للتحرير الآن`
          : `${res.invoice?.invoiceNumber ?? ""} — قيد آلي #${res.invoice?.entryNo ?? ""} (مدين ذمم / دائن إيراد)`,
      });
    },
    onError: (e) => {
      if (isEdit && e instanceof ApiError && e.status === 409) {
        setSaveConflict(true);
        void editQuery.refetch();
        return;
      }
      if (e instanceof ApiError && e.status === 401) onAuthError();
      setNewError(errMessage(e));
      toast({ variant: "destructive", title: "رُفضت الفاتورة", description: errMessage(e) });
    },
  });

  const updateItem = (idx: number, patch: Partial<DraftItem>) => {
    setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
  };

  // ز1 — اختيار بند BOQ: الوصف (إن كان فارغًا) والسعر يُملآن من البند — والمسح يعيد سطرًا حرًا
  const selectBoqItem = (idx: number, raw: string) => {
    const boqItemId = raw === "" ? "none" : raw;
    const item = boqItemId !== "none" ? boqById.get(Number(boqItemId)) : undefined;
    setItems((prev) =>
      prev.map((it, i) =>
        i === idx
          ? {
              ...it,
              boqItemId,
              description: item && !it.description.trim() ? item.description : it.description,
              unitPrice: item && item.unitPrice > 0 ? String(item.unitPrice) : it.unitPrice,
            }
          : it
      )
    );
  };

  // ز1 — حارس المتاح على الواجهة (مرآة الخادم): Σ كميات الأسطر على البند ≤ المتاح
  const boqQtyInForm = new Map<number, number>();
  for (const it of items) {
    if (it.boqItemId === "none") continue;
    const id = Number(it.boqItemId);
    boqQtyInForm.set(id, r3((boqQtyInForm.get(id) || 0) + num(it.quantity)));
  }
  const boqViolationFor = (boqItemId: string): { want: number; available: number } | null => {
    if (boqItemId === "none") return null;
    const id = Number(boqItemId);
    const item = boqById.get(id);
    if (!item) return null;
    const want = boqQtyInForm.get(id) || 0;
    return want > item.availableQty + 0.001 ? { want, available: item.availableQty } : null;
  };

  const submitNew = () => {
    // إصلاح 2 — حارس كتابة: بلا أي PATCH/POST ما لم تُحمَّل بنود المسودة المتحققة فعليًا
    if (editLoadBlocked) return;
    if (nCustomerId === "none") {
      toast({ variant: "destructive", title: "اختر العميل" });
      return;
    }
    if (!nDate) {
      toast({ variant: "destructive", title: "حدد تاريخ الفاتورة" });
      return;
    }
    const clean = isEdit ? items : items.filter((it) => {
      const price = parseDraftNumber(it.unitPrice);
      return it.description.trim() && num(it.quantity) > 0 && Number.isFinite(price) && price >= 0;
    });
    if (isEdit && clean.some((it) => {
      const quantity = parseDraftNumber(it.quantity);
      const price = parseDraftNumber(it.unitPrice);
      const discount = parseDraftNumber(it.discountPct);
      return !it.description.trim() || !Number.isFinite(quantity) || quantity <= 0 ||
        !Number.isFinite(price) || price < 0 || !Number.isFinite(discount) || discount < 0 || discount > 100;
    })) {
      toast({ variant: "destructive", title: "راجع بيانات كل بند قبل الحفظ" });
      return;
    }
    if (clean.length === 0) {
      toast({ variant: "destructive", title: "أضف بندًا واحدًا على الأقل (وصف + كمية + سعر)" });
      return;
    }
    if (!(totals.total > 0)) {
      toast({ variant: "destructive", title: "صافي الفاتورة يجب أن يكون أكبر من صفر" });
      return;
    }
    setNewError("");
    const initial = originalDraftLines.current;
    const sameLines = isEdit && initial?.length === clean.length && clean.every((line, index) => {
      const saved = initial[index];
      return line.description === saved.description && num(line.quantity) === num(saved.quantity) &&
        num(line.unitPrice) === num(saved.unitPrice) && num(line.discountPct) === num(saved.discountPct) &&
        line.boqItemId === saved.boqItemId;
    });
    const initialHeader = originalDraftHeader.current;
    const description = nDescription.trim();
    const notes = nNotes.trim();
    // Omit untouched optional fields, including blanks. An intentional clear
    // still sends an empty string, and a refetch never changes the original snapshot.
    const optionalHeader = isEdit ? (initialHeader ? {
      ...(nDueDate !== initialHeader.dueDate ? { dueDate: nDueDate } : {}),
      ...(description !== initialHeader.description ? { description } : {}),
      ...(notes !== initialHeader.notes ? { notes } : {}),
    } : {}) : { dueDate: nDueDate || undefined, description: description || undefined, notes: notes || undefined };
    createMutation.mutate({
      ...(!isEdit ? {
        customerId: Number(nCustomerId),
        contractId: nContractIdNum ?? undefined,
        retentionRate: nContractIdNum !== null ? retentionRateNum : undefined,
        state: nAsDraft ? "مسودة" : undefined,
      } : { revision: originalRevision.current }),
      invoiceDate: nDate,
      ...optionalHeader,
      ...(sameLines ? {} : { items: clean.map((it) => ({
        description: it.description.trim(),
        quantity: num(it.quantity),
        unitPrice: num(it.unitPrice),
        discountPct: num(it.discountPct),
        boqItemId: it.boqItemId !== "none" ? Number(it.boqItemId) : undefined,
      })) }),
    });
  };

  return (
    <div className="space-y-4">
      {/* ===== رأس الصفحة ===== */}
      <div>
        <p className="text-xs text-muted-foreground">المحاسبة ← الفواتير</p>
        <h1 className="text-xl font-bold">{isEdit ? `تعديل مسودة ${invNoun} ${editQuery.data?.invoice?.invoiceNumber ?? ""}` : `فاتورة جديدة`}</h1>
        <p className="text-sm text-muted-foreground">
          العميل إجباري والعقد اختياري — الإصدار ينشر قيدًا آليًا متوازنًا: مدين ذمم العملاء (1121) / دائن إيراد العقود (4100).
        </p>
      </div>

      {isEdit && editConflict && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm font-semibold text-destructive" role="alert">
          <p>لا يمكن الحفظ بهذه النسخة. ما زالت تعديلاتك ظاهرة هنا ولم تُحفظ. انسخ ما تريد الاحتفاظ به، ثم أغلق المحرر وافتح أحدث نسخة من القائمة.</p>
          {editRevisionChanged && savedInvoice && (
            <details className="mt-2 text-foreground">
              <summary className="cursor-pointer">عرض أحدث نسخة محفوظة (للقراءة فقط)</summary>
              <dl className="mt-2 space-y-1 break-words font-normal">
                <div><dt className="inline font-semibold">الحالة: </dt><dd className="inline">{savedInvoice.status === "void" ? "ملغاة" : savedInvoice.state}</dd></div>
                <div><dt className="inline font-semibold">تاريخ الفاتورة: </dt><dd className="inline">{savedInvoice.invoiceDate || "—"}</dd></div>
                <div><dt className="inline font-semibold">تاريخ الاستحقاق: </dt><dd className="inline">{savedInvoice.dueDate || "—"}</dd></div>
                <div><dt className="inline font-semibold">الوصف: </dt><dd className="inline">{savedInvoice.description || "—"}</dd></div>
                <div><dt className="inline font-semibold">الملاحظات: </dt><dd className="inline">{savedInvoice.notes || "—"}</dd></div>
              </dl>
              {isSavedDraftItems(savedItems) && (
                <ul className="my-2 list-inside list-disc break-words font-normal">
                  {savedItems.map((item, index) => <li key={index}>{item.description} · <span dir="ltr">{item.quantity} × {formatKWD(item.unitPrice)} · {item.discountPct}%</span></li>)}
                </ul>
              )}
            </details>
          )}
        </div>
      )}
      {isEdit && !editConflict && !editQuery.isLoading && !editQuery.isFetching && (editQuery.isError || !editReady) && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm font-semibold text-destructive" role="alert">
          {savedInvoice && (savedInvoice.state !== "مسودة" || savedInvoice.status === "void")
            ? "هذه الفاتورة ليست مسودة قابلة للتحرير."
            : "تعذّر تحميل مسودة ببنود محفوظة صالحة. أُوقف الحفظ حفاظًا على البيانات."}
        </div>
      )}
      {isEdit && !editHydrated && (editQuery.isLoading || editQuery.isFetching) && (
        <p role="status" className="text-sm text-muted-foreground">جارٍ تحميل المسودة المحفوظة…</p>
      )}
      <fieldset disabled={isEdit && !editHydrated} className="min-w-0 space-y-4">
      {/* ===== رأس الفاتورة ===== */}
      <Card>
        <CardContent className="p-4 md:p-6">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            <div className="space-y-1.5">
              <Label className="text-xs" htmlFor={isEdit ? "draft-customer" : undefined}>العميل {isEdit ? "(للقراءة فقط)" : "*"}</Label>
              {isEdit ? (
                <Input id="draft-customer" value={savedInvoice?.customerName ?? ""} readOnly />
              ) : <SearchableSelect
                value={nCustomerId}
                onValueChange={(v) => {
                  setNCustomerId(v);
                  setNContractId("none");
                }}
                options={nCustomers.map((c) => ({ value: String(c.id), label: c.name }))}
                placeholder="اختر العميل"
                searchPlaceholder="ابحث بالاسم…"
                emptyText="لا نتائج مطابقة"
              />}
            </div>
            {contractingOn && (
            <div className="space-y-1.5">
              <Label className="text-xs" htmlFor={isEdit ? "draft-contract" : undefined}>العقد {isEdit ? "(للقراءة فقط)" : "(اختياري)"}</Label>
              {isEdit ? (
                <Input id="draft-contract" value={savedInvoice?.contractId == null ? "بدون عقد"
                  : [savedInvoice.contractNumber, savedInvoice.contractName].filter(Boolean).join(" · ")} readOnly />
              ) : <Select
                value={nContractId}
                onValueChange={(v) => {
                  setNContractId(v);
                  // ز1 — تغيير العقد يفك ربط الأسطر ببنود BOQ (بنود عقد آخر لا تنتمي هنا)
                  setItems((prev) => prev.map((it) => ({ ...it, boqItemId: "none" })));
                }}
                disabled={nCustomerId === "none"}
              >
                <SelectTrigger className="h-9">
                  <SelectValue
                    placeholder={nCustomerId === "none" ? "اختر عميلًا أولًا" : "بدون عقد / اختر العقد"}
                  />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">بدون عقد</SelectItem>
                  {nContracts.map((c) => (
                    <SelectItem key={c.id} value={String(c.id)}>
                      {c.contractNumber} — {c.contractName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>}
            </div>
            )}
            <div className="space-y-1.5">
              <Label className="text-xs">تاريخ الفاتورة *</Label>
              <Input type="date" className="h-9" value={nDate} onChange={(e) => setNDate(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">تاريخ الاستحقاق</Label>
              <Input type="date" className="h-9" value={nDueDate} onChange={(e) => setNDueDate(e.target.value)} />
            </div>
            <div className="space-y-1.5 md:col-span-1 lg:col-span-2">
              <Label className="text-xs">وصف عام</Label>
              <Input
                className="h-9"
                placeholder={contractingOn ? "مثال: المستخلص رقم 2 — أعمال الحفر" : "مثال: خدمات استشارية — دفعة أولى"}
                value={nDescription}
                onChange={(e) => setNDescription(e.target.value)}
              />
            </div>

            {/* بطاقة السقف — عند الربط بعقد */}
            {nContractIdNum !== null && (
              <div className="grid grid-cols-3 gap-2 rounded-lg border bg-muted/30 p-3 text-center text-xs md:col-span-2 lg:col-span-3">
                <div>
                  <div className="text-muted-foreground">القيمة الحالية</div>
                  <div className="font-mono font-bold tabular-nums" dir="ltr">
                    {capCurrent !== null ? formatKWD(capCurrent) : "…"}
                  </div>
                </div>
                <div>
                  <div className="text-muted-foreground">المفوتر سابقًا</div>
                  <div className="font-mono font-bold tabular-nums" dir="ltr">
                    {nInvoiced !== null ? formatKWD(nInvoiced) : "…"}
                  </div>
                </div>
                <div>
                  <div className="text-muted-foreground">المتبقي للفواتير</div>
                  <div
                    className={`font-mono font-extrabold tabular-nums ${
                      nRemaining !== null && nRemaining < -0.001 ? "text-status-danger" : "text-status-done"
                    }`}
                    dir="ltr"
                  >
                    {nRemaining !== null ? formatKWD(nRemaining) : "…"}
                  </div>
                </div>
              </div>
            )}
            {nExceeds && (
              <p className="flex items-center gap-1.5 rounded-lg border border-status-warn/40 bg-status-warn-bg p-2 text-xs font-semibold text-status-warn md:col-span-2 lg:col-span-3">
                <TriangleAlert className="size-3.5 shrink-0" />
                الصافي يتجاوز المتبقي من العقد ({formatKWD(nRemaining ?? 0)}) — {isEdit ? "لن يقبل الخادم تعديل البنود بهذا الإجمالي" : "سيُرفض من الخادم"}
              </p>
            )}

            {/* المرحلة (أ) — المحتجزات والدفعة المقدمة (فقط مع عقد — المفهوم تعاقدي) */}
            {nContractIdNum !== null && (
              <div className="space-y-2 rounded-lg border bg-muted/30 p-3 md:col-span-2 lg:col-span-3">
                <div className="flex flex-wrap items-center gap-2">
                  {isEdit ? (
                    <p className="text-xs text-muted-foreground">
                      المحتجزات المحفوظة (للقراءة فقط): <span dir="ltr">{retentionRateNum}%</span>،
                      <span className="font-bold tabular-nums" dir="ltr"> {formatKWD(retentionAmount)}</span>
                    </p>
                  ) : (
                    <>
                  <Label className="text-xs">نسبة المحتجزات %</Label>
                  <div className="flex items-center gap-1">
                    {[0, 5, 10].map((p) => (
                      <Button
                        key={p}
                        type="button"
                        variant={retentionRateNum === p ? "default" : "outline"}
                        size="sm"
                        className="h-7 px-2.5"
                        onClick={() => setNRetentionRate(String(p))}
                      >
                        {p}%
                      </Button>
                    ))}
                  </div>
                  <Input
                    className="h-8 w-24 ltr text-start"
                    dir="ltr"
                    inputMode="decimal"
                    value={nRetentionRate}
                    onChange={(e) => setNRetentionRate(e.target.value)}
                  />
                  <span className="text-xs text-muted-foreground">
                    المحتجز: <span className="font-bold tabular-nums" dir="ltr">{formatKWD(retentionAmount)}</span> — يُحجز في 1122 ويُفرج عنه لاحقًا من صفحة الدفعات
                  </span>
                    </>
                  )}
                </div>
                {nAdvance > 0 && (
                  <p className="text-[11px] text-muted-foreground">
                    الدفعة المقدمة على العقد {formatKWD(nAdvance)} بنسبة استرداد {nAdvancePct}% — سيُسترد تقديريًا من هذا المستخلص{" "}
                    <span className="font-bold tabular-nums" dir="ltr">{formatKWD(advanceRecoveryEstimate)}</span> (اللقطة النهائية خادمية)
                  </p>
                )}
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* ===== محرر البنود ===== */}
      <Card>
        <CardContent className="space-y-3 p-4 md:p-6">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold">بنود الفاتورة</h2>
            <Button
              variant="outline"
              size="sm"
              className="h-8 gap-1"
              onClick={() => setItems((prev) => [...prev, { ...EMPTY_ITEM }])}
            >
              <Plus className="size-3.5" />
              بند
            </Button>
          </div>

          {/* سطح المكتب */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-xs text-muted-foreground">
                  <th className="w-56 p-2 text-start font-semibold">بند BOQ</th>
                  <th className="p-2 text-start font-semibold">البيان</th>
                  <th className="w-24 p-2 text-start font-semibold">الكمية</th>
                  <th className="w-32 p-2 text-start font-semibold">سعر الوحدة</th>
                  <th className="w-20 p-2 text-start font-semibold">خصم%</th>
                  <th className="w-32 p-2 text-start font-semibold">الإجمالي</th>
                  <th className="w-10 p-2" />
                </tr>
              </thead>
              <tbody>
                {items.map((it, idx) => {
                  const gross = r3(num(it.quantity) * num(it.unitPrice));
                  const lineTotal = r3(gross * (1 - Math.min(100, Math.max(0, num(it.discountPct))) / 100));
                  return (
                    <tr key={idx} className="border-b">
                      <td className="p-1">
                        {/* ز1 — منتقي بند BOQ: السعر والوصف يُملآن من البند — الخادم يُحارس المتاح */}
                        {contractingOn && (
                        <SearchableSelect
                          value={it.boqItemId}
                          onValueChange={(v) => selectBoqItem(idx, v)}
                          options={boqOptions}
                          placeholder={nContractIdNum !== null ? "بند من بنود العقد (اختياري)" : "بلا عقد"}
                          searchPlaceholder="ابحث برقم البند أو البيان…"
                          emptyText="لا بنود كميات على هذا العقد"
                          disabled={nContractIdNum === null}
                          allowClear
                          clearLabel="عودة لسطر حر"
                        />
                        )}
                        {(() => {
                          if (it.boqItemId === "none") return null;
                          const b = boqById.get(Number(it.boqItemId));
                          if (!b) return null;
                          const v = boqViolationFor(it.boqItemId);
                          return v ? (
                            <p className="mt-0.5 text-[10px] font-bold text-status-danger">
                              المطلوب {v.want} &gt; المتاح {v.available} {b.unit}
                            </p>
                          ) : (
                            <p className="mt-0.5 text-[10px] text-muted-foreground">
                              المتاح {b.availableQty} {b.unit} · مفوتر {b.invoicedQty}
                            </p>
                          );
                        })()}
                      </td>
                      <td className="p-1">
                        <Input
                          className="h-8"
                          placeholder="وصف البند…"
                          value={it.description}
                          onChange={(e) => updateItem(idx, { description: e.target.value })}
                        />
                      </td>
                      <td className="p-1">
                        <Input
                          className="h-8 ltr text-start"
                          dir="ltr"
                          inputMode="decimal"
                          value={it.quantity}
                          onChange={(e) => updateItem(idx, { quantity: e.target.value })}
                        />
                      </td>
                      <td className="p-1">
                        <Input
                          className="h-8 ltr text-start"
                          dir="ltr"
                          inputMode="decimal"
                          value={it.unitPrice}
                          onChange={(e) => updateItem(idx, { unitPrice: e.target.value })}
                        />
                      </td>
                      <td className="p-1">
                        <Input
                          className="h-8 ltr text-start"
                          dir="ltr"
                          inputMode="decimal"
                          value={it.discountPct}
                          onChange={(e) => updateItem(idx, { discountPct: e.target.value })}
                        />
                      </td>
                      <td className="p-2 font-bold tabular-nums" dir="ltr">
                        {formatKWD(lineTotal)}
                      </td>
                      <td className="p-1 text-center">
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-8 w-8 p-0 text-muted-foreground hover:text-status-danger"
                          disabled={items.length === 1}
                          onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                          aria-label="إزالة البند"
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* موبايل */}
          <div className="space-y-3 md:hidden">
            {items.map((it, idx) => {
              const gross = r3(num(it.quantity) * num(it.unitPrice));
              const lineTotal = r3(gross * (1 - Math.min(100, Math.max(0, num(it.discountPct))) / 100));
              return (
                <div key={idx} className="space-y-2 rounded-lg border p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-muted-foreground">بند {idx + 1}</span>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 w-7 p-0 text-muted-foreground hover:text-status-danger"
                      disabled={items.length === 1}
                      onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                      aria-label="إزالة البند"
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                  {/* ز1 — منتقي بند BOQ (موبايل) */}
                  {nContractIdNum !== null && (
                    <div>
                      <Label className="text-[10px] text-muted-foreground">بند BOQ (اختياري)</Label>
                      <SearchableSelect
                        value={it.boqItemId}
                        onValueChange={(v) => selectBoqItem(idx, v)}
                        options={boqOptions}
                        placeholder="بند من بنود العقد (اختياري)"
                        searchPlaceholder="ابحث برقم البند أو البيان…"
                        emptyText="لا بنود كميات على هذا العقد"
                        allowClear
                        clearLabel="عودة لسطر حر"
                      />
                      {(() => {
                        if (it.boqItemId === "none") return null;
                        const b = boqById.get(Number(it.boqItemId));
                        if (!b) return null;
                        const v = boqViolationFor(it.boqItemId);
                        return v ? (
                          <p className="mt-0.5 text-[10px] font-bold text-status-danger">
                            المطلوب {v.want} &gt; المتاح {v.available} {b.unit}
                          </p>
                        ) : (
                          <p className="mt-0.5 text-[10px] text-muted-foreground">
                            المتاح {b.availableQty} {b.unit} · مفوتر {b.invoicedQty}
                          </p>
                        );
                      })()}
                    </div>
                  )}
                  <Input
                    className="h-9"
                    placeholder="وصف البند…"
                    value={it.description}
                    onChange={(e) => updateItem(idx, { description: e.target.value })}
                  />
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <Label className="text-[10px] text-muted-foreground">الكمية</Label>
                      <Input
                        className="h-9 ltr text-start"
                        dir="ltr"
                        inputMode="decimal"
                        value={it.quantity}
                        onChange={(e) => updateItem(idx, { quantity: e.target.value })}
                      />
                    </div>
                    <div>
                      <Label className="text-[10px] text-muted-foreground">السعر</Label>
                      <Input
                        className="h-9 ltr text-start"
                        dir="ltr"
                        inputMode="decimal"
                        value={it.unitPrice}
                        onChange={(e) => updateItem(idx, { unitPrice: e.target.value })}
                      />
                    </div>
                    <div>
                      <Label className="text-[10px] text-muted-foreground">خصم%</Label>
                      <Input
                        className="h-9 ltr text-start"
                        dir="ltr"
                        inputMode="decimal"
                        value={it.discountPct}
                        onChange={(e) => updateItem(idx, { discountPct: e.target.value })}
                      />
                    </div>
                  </div>
                  <div className="text-end text-xs font-bold tabular-nums" dir="ltr">
                    {formatKWD(lineTotal)}
                  </div>
                </div>
              );
            })}
          </div>

          {/* الإجماليات الحية — المرحلة (أ): قبل الخصم · الخصم · الإجمالي المفوتر · المحتجزات · المطلوب نقدًا */}
          <div
            className={`grid gap-2 rounded-lg border bg-muted/30 p-3 text-center text-xs ${
              nContractIdNum !== null && retentionAmount > 0 ? "grid-cols-2 md:grid-cols-5" : "grid-cols-3"
            }`}
          >
            <div>
              <div className="text-muted-foreground">قبل الخصم</div>
              <div className="font-mono font-bold tabular-nums" dir="ltr">{formatKWD(totals.subtotal)}</div>
            </div>
            <div>
              <div className="text-muted-foreground">الخصم</div>
              <div className="font-mono font-bold tabular-nums text-status-danger" dir="ltr">
                −{formatKWD(totals.discountTotal)}
              </div>
            </div>
            <div>
              <div className="text-muted-foreground">الإجمالي المفوتر</div>
              <div className="font-mono font-extrabold tabular-nums text-primary-ink" dir="ltr">
                {formatKWD(totals.total)}
              </div>
            </div>
            {nContractIdNum !== null && retentionAmount > 0 && (
              <>
                <div>
                  <div className="text-muted-foreground">المحتجزات ({retentionRateNum}%)</div>
                  <div className="font-mono font-bold tabular-nums text-status-warn" dir="ltr">
                    {formatKWD(retentionAmount)}
                  </div>
                </div>
                <div>
                  <div className="text-muted-foreground">المطلوب نقدًا</div>
                  <div className="font-mono font-extrabold tabular-nums text-primary-ink" dir="ltr">
                    {formatKWD(netDue)}
                  </div>
                </div>
              </>
            )}
          </div>
          <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <ScrollText className="size-3.5 shrink-0" />
            عند الإصدار: قيد posted متوازن آليًا — مدين ذمم العملاء / دائن إيراد العقود، والإلغاء لاحقًا بقيد عكسي مرتبط.
          </p>

          <div className="space-y-1.5">
            <Label className="text-xs">ملاحظات</Label>
            <Textarea rows={2} value={nNotes} onChange={(e) => setNNotes(e.target.value)} />
          </div>

          {newError && (
            <p className="rounded-lg border border-destructive/40 bg-destructive/5 p-2 text-xs font-semibold text-destructive">
              {newError}
            </p>
          )}
        </CardContent>
      </Card>

      </fieldset>
      {/* ===== شريط الإجراءات السفلي ===== */}
      <div className="sticky bottom-0 z-30">
        <Card className="border bg-background/95 shadow-sm backdrop-blur">
          <CardContent className="flex flex-wrap items-center justify-end gap-2 p-2">
            {/* ز2 — خيار المسودة الصريح: بلا قيد حتى التقديم والاعتماد */}
            <label
              className="me-auto flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-status-info/50 bg-status-info-bg/60 px-3 py-2 text-xs font-semibold text-status-info"
              title="المسودة بلا قيد ولا لقطات مجمدة — تُقدَّم ثم تُعتمد لنشر قيدها، وما زالت قابلة للتحرير حتى التقديم"
            >
              <Switch checked={isEdit ? true : nAsDraft} onCheckedChange={(v) => !isEdit && setNAsDraft(v)} disabled={isEdit} aria-label="حفظ كمسودة" />
              حفظ كمسودة (بلا قيد حتى الاعتماد)
            </label>
            <Button variant="outline" className="h-9" onClick={onCancel} disabled={createMutation.isPending}>
              إلغاء
            </Button>
            <Button className="h-9" disabled={createMutation.isPending || editLoadBlocked} onClick={submitNew} title={editLoadBlocked ? "الحفظ معطّل حتى تُحمَّل المسودة بنجاح" : undefined}>
              {createMutation.isPending && <Loader2 className="size-4 animate-spin" />}
              {isEdit ? "حفظ التعديل" : nAsDraft ? "حفظ المسودة" : "إصدار الفاتورة"}
            </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
