"use client";

/**
 * PurchaseRequestsView.tsx — جولة 10 R10-1 «طلبات الشراء» (docs/purchase-design.md ر10-1):
 * • سلسلة المشتريات تبدأ هنا: طلب شراء داخلي بأسطر أصناف مخزنية إلزامية
 * • الحالات المغلقة: مسودة ← مقدّم ← معتمد/مرفوض (بسبب إلزامي) ← تمت الترسية/ملغى
 * • الاعتماد الصريح هو الحدث (قرار المالك: «الزر أو الحدث يعمل الشغل، لا اجتهاد الموظف»)
 * • R10-2/3/4 تُضاف على هذا الملف: RFQ من طلب معتمد ← المقارنة ← الترسية المجزأة
 */

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle, Ban, CheckCircle2, ClipboardList, FileSpreadsheet, FileText, Loader2, MoreHorizontal, Pencil, Plus, RefreshCw, Save, Send, Trash2, XCircle,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Dropdown } from "./dropdown";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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
import { ApiError, apiDelete, apiGet, apiPatch, apiPost } from "./api";
import { SearchableSelect } from "./SearchableSelect";
import { errMessage, type User } from "./contrack-types";
import {
  defaultAwardPicks,
  groupAwardBySupplier,
  priceAlertMessage,
  priceVsHistoryAlert,
  validateAwardPicks,
  type AwardPick,
  type PriceAlertResult,
} from "@/lib/purchase-rfq-core";
import { rfqComparison } from "@/lib/purchase-rfq-core";
import {
  prAllowedTargets,
  prStatusBadgeClass,
  PR_STATUSES,
  RFQ_MIN_SUPPLIERS,
  rfqStatusBadgeClass,
} from "@/lib/purchase-constants";

// ===== أنواع الصفوف =====

interface RequestItemRow {
  id: number;
  itemId: number;
  qty: number;
  needDate: string;
  notes: string;
  sortOrder: number;
  item: { id: number; name: string; unit: string } | null;
}

interface RequestRow {
  id: number;
  requestNumber: string;
  requestDate: string;
  status: string;
  requesterName: string;
  contractId: number | null;
  notes: string;
  rejectReason: string;
  cancelReason: string;
  createdAt: string;
  contract: { id: number; contractNumber: string } | null;
  items: RequestItemRow[];
  // جولة 10 R10-2 — طلبات العروض المرتبطة
  rfqs?: RfqLiteRow[];
}

interface RfqLiteRow {
  id: number;
  rfqNumber: string;
  status: string;
}

interface RfqDetailRow {
  id: number;
  rfqNumber: string;
  status: string;
  issuedDate: string;
  notes: string;
  cancelReason: string;
  awardedAt: string | null;
  requestId: number;
  request: {
    id: number;
    requestNumber: string;
    requestDate: string;
    requesterName: string;
    status: string;
    contract: { id: number; contractNumber: string } | null;
    items: RequestItemRow[];
  };
  quotes: {
    id: number;
    supplierId: number;
    itemId: number;
    qty: number;
    unitPrice: number | null;
    supplyDays: number | null;
    note: string;
    awarded: boolean;
    awardReason: string;
    supplier: { id: number; name: string; supplierCode: string } | null;
    item: { id: number; name: string; unit: string } | null;
  }[];
}

interface SupplierLite {
  id: number;
  name: string;
  supplierCode: string;
  active: boolean;
}

/** استجابة اعتماد الترسية — الأوامر المسودة المولّدة (R10-4) */
interface AwardResponse {
  awarded: boolean;
  orders: { poNumber: string; supplierName?: string; total: number }[];
}

interface ContractLite {
  id: number;
  contractNumber: string;
  status: string;
  customer?: { id: number; name: string } | null;
}

interface ItemLite {
  id: number;
  name: string;
  unit: string;
  active: boolean;
}

// ===== بنود حوار الطلب =====

interface RequestItemFormRow {
  itemId: string;
  qty: string;
  needDate: string;
  notes: string;
}

interface RequestFormState {
  id?: number;
  number?: string;
  requestDate: string;
  requesterName: string;
  contractId: string;
  items: RequestItemFormRow[];
  notes: string;
}

const EMPTY_REQUEST_FORM: RequestFormState = {
  requestDate: new Date().toISOString().slice(0, 10),
  requesterName: "",
  contractId: "",
  items: [{ itemId: "", qty: "1", needDate: "", notes: "" }],
  notes: "",
};

export function PurchaseRequestsSection({ user, onAuthError }: { user: User; onAuthError: () => void }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [statusFilter, setStatusFilter] = React.useState("الكل");
  const [q, setQ] = React.useState("");
  const [searchInput, setSearchInput] = React.useState("");

  // ===== حوار الإنشاء/التعديل =====
  const [formOpen, setFormOpen] = React.useState(false);
  const [form, setForm] = React.useState<RequestFormState>(EMPTY_REQUEST_FORM);

  // ===== حوار السبب (رفض/إلغاء) =====
  const [reasonTarget, setReasonTarget] = React.useState<{ row: RequestRow; kind: "reject" | "cancel" } | null>(null);
  const [reasonText, setReasonText] = React.useState("");

  // ===== جولة 10 R10-2 — RFQ: إنشاء من طلب معتمد + شبكة التسعير =====
  const [rfqCreateTarget, setRfqCreateTarget] = React.useState<RequestRow | null>(null);
  const [rfqSupplierIds, setRfqSupplierIds] = React.useState<string[]>([]);
  const [rfqDetailId, setRfqDetailId] = React.useState<number | null>(null);
  const [quoteDraft, setQuoteDraft] = React.useState<Record<number, { unitPrice: string; supplyDays: string; note: string }>>({});
  const [rfqCancelReason, setRfqCancelReason] = React.useState("");
  // جولة 10 R10-4 — الترسية المجزأة: فائز لكل صنف + سبب التجاوز الإلزامي
  const [awardPicks, setAwardPicks] = React.useState<Record<number, { supplierId: string; reason: string }>>({});
  const [generatedOrders, setGeneratedOrders] = React.useState<{ poNumber: string; supplierName?: string; total: number }[]>([]);
  // جولة 10 R10-5 — تاريخ شراء الصنف (كاش لكل صنف) لتحذير السعر المرجّح بالكمية
  const [priceHistory, setPriceHistory] = React.useState<Record<number, { unitPrice: number; qty: number }[]>>({});

  const listQuery = useQuery<{ requests: RequestRow[] }>({
    queryKey: ["purchase-requests", statusFilter, q],
    queryFn: () =>
      apiGet<{ requests: RequestRow[] }>(
        `/api/purchase/requests?status=${encodeURIComponent(statusFilter)}&q=${encodeURIComponent(q)}`
      ),
  });

  const itemsQuery = useQuery<{ items: ItemLite[] }>({
    queryKey: ["purchase-items-lite"],
    queryFn: () => apiGet<{ items: ItemLite[] }>("/api/warehouses/items"),
  });

  // عقد اختياري — معرفي للعرض حصرًا (د5). يحتاج صلاحية الشاشة؛ إن لم تتوفر يُخفى الحقل بلا فشل
  const contractsQuery = useQuery<{ contracts: ContractLite[] }>({
    queryKey: ["purchase-requests-contracts"],
    queryFn: () => apiGet<{ contracts: ContractLite[] }>("/api/contracts?status=نشط"),
    retry: false,
  });

  const resetForm = React.useCallback(() => {
    setForm(EMPTY_REQUEST_FORM);
    setFormOpen(false);
  }, []);

  const saveMutation = useMutation({
    mutationFn: async (f: RequestFormState) => {
      const shared = {
        requestDate: f.requestDate,
        requesterName: f.requesterName,
        contractId: f.contractId ? Number(f.contractId) : 0,
        items: f.items.map((it) => ({
          itemId: Number(it.itemId) || 0,
          qty: Number(it.qty) || 0,
          needDate: it.needDate,
          notes: it.notes,
        })),
        notes: f.notes,
      };
      if (f.id) return apiPatch(`/api/purchase/requests/${f.id}`, shared);
      return apiPost("/api/purchase/requests", shared);
    },
    onSuccess: () => {
      toast({ title: "تم حفظ طلب الشراء" });
      qc.invalidateQueries({ queryKey: ["purchase-requests"] });
      resetForm();
    },
    onError: (e) => {
      if (e instanceof ApiError && e.status === 401) return onAuthError();
      toast({ variant: "destructive", title: "تعذر الحفظ", description: errMessage(e) });
    },
  });

  // الانتقالات الصريحة — الاعتماد الصريح هو الحدث (R10-1)
  const transitionMutation = useMutation({
    mutationFn: (v: { id: number; action: "submit" | "approve" | "reject" | "cancel"; reason?: string }) =>
      apiPatch(`/api/purchase/requests/${v.id}`, { action: v.action, reason: v.reason ?? "" }),
    onSuccess: (_d, v) => {
      toast({
        title:
          v.action === "submit" ? "تم تقديم الطلب"
          : v.action === "approve" ? "تم اعتماد الطلب"
          : v.action === "reject" ? "تم رفض الطلب"
          : "تم إلغاء الطلب",
      });
      qc.invalidateQueries({ queryKey: ["purchase-requests"] });
      setReasonTarget(null);
      setReasonText("");
    },
    onError: (e) => {
      if (e instanceof ApiError && e.status === 401) return onAuthError();
      toast({ variant: "destructive", title: "تعذر تنفيذ الإجراء", description: errMessage(e) });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => apiDelete(`/api/purchase/requests/${id}`),
    onSuccess: () => {
      toast({ title: "تم حذف المسودة" });
      qc.invalidateQueries({ queryKey: ["purchase-requests"] });
    },
    onError: (e) => {
      if (e instanceof ApiError && e.status === 401) return onAuthError();
      toast({ variant: "destructive", title: "تعذر الحذف", description: errMessage(e) });
    },
  });

  // ===== جولة 10 R10-2 — إنشاء RFQ من طلب معتمد (الملء الآلي) =====
  const suppliersQuery = useQuery<{ suppliers: SupplierLite[] }>({
    queryKey: ["purchase-suppliers-lite"],
    queryFn: () => apiGet<{ suppliers: SupplierLite[] }>("/api/purchase/suppliers?q="),
  });

  const createRfqMutation = useMutation({
    mutationFn: (v: { requestId: number; supplierIds: string[] }) =>
      apiPost(`/api/purchase/requests/${v.requestId}/rfq`, { supplierIds: v.supplierIds.map(Number) }),
    onSuccess: () => {
      toast({ title: "تم إنشاء طلب عروض الأسعار — الأسطر مملوءة آليًا من الطلب" });
      qc.invalidateQueries({ queryKey: ["purchase-requests"] });
      setRfqCreateTarget(null);
      setRfqSupplierIds([]);
    },
    onError: (e) => {
      if (e instanceof ApiError && e.status === 401) return onAuthError();
      toast({ variant: "destructive", title: "تعذر إنشاء طلب العروض", description: errMessage(e) });
    },
  });

  const rfqDetailQuery = useQuery<{ rfq: RfqDetailRow }>({
    queryKey: ["purchase-rfq-detail", rfqDetailId],
    queryFn: () => apiGet<{ rfq: RfqDetailRow }>(`/api/purchase/rfqs/${rfqDetailId}`),
    enabled: rfqDetailId != null,
  });

  // تهيئة مسودة التسعير عند فتح التفصيل — من القيم الحالية
  React.useEffect(() => {
    if (rfqDetailQuery.data?.rfq) {
      const draft: Record<number, { unitPrice: string; supplyDays: string; note: string }> = {};
      for (const q of rfqDetailQuery.data.rfq.quotes) {
        draft[q.id] = {
          unitPrice: q.unitPrice == null ? "" : String(q.unitPrice),
          supplyDays: q.supplyDays == null ? "" : String(q.supplyDays),
          note: q.note || "",
        };
      }
      setQuoteDraft(draft);
      setRfqCancelReason("");
      setGeneratedOrders([]);
      // جولة 10 R10-4 — الافتراضي: أقل سعر لكل صنف (الخلية الفارغة لا تُنافس)
      const rfq = rfqDetailQuery.data.rfq;
      const cells = rfq.quotes.map((q) => ({
        supplierId: q.supplierId,
        itemId: q.itemId,
        qty: Number(q.qty),
        unitPrice: q.unitPrice == null ? null : Number(q.unitPrice),
        supplierName: q.supplier?.name,
      }));
      const defaults: Record<number, { supplierId: string; reason: string }> = {};
      for (const pick of defaultAwardPicks(cells)) {
        defaults[pick.itemId] = { supplierId: String(pick.supplierId), reason: "" };
      }
      setAwardPicks(defaults);
    }
  }, [rfqDetailQuery.data]);

  const savePricesMutation = useMutation({
    mutationFn: (v: { rfqId: number }) =>
      apiPatch(`/api/purchase/rfqs/${v.rfqId}`, {
        action: "price",
        quotes: Object.entries(quoteDraft).map(([id, d]) => ({
          id: Number(id),
          unitPrice: d.unitPrice.trim() === "" ? null : d.unitPrice,
          supplyDays: d.supplyDays.trim() === "" ? null : d.supplyDays,
          note: d.note,
        })),
      }),
    onSuccess: () => {
      toast({ title: "تم حفظ التسعير" });
      qc.invalidateQueries({ queryKey: ["purchase-rfq-detail"] });
      qc.invalidateQueries({ queryKey: ["purchase-requests"] });
    },
    onError: (e) => {
      if (e instanceof ApiError && e.status === 401) return onAuthError();
      toast({ variant: "destructive", title: "تعذر حفظ التسعير", description: errMessage(e) });
    },
  });

  const cancelRfqMutation = useMutation({
    mutationFn: (v: { rfqId: number; reason: string }) =>
      apiPatch(`/api/purchase/rfqs/${v.rfqId}`, { action: "cancel", reason: v.reason }),
    onSuccess: () => {
      toast({ title: "تم إلغاء طلب العروض" });
      qc.invalidateQueries({ queryKey: ["purchase-rfq-detail"] });
      qc.invalidateQueries({ queryKey: ["purchase-requests"] });
      setRfqCancelReason("");
    },
    onError: (e) => {
      if (e instanceof ApiError && e.status === 401) return onAuthError();
      toast({ variant: "destructive", title: "تعذر الإلغاء", description: errMessage(e) });
    },
  });

  // جولة 10 R10-4 — اعتماد الترسية: أمر مسودة لكل مورد فائز بأسعار لقطة
  const awardMutation = useMutation({
    mutationFn: (v: { rfqId: number; picks: AwardPick[] }) =>
      apiPost<AwardResponse>(`/api/purchase/rfqs/${v.rfqId}/award`, { picks: v.picks }),
    onSuccess: (data) => {
      toast({ title: `تمت الترسية — تولّد ${data.orders.length} أمر شراء مسودة` });
      setGeneratedOrders(data.orders);
      qc.invalidateQueries({ queryKey: ["purchase-rfq-detail"] });
      qc.invalidateQueries({ queryKey: ["purchase-requests"] });
    },
    onError: (e) => {
      if (e instanceof ApiError && e.status === 401) return onAuthError();
      toast({ variant: "destructive", title: "تعذر اعتماد الترسية", description: errMessage(e) });
    },
  });

  const itemsList = itemsQuery.data?.items ?? [];
  const contractsList = contractsQuery.data?.contracts ?? [];

  // جولة 10 R10-5 — جلب تاريخ الشراء عند أول إدخال سعر للصنف (كاش بلا تكرار)
  const fetchPriceHistory = React.useCallback(
    (itemId: number) => {
      if (!itemId || priceHistory[itemId]) return;
      setPriceHistory((prev) => ({ ...prev, [itemId]: [] })); // حجز فوري لمنع التكرار
      apiGet<{ history: { unitPrice: number; qty: number }[] }>(`/api/purchase/price-history?itemId=${itemId}`)
        .then((d) => setPriceHistory((prev) => ({ ...prev, [itemId]: d.history ?? [] })))
        .catch(() => setPriceHistory((prev) => ({ ...prev, [itemId]: [] })));
    },
    [priceHistory]
  );

  // جولة 10 R10-3 — جدول المقارنة مشتق لحظيًا من خلايا الاقتباس (نقي مع اختباراته)
  const comparison = React.useMemo(() => {
    const rfq = rfqDetailQuery.data?.rfq;
    if (!rfq) return null;
    const names: Record<number, string> = {};
    for (const q of rfq.quotes) {
      if (q.item?.name) names[q.itemId] = q.item.name;
    }
    return rfqComparison(
      rfq.quotes.map((q) => ({
        supplierId: q.supplierId,
        itemId: q.itemId,
        qty: Number(q.qty),
        unitPrice: q.unitPrice == null ? null : Number(q.unitPrice),
        supplierName: q.supplier?.name,
      })),
      names
    );
  }, [rfqDetailQuery.data]);

  const openEdit = (row: RequestRow) => {
    setForm({
      id: row.id,
      number: row.requestNumber,
      requestDate: row.requestDate,
      requesterName: row.requesterName,
      contractId: row.contractId ? String(row.contractId) : "",
      items: row.items.length
        ? row.items.map((it) => ({
            itemId: String(it.itemId),
            qty: String(it.qty),
            needDate: it.needDate || "",
            notes: it.notes || "",
          }))
        : [{ itemId: "", qty: "1", needDate: "", notes: "" }],
      notes: row.notes,
    });
    setFormOpen(true);
  };

  const formValid =
    form.items.length > 0 &&
    form.items.every((it) => Number(it.itemId) > 0 && Number(it.qty) > 0);

  return (
    <div className="space-y-4">
      {/* ===== بطاقة العنوان والإجراءات ===== */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-bold">
            <ClipboardList className="size-5" />
            طلبات الشراء
          </h2>
          <p className="text-xs text-muted-foreground">
            سلسلة المشتريات: طلب ← عروض أسعار ← مقارنة ← ترسية ← أمر شراء (جولة 10)
          </p>
        </div>
        <Button
          onClick={() => {
            setForm(EMPTY_REQUEST_FORM);
            setFormOpen(true);
          }}
        >
          <Plus className="size-4" />
          طلب شراء جديد
        </Button>
      </div>

      {/* ===== الفلاتر ===== */}
      <div className="flex flex-wrap items-center gap-2">
        <Input
          placeholder="بحث برقم الطلب أو المقدّم أو الملاحظات…"
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && setQ(searchInput.trim())}
          className="max-w-xs"
        />
        <Button variant="outline" size="sm" onClick={() => setQ(searchInput.trim())}>
          بحث
        </Button>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="الكل">كل الحالات</SelectItem>
            {PR_STATUSES.map((s) => (
              <SelectItem key={s} value={s}>{s}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button variant="ghost" size="sm" onClick={() => listQuery.refetch()}>
          <RefreshCw className="size-4" />
          تحديث
        </Button>
      </div>

      {/* ===== الجدول ===== */}
      <div className="rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>الرقم</TableHead>
              <TableHead>التاريخ</TableHead>
              <TableHead>الحالة</TableHead>
              <TableHead>مقدّم الطلب</TableHead>
              <TableHead>العقد/المشروع</TableHead>
              <TableHead>البنود</TableHead>
              <TableHead>الأسباب/الملاحظات</TableHead>
              <TableHead className="w-12"></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {listQuery.isLoading ? (
              <TableRow>
                <TableCell colSpan={8} className="py-8 text-center text-sm text-muted-foreground">
                  جارٍ التحميل…
                </TableCell>
              </TableRow>
            ) : (listQuery.data?.requests ?? []).length === 0 ? (
              <TableRow>
                <TableCell colSpan={8} className="py-8 text-center text-sm text-muted-foreground">
                  لا طلبات شراء — أنشئ أول طلب بالزر أعلاه.
                </TableCell>
              </TableRow>
            ) : (
              (listQuery.data?.requests ?? []).map((r) => {
                const targets = prAllowedTargets(r.status);
                return (
                  <TableRow key={r.id}>
                    <TableCell className="font-medium">{r.requestNumber}</TableCell>
                    <TableCell>{r.requestDate}</TableCell>
                    <TableCell>
                      <Badge className={prStatusBadgeClass(r.status)}>{r.status}</Badge>
                      {/* جولة 10 R10-2 — شارات طلبات العروض المرتبطة */}
                      {(r.rfqs ?? []).map((f) => (
                        <div key={f.id} className="mt-1">
                          <Badge className={rfqStatusBadgeClass(f.status)} title="طلب عروض أسعار">
                            {f.rfqNumber} · {f.status}
                          </Badge>
                        </div>
                      ))}
                      {r.status === "مرفوض" && r.rejectReason ? (
                        <p className="mt-0.5 max-w-48 truncate text-[11px] text-muted-foreground" title={r.rejectReason}>
                          السبب: {r.rejectReason}
                        </p>
                      ) : null}
                      {r.status === "ملغى" && r.cancelReason ? (
                        <p className="mt-0.5 max-w-48 truncate text-[11px] text-muted-foreground" title={r.cancelReason}>
                          السبب: {r.cancelReason}
                        </p>
                      ) : null}
                    </TableCell>
                    <TableCell>{r.requesterName || "—"}</TableCell>
                    <TableCell>{r.contract?.contractNumber || "—"}</TableCell>
                    <TableCell>
                      <div className="max-w-56 space-y-0.5">
                        {r.items.map((it) => (
                          <p key={it.id} className="truncate text-xs text-muted-foreground" title={it.item?.name || ""}>
                            {it.item?.name || `#${it.itemId}`} × {it.qty} {it.item?.unit || ""}
                            {it.needDate ? ` (الحاجة: ${it.needDate})` : ""}
                          </p>
                        ))}
                      </div>
                    </TableCell>
                    <TableCell className="max-w-48">
                      {r.notes ? (
                        <p className="truncate text-xs text-muted-foreground" title={r.notes}>{r.notes}</p>
                      ) : (
                        "—"
                      )}
                    </TableCell>
                    <TableCell>
                      <Dropdown
                        trigger={
                          <Button variant="ghost" size="icon" aria-label="إجراءات الطلب">
                            <MoreHorizontal className="size-4" />
                          </Button>
                        }
                        items={[
                          ...(r.status === "مسودة"
                            ? [
                                { key: "edit", label: "تعديل", icon: Pencil, onSelect: () => openEdit(r) },
                                {
                                  key: "submit", label: "تقديم",
                                  icon: Send,
                                  onSelect: () => transitionMutation.mutate({ id: r.id, action: "submit" }),
                                },
                                {
                                  key: "cancel", label: "إلغاء (بسبب)",
                                  icon: Ban,
                                  onSelect: () => {
                                    setReasonText("");
                                    setReasonTarget({ row: r, kind: "cancel" });
                                  },
                                },
                                {
                                  key: "delete", label: "حذف المسودة",
                                  icon: Trash2,
                                  onSelect: () => deleteMutation.mutate(r.id),
                                },
                              ]
                            : []),
                          ...(r.status === "مقدّم"
                            ? [
                                {
                                  key: "approve", label: "اعتماد",
                                  icon: CheckCircle2,
                                  onSelect: () => transitionMutation.mutate({ id: r.id, action: "approve" }),
                                },
                                {
                                  key: "reject", label: "رفض (بسبب)",
                                  icon: XCircle,
                                  onSelect: () => {
                                    setReasonText("");
                                    setReasonTarget({ row: r, kind: "reject" });
                                  },
                                },
                                {
                                  key: "cancel", label: "إلغاء (بسبب)",
                                  icon: Ban,
                                  onSelect: () => {
                                    setReasonText("");
                                    setReasonTarget({ row: r, kind: "cancel" });
                                  },
                                },
                              ]
                            : []),
                          ...(r.status === "معتمد"
                            ? [
                                // جولة 10 R10-2 — RFQ من طلب معتمد (أسطره تُملأ آليًا)
                                {
                                  key: "create-rfq", label: "إنشاء طلب عروض",
                                  icon: FileSpreadsheet,
                                  onSelect: () => {
                                    setRfqSupplierIds([]);
                                    setRfqCreateTarget(r);
                                  },
                                },
                                {
                                  key: "cancel", label: "إلغاء (بسبب)",
                                  icon: Ban,
                                  onSelect: () => {
                                    setReasonText("");
                                    setReasonTarget({ row: r, kind: "cancel" });
                                  },
                                },
                              ]
                            : []),
                          // جولة 10 R10-2 — فتح شبكة التسعير لأي RFQ مرتبط بالطلب
                          ...(r.rfqs ?? []).map((f) => ({ key: `rfq-${f.id}`,
                            label:
                              f.status === "مفتوح" || f.status === "مُسعَّر"
                                ? `تسعير ${f.rfqNumber}`
                                : `عرض ${f.rfqNumber}`,
                            icon: FileSpreadsheet,
                            onSelect: () => setRfqDetailId(f.id),
                          })),
                          ...(targets.length === 0
                            ? [
                                {
                                  key: "no-actions", label: "لا إجراءات — حالة نهائية",
                                  icon: FileText,
                                  onSelect: () => undefined,
                                },
                              ]
                            : []),
                        ]}
                      />
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>

      {/* ===== حوار إنشاء/تعديل الطلب ===== */}
      <Dialog open={formOpen} onOpenChange={(o) => !o && resetForm()}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{form.id ? `تعديل الطلب ${form.number}` : "طلب شراء جديد"}</DialogTitle>
            <DialogDescription>
              بنود الطلب أصناف مخزنية إلزامية — التعديل متاح على «مسودة» فقط، والتقديم يبدأ دور الاعتماد.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="pr-date">تاريخ الطلب *</Label>
              <Input
                id="pr-date"
                type="date"
                value={form.requestDate}
                onChange={(e) => setForm({ ...form, requestDate: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="pr-requester">مقدّم الطلب</Label>
              <Input
                id="pr-requester"
                value={form.requesterName}
                onChange={(e) => setForm({ ...form, requesterName: e.target.value })}
                placeholder="اسم الموظف الطالب"
              />
            </div>
            <div className="space-y-1 sm:col-span-2">
              <Label htmlFor="pr-contract">عقد/مشروع (اختياري — للعرض والتقارير)</Label>
              {contractsQuery.isSuccess ? (
                <Select
                  value={form.contractId || "none"}
                  onValueChange={(v) => setForm({ ...form, contractId: v === "none" ? "" : v })}
                >
                  <SelectTrigger id="pr-contract">
                    <SelectValue placeholder="بلا عقد" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">بلا عقد</SelectItem>
                    {contractsList.map((c) => (
                      <SelectItem key={c.id} value={String(c.id)}>
                        {c.contractNumber}
                        {c.customer?.name ? ` — ${c.customer.name}` : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : contractsQuery.isError ? (
                <p className="text-xs text-muted-foreground">
                  قائمة العقود غير متاحة لصلاحية حسابك — يمكن ترك الطلب بلا عقد.
                </p>
              ) : (
                <p className="text-xs text-muted-foreground">جارٍ تحميل العقود…</p>
              )}
            </div>
          </div>

          {/* ===== بنود الطلب ===== */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>بنود الطلب *</Label>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  setForm({ ...form, items: [...form.items, { itemId: "", qty: "1", needDate: "", notes: "" }] })
                }
              >
                <Plus className="size-3.5" />
                إضافة بند
              </Button>
            </div>
            <div className="space-y-2">
              {form.items.map((it, idx) => (
                <div key={idx} className="grid grid-cols-12 items-end gap-2 rounded-md border p-2">
                  <div className="col-span-12 sm:col-span-5">
                    <Label className="text-[11px]">الصنف</Label>
                    <SearchableSelect
                      value={it.itemId}
                      onValueChange={(v) => {
                        const items = [...form.items];
                        items[idx] = { ...items[idx], itemId: v };
                        setForm({ ...form, items });
                      }}
                      placeholder="اختر الصنف…"
                      options={itemsList
                        .filter((s) => s.active || String(s.id) === it.itemId)
                        .map((s) => ({ value: String(s.id), label: `${s.name} (${s.unit})` }))}
                    />
                  </div>
                  <div className="col-span-4 sm:col-span-2">
                    <Label className="text-[11px]">الكمية</Label>
                    <Input
                      type="number"
                      min="0"
                      step="0.001"
                      value={it.qty}
                      onChange={(e) => {
                        const items = [...form.items];
                        items[idx] = { ...items[idx], qty: e.target.value };
                        setForm({ ...form, items });
                      }}
                    />
                  </div>
                  <div className="col-span-4 sm:col-span-2">
                    <Label className="text-[11px]">تاريخ الحاجة</Label>
                    <Input
                      type="date"
                      value={it.needDate}
                      onChange={(e) => {
                        const items = [...form.items];
                        items[idx] = { ...items[idx], needDate: e.target.value };
                        setForm({ ...form, items });
                      }}
                    />
                  </div>
                  <div className="col-span-3 sm:col-span-2">
                    <Label className="text-[11px]">ملاحظة السطر</Label>
                    <Input
                      value={it.notes}
                      onChange={(e) => {
                        const items = [...form.items];
                        items[idx] = { ...items[idx], notes: e.target.value };
                        setForm({ ...form, items });
                      }}
                    />
                  </div>
                  <div className="col-span-1 flex justify-end">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label="حذف البند"
                      disabled={form.items.length === 1}
                      onClick={() => setForm({ ...form, items: form.items.filter((_, i) => i !== idx) })}
                    >
                      <Trash2 className="size-4 text-danger" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-1">
            <Label htmlFor="pr-notes">ملاحظات الطلب</Label>
            <Textarea
              id="pr-notes"
              rows={2}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
            />
          </div>

          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={resetForm}>تراجع</Button>
            <Button
              disabled={!formValid || saveMutation.isPending}
              onClick={() => saveMutation.mutate(form)}
            >
              {form.id ? "حفظ التعديل" : "إنشاء الطلب (مسودة)"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ===== حوار السبب الإلزامي (رفض/إلغاء) ===== */}
      <Dialog
        open={reasonTarget !== null}
        onOpenChange={(o) => {
          if (!o) setReasonTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>
              {reasonTarget?.kind === "reject" ? `رفض الطلب ${reasonTarget?.row.requestNumber}` : `إلغاء الطلب ${reasonTarget?.row.requestNumber}`}
            </DialogTitle>
            <DialogDescription>
              <span className="flex items-start gap-1.5">
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-danger" aria-hidden="true" />
                <span>
                  {reasonTarget?.kind === "reject"
                    ? "الرفض ينهي الطلب نهائيًا — السبب إلزامي ويُحفظ موثقًا."
                    : "الإلغاء ينهي الطلب نهائيًا — السبب إلزامي ويُحفظ موثقًا."}
                </span>
              </span>
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="pr-reason">{reasonTarget?.kind === "reject" ? "سبب الرفض *" : "سبب الإلغاء *"}</Label>
            <Textarea id="pr-reason" rows={3} value={reasonText} onChange={(e) => setReasonText(e.target.value)} />
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setReasonTarget(null)}>تراجع</Button>
            <Button
              variant="destructive"
              disabled={!reasonText.trim() || transitionMutation.isPending}
              onClick={() =>
                reasonTarget &&
                transitionMutation.mutate({
                  id: reasonTarget.row.id,
                  action: reasonTarget.kind,
                  reason: reasonText.trim(),
                })
              }
            >
              {reasonTarget?.kind === "reject" ? "تأكيد الرفض" : "تأكيد الإلغاء"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ===== حوار إنشاء طلب عروض أسعار (R10-2) — الأسطر تُملأ آليًا من الطلب ===== */}
      <Dialog open={rfqCreateTarget !== null} onOpenChange={(o) => !o && setRfqCreateTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>إنشاء طلب عروض أسعار — {rfqCreateTarget?.requestNumber}</DialogTitle>
            <DialogDescription>
              أسطر الاقتباس تُملأ آليًا من أسطر الطلب (لا إدخال يدوي) — اختر موردين فأكثر.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label>الموردون ({rfqSupplierIds.length} مختار — الحد الأدنى {RFQ_MIN_SUPPLIERS})</Label>
            <div className="max-h-56 space-y-1 overflow-y-auto rounded-md border p-2">
              {(suppliersQuery.data?.suppliers ?? []).length === 0 ? (
                <p className="py-4 text-center text-xs text-muted-foreground">
                  لا موردين — أضف الموردين أولًا من لوحة «الموردون».
                </p>
              ) : (
                (suppliersQuery.data?.suppliers ?? []).map((s) => {
                  const checked = rfqSupplierIds.includes(String(s.id));
                  return (
                    <label
                      key={s.id}
                      className={`flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm ${checked ? "bg-primary-soft" : "hover:bg-hover"} ${s.active ? "" : "opacity-50"}`}
                    >
                      <input
                        type="checkbox"
                        className="size-4 accent-[var(--brand-gold)]"
                        checked={checked}
                        onChange={(e) =>
                          setRfqSupplierIds((prev) =>
                            e.target.checked ? [...prev, String(s.id)] : prev.filter((x) => x !== String(s.id))
                          )
                        }
                      />
                      <span className="flex-1">{s.name}</span>
                      <span className="text-[11px] text-muted-foreground">{s.supplierCode}</span>
                    </label>
                  );
                })
              )}
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setRfqCreateTarget(null)}>تراجع</Button>
            <Button
              disabled={rfqSupplierIds.length < RFQ_MIN_SUPPLIERS || createRfqMutation.isPending}
              onClick={() =>
                rfqCreateTarget &&
                createRfqMutation.mutate({ requestId: rfqCreateTarget.id, supplierIds: rfqSupplierIds })
              }
            >
              {createRfqMutation.isPending && <Loader2 className="size-4 animate-spin" />}
              إنشاء وملء الأسطر آليًا
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ===== حوار تفصيل/تسعير طلب العروض (R10-2) — لكل (مورد × سطر): سعر ومدة وملاحظة ===== */}
      <Dialog open={rfqDetailId !== null} onOpenChange={(o) => !o && setRfqDetailId(null)}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle className="flex flex-wrap items-center gap-2">
              طلب عروض أسعار {rfqDetailQuery.data?.rfq.rfqNumber}
              {rfqDetailQuery.data?.rfq && (
                <Badge className={rfqStatusBadgeClass(rfqDetailQuery.data.rfq.status)}>
                  {rfqDetailQuery.data.rfq.status}
                </Badge>
              )}
            </DialogTitle>
            <DialogDescription>
              من طلب {rfqDetailQuery.data?.rfq.request.requestNumber} — أدخل سعر الوحدة ومدة التوريد من عرض كل مورد.
              الخلية الفارغة تعني «لم يسعّر» وتظهر «—» في المقارنة.
            </DialogDescription>
          </DialogHeader>

          {rfqDetailQuery.isLoading ? (
            <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> جارٍ التحميل…
            </div>
          ) : rfqDetailQuery.data?.rfq ? (
            <div className="space-y-4">
              {/* شبكة التسعير — أعمدة الموردين وصفوف أصناف الطلب */}
              <div className="overflow-x-auto rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="min-w-36">الصنف</TableHead>
                      <TableHead>الكمية</TableHead>
                      <TableHead>المورد</TableHead>
                      <TableHead>سعر الوحدة (د.ك)</TableHead>
                      <TableHead>مدة التوريد (يوم)</TableHead>
                      <TableHead>ملاحظة العرض</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rfqDetailQuery.data.rfq.quotes.map((q) => {
                      const d = quoteDraft[q.id] ?? { unitPrice: "", supplyDays: "", note: "" };
                      const editable = rfqDetailQuery.data!.rfq.status === "مفتوح" || rfqDetailQuery.data!.rfq.status === "مُسعَّر";
                      return (
                        <TableRow key={q.id}>
                          <TableCell className="text-sm">{q.item?.name || `#${q.itemId}`}</TableCell>
                          <TableCell className="text-sm tabular-nums">{q.qty}</TableCell>
                          <TableCell className="text-sm">{q.supplier?.name || `#${q.supplierId}`}</TableCell>
                          <TableCell>
                            <Input
                              type="number"
                              min="0"
                              step="0.001"
                              disabled={!editable}
                              value={d.unitPrice}
                              placeholder="— لم يسعّر"
                              onFocus={() => fetchPriceHistory(q.itemId)}
                              onChange={(e) => {
                                fetchPriceHistory(q.itemId);
                                setQuoteDraft((prev) => ({
                                  ...prev,
                                  [q.id]: { ...prev[q.id], unitPrice: e.target.value },
                                }));
                              }}
                              className="h-8 w-28"
                            />
                            {/* جولة 10 R10-5 — تحذير السعر أعلى من متوسط الشراء السابق (تحذير فقط لا يمنع الحفظ) */}
                            {(() => {
                              if (d.unitPrice.trim() === "") return null;
                              const hist = priceHistory[q.itemId];
                              if (!hist || hist.length === 0) return null;
                              const p = Number(d.unitPrice);
                              if (!Number.isFinite(p) || p <= 0) return null;
                              const res: PriceAlertResult = priceVsHistoryAlert({ unitPrice: p, history: hist });
                              return res.alert ? (
                                <p className="mt-1 max-w-40 rounded bg-warn-soft px-1.5 py-1 text-[10px] leading-4 text-warn-ink">
                                  {priceAlertMessage(res)}
                                </p>
                              ) : null;
                            })()}
                          </TableCell>
                          <TableCell>
                            <Input
                              type="number"
                              min="0"
                              step="1"
                              disabled={!editable}
                              value={d.supplyDays}
                              onChange={(e) =>
                                setQuoteDraft((prev) => ({
                                  ...prev,
                                  [q.id]: { ...prev[q.id], supplyDays: e.target.value },
                                }))
                              }
                              className="h-8 w-20"
                            />
                          </TableCell>
                          <TableCell>
                            <Input
                              disabled={!editable}
                              value={d.note}
                              onChange={(e) =>
                                setQuoteDraft((prev) => ({
                                  ...prev,
                                  [q.id]: { ...prev[q.id], note: e.target.value },
                                }))
                              }
                              className="h-8 w-40"
                            />
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>

              {/* جولة 10 R10-3 — جدول المقارنة: صفوف الأصناف × أعمدة الموردين — الخلية سعر×كمية */}
              {comparison && (
                <div className="space-y-2">
                  <h3 className="text-sm font-semibold">جدول المقارنة</h3>
                  {!comparison.fullyPriced && (
                    <p className="text-[11px] text-warn-ink">
                      التسعير غير مكتمل — الخلية الفارغة «—» لا تُحسب أقل سعرًا ولا تدخل الإجمالي الكامل.
                    </p>
                  )}
                  <div className="overflow-x-auto rounded-lg border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead className="min-w-32">الصنف</TableHead>
                          <TableHead>الكمية</TableHead>
                          {comparison.supplierTotals.map((s) => (
                            <TableHead key={s.supplierId} className="min-w-32">
                              {s.supplierName}
                            </TableHead>
                          ))}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {comparison.rows.map((row) => (
                          <TableRow key={row.itemId}>
                            <TableCell className="text-sm font-medium">{row.itemName}</TableCell>
                            <TableCell className="text-sm tabular-nums">{row.qty}</TableCell>
                            {row.cells.map((cell) => (
                              <TableCell
                                key={cell.supplierId}
                                className={cell.isLowest ? "bg-success-soft align-top" : ""}
                              >
                                {cell.unitPrice == null ? (
                                  <span className="text-muted-foreground">—</span>
                                ) : (
                                  <div className="text-sm">
                                    <span className="font-semibold tabular-nums">
                                      {cell.amount?.toFixed(3)} د.ك
                                    </span>
                                    <span className="block text-[10px] text-muted-foreground tabular-nums">
                                      {cell.unitPrice.toFixed(3)} × {row.qty}
                                    </span>
                                    {cell.isLowest && (
                                      <Badge className="mt-0.5 bg-success-soft text-success-ink">أقل سعر</Badge>
                                    )}
                                  </div>
                                )}
                              </TableCell>
                            ))}
                          </TableRow>
                        ))}
                        {/* إجمالي كل مورد لو رُسّيت عليه كل الأصناف + الفرق عن الأقل */}
                        <TableRow className="bg-muted/40">
                          <TableCell className="text-sm font-semibold">الإجمالي (كل الأصناف)</TableCell>
                          <TableCell></TableCell>
                          {comparison.supplierTotals.map((s) => (
                            <TableCell key={s.supplierId} className="align-top">
                              {s.allItemsTotal == null ? (
                                <span className="text-muted-foreground">—</span>
                              ) : (
                                <div className="text-sm">
                                  <span
                                    className={`font-bold tabular-nums ${comparison.lowestTotalSupplierId === s.supplierId ? "text-success-ink" : ""}`}
                                  >
                                    {s.allItemsTotal.toFixed(3)} د.ك
                                  </span>
                                  <span className="block text-[10px] text-muted-foreground">
                                    {s.diffFromLowest === 0
                                      ? "أقل إجمالي"
                                      : `الفرق عن الأقل: +${s.diffFromLowest?.toFixed(3)}`}
                                  </span>
                                </div>
                              )}
                            </TableCell>
                          ))}
                        </TableRow>
                      </TableBody>
                    </Table>
                  </div>
                </div>
              )}

              {/* جولة 10 R10-4 — لوحة الترسية المجزأة: فائز لكل صنف + سبب التجاوز الإلزامي */}
              {comparison && comparison.rows.length > 0 && (
                <AwardPanel
                  rfqStatus={rfqDetailQuery.data.rfq.status}
                  rows={comparison.rows.map((r) => ({ itemId: r.itemId, itemName: r.itemName, qty: r.qty, cells: r.cells }))}
                  picks={awardPicks}
                  onPick={(itemId, supplierId, reason) =>
                    setAwardPicks((prev) => ({
                      ...prev,
                      [itemId]: { supplierId: supplierId ?? prev[itemId]?.supplierId ?? "", reason: reason ?? prev[itemId]?.reason ?? "" },
                    }))
                  }
                  onAward={() =>
                    awardMutation.mutate({
                      rfqId: rfqDetailQuery.data!.rfq.id,
                      picks: Object.entries(awardPicks).map(([itemId, p]) => ({
                        itemId: Number(itemId),
                        supplierId: Number(p.supplierId),
                        reason: p.reason,
                      })),
                    })
                  }
                  awardPending={awardMutation.isPending}
                  generatedOrders={generatedOrders}
                />
              )}

              {/* الملاحظة العامة + الإجراءات */}
              {rfqDetailQuery.data.rfq.notes ? (
                <p className="text-xs text-muted-foreground">ملاحظات: {rfqDetailQuery.data.rfq.notes}</p>
              ) : null}
              {rfqDetailQuery.data.rfq.status === "ملغى" && rfqDetailQuery.data.rfq.cancelReason ? (
                <p className="rounded-md bg-danger-soft px-3 py-2 text-xs text-danger">
                  سبب الإلغاء: {rfqDetailQuery.data.rfq.cancelReason}
                </p>
              ) : null}
              {rfqDetailQuery.data.rfq.awardedAt ? (
                <p className="text-xs text-status-done">تمت الترسية على هذا الطلب — الأوامر المسودة مولّدة (R10-4).</p>
              ) : null}

              <div className="flex flex-wrap items-center justify-between gap-2">
                {(rfqDetailQuery.data.rfq.status === "مفتوح" || rfqDetailQuery.data.rfq.status === "مُسعَّر") && (
                  <>
                    <Button onClick={() => savePricesMutation.mutate({ rfqId: rfqDetailQuery.data!.rfq.id })} disabled={savePricesMutation.isPending}>
                      {savePricesMutation.isPending ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
                      حفظ التسعير
                    </Button>
                    <div className="flex items-center gap-2">
                      <Input
                        placeholder="سبب إلغاء طلب العروض *"
                        value={rfqCancelReason}
                        onChange={(e) => setRfqCancelReason(e.target.value)}
                        className="h-9 w-56"
                      />
                      <Button
                        variant="destructive"
                        disabled={!rfqCancelReason.trim() || cancelRfqMutation.isPending}
                        onClick={() =>
                          cancelRfqMutation.mutate({ rfqId: rfqDetailQuery.data!.rfq.id, reason: rfqCancelReason.trim() })
                        }
                      >
                        <AlertTriangle className="size-4" />
                        إلغاء طلب العروض
                      </Button>
                    </div>
                  </>
                )}
              </div>
            </div>
          ) : (
            <p className="py-4 text-center text-sm text-destructive">{errMessage(rfqDetailQuery.error)}</p>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ============================================================
// جولة 10 R10-4 — لوحة الترسية المجزأة (نمط قسم مستقل داخل الملف)
// فائز لكل صنف بشكل مستقل — الافتراضي أقل سعر — والتجاوز بسبب نصي إلزامي.
// زر «اعتماد الترسية» هو الحدث: يولّد أمر شراء مسودة لكل مورد فائز (بلا إرسال/استلام تلقائي).
// ============================================================

interface AwardPanelProps {
  rfqStatus: string;
  rows: {
    itemId: number;
    itemName: string;
    qty: number;
    cells: { supplierId: number; unitPrice: number | null; isLowest: boolean; supplierName: string }[];
  }[];
  picks: Record<number, { supplierId: string; reason: string }>;
  onPick: (itemId: number, supplierId?: string, reason?: string) => void;
  onAward: () => void;
  awardPending: boolean;
  generatedOrders: { poNumber: string; supplierName?: string; total: number }[];
}

function AwardPanel({ rfqStatus, rows, picks, onPick, onAward, awardPending, generatedOrders }: AwardPanelProps) {
  const awardable = rfqStatus === "مفتوح" || rfqStatus === "مُسعَّر";

  // معاينة التحقق النقي لحظيًا — قبل إرسال الاعتماد
  const cells = React.useMemo(
    () =>
      rows.flatMap((r) =>
        r.cells.map((c) => ({
          supplierId: c.supplierId,
          itemId: r.itemId,
          qty: r.qty,
          unitPrice: c.unitPrice,
          supplierName: c.supplierName,
        }))
      ),
    [rows]
  );
  const pickList: AwardPick[] = React.useMemo(
    () =>
      rows
        .map((r) => ({
          itemId: r.itemId,
          supplierId: Number(picks[r.itemId]?.supplierId || 0),
          reason: picks[r.itemId]?.reason || "",
        }))
        .filter((p) => p.supplierId > 0),
    [rows, picks]
  );
  const validation = React.useMemo(() => validateAwardPicks(cells, pickList), [cells, pickList]);
  const groups = React.useMemo(() => groupAwardBySupplier(cells, pickList), [cells, pickList]);
  const supplierNames = React.useMemo(() => {
    const m = new Map<number, string>();
    for (const r of rows) for (const c of r.cells) m.set(c.supplierId, c.supplierName);
    return m;
  }, [rows]);

  return (
    <div className="space-y-2">
      <h3 className="text-sm font-semibold">الترسية المجزأة — فائز لكل صنف</h3>
      {!awardable ? (
        <p className="rounded-md bg-status-done-bg px-3 py-2 text-xs text-status-done">
          {rfqStatus === "مرسّى"
            ? "الترسية تمت — الأوامر المسودة مولّدة ومقفولة (الترسية مرة واحدة)."
            : "طلب العروض ملغى — لا ترسية."}
        </p>
      ) : (
        <>
          {validation.ok ? null : (
            <p className="flex items-start gap-1.5 rounded-md bg-danger-soft px-3 py-2 text-xs text-danger">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              <span>{validation.error}</span>
            </p>
          )}
          <div className="space-y-2">
            {rows.map((row) => {
              const pick = picks[row.itemId] ?? { supplierId: "", reason: "" };
              const priced = row.cells.filter((c) => c.unitPrice != null);
              const picked = priced.find((c) => c.supplierId === Number(pick.supplierId));
              const isLowest = picked?.isLowest ?? false;
              return (
                <div key={row.itemId} className="grid grid-cols-12 items-end gap-2 rounded-md border p-2">
                  <div className="col-span-12 sm:col-span-4">
                    <Label className="text-[11px]">الصنف ({row.qty})</Label>
                    <p className="text-sm font-medium">{row.itemName}</p>
                  </div>
                  <div className="col-span-6 sm:col-span-3">
                    <Label className="text-[11px]">المورد الفائز</Label>
                    <Select
                      value={pick.supplierId || "none"}
                      onValueChange={(v) => onPick(row.itemId, v === "none" ? "" : v)}
                    >
                      <SelectTrigger className="h-9">
                        <SelectValue placeholder="اختر الفائز…" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">بلا فائز</SelectItem>
                        {priced.map((c) => (
                          <SelectItem key={c.supplierId} value={String(c.supplierId)}>
                            {c.supplierName} — {c.unitPrice?.toFixed(3)}
                            {c.isLowest ? " ★" : ""}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="col-span-6 sm:col-span-5">
                    {picked && !isLowest ? (
                      <div className="space-y-1">
                        <Label className="text-[11px] text-warn-ink">
                          سبب اختيار غير الأقل * (الأقل: {row.cells.find((c) => c.isLowest)?.supplierName})
                        </Label>
                        <Input
                          value={pick.reason}
                          onChange={(e) => onPick(row.itemId, undefined, e.target.value)}
                          placeholder="مثال: توافر المخزون الآن وسرعة التوريد"
                          className="h-9"
                        />
                      </div>
                    ) : (
                      <p className="text-[11px] text-muted-foreground">
                        {picked
                          ? "اختيار أقل سعر — بلا سبب مطلوب"
                          : "لم يسعّر أي مورد هذا الصنف بعد — لا ترسية عليه."}
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* معاينة الأوامر التي ستولد — أمر مسودة لكل مورد فائز */}
          {validation.ok && groups.length > 0 && (
            <div className="rounded-md bg-muted/40 p-2 text-xs">
              <p className="font-semibold">الأوامر المتوقعة (مسودة لكل مورد فائز):</p>
              <ul className="mt-1 space-y-0.5">
                {groups.map((g) => (
                  <li key={g.supplierId}>
                    {supplierNames.get(g.supplierId)} — {g.lines.length} بندًا بإجمالي {g.total.toFixed(3)} د.ك
                  </li>
                ))}
              </ul>
            </div>
          )}

          <Button
            disabled={!validation.ok || awardPending}
            onClick={onAward}
          >
            {awardPending && <Loader2 className="size-4 animate-spin" />}
            اعتماد الترسية وتوليد أوامر الشراء (مسودة)
          </Button>
        </>
      )}

      {/* الأوامر المولّدة بعد الترسية — الربط العكسي */}
      {generatedOrders.length > 0 && (
        <div className="rounded-md bg-status-done-bg p-3 text-xs text-status-done">
          <p className="font-semibold">أوامر الشراء المولّدة (مسودة — لا إرسال ولا استلام تلقائي):</p>
          <ul className="mt-1 space-y-0.5">
            {generatedOrders.map((o) => (
              <li key={o.poNumber}>
                {o.poNumber} — {o.supplierName} — {o.total.toFixed(3)} د.ك
              </li>
            ))}
          </ul>
          <p className="mt-1">تابع المسار الاعتيادي من لوحة «أوامر الشراء»: إرسال ← استلام ← عكس.</p>
        </div>
      )}
    </div>
  );
}
