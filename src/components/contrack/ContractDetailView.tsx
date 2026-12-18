"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient, type UseMutationResult } from "@tanstack/react-query";

/** G6 — عربي أنماط التسعير (مرآة PRICING_MODE_LABEL الخلفية بلا استيراد خادمي) */
const PRICING_MODE_AR: Record<string, string> = {
  bundle: "شامل (مكونات)",
  items: "بنود",
  unit: "وحدة × سعر",
  lump: "مقطوعية",
};
import {
  ArrowRight,
  Pencil,
  ArrowLeftRight,
  BadgeCheck,
  Banknote,
  HandCoins,
  TrendingUp,
  Wallet,
  Play,
  CheckCircle2,
  SkipForward,
  RotateCcw,
  Plus,
  Trash2,
  Building2,
  Loader2,
  AlertTriangle,
  HardHat,
  Eye,
  Menu,
  Download,
  FileText,
  Link2,
  Lock,
  Upload,
  Layers,
  History,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import { Dropdown } from "./dropdown";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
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
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { ApiError, apiDelete, apiGet, apiPatch, apiPost, getStoredToken } from "./api";
import { fetchBlobDownload } from "@/lib/download-blob";
import type {
  BoqItemDTO,
  BoqDocLinkResponse,
  BoqResponse,
  BoqStateResponse,
  BoqTimelineResponse,
  ContractDetailResponse,
  ContractOverviewResponse,
  ContractPayViewResponse,
  ExecutionLogDTO,
  PayViewLine,
  PayViewSubLine,
  PlanLine,
  ReadyIpcItem,
  RefTagLite,
  StatementTarget,
  StageQuantumDTO,
  SubContractsResponse,
  SupervisionResponse,
  TakeoffItemDTO,
  TakeoffResponse,
  User,
} from "./contrack-types";
import { STATUS_CHANGE_OPTIONS, STATUS_REASON_REQUIRED, errMessage, isManagerRole } from "./contrack-types";
import { PAYMENT_STATUS_LABEL, fmtDate, formatKWD, moneyWithCurrency, round3 } from "@/lib/format";
import { formatStageHistoryLine, noteChip, pathPrefix, pctSuffix } from "@/lib/stage-panel";
import { VoucherPage } from "./VoucherPage";
import { SubContractDialog } from "./SubContractDialog";
import { StatusBadge } from "./StatusBadge";
import { PayBlockCard, PlanTable, UnifiedPayTable } from "./pay-tables";
import { SubcontractorLedger } from "./SubcontractorLedger";
import { PhaseAPayCard } from "./PhaseAPayCard";
import { AddendumsTab } from "./AddendumsTab";
import { ContractEditPage } from "./ContractEditPage";
import { ContractSettlePage } from "./ContractSettlePage";
import { SubContractNewPage } from "./SubContractNewPage";
import { ContractBoqPage } from "./ContractBoqPage";
import { BoqImportDialog } from "./BoqImportDialog";
import { ScheduleImportDialog } from "./ScheduleImportDialog";
import { ScheduleSection } from "./ScheduleSection";
import { ForecastSection } from "./ForecastSection";
import { EvmDashboardSection } from "./EvmDashboardSection";
import { DailyCostSection } from "./DailyCostSection";
import { validatePlannedWindow } from "@/lib/schedule-items-core";
import type { ScheduleStateDTO } from "@/lib/schedule-types";
import { ContractSupervisionPage } from "./ContractSupervisionPage";
import { ContractSignSection, HeaderSignatureLine, SignatureBadge } from "./ContractSignSection";

// ==================== ربط القوائم المرجعية مع الدفعات ====================
/** بند قائمة مرجعية للمنتقي — شكل مصغر متوافق مع mapRefItem في GET /api/ref-lists */
interface RefPickerItem {
  id: number;
  name: string;
  active: boolean;
}
interface RefPickerList {
  id: number;
  name: string;
  active: boolean;
  items: RefPickerItem[];
}

/**
 * منتقي بنود القوائم المرجعية (RefItemPayment) — مجموعات checkboxes بمجموعة لكل قائمة:
 * القوائم المفعلة ذات البنود المفعلة فقط، ويُحدد المالك البنود التي تُوسم بها الدفعة
 * (المنطقة · القسم · الوظيفة… — نفس بنود «القوائم المرجعية» من شاشة الإعدادات).
 */
function RefItemsPicker({
  lists,
  selected,
  onChange,
}: {
  lists: RefPickerList[];
  selected: number[];
  onChange: (ids: number[]) => void;
}) {
  const usable = lists.filter((l) => l.active && l.items.some((it) => it.active));
  if (usable.length === 0) {
    return (
      <p className="text-xs text-muted-foreground">
        لا توجد قوائم مرجعية مفعّلة ببنود — أضِف البنود من شاشة «القوائم المرجعية» ثم ارجع للربط.
      </p>
    );
  }
  const toggle = (id: number) =>
    onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  return (
    <div className="max-h-48 space-y-2 overflow-y-auto rounded-md border bg-muted/20 p-2">
      {usable.map((l) => (
        <div key={l.id}>
          <p className="text-[11px] font-bold text-muted-foreground">{l.name}</p>
          <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1.5">
            {l.items
              .filter((it) => it.active)
              .map((it) => (
                <label key={it.id} className="flex cursor-pointer items-center gap-1.5 text-sm">
                  <Checkbox checked={selected.includes(it.id)} onCheckedChange={() => toggle(it.id)} />
                  {it.name}
                </label>
              ))}
          </div>
        </div>
      ))}
    </div>
  );
}

interface ContractDetailViewProps {
  contractId: number;
  user: User;
  onBack: () => void;
  onAuthError: () => void;
  /** فتح الكشف في شاشة الكشوفات الكاملة — من «☰ إجراءات العقد → ▦ كشف حساب» */
  onOpenStatement?: (target: StatementTarget) => void;
  /** فتح ملف العميل صاحب العقد — من زر «◉ ملف العميل» في الترويسة (كالمكتبي dealings._open_customer) */
  onOpenCustomerFile?: (customerId: number) => void;
}

type PageKey = "stages" | "info" | "dashboard" | "pay" | "boq" | "addendums";

/** الصفحات الداخلية الكاملة — بدل النوافذ الكبرى والصغيرة متوسطة الحجم */
type FlowPage = "edit" | "sub-new" | "settle" | "boq" | "sup";

/** طفرة إجراء المراحل المشتركة — تبويب المسار الفني ولوحة المتابعة معًا (PATCH stages/[stageId]) */
type StageActionMut = UseMutationResult<
  { message?: string; quantum?: StageQuantumDTO | null },
  Error,
  { stageId: number; body: Record<string, unknown> }
>;

/** PageNav بأسلوب المكتبي (contract_hub.py:129–135) — ست صفحات بمجموعاتها (ج3 أضافت لوحة المشروع) */
const PAGE_GROUPS: { key: PageKey; group: string; label: string }[] = [
  { key: "stages", group: "مراحل التنفيذ", label: "المسار الفني" },
  { key: "info", group: "ملخص العقد", label: "نظرة عامة" },
  // ج3 — لوحة قيادة المشروع EVM (§9) — بعد «نظرة عامة» بنفس المجموعة
  { key: "dashboard", group: "ملخص العقد", label: "لوحة قيادة المشروع" },
  { key: "pay", group: "💵 الدفعات والبنود", label: "الدفعات والمقاولون" },
  // صفحة الكميات المستقلة — BOQ نجم النظام (قلب التحكم الكمي): بنود + برنامج زمني + تنفيذ ميداني
  { key: "boq", group: "📐 الكميات والتنفيذ", label: "بنود الكميات BOQ" },
  { key: "addendums", group: "الأوامر التغييرية", label: "الأوامر والتعديلات" },
];

function todayStr(): string {
  return new Date().toISOString().slice(0, 10);
}

export function ContractDetailView({
  contractId,
  user,
  onBack,
  onAuthError,
  onOpenStatement,
  onOpenCustomerFile,
}: ContractDetailViewProps) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const manager = isManagerRole(user.role);

  // الصفحة الافتراضية «نظرة عامة» كالمكتبي؛ عقد المسار اليدوي يفتح على مساره (V4.56)
  const [page, setPage] = React.useState<PageKey>("info");
  const initialPageApplied = React.useRef(false);

  // ===== استعلامات =====
  const detailQuery = useQuery<ContractDetailResponse>({
    queryKey: ["contract", contractId],
    queryFn: () => apiGet<ContractDetailResponse>(`/api/contracts/${contractId}`),
  });

  // ===== الصفحات الداخلية الكاملة (بدل النوافذ الكبرى) =====
  const [flowPage, setFlowPage] = React.useState<FlowPage | null>(null);

  const planQuery = useQuery<{ lines: PlanLine[] }>({
    queryKey: ["contract", contractId, "plan"],
    queryFn: async () => {
      const res = await apiGet<{ lines: PlanLine[] }>(`/api/contracts/${contractId}/plan`);
      return { lines: res.lines };
    },
  });

  const overviewQuery = useQuery<ContractOverviewResponse>({
    queryKey: ["contract", contractId, "overview"],
    queryFn: () => apiGet<ContractOverviewResponse>(`/api/contracts/${contractId}/overview`),
    enabled: page === "info" || flowPage === "settle",
  });

  const payViewQuery = useQuery<ContractPayViewResponse>({
    queryKey: ["contract", contractId, "pay-view"],
    queryFn: () => apiGet<ContractPayViewResponse>(`/api/contracts/${contractId}/pay-view`),
    enabled: page === "pay",
  });

  const boqQuery = useQuery<BoqResponse>({
    queryKey: ["contract", contractId, "boq"],
    queryFn: () => apiGet<BoqResponse>(`/api/contracts/${contractId}/boq`),
    // جُلب دائم — العدد يظهر على تبويب «بنود الكميات BOQ» من أول لحظة (اكتشافية القسم)
  });

  const supQuery = useQuery<SupervisionResponse>({
    queryKey: ["contract", contractId, "supervision"],
    queryFn: () => apiGet<SupervisionResponse>(`/api/contracts/${contractId}/supervision`),
    enabled: page === "info",
  });

  const detail = detailQuery.data?.contract ?? null;
  const detailData = detailQuery.data ?? null;

  // العقد اليدوي يفتح على المسار الفني أول مرة (V4.56: العقد اليدوي يفتح على مساره مباشرة)
  React.useEffect(() => {
    if (!initialPageApplied.current && detailData?.contract.manualPath) {
      initialPageApplied.current = true;
      setPage("stages");
    }
  }, [detailData]);

  // تبويب «الأوامر التغييرية» مخفي لعقد الإشراف (دراسة الحالات الأربع §3) —
  // إن كان المستخدم على صفحة الأوامر لحظة تحميل عقد إشراف نُعيده إلى «نظرة عامة»
  React.useEffect(() => {
    if (detailData?.isSupervision) {
      setPage((p) => (p === "addendums" ? "info" : p));
    }
  }, [detailData]);

  // 401 ⇒ إعادة فحص الجلسة (ستظهر شاشة الدخول)
  React.useEffect(() => {
    const e = detailQuery.error;
    if (e instanceof ApiError && e.status === 401) onAuthError();
  }, [detailQuery.error, onAuthError]);

  const invalidateAll = React.useCallback(() => {
    qc.invalidateQueries({ queryKey: ["contract", contractId] });
    qc.invalidateQueries({ queryKey: ["contracts"] });
    qc.invalidateQueries({ queryKey: ["dashboard"] });
  }, [qc, contractId]);

  // جسر الإنجاز إلى الفوترة — بعد إصدار مستخلص يزول السطر من «الجاهزين» (docs/revisions-ipc-design.md §2.4)
  const onIpcIssued = React.useCallback(() => {
    qc.invalidateQueries({ queryKey: ["contract", contractId] });
    qc.invalidateQueries({ queryKey: ["invoices"] });
  }, [qc, contractId]);

  const fail = React.useCallback(
    (e: unknown, title: string) => {
      if (e instanceof ApiError && e.status === 401) onAuthError();
      toast({ variant: "destructive", title, description: errMessage(e) });
    },
    [onAuthError, toast]
  );

  // ===== نافذة تغيير الحالة =====
  const [statusOpen, setStatusOpen] = React.useState(false);
  const [newStatus, setNewStatus] = React.useState("");
  const [statusReason, setStatusReason] = React.useState("");
  // مبلغ إغلاق الإلغاء — يظهر عند «ملغى» فقط (contract_hub.py:735 QInputDialog.getDouble)
  const [cancelCloseAmount, setCancelCloseAmount] = React.useState("0");

  const openStatus = () => {
    if (!detail) return;
    setNewStatus(detail.status);
    setStatusReason(detail.statusReason || "");
    setCancelCloseAmount("0");
    setStatusOpen(true);
  };

  const statusMutation = useMutation({
    mutationFn: () =>
      apiPatch(`/api/contracts/${contractId}`, {
        status: newStatus,
        statusReason: statusReason.trim(),
        ...(newStatus === "ملغى" ? { cancelCloseAmount: Number(cancelCloseAmount || 0) } : {}),
      }),
    onSuccess: () => {
      invalidateAll();
      toast({ title: "تم تغيير الحالة", description: `أصبحت حالة العقد «${newStatus}»` });
      setStatusOpen(false);
    },
    onError: (e) => fail(e, "تعذر تغيير الحالة"),
  });

  const submitStatus = () => {
    if (STATUS_REASON_REQUIRED.has(newStatus) && !statusReason.trim()) {
      toast({
        variant: "destructive",
        title: "السبب إلزامي",
        description: `يجب إدخال سبب عند جعل العقد «${newStatus}»`,
      });
      return;
    }
    if (newStatus === "ملغى" && Number(cancelCloseAmount || 0) < 0) {
      toast({
        variant: "destructive",
        title: "مبلغ غير صالح",
        description: "مبلغ الإغلاق لا يمكن أن يكون سالبًا.",
      });
      return;
    }
    statusMutation.mutate();
  };

  // ===== إجراءات المراحل =====
  // عقد الخلفي: PATCH /api/contracts/[id]/stages/[stageId]
  //   بدء {startDate} / إنهاء {endDate:'today'} / تخطي {isSkipped:true} / إعادة فتح {endDate:''} أو {isSkipped:false}
  //   (NOVA 6) استجابة الإقفال تحمل quantum استشاري — الإقفال يتم والتحذير بالأدلة في العميل
  const stageAction = useMutation({
    mutationFn: ({ stageId, body }: { stageId: number; body: Record<string, unknown> }) =>
      apiPatch<{ message?: string; quantum?: StageQuantumDTO | null }>(`/api/contracts/${contractId}/stages/${stageId}`, body),
    onSuccess: (res) => {
      invalidateAll();
      qc.invalidateQueries({ queryKey: ["contract", contractId, "overview"] });
      if (res?.quantum && !res.quantum.complete) {
        toast({
          variant: "destructive",
          title: "أُقفلت المرحلة والإنجاز الكمّي غير مكتمل",
          description: `الإنجاز ${res.quantum.executedPct}٪ — ${res.quantum.shortfall.length} بند ناقص: ${res.quantum.shortfall.map((s) => s.description).slice(0, 3).join("، ")}. استحقاقات الخطة المرتبطة أُطلقت — راجع المقايسة.`,
        });
      } else {
        toast({ title: "تم", description: "حُدّثت حالة المرحلة" });
      }
    },
    onError: (e) => fail(e, "تعذر تنفيذ الإجراء"),
  });

  const actStart = (stageId: number) => stageAction.mutate({ stageId, body: { startDate: todayStr() } });
  const actFinish = (stageId: number) => stageAction.mutate({ stageId, body: { endDate: "today" } });
  const actSkip = (stageId: number) => stageAction.mutate({ stageId, body: { isSkipped: true } });
  const actReopen = (stageId: number, skipped: boolean) =>
    stageAction.mutate({ stageId, body: skipped ? { isSkipped: false } : { endDate: "" } });

  const [skipDialog, setSkipDialog] = React.useState<{ stageId: number; name: string } | null>(null);

  const [addStageOpen, setAddStageOpen] = React.useState(false);
  // Task 82: parentName فارغ = تصنيف رئيسي · وإلا مرحلة فرعية تابعة له
  const [stageForm, setStageForm] = React.useState({ name: "", expectedDays: "", payPct: "", parentName: "" });

  const addStageMutation = useMutation({
    mutationFn: () => {
      const parent = String(stageForm.parentName || "");
      return apiPost(`/api/contracts/${contractId}/stages`, {
        name: stageForm.name.trim(),
        expectedDays: Number(stageForm.expectedDays || 0),
        payPct: Number(stageForm.payPct || 0),
        level: parent ? 2 : 1,
        parentName: parent,
      });
    },
    onSuccess: () => {
      invalidateAll();
      qc.invalidateQueries({ queryKey: ["contract", contractId, "overview"] });
      toast({ title: "تمت الإضافة", description: "أُضيفت المرحلة للعقد" });
      setAddStageOpen(false);
      setStageForm({ name: "", expectedDays: "", payPct: "", parentName: "" });
    },
    onError: (e) => fail(e, "تعذر إضافة المرحلة"),
  });

  // ===== الدفعات =====
  const [addPayOpen, setAddPayOpen] = React.useState(false);
  // قرار المالك 2026-11: «ربط المراحل والدفعات داخل القوائم المرجعية وليس في العقد» —
  // الدفعة المضافة يدويًا داخل العقد تستحق بتاريخها؛ الربط بالمرحلة وشرطه يُدارا من
  // قالب النوع (القوائم المرجعية ← الأنواع والمراحل والدفعات) وشاشة «المراحل والدفعات»
  const [payForm, setPayForm] = React.useState({ title: "", amount: "", dueDate: todayStr(), refItemIds: [] as number[] });

  // ===== نافذة تعديل المرحلة — طلب المالك: «تعديل أيضًا بزر» + الأب بمنسدل =====
  const [editStageRow, setEditStageRow] = React.useState<{
    id: number;
    name: string;
    parentName: string;
    expectedDays: string;
    payPct: string;
  } | null>(null);

  const editStageMutation = useMutation({
    mutationFn: () => {
      if (!editStageRow) throw new Error("لا توجد مرحلة محددة");
      if (!editStageRow.name.trim()) throw new Error("اسم المرحلة مطلوب");
      return apiPatch(`/api/contracts/${contractId}/stages/${editStageRow.id}`, {
        name: editStageRow.name.trim(),
        level: editStageRow.parentName ? 2 : 1,
        parentName: editStageRow.parentName,
        expectedDays: Number(editStageRow.expectedDays || 0),
        payPct: Number(editStageRow.payPct || 0),
      });
    },
    onSuccess: () => {
      invalidateAll();
      qc.invalidateQueries({ queryKey: ["contract", contractId, "overview"] });
      toast({ title: "تم تعديل المرحلة" });
      setEditStageRow(null);
    },
    onError: (e) => fail(e, "تعذر تعديل المرحلة"),
  });

  // ===== نافذة تعديل ربط القوائم المرجعية على دفعة قائمة (زر 🔗 في جدول الخطة) =====
  const [editRefsLine, setEditRefsLine] = React.useState<{ id: number; title: string; refItems?: RefTagLite[] } | null>(null);
  const [editRefsIds, setEditRefsIds] = React.useState<number[]>([]);

  // القوائم المرجعية للمنتقي — تُحمّل فقط عند فتح إضافة دفعة أو نافذة تعديل الربط
  const refListsQuery = useQuery<{ lists: RefPickerList[] }>({
    queryKey: ["ref-lists-picker"],
    queryFn: () => apiGet<{ lists: RefPickerList[] }>("/api/ref-lists"),
    enabled: addPayOpen || editRefsLine !== null,
  });

  // المرحلة 8: زر «تصدير Excel» في تاب الدفعات ⇒ xlsx حقيقي بتنزيل blob (كان window.open لCSV نصي)
  const [payExporting, setPayExporting] = React.useState(false);
  const onPayExport = React.useCallback(async () => {
    if (payExporting) return;
    try {
      setPayExporting(true);
      await fetchBlobDownload({
        url: `/api/contracts/${contractId}/pay-export?format=xlsx`,
        token: getStoredToken(),
        filename: `pay-blocks-${contractId}.xlsx`,
      });
      toast({ title: "تم التصدير", description: "نُزّل ملف Excel بنجاح" });
    } catch (e) {
      if ((e as { status?: number }).status === 401) onAuthError();
      else toast({ variant: "destructive", title: "تعذر التصدير", description: errMessage(e) });
    } finally {
      setPayExporting(false);
    }
  }, [contractId, onAuthError, payExporting, toast]);

  const addPayMutation = useMutation({
    mutationFn: () =>
      apiPost(`/api/contracts/${contractId}/plan`, {
        title: payForm.title.trim(),
        amount: Number(payForm.amount || 0),
        dueDate: payForm.dueDate,
        refItemIds: payForm.refItemIds,
      }),
    onSuccess: () => {
      invalidateAll();
      qc.invalidateQueries({ queryKey: ["contract", contractId, "pay-view"] });
      toast({
        title: "تمت الإضافة",
        description:
          "أُضيفت الدفعة للخطة — تستحق بتاريخ الاستحقاق" +
          (payForm.refItemIds.length > 0 ? ` · مربوطة بـ${payForm.refItemIds.length} بند مرجعي` : ""),
      });
      setAddPayOpen(false);
      setPayForm({ title: "", amount: "", dueDate: todayStr(), refItemIds: [] });
    },
    onError: (e) => fail(e, "رُفضت الإضافة"),
  });

  // فتح نافذة الربط من زر 🔗 في جدول الخطة
  const openEditPayRefs = React.useCallback((line: { id: number; title: string; refItems?: RefTagLite[] }) => {
    setEditRefsLine(line);
    setEditRefsIds((line.refItems ?? []).map((t) => t.id));
  }, []);
  const saveRefsMutation = useMutation({
    mutationFn: () => apiPatch(`/api/contracts/${contractId}/plan/${editRefsLine?.id ?? 0}`, { refItemIds: editRefsIds }),
    onSuccess: () => {
      invalidateAll();
      qc.invalidateQueries({ queryKey: ["contract", contractId, "pay-view"] });
      toast({
        title: "تم حفظ الربط",
        description: editRefsIds.length > 0 ? `الدفعة مربوطة بـ${editRefsIds.length} بند مرجعي` : "فُكّت كل روابط البنود المرجعية",
      });
      setEditRefsLine(null);
    },
    onError: (e) => fail(e, "تعذر حفظ الربط"),
  });

  const [deletePayId, setDeletePayId] = React.useState<number | null>(null);
  const deletePayMutation = useMutation({
    mutationFn: (lineId: number) => apiDelete(`/api/contracts/${contractId}/plan/${lineId}`),
    onSuccess: () => {
      invalidateAll();
      qc.invalidateQueries({ queryKey: ["contract", contractId, "pay-view"] });
      toast({ title: "تم الحذف", description: "حُذفت الدفعة من الخطة" });
      setDeletePayId(null);
    },
    onError: (e) => {
      setDeletePayId(null);
      fail(e, "تعذر حذف الدفعة");
    },
  });

  // ===== بنود الكميات (الصفحة الداخلية) — تأكيد الحذف يبقى نافذة =====
  const [deleteBoqId, setDeleteBoqId] = React.useState<number | null>(null);
  const [boqImportOpen, setBoqImportOpen] = React.useState(false);
  // ب1 — البرنامج الزمني: حوار الاستيراد + مفتاح إبطال استعلامات الحالة بعد دفعة جديدة
  const [scheduleImportOpen, setScheduleImportOpen] = React.useState(false);
  const [scheduleRefreshKey, setScheduleRefreshKey] = React.useState(0);
  const deleteBoqMutation = useMutation({
    mutationFn: (itemId: number) => apiDelete(`/api/contracts/${contractId}/boq?itemId=${itemId}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["contract", contractId, "boq"] });
      toast({ title: "تم الحذف", description: "حُذف البند" });
      setDeleteBoqId(null);
    },
    onError: (e) => {
      setDeleteBoqId(null);
      fail(e, "تعذر حذف البند");
    },
  });

  // ===== الإشراف (الصفحة الداخلية) — التنازل يبقى نافذة (حقلان) =====
  const [waiveOpen, setWaiveOpen] = React.useState(false);
  const [waiveForm, setWaiveForm] = React.useState({ months: "", reason: "" });

  const waiveMutation = useMutation({
    mutationFn: () =>
      apiPatch(`/api/contracts/${contractId}/supervision`, {
        months: Number(waiveForm.months || 0),
        reason: waiveForm.reason.trim(),
      }),
    onSuccess: () => {
      invalidateAll();
      qc.invalidateQueries({ queryKey: ["contract", contractId, "overview"] });
      toast({ title: "تم التنازل", description: "سُجّل تنازل أشهر الإشراف" });
      setWaiveOpen(false);
      setWaiveForm({ months: "", reason: "" });
    },
    onError: (e) => fail(e, "تعذر تسجيل التنازل"),
  });

  // ===== صفحة السند على هذا العقد (بدل النافذة) — تُعرض مكان شاشة العقد =====
  const [voucherPage, setVoucherPage] = React.useState<"receipt" | "payment" | null>(null);

  const invalidateVouchers = React.useCallback(() => {
    qc.invalidateQueries({ queryKey: ["vouchers"] });
    qc.invalidateQueries({ queryKey: ["contract", contractId, "pay-view"] });
    qc.invalidateQueries({ queryKey: ["contract", contractId, "overview"] });
    invalidateAll();
  }, [qc, invalidateAll, contractId]);

  // ===== الباطن على هذا العقد =====
  const [subDetailId, setSubDetailId] = React.useState<number | null>(null);

  const contractSubsQuery = useQuery<SubContractsResponse>({
    queryKey: ["sub-contracts", "contract", contractId],
    queryFn: () => apiGet<SubContractsResponse>(`/api/sub-contracts?contractId=${contractId}`),
    enabled: page === "pay" || flowPage === "sub-new" || subDetailId !== null,
  });

  // ===== حالات التحميل والأخطاء =====
  if (detailQuery.isLoading) return <DetailSkeleton />;

  if (detailQuery.isError || !detail || !detailData) {
    return (
      <Card className="border-status-danger/40">
        <CardContent className="flex flex-col items-center gap-3 p-6 text-center">
          <AlertTriangle className="size-8 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">{errMessage(detailQuery.error)}</p>
          <Button variant="outline" size="sm" className="h-9 gap-1.5" onClick={onBack}>
            <ArrowRight className="size-4" />
            رجوع للعقود
          </Button>
        </CardContent>
      </Card>
    );
  }

  // ===== الصفحات الداخلية الكاملة — تُعرض مكان شاشة العقد (بدل النوافذ الكبرى) =====
  if (flowPage === "edit") {
    return (
      <ContractEditPage
        contractId={contractId}
        onAuthError={onAuthError}
        onSaved={() => setFlowPage(null)}
        onCancel={() => setFlowPage(null)}
      />
    );
  }
  if (flowPage === "sub-new") {
    return (
      <SubContractNewPage
        contractId={contractId}
        contractNumber={detail.contractNumber}
        user={user}
        onAuthError={onAuthError}
        onCancel={() => setFlowPage(null)}
      />
    );
  }
  if (flowPage === "settle") {
    return (
      <ContractSettlePage
        contractId={contractId}
        contractNumber={detail.contractNumber}
        onAuthError={onAuthError}
        onCancel={() => setFlowPage(null)}
      />
    );
  }
  if (flowPage === "boq") {
    // سيناريو المالك 2026-11 — مراحل العقد تُمرر لصفحة إضافة البند لربط البند بمرحلة أو أكثر
    const boqStageOptions = [...(detailData.stages ?? [])]
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
      .filter((s) => (s.level ?? 1) === 1)
      .map((s) => ({ id: s.id, name: s.name, isSkipped: Boolean(s.isSkipped) }));
    return (
      <ContractBoqPage
        contractId={contractId}
        contractNumber={detail.contractNumber}
        stages={boqStageOptions}
        onAuthError={onAuthError}
        onSaved={() => setFlowPage(null)}
        onCancel={() => setFlowPage(null)}
      />
    );
  }
  if (flowPage === "sup") {
    return (
      <ContractSupervisionPage
        contractId={contractId}
        contractNumber={detail.contractNumber}
        onAuthError={onAuthError}
        onSaved={() => setFlowPage(null)}
        onCancel={() => setFlowPage(null)}
      />
    );
  }

  // صفحة السند (بدل النافذة) — تُعرض مكان شاشة العقد؛ إن فُتحت من حوار الباطن فيعود إليه بعد الإغلاق
  if (voucherPage) {
    return (
      <VoucherPage
        user={user}
        onAuthError={onAuthError}
        mode={voucherPage}
        onSaved={() => {
          invalidateVouchers();
          setVoucherPage(null);
        }}
        onCancel={() => setVoucherPage(null)}
      />
    );
  }

  const cur = detail.currency || "د.ك";
  const sup = detailData.sup;
  const hasSupervision = detailData.isSupervision || (detail.supMonths ?? 0) > 0;
  // شارة المسار — الحالات الأربع من دراسة المكتبي (§3، بصياغة §4-3 المصحّحة): يدوي/إشراف/إجباري
  const manualPath = Boolean(detail.manualPath);
  const isSupervision = Boolean(detailData.isSupervision);
  const remaining = detailData.remaining;
  const stages = [...(detailData.stages ?? [])].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
  const l1Stages = stages.filter((s) => (s.level ?? 1) === 1);

  // ===== Task 82 — تصنيفات المسار الفني (رئيسيات وفرعياتها) =====
  // شروط المالك 2026-11 — «عمود ثالث للمراحل الرئيسية اللي هي الأب»: الفرعية تتبع
  // parentName (منسدل الأب) إن وُجد، وإلا المجاورة بالترتيب (توافق بيانات القديم).
  // حساب مباشر بلا useMemo — توجد early returns أعلى المكوّن (قواعد الـ hooks)
  const stageGroups: { parent: (typeof stages)[number]; children: (typeof stages)[number][] }[] = [];
  const groupIdxByParentName = new Map<string, number>();
  for (const st of stages) {
    if ((st.level ?? 1) === 2 && stageGroups.length > 0) {
      const byName = st.parentName ? groupIdxByParentName.get(st.parentName) : undefined;
      const idx = byName ?? stageGroups.length - 1;
      if (stageGroups[idx]) stageGroups[idx].children.push(st);
      else stageGroups[stageGroups.length - 1].children.push(st);
    } else {
      groupIdxByParentName.set(st.name, stageGroups.length);
      stageGroups.push({ parent: st, children: [] });
    }
  }
  const hasStageHierarchy = stageGroups.some((g) => g.children.length > 0);
  // المرحلة الأم لكل فرعية — للعرض في صف المرحلة («عمود» الأب)
  const parentLabelById = new Map<number, string>();
  let lastL1Name = "";
  for (const st of stages) {
    if ((st.level ?? 1) === 1) {
      lastL1Name = st.name;
      continue;
    }
    parentLabelById.set(st.id, st.parentName || lastL1Name);
  }
  const overview = overviewQuery.data ?? null;
  const planLines = planQuery.data?.lines ?? [];

  // دفعات كل مرحلة (stageId ⇒ عدد + مجموع) — تظهر داخل صف المرحلة (Task 82)
  const stagePayMap = new Map<number, { count: number; sum: number }>();
  for (const l of planLines) {
    if (l.stageId == null) continue;
    const entry = stagePayMap.get(l.stageId) ?? { count: 0, sum: 0 };
    entry.count += 1;
    entry.sum = round3(entry.sum + l.amountN);
    stagePayMap.set(l.stageId, entry);
  }
  const stageNameById = new Map(stages.map((s) => [s.id, s.name] as const));

  // عرض صف مرحلة واحد (يُستخدم في القائمة المسطحة وفي تابات التصنيفات) — Task 82
  const renderStageRow = (st: (typeof stages)[number], globalIdx: number, child = false) => {
    const state: "skipped" | "done" | "active" | "pending" = st.isSkipped
      ? "skipped"
      : st.endDate
        ? "done"
        : st.startDate
          ? "active"
          : "pending";
    const payInfo = stagePayMap.get(st.id);
    // «عمود» المرحلة الأم — طلب المالك: صف الفرعية يُظهر رئيسيته صراحة
    const parentLabel = (st.level ?? 1) === 2 ? st.parentName || parentLabelById.get(st.id) || "" : "";
    return (
      <li
        key={st.id}
        className={`relative rounded-lg border bg-card p-3 ${child ? "ms-6 border-dashed bg-muted/20" : ""}`}
      >
        <span className="absolute -start-[1.42rem] top-4 flex size-5 items-center justify-center rounded-full border bg-background text-[10px] font-bold">
          {globalIdx + 1}
        </span>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              {child && <span className="text-xs text-muted-foreground">↳</span>}
              <span className={`font-semibold ${child ? "text-sm" : ""}`}>{st.name}</span>
              {parentLabel && (
                <Badge variant="secondary" className="text-[11px] font-normal" title="المرحلة الرئيسية (الأب) التي تتبعها هذه الفرعية">
                  ↗ الأم: {parentLabel}
                </Badge>
              )}
              {state === "skipped" && (
                <Badge className="bg-status-done-bg text-status-done">متخطاة</Badge>
              )}
              {state === "done" && (
                <Badge className="bg-status-done-bg text-status-done">منتهية</Badge>
              )}
              {state === "active" && (
                <Badge className="bg-status-warn-bg text-status-warn">جارية</Badge>
              )}
              {state === "pending" && <Badge variant="secondary">لم تبدأ</Badge>}
            </div>
            <div className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-muted-foreground">
              {parentLabel && <span className="text-foreground/70">المرحلة الأم: {parentLabel}</span>}
              {Number(st.expectedDays) > 0 && <span>المدة المتوقعة: {st.expectedDays} يوم</span>}
              {Number(st.payPct) > 0 && <span>نسبة الدفع: {st.payPct}%</span>}
              <span>البدء: {fmtDate(st.startDate)}</span>
              <span>النهاية: {fmtDate(st.endDate)}</span>
              {(st.isSkipped || st.endDate) && st.closedBy && <span>بواسطة: {st.closedBy}</span>}
              {payInfo && (
                <span
                  className="font-medium text-foreground/70"
                  title="دفعات مرتبطة بهذه المرحلة — تُستحق تلقائيًا حسب شرط كل دفعة (عند البداية / عند الإنجاز)"
                >
                  ⚙ دفعات مرتبطة: {payInfo.count} ({formatKWD(payInfo.sum)} {cur})
                </span>
              )}
            </div>
            {st.isSkipped && <p className="mt-1 text-xs text-muted-foreground">دفعاتها المرحلية غير مستحقة.</p>}
          </div>
          {manager && (
            <div className="flex shrink-0 flex-wrap items-center gap-1.5">
              {/* تعديل المرحلة بزر — طلب المالك: «تعديل أيضًا بزر» */}
              <Button
                variant="outline"
                size="sm"
                className="h-9 gap-1"
                disabled={stageAction.isPending}
                onClick={() =>
                  setEditStageRow({
                    id: st.id,
                    name: st.name,
                    parentName: parentLabel,
                    expectedDays: String(st.expectedDays ?? 0),
                    payPct: String(st.payPct ?? 0),
                  })
                }
                aria-label={`تعديل المرحلة ${st.name}`}
                title="تعديل اسم المرحلة وأمها (منسدل) ومدتها ونسبة دفعها"
              >
                <Pencil className="size-3.5" />
                تعديل
              </Button>
              {!st.startDate && !st.isSkipped && (
                <Button size="sm" className="h-9 gap-1" disabled={stageAction.isPending} onClick={() => actStart(st.id)}>
                  <Play className="size-3.5" />
                  بدء
                </Button>
              )}
              {st.startDate && !st.endDate && !st.isSkipped && (
                <>
                  <Button size="sm" className="h-9 gap-1" disabled={stageAction.isPending} onClick={() => actFinish(st.id)}>
                    <CheckCircle2 className="size-3.5" />
                    إنهاء
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-9 gap-1"
                    disabled={stageAction.isPending}
                    onClick={() => setSkipDialog({ stageId: st.id, name: st.name })}
                  >
                    <SkipForward className="size-3.5" />
                    تخطي
                  </Button>
                </>
              )}
              {(st.endDate || st.isSkipped) && (
                <Button
                  variant="outline"
                  size="sm"
                  className="h-9 gap-1"
                  disabled={stageAction.isPending}
                  onClick={() => actReopen(st.id, Boolean(st.isSkipped))}
                >
                  <RotateCcw className="size-3.5" />
                  إعادة فتح
                </Button>
              )}
            </div>
          )}
        </div>
      </li>
    );
  };

  return (
    <div className="space-y-4">
      {/* رأس العقد */}
      <Card className="gap-3 p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="ghost" size="icon" className="size-8 shrink-0" onClick={onBack} aria-label="رجوع">
                <ArrowRight className="size-4" />
              </Button>
              <span className="font-bold text-primary-ink" dir="ltr">
                {detail.contractNumber}
              </span>
              <StatusBadge status={detail.status} className="px-2 py-0.5 text-[11px]" />
              {/* شارة المسار (§3): 🔧 اليدوي · 👁 الإشراف (مساره إجباري من قالب النوع) · 📏 الإجباري */}
              {manualPath ? (
                <Badge className="px-2 py-0.5 text-[11px] bg-status-warn-bg text-status-warn">
                  🔧 مسار يدوي
                </Badge>
              ) : isSupervision ? (
                <Badge className="px-2 py-0.5 text-[11px] bg-info-soft text-info-blue-text">
                  👁 إشراف — مسار إجباري
                </Badge>
              ) : (
                <Badge variant="secondary" className="px-2 py-0.5 text-[11px]">📏 مسار إجباري</Badge>
              )}
              {hasSupervision && (
                <Badge variant="secondary" className="gap-1 bg-status-done-bg text-status-done">
                  <Building2 className="size-3" />
                  إشراف هندسي
                </Badge>
              )}
              {/* ر6-أ — شارة التوقيع الإلكتروني بالحالة المشتقة — بلا شارة عند لا سجل (صفر تشويش) */}
              <SignatureBadge contractId={contractId} />
              {/* G6 — نمط تسعير هذا العقد تحديدًا (يحسم من بيانات العقد قبل النوع) */}
              {overview?.pricingMode && (
                <Badge variant="secondary" className="gap-1 bg-status-info-bg text-status-info" title="نمط التسعير المحدود لهذا العقد — يحسم من بيانات العقد قبل إعدادات النوع">
                  نمط التسعير: {PRICING_MODE_AR[overview.pricingMode] || overview.pricingMode}
                </Badge>
              )}
            </div>
            <h1 className="mt-1 truncate text-lg font-bold">{detail.contractName || "عقد بلا اسم"}</h1>
            <p className="text-sm text-muted-foreground">
              العميل: <span className="font-medium text-foreground">{detail.customer?.name || "—"}</span>
              {" · "}النوع: {detail.contractType || "—"}
            </p>
            {(detail.statusReason || "").trim() && (
              <p className="mt-1 text-xs text-muted-foreground">السبب: {detail.statusReason}</p>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {/* ◉ ملف العميل — فتح ملف العميل صاحب هذا العقد (كالمكتبي dealings._open_customer) */}
            <Button
              variant="outline"
              size="sm"
              className="h-9 gap-1.5"
              title="فتح ملف العميل صاحب هذا العقد"
              disabled={!onOpenCustomerFile || !detail.customerId}
              onClick={() => detail.customerId && onOpenCustomerFile?.(detail.customerId)}
            >
              ◉ ملف العميل
            </Button>
            {/* ☰ إجراءات العقد — المرجع: contract_hub.py:248–282 — منسدلة النظام الموحد (الجلسة 15) */}
            <Dropdown
              align="end"
              triggerLabel="إجراءات العقد"
              triggerTitle="إظهار إجراءات العقد عند الحاجة"
              minWidth={224}
              trigger={
                <>
                  <Menu className="size-4" aria-hidden />
                  ☰ إجراءات العقد
                </>
              }
              triggerClassName="inline-flex h-9 items-center gap-1.5 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
              groups={[
                {
                  key: "basic",
                  items: [
                    { key: "edit", label: "✎ تعديل البيانات", icon: Pencil, onSelect: () => setFlowPage("edit") },
                    ...(manager
                      ? [{ key: "status", label: "⇄ تغيير الحالة", icon: ArrowLeftRight, onSelect: openStatus }]
                      : []),
                    {
                      key: "statement",
                      label: "▦ كشف حساب",
                      icon: FileText,
                      disabled: !onOpenStatement,
                      onSelect: () => onOpenStatement?.({ kind: "contract", id: contractId }),
                    },
                  ],
                },
                {
                  key: "close",
                  items: [
                    { key: "waive", label: "✖ إلغاء أشهر تمديد", icon: BadgeCheck, onSelect: () => setWaiveOpen(true) },
                    { key: "settle", label: "✔ تصفية وإغلاق", icon: CheckCircle2, onSelect: () => setFlowPage("settle") },
                  ],
                },
              ]}
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-muted-foreground">
          <span>تاريخ العقد: {fmtDate(detail.contractDate)}</span>
          {/* (م4-أ) الترويسة تقرأ نفس مصدر سجل التوقيع — لا «—» رغم موقّع */}
          <HeaderSignatureLine contractId={contractId} fallbackSignDate={detail.signDate} />
          <span>البدء: {fmtDate(detail.startDate)}</span>
          <span>الانتهاء: {fmtDate(detail.endDate)}</span>
        </div>
      </Card>

      {/* البطاقات المالية */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <FinCard icon={Wallet} label="القيمة الأصلية" value={formatKWD(detail.amount)} />
        <FinCard
          icon={TrendingUp}
          label="القيمة الحالية"
          value={formatKWD(detailData.current)}
          hint={hasSupervision ? "تشمل تمديد الإشراف" : undefined}
          tone="text-primary-ink"
        />
        <FinCard icon={HandCoins} label="المحصّل" value={formatKWD(detailData.collected)} />
        <FinCard
          icon={Banknote}
          label="المتبقي"
          value={formatKWD(remaining)}
          tone={remaining > 0 ? "text-status-warn" : "text-status-done"}
        />
      </div>

      {/* ر6-أ — سجل التوقيع الإلكتروني + زر الإرسال (docs/e-signature-design.md §1) */}
      <ContractSignSection contractId={contractId} contractNumber={detail.contractNumber} onAuthError={onAuthError} />

      {/* PageNav — أربع صفحات بمجموعاتها (contract_hub.py:129–135) */}
      <div className="flex flex-wrap items-stretch justify-between gap-2" role="tablist" aria-label="صفحات العقد">
        <div className="flex flex-1 flex-wrap gap-1.5">
          {/* تبويب «الأوامر التغييرية» مخفي لعقد الإشراف (دراسة الحالات الأربع §3) */}
          {(isSupervision ? PAGE_GROUPS.filter((g) => g.key !== "addendums") : PAGE_GROUPS).map((g) => {
            const active = page === g.key;
            return (
              <button
                key={g.key}
                role="tab"
                aria-selected={active}
                onClick={() => setPage(g.key)}
                className={`min-h-[44px] flex-1 basis-40 rounded-lg border px-3 py-1.5 text-start transition-colors ${
                  active
                    ? "border-primary bg-primary/10"
                    : "border-border bg-card hover:bg-muted/60"
                }`}
              >
                <span className={`block text-[10px] font-medium ${active ? "text-primary-ink" : "text-muted-foreground"}`}>
                  {g.group}
                </span>
                <span className={`block text-sm font-bold ${active ? "text-primary-ink" : ""}`}>
                  {g.label}
                  {/* شارة العدد على تبويب بنود الكميات — يرى المالك حجم الجدول الكمي دون فتح الصفحة */}
                  {g.key === "boq" && boqQuery.data && (
                    <span className="ms-1.5 rounded-full bg-primary/15 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-primary-ink" dir="ltr">
                      {boqQuery.data.items.length}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* ===== الصفحة 1: المسار الفني (_tab_stages) ===== */}
      {page === "stages" && (
        <div className="space-y-3">
          {manager && (
            <div className="flex justify-end">
              <Button size="sm" className="h-9 gap-1.5" onClick={() => setAddStageOpen(true)}>
                <Plus className="size-4" />
                إضافة مرحلة
              </Button>
            </div>
          )}
          {stages.length === 0 ? (
            <Card>
              <CardContent className="p-6 text-center text-sm text-muted-foreground">
                لا مراحل على هذا العقد — الاستحقاق يعتمد على تواريخ الدفعات فقط.
              </CardContent>
            </Card>
          ) : !hasStageHierarchy ? (
            <ol className="relative space-y-2 border-s-2 ps-4">
              {stages.map((st, i) => renderStageRow(st, i))}
            </ol>
          ) : (
            <Tabs defaultValue="all" dir="rtl">
              <TabsList className="h-auto max-w-full flex-wrap justify-start gap-1 overflow-x-auto">
                <TabsTrigger value="all" className="gap-1">
                  الكل
                  <span className="text-[10px] text-muted-foreground">({stages.length})</span>
                </TabsTrigger>
                {stageGroups.map((g, gi) => (
                  <TabsTrigger key={g.parent.id} value={`g-${gi}`} className="gap-1">
                    {g.parent.name}
                    <span className="text-[10px] text-muted-foreground">({g.children.length + 1})</span>
                  </TabsTrigger>
                ))}
              </TabsList>
              <TabsContent value="all">
                <ol className="relative space-y-2 border-s-2 ps-4">
                  {stages.map((st, i) => renderStageRow(st, i))}
                </ol>
              </TabsContent>
              {stageGroups.map((g, gi) => (
                <TabsContent key={g.parent.id} value={`g-${gi}`}>
                  <ol className="relative space-y-2 border-s-2 ps-4">
                    {renderStageRow(g.parent, stages.findIndex((s) => s.id === g.parent.id))}
                    {g.children.map((c) =>
                      renderStageRow(c, stages.findIndex((s) => s.id === c.id), true)
                    )}
                  </ol>
                </TabsContent>
              ))}
            </Tabs>
          )}
        </div>
      )}

      {/* ===== الصفحة 2: نظرة عامة (_tab_dashboard) ===== */}
      {page === "info" && (
        <OverviewPage
          detail={detailData}
          overview={overview}
          overviewLoading={overviewQuery.isLoading}
          sup={sup}
          supActualEnd={supQuery.data?.actualEnd ?? ""}
          supLoading={supQuery.isLoading}
          manager={manager}
          cur={cur}
          stages={l1Stages}
          planLines={planLines}
          planLoading={planQuery.isLoading}
          user={user}
          stageAction={stageAction}
          onSkipStage={(stageId, name) => setSkipDialog({ stageId, name })}
          onActionError={fail}
          onOpenSupDialog={() => setFlowPage("sup")}
          onWaive={() => setWaiveOpen(true)}
          onSettle={() => setFlowPage("settle")}
          onIssued={onIpcIssued}
        />
      )}

      {/* ===== الصفحة 2-ب: لوحة قيادة المشروع EVM (ج3 — §9) — قراءة حصرًا فوق مخرج ج2 ===== */}
      {page === "dashboard" && <EvmDashboardSection contractId={contractId} />}

      {/* ===== الصفحة 2-ب تتمة: مصروفات المشروع يوم بيوم (ق4 — §9) — دمج ثلاثي قراءة حصراً ===== */}
      {page === "dashboard" && <DailyCostSection contractId={contractId} cur={cur} />}

      {/* ===== الصفحة 3: الدفعات والمقاولون (_tab_pay) — المال فقط: بنود الكميات انتقلت لصفحتها المستقلة ===== */}
      {page === "pay" && (
        <PayPage
          manager={manager}
          cur={cur}
          contractId={contractId}
          onActionError={fail}
          payView={payViewQuery.data ?? null}
          payViewLoading={payViewQuery.isLoading}
          payViewError={payViewQuery.error ? errMessage(payViewQuery.error) : ""}
          stageNameById={stageNameById}
          subs={contractSubsQuery.data?.items ?? []}
          contractNumber={detail?.contractNumber ?? ""}
          contractAmount={Number(detail?.amount ?? 0)}
          onAddPay={() => setAddPayOpen(true)}
          onDeletePay={(id) => setDeletePayId(id)}
          onEditPayRefs={openEditPayRefs}
          onReceipt={() => setVoucherPage("receipt")}
          onPayment={() => setVoucherPage("payment")}
          onExport={onPayExport}
          exporting={payExporting}
          onSubDetail={(id) => setSubDetailId(id)}
          onNewSub={() => setFlowPage("sub-new")}
        />
      )}

      {/* ===== الصفحة 4: بنود الكميات BOQ — القلب الكمي للعقد (بنود + برنامج زمني + تنفيذ ميداني) ===== */}
      {page === "boq" && (
        <BoqPage
          manager={manager}
          cur={cur}
          contractId={contractId}
          onActionError={fail}
          boq={boqQuery.data?.items ?? []}
          boqLoading={boqQuery.isLoading}
          contractAmount={Number(detail?.amount ?? 0)}
          stageOptions={l1Stages.map((s) => ({ id: s.id, name: s.name, isSkipped: Boolean(s.isSkipped) }))}
          onAddBoq={() => setFlowPage("boq")}
          onImportBoq={() => setBoqImportOpen(true)}
          onImportSchedule={() => setScheduleImportOpen(true)}
          scheduleRefreshKey={scheduleRefreshKey}
          onDeleteBoq={(id) => setDeleteBoqId(id)}
        />
      )}

      {/* ===== الصفحة 5: الأوامر والتعديلات (_tab_addendums) ===== */}
      {page === "addendums" &&
        (isSupervision ? (
          /* الأوامر التغييرية غير متاحة لعقود الإشراف (دراسة الحالات الأربع §3) */
          <Card className="border-dashed">
            <CardContent className="p-4 text-sm text-muted-foreground">
              الأوامر التغييرية غير متاحة لعقود الإشراف.
            </CardContent>
          </Card>
        ) : (
          <div>
            {detailData ? (
              <AddendumsTab contract={detailData} user={user} onAuthError={onAuthError} />
            ) : (
              <div className="space-y-2">
                <Skeleton className="h-20 w-full" />
                <Skeleton className="h-32 w-full" />
              </div>
            )}
          </div>
        ))}

      {/* ===== نافذة تغيير الحالة ===== */}
      <Dialog open={statusOpen} onOpenChange={setStatusOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>تغيير حالة العقد</DialogTitle>
            <DialogDescription>الحالة الحالية: {detail.status}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>الحالة الجديدة</Label>
              <Select value={newStatus} onValueChange={setNewStatus}>
                <SelectTrigger className="h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {STATUS_CHANGE_OPTIONS.map((s) => (
                    <SelectItem key={s} value={s}>{s}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>
                {newStatus === "ملغى" ? "سبب إلغاء العقد" : "السبب"}
                {STATUS_REASON_REQUIRED.has(newStatus) && <span className="text-destructive"> *</span>}
              </Label>
              <Textarea
                rows={2}
                placeholder={
                  newStatus === "ملغى"
                    ? "اكتب سبب الإلغاء / التوضيح الذي سيظهر في سجل العقد:"
                    : STATUS_REASON_REQUIRED.has(newStatus)
                      ? "إلزامي للإغلاق"
                      : "اختياري"
                }
                value={statusReason}
                onChange={(e) => setStatusReason(e.target.value)}
              />
            </div>
            {newStatus === "ملغى" && (
              <div className="space-y-1.5">
                <Label htmlFor="status-close-amount">مبلغ إغلاق الإلغاء</Label>
                <Input
                  id="status-close-amount"
                  className="h-9"
                  dir="ltr"
                  type="number"
                  min="0"
                  step="0.001"
                  value={cancelCloseAmount}
                  onChange={(e) => setCancelCloseAmount(e.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  اكتب مبلغ الإغلاق/التسوية عند إلغاء العقد (0 إذا لا يوجد):
                </p>
              </div>
            )}
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" className="h-9" onClick={() => setStatusOpen(false)} disabled={statusMutation.isPending}>
              إلغاء
            </Button>
            <Button className="h-9" onClick={submitStatus} disabled={statusMutation.isPending || !newStatus}>
              {statusMutation.isPending ? "جارٍ التنفيذ…" : "تطبيق"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ===== تخطي مرحلة ===== */}
      <Dialog open={skipDialog !== null} onOpenChange={(open) => !open && setSkipDialog(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>تخطي المرحلة</DialogTitle>
            <DialogDescription>
              سيُعلَّم تخطي «{skipDialog?.name}» ولن تُستحق دفعاتها المرحلية تلقائيًا.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="outline" className="h-9" onClick={() => setSkipDialog(null)} disabled={stageAction.isPending}>
              إلغاء
            </Button>
            <Button
              className="h-9"
              disabled={stageAction.isPending}
              onClick={() => {
                if (!skipDialog) return;
                const id = skipDialog.stageId;
                setSkipDialog(null);
                actSkip(id);
              }}
            >
              {stageAction.isPending ? "جارٍ التنفيذ…" : "تأكيد التخطي"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ===== إضافة مرحلة ===== */}
      <Dialog open={addStageOpen} onOpenChange={setAddStageOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>إضافة مرحلة</DialogTitle>
            <DialogDescription>تُضاف في نهاية الترتيب الحالي — كتصنيف رئيسي أو فرعية تابعة له.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="st-name">اسم المرحلة *</Label>
              <Input id="st-name" className="h-9" value={stageForm.name} onChange={(e) => setStageForm((f) => ({ ...f, name: e.target.value }))} />
            </div>
            <div className="space-y-1.5">
              <Label>التصنيف</Label>
              <Select
                value={stageForm.parentName || "__root"}
                onValueChange={(v) => setStageForm((f) => ({ ...f, parentName: v === "__root" ? "" : v }))}
              >
                <SelectTrigger className="h-9">
                  <SelectValue placeholder="تصنيف رئيسي" />
                </SelectTrigger>
                <SelectContent className="max-h-60">
                  <SelectItem value="__root">تصنيف رئيسي</SelectItem>
                  {(detailData.stages ?? [])
                    .filter((s) => (s.level ?? 1) === 1)
                    .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
                    .map((s) => (
                      <SelectItem key={s.id} value={s.name}>
                        فرعية تابعة لـ: {s.name}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="st-days">المدة المتوقعة (يوم)</Label>
                <Input id="st-days" className="h-9" dir="ltr" type="number" min="0" value={stageForm.expectedDays} onChange={(e) => setStageForm((f) => ({ ...f, expectedDays: e.target.value }))} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="st-pct">نسبة الدفع %</Label>
                <Input id="st-pct" className="h-9" dir="ltr" type="number" min="0" max="100" value={stageForm.payPct} onChange={(e) => setStageForm((f) => ({ ...f, payPct: e.target.value }))} />
              </div>
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" className="h-9" onClick={() => setAddStageOpen(false)} disabled={addStageMutation.isPending}>
              إلغاء
            </Button>
            <Button
              className="h-9"
              disabled={addStageMutation.isPending || !stageForm.name.trim()}
              onClick={() => addStageMutation.mutate()}
            >
              {addStageMutation.isPending ? "جارٍ الإضافة…" : "إضافة"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ===== إضافة دفعة ===== */}
      <Dialog open={addPayOpen} onOpenChange={setAddPayOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>إضافة دفعة للخطة</DialogTitle>
            <DialogDescription>
              مجموع الدفعات اليدوية لا يتجاوز القيمة الحالية للعقد — يتحقق النظام من السقف.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="pay-title">العنوان *</Label>
              <Input id="pay-title" className="h-9" value={payForm.title} onChange={(e) => setPayForm((f) => ({ ...f, title: e.target.value }))} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="pay-amount">المبلغ (د.ك) *</Label>
                <Input id="pay-amount" className="h-9" dir="ltr" type="number" min="0" step="0.001" value={payForm.amount} onChange={(e) => setPayForm((f) => ({ ...f, amount: e.target.value }))} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pay-due">الاستحقاق *</Label>
                <Input id="pay-due" className="h-9" dir="ltr" type="date" value={payForm.dueDate} onChange={(e) => setPayForm((f) => ({ ...f, dueDate: e.target.value }))} />
              </div>
            </div>
            {/* قرار المالك 2026-11: الربط بالمرحلة وشرطه من القوائم المرجعية (قالب النوع
                وشاشة «المراحل والدفعات») — الدفعة اليدوية هنا تستحق بتاريخ استحقاقها */}
            <p className="rounded-lg bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
              الدفعة تُستحق بتاريخ الاستحقاق — ولربطها بمرحلة وشرط استحقاق (عند البداية / عند الإنجاز) استخدم
              القوائم المرجعية ← «المراحل والدفعات»، أو عرّفها في قالب النوع ليتوارثها العقد تلقائيًا.
            </p>
            {/* ربط القوائم المرجعية — بنود تُوسم بها الدفعة (المنطقة · القسم · الوظيفة…) */}
            <div className="space-y-1.5">
              <Label>بنود القوائم المرجعية (اختياري)</Label>
              {refListsQuery.isLoading ? (
                <Skeleton className="h-16 rounded-md" />
              ) : (
                <RefItemsPicker
                  lists={refListsQuery.data?.lists ?? []}
                  selected={payForm.refItemIds}
                  onChange={(ids) => setPayForm((f) => ({ ...f, refItemIds: ids }))}
                />
              )}
              <p className="text-xs text-muted-foreground">
                وسوم مرجعية على الدفعة من قوائم «القوائم المرجعية» — تظهر في جدول الخطة وتُدار لاحقًا بزر 🔗.
              </p>
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" className="h-9" onClick={() => setAddPayOpen(false)} disabled={addPayMutation.isPending}>
              إلغاء
            </Button>
            <Button
              className="h-9"
              disabled={addPayMutation.isPending || !payForm.title.trim() || !(Number(payForm.amount) > 0)}
              onClick={() => addPayMutation.mutate()}
            >
              {addPayMutation.isPending ? "جارٍ الإضافة…" : "إضافة"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ===== تعديل المرحلة — طلب المالك: «تعديل أيضًا بزر» + الأب بمنسدل من الأبناء للأب ===== */}
      <Dialog open={editStageRow !== null} onOpenChange={(open) => !open && setEditStageRow(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>تعديل المرحلة — {editStageRow?.name}</DialogTitle>
            <DialogDescription>الاسم والمرحلة الأم (منسدل) والمدة المتوقعة ونسبة الدفع.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="es-name">اسم المرحلة *</Label>
              <Input
                id="es-name"
                className="h-9"
                value={editStageRow?.name ?? ""}
                onChange={(e) => setEditStageRow((f) => (f ? { ...f, name: e.target.value } : f))}
              />
            </div>
            <div className="space-y-1.5">
              <Label>المرحلة الأم</Label>
              <Select
                value={editStageRow?.parentName || "__root"}
                onValueChange={(v) => setEditStageRow((f) => (f ? { ...f, parentName: v === "__root" ? "" : v } : f))}
              >
                <SelectTrigger className="h-9">
                  <SelectValue placeholder="رئيسية بلا أب" />
                </SelectTrigger>
                <SelectContent className="max-h-60">
                  <SelectItem value="__root">مرحلة رئيسية (بلا أب)</SelectItem>
                  {l1Stages
                    .filter((s) => s.id !== editStageRow?.id)
                    .map((s) => (
                      <SelectItem key={s.id} value={s.name}>
                        فرعية تابعة لـ: {s.name}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">اختر رئيسية لتجعلها فرعية تابعة لها — أو «رئيسية» لفك الارتباط.</p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="es-days">المدة المتوقعة (يوم)</Label>
                <Input
                  id="es-days"
                  className="h-9"
                  dir="ltr"
                  type="number"
                  min="0"
                  value={editStageRow?.expectedDays ?? ""}
                  onChange={(e) => setEditStageRow((f) => (f ? { ...f, expectedDays: e.target.value } : f))}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="es-pct">نسبة الدفع %</Label>
                <Input
                  id="es-pct"
                  className="h-9"
                  dir="ltr"
                  type="number"
                  min="0"
                  max="100"
                  value={editStageRow?.payPct ?? ""}
                  onChange={(e) => setEditStageRow((f) => (f ? { ...f, payPct: e.target.value } : f))}
                />
              </div>
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" className="h-9" onClick={() => setEditStageRow(null)} disabled={editStageMutation.isPending}>
              إلغاء
            </Button>
            <Button
              className="h-9"
              disabled={editStageMutation.isPending || !(editStageRow?.name ?? "").trim() || (Boolean(editStageRow?.parentName) && editStageRow?.parentName === editStageRow?.name)}
              onClick={() => editStageMutation.mutate()}
            >
              {editStageMutation.isPending ? "جارٍ الحفظ…" : "حفظ"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ===== تأكيد حذف دفعة ===== */}
      <AlertDialog open={deletePayId !== null} onOpenChange={(open) => !open && setDeletePayId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>حذف الدفعة؟</AlertDialogTitle>
            <AlertDialogDescription>سيُحذف سطر الدفعة من خطة الدفعات. لا يمكن التراجع.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="h-9">إلغاء</AlertDialogCancel>
            <AlertDialogAction
              className="h-9 bg-destructive text-white hover:bg-destructive/90"
              disabled={deletePayMutation.isPending}
              onClick={(e) => {
                e.preventDefault();
                if (deletePayId !== null) deletePayMutation.mutate(deletePayId);
              }}
            >
              {deletePayMutation.isPending ? "جارٍ الحذف…" : "حذف"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ===== نافذة ربط القوائم المرجعية بدفعة قائمة (زر 🔗 في جدول الخطة) ===== */}
      <Dialog open={editRefsLine !== null} onOpenChange={(open) => !open && setEditRefsLine(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>ربط بنود القوائم المرجعية</DialogTitle>
            <DialogDescription>
              الدفعة «{editRefsLine?.title ?? ""}» — اختر البنود المرتبطة بها (استبدال كامل للروابط الحالية).
            </DialogDescription>
          </DialogHeader>
          {refListsQuery.isLoading ? (
            <Skeleton className="h-24 rounded-md" />
          ) : (
            <RefItemsPicker lists={refListsQuery.data?.lists ?? []} selected={editRefsIds} onChange={setEditRefsIds} />
          )}
          <DialogFooter className="gap-2">
            <Button variant="outline" className="h-9" onClick={() => setEditRefsLine(null)} disabled={saveRefsMutation.isPending}>
              إلغاء
            </Button>
            <Button className="h-9 gap-1.5" disabled={saveRefsMutation.isPending} onClick={() => saveRefsMutation.mutate()}>
              {saveRefsMutation.isPending ? <Loader2 className="size-4 animate-spin" /> : <Link2 className="size-4" />}
              {saveRefsMutation.isPending ? "جارٍ الحفظ…" : "حفظ الربط"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ===== تأكيد حذف بند ===== */}
      <AlertDialog open={deleteBoqId !== null} onOpenChange={(open) => !open && setDeleteBoqId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>حذف البند؟</AlertDialogTitle>
            <AlertDialogDescription>سيُحذف البند من بنود الكميات (حذف ناعم).</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="h-9">إلغاء</AlertDialogCancel>
            <AlertDialogAction
              className="h-9 bg-destructive text-white hover:bg-destructive/90"
              disabled={deleteBoqMutation.isPending}
              onClick={(e) => {
                e.preventDefault();
                if (deleteBoqId !== null) deleteBoqMutation.mutate(deleteBoqId);
              }}
            >
              {deleteBoqMutation.isPending ? "جارٍ الحذف…" : "حذف"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ===== حوار استيراد BOQ من ملف (docs/boq-import-design.md §2.4) ===== */}
      {detail && (
        <BoqImportDialog
          contractId={contractId}
          contractNumber={detail.contractNumber}
          contractAmount={Number(detail.amount)}
          open={boqImportOpen}
          onOpenChange={setBoqImportOpen}
          onImported={() => {
            qc.invalidateQueries({ queryKey: ["contract", contractId, "boq"] });
            qc.invalidateQueries({ queryKey: ["contract", contractId] });
            qc.invalidateQueries({ queryKey: ["dashboard"] });
          }}
          onAuthError={onAuthError}
        />
      )}

      {/* ===== حوار استيراد البرنامج الزمني CPM (docs/schedule-import-design.md ب1) ===== */}
      {detail && (
        <ScheduleImportDialog
          contractId={contractId}
          contractNumber={detail.contractNumber}
          open={scheduleImportOpen}
          onOpenChange={setScheduleImportOpen}
          onImported={() => {
            setScheduleRefreshKey((k) => k + 1);
            qc.invalidateQueries({ queryKey: ["contract", contractId, "schedule"] });
            qc.invalidateQueries({ queryKey: ["contract", contractId, "boq"] });
          }}
          onAuthError={onAuthError}
        />
      )}

      {/* ===== تنازل إشراف ===== */}
      <Dialog open={waiveOpen} onOpenChange={setWaiveOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>تنازل عن أشهر إشراف</DialogTitle>
            <DialogDescription>يُخفّض الأشهر المحتسبة — بحد أقصى التمديد غير المدفوع.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="wv-months">عدد الأشهر *</Label>
              <Input id="wv-months" className="h-9" dir="ltr" type="number" min="0" value={waiveForm.months} onChange={(e) => setWaiveForm((f) => ({ ...f, months: e.target.value }))} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="wv-reason">السبب</Label>
              <Textarea id="wv-reason" rows={2} value={waiveForm.reason} onChange={(e) => setWaiveForm((f) => ({ ...f, reason: e.target.value }))} />
            </div>
            <p className="text-xs text-muted-foreground">
              الحد الأقصى المتاح الآن: {Number(sup?.unpaidExtMonths ?? 0)} شهر.
            </p>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" className="h-9" onClick={() => setWaiveOpen(false)} disabled={waiveMutation.isPending}>
              إلغاء
            </Button>
            <Button
              className="h-9"
              disabled={waiveMutation.isPending || !(Number(waiveForm.months) > 0)}
              onClick={() => waiveMutation.mutate()}
            >
              {waiveMutation.isPending ? "جارٍ التنفيذ…" : "تنازل"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ===== تفاصيل عقد الباطن ===== */}
      <SubContractDialog
        subContractId={subDetailId}
        onOpenChange={(o) => !o && setSubDetailId(null)}
        user={user}
        onAuthError={onAuthError}
        onPay={() => setVoucherPage("payment")}
      />

    </div>
  );
}

// ===================================================================
// الصفحة 2: نظرة عامة — _tab_dashboard (407) + المؤشرات (2098–2135)
// ===================================================================
function OverviewPage({
  detail,
  overview,
  overviewLoading,
  sup,
  supActualEnd,
  supLoading,
  manager,
  cur,
  stages,
  planLines,
  planLoading,
  user,
  stageAction,
  onSkipStage,
  onActionError,
  onOpenSupDialog,
  onWaive,
  onSettle,
  onIssued,
}: {
  detail: ContractDetailResponse;
  overview: ContractOverviewResponse | null;
  overviewLoading: boolean;
  sup: ContractDetailResponse["sup"];
  supActualEnd: string;
  supLoading: boolean;
  manager: boolean;
  cur: string;
  stages: ContractDetailResponse["stages"];
  planLines: PlanLine[];
  planLoading: boolean;
  user: User;
  stageAction: StageActionMut;
  onSkipStage: (stageId: number, name: string) => void;
  onActionError: (e: unknown, title: string) => void;
  onOpenSupDialog: () => void;
  onWaive: () => void;
  onSettle: () => void;
  onIssued: () => void;
}) {
  const [showDetails, setShowDetails] = React.useState(false);

  const current = overview?.currentValue ?? detail.current;
  const collected = overview?.totalReceipts ?? detail.collected;
  const timePct = overview?.timeline.percent ?? 0;
  const timeStatus = overview?.timeline.timeStatus ?? "—";
  const collectedPct = current > 0.001 ? Math.round(((collected / current) * 100) * 10) / 10 : 0;
  const gap = timePct - collectedPct;
  const paceOverdue = current > 0.001 && gap > 15;

  // أقصى تأخر من الخطة (tooltip المتبقي)
  let maxLateDays = 0;
  for (const l of planLines) {
    if (l.remaining > 0.001 && (l.daysDiff ?? 0) < 0) maxLateDays = Math.max(maxLateDays, -Math.trunc(l.daysDiff ?? 0));
  }

  const settle = overview?.settlement ?? null;
  const money = (n: number) => moneyWithCurrency(n, cur);

  return (
    <div className="space-y-3">
      {/* ملخص العقد (بطاقة المكتبي 433–454) */}
      {overviewLoading || !overview ? (
        <Skeleton className="h-44 rounded-xl" />
      ) : (
        <Card className="p-4">
          <CardHeader className="p-0 pb-2">
            <CardTitle className="text-base">ملخص العقد</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 p-0">
            <SumRow
              label="المتبقي"
              value={money(overview.remaining)}
              tone={
                overview.remaining <= 0.001
                  ? "text-status-done"
                  : maxLateDays > 0
                    ? "text-status-danger"
                    : "text-status-warn"
              }
              tooltip={maxLateDays > 0 ? `عليه دفعة متأخرة منذ ${maxLateDays} يومًا` : undefined}
            />
            <SumRow label="القيمة الحالية" value={money(overview.currentValue)} />
            <SumRow label="المحصّل" value={money(overview.totalReceipts)} />
            <SumRow label="الحالة الزمنية" value={timeStatus} />
          </CardContent>

          {/* شريطا التقدم (456–474) */}
          <div className="mt-3 space-y-2">
            <div>
              <div className="mb-1 flex items-center justify-between text-xs font-bold">
                <span>نسبة الإنجاز الزمني: {timePct}%</span>
              </div>
              <Progress value={Math.min(100, Math.max(0, timePct))} className="h-4" aria-label="نسبة الإنجاز الزمني" />
            </div>
            <div>
              <div className="mb-1 flex items-center justify-between text-xs font-bold">
                <span className="text-status-done">نسبة التحصيل المالي: {collectedPct}%</span>
              </div>
              <Progress value={Math.min(100, Math.max(0, collectedPct))} className="h-4" aria-label="نسبة التحصيل المالي" />
            </div>
            {current > 0.001 && (
              <p
                className={`text-sm font-bold ${paceOverdue ? "text-status-danger" : "text-status-done"}`}
                title={
                  paceOverdue
                    ? `الفارق ${Math.round(gap)} نقطة · المحصّل ${formatKWD(overview.totalReceipts)} من ${formatKWD(current)}`
                    : `المحصّل ${formatKWD(overview.totalReceipts)} من ${formatKWD(current)}`
                }
              >
                {paceOverdue
                  ? `⚠ التحصيل متأخر · الزمن ${Math.round(timePct)}% / التحصيل ${Math.round(collectedPct)}%`
                  : `التحصيل متوازن · الزمن ${Math.round(timePct)}% / التحصيل ${Math.round(collectedPct)}%`}
              </p>
            )}
          </div>

          {/* تفاصيل أكثر (484–537) */}
          <div className="mt-3">
            <Button variant="ghost" size="sm" className="h-8 gap-1" onClick={() => setShowDetails((v) => !v)} title="عرض المؤشرات التفصيلية للعقد">
              {showDetails ? "إخفاء" : "تفاصيل أكثر"}
            </Button>
          </div>
          {showDetails && (
            <div className="mt-1 space-y-1 rounded-lg border bg-muted/20 p-3">
              {manager ? (
                <>
                  <SumRow label="إجمالي المنصرف الفعلي" value={money(overview.totalPayments)} />
                  <SumRow
                    label="الربح (استحقاق)"
                    value={money(overview.accruedProfit ?? 0)}
                    tone={(overview.accruedProfit ?? 0) >= 0 ? "text-status-done" : "text-status-danger"}
                    tooltip="(جولة 8 — F-3) الأساس: إيراد مفوتر (فواتير معتمدة غير ملغاة) − تكلفة مستحقة (صافي مدين 5xxx بأبعاد العقد: مستخلصات الباطن + المواد + غيرها) − العمالة المخصصة. دفعة تسديد المستخلص ليست تكلفة ثانية"
                  />
                  <SumRow
                    label="الربح النقدي (توضيحي)"
                    value={money(overview.profit)}
                    tone={overview.profit >= 0 ? "text-status-done" : "text-status-danger"}
                    tooltip="التوضيحي = إجمالي المحصل - إجمالي المنصرف — لا يمثل الربح (الاستحقاق هو الأساس — جولة 8 F-3)"
                  />
                  <SumRow
                    label="الربح المتوقع"
                    value={money(overview.expectedProfit)}
                    tone={overview.expectedProfit >= 0 ? "text-status-done" : "text-status-danger"}
                    tooltip="المتوقع = إجمالي العقد - عقود الباطن - المنصرف الآخر عليه"
                  />
                  <SumRow
                    label="تكلفة الباطن المستحقة"
                    value={money(overview.subCertCost ?? 0)}
                    tone={(overview.subCertCost ?? 0) > 0 ? "text-status-warn" : "text-status-done"}
                    tooltip="(جولة 6 — P0-2) من قيود اعتماد مستخلصات الباطن: مدين 5120 إجمالي المستخلص — تظهر في قائمة الدخل والربحية، والعكس عند الإلغاء"
                  />
                </>
              ) : (
                <p className="text-xs font-medium text-status-warn" title="رؤية الربحية غير متاحة لحسابك">
                  رؤية الربحية غير متاحة لحسابك
                </p>
              )}
              <SumRow label="قيمة العقد الأصلية" value={money(overview.originalValue)} />
              <SumRow label="صافي أوامر التغيير" value={`${overview.addendumsNet >= 0 ? "+" : "−"}${formatKWD(Math.abs(overview.addendumsNet))} ${cur}`} />
              <SumRow
                label="تمديد الإشراف المستحق"
                value={`${overview.supExtension >= 0 ? "+" : "−"}${formatKWD(Math.abs(overview.supExtension))} ${cur}`}
                tooltip="يعامل كزيادة مستحقة على قيمة العقد بسبب تأخير/تمديد الإشراف"
              />
              <SumRow label="إجمالي عقود الباطن" value={money(overview.totalSubs)} />
              <SumRow label="تاريخ التعاقد" value={fmtDate(detail.contract.contractDate)} />
              <SumRow label="تاريخ البداية" value={fmtDate(detail.contract.startDate)} />
              <SumRow label="تاريخ النهاية" value={fmtDate(detail.contract.endDate)} />
              <SumRow label="مدة العقد" value={overview.timeline.duration ? `${overview.timeline.duration} يوم` : "-"} />
              <SumRow label="الأيام المنقضية" value={`${overview.timeline.elapsed} يوم`} />
              <SumRow label="الأيام المتبقية" value={`${overview.timeline.remaining} يوم`} />
            </div>
          )}
        </Card>
      )}

      {/* عقد إشراف هندسي (539–565 + 2120–2154) */}
      {supLoading ? (
        <Skeleton className="h-28 rounded-xl" />
      ) : (
        sup && (
          <Card className="border-border bg-muted/40">
            <CardHeader className="p-4 pb-1">
              <CardTitle className="flex flex-wrap items-center justify-between gap-2 text-sm text-primary-ink">
                <span>عقد إشراف هندسي</span>
                {manager && (
                  <span className="flex gap-1.5">
                    <Button variant="outline" size="sm" className="h-8 gap-1" onClick={onOpenSupDialog}>
                      <Pencil className="size-3.5" />
                      ضبط
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-8 gap-1"
                      onClick={onWaive}
                      title="إلغاء أشهر التمديد غير المسددة (مدير)"
                    >
                      <BadgeCheck className="size-3.5" />
                      ✕ إلغاء أشهر تمديد (مدير)
                    </Button>
                  </span>
                )}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-1 p-4 pt-1 text-xs leading-6">
              <p>
                بداية الإشراف: {fmtDate(detail.contract.supStartDate)}  |  نهاية الإشراف الفعلية:{" "}
                {supActualEnd || "لم تُسجل بعد"}
              </p>
              <p>
                المدة: {Number(detail.contract.supMonths ?? 0)} شهر × {formatKWD(detail.contract.supMonthly)} ={" "}
                {formatKWD(sup.grossValue)}
                {Number(detail.contract.supDiscount ?? 0) > 0 ? ` · خصم ${formatKWD(detail.contract.supDiscount)}` : ""}
                {"  |  "}صافي الأساس: {formatKWD(sup.baseValue)}{"  |  "}نهاية المدة: {fmtDate(sup.baseEnd)}
              </p>
              <p>الوضع الزمني: {supTimeLeftText(detail.contract.supStartDate, sup.baseEnd)}</p>
              {sup.extensionValue > 0.001 && (
                <p>
                  تمديد مستحق: {sup.billableExtMonths} شهر = {formatKWD(sup.extensionValue)}
                  {paidExtText(sup, collected)}
                  {Number(detail.contract.supWaivedMonths ?? 0) > 0
                    ? `  · مُلغى بتنازل: ${Number(detail.contract.supWaivedMonths)} شهر`
                    : ""}
                </p>
              )}
              <p className="font-semibold">
                المستحق الكلي: {formatKWD(sup.totalDue)}  |  المحصّل: {formatKWD(sup.collected)}  |  المتبقي:{" "}
                {formatKWD(sup.remaining)}
              </p>
            </CardContent>
          </Card>
        )
      )}

      {/* بطاقة التصفية (567–583 + 2156–2199) */}
      {settle && detail.contract.status !== "مغلق" && detail.contract.status !== "ملغى" && (
        <Card className="border-status-done/40 bg-status-done-bg/60">
          <CardContent className="flex flex-wrap items-center justify-between gap-2 p-4">
            <p className="text-sm font-bold text-status-done">
              {settle.closable
                ? `✅ اكتمل تحصيل كامل قيمة العقد (${formatKWD(collected)} ${cur}) · ومسار المراحل مكتمل. يمكنك الآن تصفيته وإغلاقه.`
                : settle.stagesComplete && !settle.fullyCollected
                  ? `✅ مسار المراحل مكتمل. سيُتاح الإغلاق النهائي بعد تحصيل المتبقي: ${formatKWD(settle.remaining)} ${cur}.`
                  : settle.fullyCollected && settle.stageRequired && !settle.stagesComplete
                    ? "✅ التحصيل مكتمل، لكن الإغلاق النهائي ينتظر اكتمال مسار المراحل."
                    : ""}
            </p>
            {manager && settle.closable && (
              <Button size="sm" className="h-9 gap-1.5" onClick={onSettle} title="تصفية العقد وإغلاقه نهائيًا">
                <CheckCircle2 className="size-4" />
                ✔ تصفية وإغلاق العقد
              </Button>
            )}
          </CardContent>
        </Card>
      )}

      {/* جسر الإنجاز إلى الفوترة (docs/revisions-ipc-design.md §2.4) — الجاهزون للمستخلص */}
      {overview && overview.readyIpc && overview.readyIpc.length > 0 && (
        <ReadyIpcBlock
          items={overview.readyIpc}
          cur={cur}
          customerId={detail.contract.customerId}
          contractId={detail.contract.id}
          onIssued={onIssued}
          onActionError={onActionError}
        />
      )}

      {/* لوحة المتابعة المضمنة (_sec_followup_panel — نسخة مدمجة من FollowupPanel) */}
      <FollowupPanelCompact
        stages={stages}
        stagePath={overview?.stagePath ?? null}
        loading={overviewLoading}
        manualPath={Boolean(detail.contract.manualPath)}
        manual={overview ? { done: overview.stagePath.manualDone, total: overview.stagePath.manualTotal, pct: overview.stagePath.manualPct } : null}
        planLines={planLines}
        planLoading={planLoading}
        contractId={detail.contract.id}
        contractNumber={detail.contract.contractNumber}
        status={detail.contract.status}
        manager={manager}
        username={user.username}
        stageAction={stageAction}
        onSkipStage={onSkipStage}
        onActionError={onActionError}
      />
    </div>
  );
}

function paidExtText(sup: NonNullable<ContractDetailResponse["sup"]>, collected: number): string {
  const paidExt = Math.max(0, Math.min(sup.extensionValue, collected - sup.baseValue));
  return paidExt > 0.001 ? `  (سُدد منها ${formatKWD(paidExt)})` : "";
}

/** المدة الباقية من الإشراف بالأشهر والأيام (supervision_service time_left_text) */
function supTimeLeftText(start: string | undefined, baseEnd: string): string {
  if (!start || !baseEnd) return "غير محدد";
  const today = new Date();
  const day = (d: Date) => Math.floor(d.getTime() / 86400000);
  const be = new Date(`${baseEnd}T00:00:00`);
  const td = day(today);
  const bed = day(be);
  if (td < bed) {
    // أشهر كاملة حتى نهاية المدة + الأيام الباقية
    let m = 0;
    const addMonths = (date: Date, n: number) => {
      const d = new Date(date);
      d.setMonth(d.getMonth() + n);
      return d;
    };
    while (day(addMonths(today, m + 1)) <= bed) m += 1;
    const dLeft = bed - day(addMonths(today, m));
    return `${monthsDaysText(m, dLeft)} حتى نهاية المدة`;
  }
  const overDays = td - bed;
  return overDays === 0 ? "انتهت المدة الأساسية اليوم" : `في التمديد منذ ${overDays} يوم`;
}

function monthsDaysText(m: number, d: number): string {
  const parts: string[] = [];
  if (m > 0) parts.push(m === 1 ? "شهر" : m === 2 ? "شهران" : `${m} أشهر`);
  if (d > 0) parts.push(d === 1 ? "يوم" : d === 2 ? "يومان" : `${d} يوم`);
  return parts.length ? parts.join(" و") : "صفر";
}

// ===================================================================
// لوحة المتابعة المضمنة — نسخة مدمجة من FollowupPanel (followup.py:487)
// + StageBar للعقود اليدوية (StageBar/بطاقة المسار اليدوي 602–622)
// + المرحلة 7-ب: أزرار الإجراء · ملاحظة المرحلة · الطابع الإشرافي ·
//   سجل المراحل · محادثة المعاملة · تجميد الملغى/المغلق
// ===================================================================

/** ملاحظة مرحلة — GET/POST /api/contracts/[id]/stage-notes */
interface StageNoteRow {
  id: number;
  stageName: string;
  note: string;
  author: string;
  createdAt: string;
}

/** رسالة محادثة المعاملة — GET/POST /api/contracts/[id]/messages */
interface TxMessageRow {
  id: number;
  username: string;
  body: string;
  createdAt: string;
}

/** حدث سجل المراحل — GET /api/contracts/[id]/stage-history */
interface StageHistoryRow {
  id: number;
  eventTime: string;
  eventType: string;
  description: string;
  username: string;
}

/** G4 — صف سجل نقل المراحل — GET /api/stage-moves?type=contract&id= */
interface StageMoveRow {
  id: number;
  action: string; // move | finish | revert | skip | reopen
  stageName: string;
  movedByName: string;
  note: string;
  startDate: string;
  endDate: string;
  movedAt: string;
}

const STAGE_MOVE_ACTION: Record<string, { label: string; cls: string }> = {
  move: { label: "نقل", cls: "bg-status-info-bg text-status-info" },
  finish: { label: "إنهاء", cls: "bg-muted text-muted-foreground" },
  revert: { label: "تراجع", cls: "bg-status-warn-bg text-status-warn" },
  skip: { label: "تخطٍ", cls: "bg-status-danger-bg text-status-danger" },
  reopen: { label: "إعادة فتح", cls: "bg-status-info-bg text-status-info" },
};

/** سجل نقل المراحل الكامل بترقيم صفحات — المنفِّذ والملاحظة (G4) */
function StageMovesLog({ contractId }: { contractId: number }) {
  const [page, setPage] = React.useState(1);
  const pageSize = 10;
  const movesQuery = useQuery<{ total: number; page: number; pageSize: number; rows: StageMoveRow[] }>({
    queryKey: ["contract", contractId, "stage-moves", page],
    queryFn: () => apiGet(`/api/stage-moves?type=contract&id=${contractId}&page=${page}&pageSize=${pageSize}`),
  });
  const rows = movesQuery.data?.rows ?? [];
  const total = movesQuery.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / pageSize));

  if (movesQuery.isLoading) return <Skeleton className="mt-3 h-10 rounded-lg" />;
  if (total === 0) return null;

  return (
    <div className="mt-4 border-t pt-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h4 className="text-xs font-bold text-muted-foreground">سجل نقل المراحل ({total})</h4>
        {pages > 1 && (
          <div className="flex items-center gap-1">
            <Button variant="outline" size="sm" className="h-7 px-2 text-[11px]" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
              السابق
            </Button>
            <span className="text-[11px] text-muted-foreground tabular-nums">
              {page} / {pages}
            </span>
            <Button variant="outline" size="sm" className="h-7 px-2 text-[11px]" disabled={page >= pages} onClick={() => setPage((p) => Math.min(pages, p + 1))}>
              التالي
            </Button>
          </div>
        )}
      </div>
      <ul className="max-h-56 space-y-1.5 overflow-y-auto pe-1 text-xs leading-5">
        {rows.map((m) => {
          const kind = STAGE_MOVE_ACTION[m.action] ?? STAGE_MOVE_ACTION.move;
          return (
            <li key={m.id} className="rounded-md border px-2.5 py-1.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge className={`h-5 border-0 px-1.5 text-[10px] ${kind.cls}`}>{kind.label}</Badge>
                {m.stageName && <span className="font-medium">{m.stageName}</span>}
                <span className="text-muted-foreground">· {m.movedByName}</span>
                <span className="ms-auto text-[10px] text-muted-foreground tabular-nums">
                  {m.movedAt.slice(0, 16).replace("T", " ")}
                </span>
              </div>
              {(m.startDate || m.endDate) && (
                <div className="mt-0.5 text-[10px] text-muted-foreground">
                  {m.startDate ? `من ${m.startDate}` : ""}{m.endDate ? ` · أُغلقت ${m.endDate}` : ""}
                </div>
              )}
              {m.note && <div className="mt-0.5 text-muted-foreground">{m.note}</div>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function FollowupPanelCompact({
  stages,
  stagePath,
  loading,
  manualPath,
  manual,
  planLines,
  planLoading,
  contractId,
  contractNumber,
  status,
  manager,
  username,
  stageAction,
  onSkipStage,
  onActionError,
}: {
  stages: ContractDetailResponse["stages"];
  stagePath: ContractOverviewResponse["stagePath"] | null;
  loading: boolean;
  manualPath: boolean;
  manual: { done: number; total: number; pct: number } | null;
  planLines: PlanLine[];
  planLoading: boolean;
  contractId: number;
  contractNumber: string;
  /** حالة العقد — الملغى/المغلق يجمّد كل أزرار المراحل (followup.py:712–717) */
  status: string;
  manager: boolean;
  username: string;
  stageAction: StageActionMut;
  onSkipStage: (stageId: number, name: string) => void;
  onActionError: (e: unknown, title: string) => void;
}) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const cur = stagePath?.current ?? null;
  // الحالة الكمّية للمرحلة الحالية (NOVA 6) — نفس مفتاح كاش المقايسة (TanStack يذوبهما في طلب واحد)
  const takeoffQuery = useQuery<TakeoffResponse>({
    queryKey: ["contract", contractId, "takeoff"],
    queryFn: () => apiGet<TakeoffResponse>(`/api/contracts/${contractId}/takeoff`),
    enabled: Boolean(cur?.id),
  });
  const curQuantum = cur?.id
    ? (takeoffQuery.data?.stageQuantum ?? []).find((q) => q.stageId === cur.id) ?? null
    : null;
  const state = stagePath?.state ?? "done";
  const path = stagePath?.path ?? [];

  const frozen = status === "ملغى" || status === "مغلق";
  const today = todayStr();

  // ===== استعلامات اللوحة: الملاحظات · المحادثة · سجل المراحل =====
  const notesQuery = useQuery<{ notes: StageNoteRow[] }>({
    queryKey: ["contract", contractId, "stage-notes"],
    queryFn: () => apiGet<{ notes: StageNoteRow[] }>(`/api/contracts/${contractId}/stage-notes`),
  });
  const msgsQuery = useQuery<{ messages: TxMessageRow[] }>({
    queryKey: ["contract", contractId, "messages"],
    queryFn: () => apiGet<{ messages: TxMessageRow[] }>(`/api/contracts/${contractId}/messages`),
  });
  const historyQuery = useQuery<{ events: StageHistoryRow[] }>({
    queryKey: ["contract", contractId, "stage-history"],
    queryFn: () => apiGet<{ events: StageHistoryRow[] }>(`/api/contracts/${contractId}/stage-history`),
  });
  const invalidatePanel = React.useCallback(() => {
    qc.invalidateQueries({ queryKey: ["contract", contractId] });
    qc.invalidateQueries({ queryKey: ["contracts"] });
    qc.invalidateQueries({ queryKey: ["dashboard"] });
  }, [qc, contractId]);

  // المرحلة الحالية: أول مرحلة بدأت ولم تُنهَ ولم تُتخطَ (stagePath.current عند توافره)
  const currentStage = React.useMemo(() => {
    if (cur) {
      const byId = stages.find((s) => s.id === cur.id);
      if (byId) return byId;
    }
    return stages.find((s) => s.startDate && !s.endDate && !s.isSkipped) ?? null;
  }, [cur, stages]);

  const payPctOf = React.useMemo(() => new Map(stages.map((s) => [s.id, Number(s.payPct || 0)])), [stages]);

  // (جولة 5 — P0-7) «اكتمل المسار» فقط عندما كل مراحل المسار منتهية/مخطاة —
  // خلو cur يخلو أيضًا على مسار لم تبدأ أي مرحلة منه (دليل حي CON-0003)
  const pathAllEnded = path.length > 0 && path.every((p) => p.state === "done" || p.state === "skip");

  const counterText = manualPath
    ? `🔧 العقد على المسار اليدوي: علّم أي مرحلة من أي تصنيف — المنجز ${manual?.done ?? 0} من ${manual?.total ?? 0}.`
    : cur === null
      ? path.length === 0
        ? "لا مسار مراحل لهذا العقد."
        : pathAllEnded
          ? "اكتمل مسار المراحل لهذه المعاملة."
          : "لم تبدأ المراحل بعد — ابدأ أول مرحلة من المسار."
      : state === "over"
        ? `🔴 متأخر: مر عليها ${cur.daysIn} يومًا (المتوقع ${cur.expectedDays}) — تجاوز ${cur.daysIn - cur.expectedDays} يوم`
        : state === "near"
          ? `🟡 قاربت على الانتهاء: ${cur.daysIn} يومًا من أصل ${cur.expectedDays} — بقي ${cur.expectedDays - cur.daysIn} يوم`
          : `🟢 مر عليها ${cur.daysIn} يومًا${cur.expectedDays ? ` (المتوقع ${cur.expectedDays})` : ""}`;

  const counterClass =
    state === "over"
      ? "text-status-danger"
      : state === "near"
        ? "text-status-warn"
        : "text-status-done";

  // سطر عدّاد الإشراف للمرحلة الحالية (followup.py:1143–1166)
  const supLine = (() => {
    if (!currentStage?.isSupervision || !currentStage.supEnd) return "";
    const supEnd = currentStage.supEnd;
    const supActualEnd = currentStage.supActualEnd || "";
    if (supActualEnd && today > supEnd) return `👁 إشراف: في التمديد · النهاية الكاملة ${supActualEnd}`;
    if (today > supEnd) return `👁 إشراف: متأخر · حتى ${supEnd}`;
    return `👁 إشراف: ضمن المدة · حتى ${supEnd}`;
  })();
  const supLineClass = supLine.startsWith("👁 إشراف: متأخر") ? "text-status-danger" : "text-status-warn";

  // الشريحة المختصرة: السابقة / الحالية / التالية (followup.py:1015–1083)
  const chips: { label: string; name: string; state: string; days: number; payPct: number }[] = [];
  if (manualPath) {
    for (const s of stages) {
      chips.push({
        label: "",
        name: s.name,
        state: s.endDate || s.isSkipped ? (s.isSkipped ? "skip" : "done") : s.startDate ? "current" : "future",
        days: 0,
        payPct: Number(s.payPct || 0),
      });
    }
  } else {
    const idx = cur ? path.findIndex((p) => p.id === cur.id) : path.length;
    for (const i of [idx - 1, idx, idx + 1]) {
      if (i >= 0 && i < path.length) {
        const p = path[i];
        chips.push({
          label: cur ? (i === idx - 1 ? "السابقة" : i === idx ? "الحالية" : "التالية") : "سابقة",
          name: p.name,
          state: p.state,
          days: p.days,
          payPct: payPctOf.get(p.id) ?? 0,
        });
      }
    }
  }

  const chipClass = (state: string) =>
    state === "done"
      ? "border-status-done/40 bg-status-done-bg text-status-done"
      : state === "skip"
        ? "border-border bg-muted text-muted-foreground"
        : state === "current"
          ? "border-status-warn/40 bg-status-warn-bg text-status-warn"
          : "border-border bg-muted/30 text-muted-foreground";
  const chipIcon = (state: string) => (state === "done" ? "✅" : state === "skip" ? "⏭️" : state === "current" ? "🔵" : "⚪");

  // الملاحظات: من ملاحظات خطوط الخطة (أحدثها أولًا)
  const notes = planLoading
    ? []
    : planLines
        .filter((l) => (l.notes || "").trim())
        .slice(-6)
        .reverse();

  // شارة آخر ملاحظة على المعاملة (V5.9 — followup.py:726–746)
  const lastNote = notesQuery.data?.notes?.[0] ?? null;

  // ===== نافذة ملاحظة المرحلة (StageNoteDialog — followup.py:395–484) =====
  const [noteOpen, setNoteOpen] = React.useState(false);
  const [noteText, setNoteText] = React.useState("");
  const noteMutation = useMutation({
    mutationFn: () =>
      apiPost(`/api/contracts/${contractId}/stage-notes`, {
        note: noteText.trim(),
        stageName: currentStage?.name ?? "",
      }),
    onSuccess: () => {
      toast({ title: "تم حفظ الملاحظة — ظهرت في السجل والتعليقات ✅" });
      setNoteText("");
      setNoteOpen(false);
      qc.invalidateQueries({ queryKey: ["contract", contractId, "stage-notes"] });
      qc.invalidateQueries({ queryKey: ["contract", contractId, "stage-history"] });
    },
    onError: (e) => onActionError(e, "تعذر حفظ الملاحظة"),
  });
  const submitNote = () => {
    if (!noteText.trim()) {
      toast({ variant: "destructive", title: "اكتب الملاحظة أولًا." });
      return;
    }
    noteMutation.mutate();
  };

  // ===== نافذة التراجع عن مرحلة (مدير — followup.py:1330 _revert_stage) =====
  const [revertOpen, setRevertOpen] = React.useState(false);
  const [revertReason, setRevertReason] = React.useState("");
  const revertMutation = useMutation({
    mutationFn: () =>
      apiPatch<{ from: string; to: string }>(`/api/contracts/${contractId}/stages/${currentStage?.id ?? 0}`, {
        action: "revert",
        reason: revertReason.trim(),
      }),
    onSuccess: (res) => {
      toast({ title: `تم التراجع من «${res.from}» إلى «${res.to}»` });
      setRevertOpen(false);
      setRevertReason("");
      invalidatePanel();
    },
    onError: (e) => onActionError(e, "تعذر التراجع عن المرحلة"),
  });

  // ===== نافذة الطابع الإشرافي للمرحلة (V3.21 — followup.py:223–355) =====
  const [supOpen, setSupOpen] = React.useState(false);
  const [supForm, setSupForm] = React.useState({
    isSupervision: false,
    supEnd: "",
    supMonthly: "",
    supStart: "",
    supActualEnd: "",
  });
  const openSupDialog = () => {
    if (!currentStage) return;
    setSupForm({
      isSupervision: Boolean(currentStage.isSupervision),
      supEnd: currentStage.supEnd || "",
      supMonthly: currentStage.supMonthly !== undefined && currentStage.supMonthly !== null ? String(currentStage.supMonthly) : "",
      supStart: currentStage.supStart || "",
      supActualEnd: currentStage.supActualEnd || "",
    });
    setSupOpen(true);
  };
  // سطر الحالة في النافذة — بحسب الطابع المحفوظ حاليًا في الخانات
  const supStatusLine = !supForm.isSupervision
    ? "بلا طابع إشرافي — فعّل الخانة وحدد النهاية والقيمة ثم احفظ."
    : !supForm.supEnd
      ? "ناقص: حدد النهاية والقيمة ثم احفظ."
      : `👁 طابع إشرافي حتى ${supForm.supEnd}${supForm.supActualEnd && today > supForm.supEnd ? " · في التمديد" : ""}`;
  const supMutation = useMutation({
    mutationFn: () =>
      apiPatch<{ isSupervision: boolean; supStart: string; supEnd: string; supActualEnd: string; supMonthly: number }>(
        `/api/contracts/${contractId}/stages/${currentStage?.id ?? 0}`,
        {
          action: "supervision",
          isSupervision: supForm.isSupervision,
          supEnd: supForm.supEnd,
          supMonthly: Number(supForm.supMonthly || 0),
          supStart: supForm.supStart,
          supActualEnd: supForm.supActualEnd,
        }
      ),
    onSuccess: (res) => {
      toast({ title: "تم حفظ الطابع الإشرافي" });
      setSupForm((f) => ({
        ...f,
        isSupervision: res.isSupervision,
        supEnd: res.supEnd,
        supStart: res.supStart,
        supActualEnd: res.supActualEnd,
        supMonthly: String(res.supMonthly),
      }));
      invalidatePanel();
    },
    onError: (e) => onActionError(e, "تعذر حفظ الطابع الإشرافي"),
  });

  // ===== محادثة المعاملة (followup.py:624–654 + 1277–1299) =====
  const [msgText, setMsgText] = React.useState("");
  const msgMutation = useMutation({
    mutationFn: () => apiPost(`/api/contracts/${contractId}/messages`, { body: msgText.trim() }),
    onSuccess: () => {
      setMsgText("");
      qc.invalidateQueries({ queryKey: ["contract", contractId, "messages"] });
    },
    onError: (e) => onActionError(e, "تعذر إرسال الرسالة"),
  });

  const btnDisabled = frozen || stageAction.isPending;

  return (
    <>
      <Card className="p-4">
        <CardHeader className="p-0 pb-2">
          <CardTitle className="flex flex-wrap items-center justify-between gap-2 text-base">
            <span>🔄 مرحلة التنفيذ</span>
            <span className="flex min-w-0 flex-wrap items-center gap-2">
              {/* V5.9: شارة آخر ملاحظة — كاملة في التلميح (followup.py:726–746) */}
              {lastNote && (
                <span
                  className="inline-flex max-w-56 items-center truncate rounded-full border px-2.5 py-1 text-[11px] font-bold text-status-warn"
                  title={`${lastNote.note}\n\n— ${lastNote.author || "مستخدم"} · ${lastNote.createdAt.slice(0, 16).replace("T", " ")}${lastNote.stageName ? ` · ${lastNote.stageName}` : ""}`}
                >
                  {noteChip(lastNote.note)}
                </span>
              )}
              <span className="text-sm font-bold">
                {cur
                  ? `${pathPrefix(manualPath)}${cur.name}`
                  : path.length > 0 && path.every((p) => p.state === "done" || p.state === "skip")
                    ? "اكتمل المسار ✓"
                    : "لم تبدأ المراحل بعد"}
              </span>
            </span>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 p-0">
          {loading ? (
            <Skeleton className="h-16 rounded-lg" />
          ) : (
            <>
              {manualPath && manual && (
                <p className="text-sm font-bold text-primary-ink">
                  المنجز {manual.done} من {manual.total} · {manual.pct}٪
                </p>
              )}
              <div className="flex flex-wrap gap-1.5">
                {chips.map((c, i) => (
                  <span
                    key={`${c.name}-${i}`}
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${chipClass(c.state)}`}
                  >
                    {c.label ? `${c.label}: ` : ""}
                    {chipIcon(c.state)} {c.name}
                    {pctSuffix(c.payPct)}
                    {c.days > 0 ? ` · ${c.days} ي` : ""}
                  </span>
                ))}
                {chips.length === 0 && <span className="text-xs text-muted-foreground">لا مراحل على هذا العقد.</span>}
                {!manualPath && path.length > chips.length && chips.length > 0 && (
                  <span className="self-center text-[10.5px] text-muted-foreground">
                    + {path.length - chips.length} مرحلة أخرى في المسار
                  </span>
                )}
              </div>
              <p className={`text-sm font-bold ${counterClass}`}>{counterText}</p>
              {supLine && <p className={`text-sm font-bold ${supLineClass}`}>{supLine}</p>}
              {frozen && (
                <p className="text-sm font-bold text-status-danger">
                  🔒 العقد ملغى ومجمّد — لا يمكن تغيير المراحل أو تحفيز دفعات جديدة.
                </p>
              )}
              {/* أزرار الإجراء — نفس معالجات تبويب المراحل (PATCH stages/[stageId]) */}
              <div className="flex flex-wrap items-center gap-1.5">
                {currentStage && (
                  <>
                    <Button
                      size="sm"
                      className="h-8 gap-1"
                      disabled={btnDisabled}
                      onClick={() => stageAction.mutate({ stageId: currentStage.id, body: { endDate: "today" } })}
                      title="إغلاق المرحلة الحالية والانتقال للمرحلة التالية تلقائيًا"
                    >
                      <CheckCircle2 className="size-3.5" />
                      إنهاء المرحلة
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-8 gap-1"
                      disabled={btnDisabled}
                      onClick={() => onSkipStage(currentStage.id, currentStage.name)}
                      title="للحالات الاستثنائية — عقد لا يحتاج هذه المرحلة"
                    >
                      <SkipForward className="size-3.5" />
                      تخطي هذه المرحلة
                    </Button>
                    {manager && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-8 gap-1 border-destructive/40 text-destructive hover:bg-destructive/10"
                        disabled={btnDisabled}
                        onClick={() => setRevertOpen(true)}
                        title="للمدير فقط: إرجاع العقد للمرحلة السابقة مع عكس الاستحقاقات التلقائية الآمنة"
                      >
                        <RotateCcw className="size-3.5" />
                        تراجع مرحلة
                      </Button>
                    )}
                    {manager && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-8 gap-1"
                        disabled={btnDisabled}
                        onClick={openSupDialog}
                        title="المرحلة بطابع إشرافي: بداية/نهاية وتأخير شهور في ملف تأخيرات الإشراف"
                      >
                        <Eye className="size-3.5" />
                        طابع إشراف
                      </Button>
                    )}
                  </>
                )}
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 gap-1"
                  disabled={frozen}
                  onClick={() => setNoteOpen(true)}
                  title="اكتب سبب التأخير أو «واقفة فين» بلا تغيير المرحلة — تظهر في سجل المراحل وتعليقات العميل"
                >
                  <FileText className="size-3.5" />
                  ملاحظة المرحلة
                </Button>
              </div>
              {/* أدلة الإقفال الكمّي (NOVA 6) — للمرحلة الكمّية الناقصة حصرًا: المكتملة بلا سطر (الشارة الأخضر تكفي) */}
              {curQuantum && !curQuantum.complete && (
                <p
                  className="rounded-lg border border-status-warn/30 bg-status-warn-bg px-2.5 py-1.5 text-xs font-bold text-status-warn"
                  title={`بنود النقص:\n${curQuantum.shortfall.map((s) => `• ${s.description}: ينقص ${s.remaining}`).join("\n")}`}
                >
                  📐 الإقفال الكمّي: {curQuantum.executedPct}٪ —{" "}
                  {curQuantum.shortfall.length} بند ناقص ({curQuantum.shortfall.slice(0, 2).map((s) => s.description).join("، ")}
                  {curQuantum.shortfall.length > 2 ? ` +${curQuantum.shortfall.length - 2}` : ""}). الإقفال يُطلق استحقاق دفعات الخطة المرتبطة — راجع المقايسة إن أردت المتابعة.
                </p>
              )}
              {curQuantum?.complete && (
                <p className="rounded-lg border border-status-done/30 bg-status-done-bg px-2.5 py-1.5 text-xs font-bold text-status-done">
                  ✓ المرحلة مكتملة كمّيًا ({curQuantum.itemsCount} بند نُفذ بالكامل) — إقفالها الآن يُطلق استحقاق دفعاتها بأدلة مكتملة.
                </p>
              )}
              {notes.length > 0 && (
                <div className="rounded-lg border bg-muted/20 p-2">
                  <p className="mb-1 text-[11px] font-bold text-muted-foreground">📝 ملاحظات الدفعات والمراحل</p>
                  <ul className="space-y-0.5">
                    {notes.map((n) => (
                      <li key={n.id} className="truncate text-xs text-muted-foreground" title={n.notes}>
                        • {n.title}: {(n.notes || "").split("\n")[0]}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>

      {/* ===== نافذة ملاحظة المرحلة (StageNoteDialog — followup.py:395–484) ===== */}
      <Dialog open={noteOpen} onOpenChange={setNoteOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>ملاحظة على المعاملة</DialogTitle>
            <DialogDescription>
              {currentStage ? `📝 المرحلة الحالية: ${currentStage.name}` : "📝 ملاحظة على المعاملة"}
              {" — "}اكتب سبب التأخير أو «واقفة فين» — بلا تغيير للمرحلة.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            {/* الملاحظات السابقة — آخر 12 (followup.py:437–450) */}
            <div className="max-h-48 overflow-y-auto rounded-lg border bg-muted/20 p-2">
              <p className="mb-1 text-[11px] font-bold text-muted-foreground">
                {(notesQuery.data?.notes?.length ?? 0) > 0 ? "🕘 الملاحظات السابقة" : "لا ملاحظات سابقة"}
              </p>
              <ul className="space-y-1.5">
                {(notesQuery.data?.notes ?? []).slice(0, 12).map((n) => (
                  <li key={n.id} className="text-xs leading-5">
                    <span className="font-semibold text-muted-foreground">
                      {n.createdAt.slice(0, 16).replace("T", " ")} — {n.author || "مستخدم"}
                      {n.stageName ? ` · ${n.stageName}` : ""}
                    </span>
                    <span className="block whitespace-pre-wrap">{n.note}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="stage-note-text">الملاحظة</Label>
              <Textarea
                id="stage-note-text"
                rows={3}
                placeholder="مثال: واقف عند البلدية — بانتظار موافقة الإطفاء"
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
              />
              <p className="text-[11px] text-muted-foreground">
                تظهر الملاحظة في: سجل المراحل · تعليقات العميل · سجل العقد.
              </p>
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" className="h-9" onClick={() => setNoteOpen(false)} disabled={noteMutation.isPending}>
              ✕ إغلاق
            </Button>
            <Button className="h-9" onClick={submitNote} disabled={noteMutation.isPending}>
              {noteMutation.isPending ? "جارٍ الحفظ…" : "💾 حفظ الملاحظة"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ===== نافذة تأكيد التراجع (مدير — followup.py:1338–1346) ===== */}
      <Dialog open={revertOpen} onOpenChange={setRevertOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>تأكيد التراجع</DialogTitle>
            <DialogDescription className="leading-6">
              سيتم إرجاع العقد للمرحلة السابقة.
              <br />
              أي استحقاق دفعة تلقائي لم يصدر له سند قبض سيعود لحالة غير مستحق.
              <br />
              السندات المالية الموجودة لن تُحذف ولن تُلغى تلقائيًا.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="revert-reason">
              سبب التراجع عن المرحلة <span className="text-destructive">*</span>
            </Label>
            <Input
              id="revert-reason"
              className="h-9"
              placeholder="اكتب سبب التراجع؛ سيظهر تلقائيًا في تعليقات العميل وسجل العقد"
              value={revertReason}
              onChange={(e) => setRevertReason(e.target.value)}
            />
          </div>
          <DialogFooter className="gap-2">
            <Button
              variant="outline"
              className="h-9"
              onClick={() => setRevertOpen(false)}
              disabled={revertMutation.isPending}
            >
              إلغاء
            </Button>
            <Button
              className="h-9"
              disabled={revertMutation.isPending || !revertReason.trim()}
              onClick={() => revertMutation.mutate()}
            >
              {revertMutation.isPending ? "جارٍ التنفيذ…" : "تأكيد"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ===== نافذة الطابع الإشرافي للمرحلة (V3.21 — followup.py:223–355) ===== */}
      <Dialog open={supOpen} onOpenChange={setSupOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>الطابع الإشرافي للمرحلة</DialogTitle>
            <DialogDescription>
              {contractNumber ? `العقد ${contractNumber} · ` : ""}المرحلة «{currentStage?.name ?? ""}»
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <Checkbox
                id="sup-flag"
                checked={supForm.isSupervision}
                onCheckedChange={(v) => setSupForm((f) => ({ ...f, isSupervision: v === true }))}
              />
              <Label htmlFor="sup-flag" className="cursor-pointer">
                مرحلة ذات طابع إشراف
              </Label>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="sup-end">النهاية المخططة</Label>
                <Input
                  id="sup-end"
                  type="date"
                  className="h-9"
                  dir="ltr"
                  value={supForm.supEnd}
                  onChange={(e) => setSupForm((f) => ({ ...f, supEnd: e.target.value }))}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="sup-monthly">قيمة الشهر (د.ك/شهر)</Label>
                <Input
                  id="sup-monthly"
                  type="number"
                  min="0"
                  step="0.001"
                  className="h-9"
                  dir="ltr"
                  value={supForm.supMonthly}
                  onChange={(e) => setSupForm((f) => ({ ...f, supMonthly: e.target.value }))}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="sup-start">تاريخ البداية</Label>
                <Input
                  id="sup-start"
                  type="date"
                  className="h-9"
                  dir="ltr"
                  value={supForm.supStart}
                  onChange={(e) => setSupForm((f) => ({ ...f, supStart: e.target.value }))}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="sup-actual">تاريخ الإنهاء</Label>
                <Input
                  id="sup-actual"
                  type="date"
                  className="h-9"
                  dir="ltr"
                  value={supForm.supActualEnd}
                  onChange={(e) => setSupForm((f) => ({ ...f, supActualEnd: e.target.value }))}
                />
              </div>
            </div>
            <p className={`text-sm font-bold ${supForm.isSupervision ? "text-status-warn" : "text-muted-foreground"}`}>
              {supStatusLine}
            </p>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" className="h-9" onClick={() => setSupOpen(false)} disabled={supMutation.isPending}>
              ✕ إغلاق
            </Button>
            <Button className="h-9" onClick={() => supMutation.mutate()} disabled={supMutation.isPending}>
              {supMutation.isPending ? "جارٍ الحفظ…" : "💾 حفظ الطابع"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ===== سجل المراحل (followup.py:1301–1324) ===== */}
      <Card>
        <CardHeader className="p-4 pb-1">
          <CardTitle className="text-sm text-primary-ink">🕒 سجل المراحل</CardTitle>
        </CardHeader>
        <CardContent className="p-4 pt-1">
          {historyQuery.isLoading ? (
            <Skeleton className="h-12 rounded-lg" />
          ) : (historyQuery.data?.events?.length ?? 0) === 0 ? (
            <p className="text-xs text-muted-foreground">لا حركة بعد</p>
          ) : (
            <ul className="max-h-48 space-y-1 overflow-y-auto pe-1 text-xs leading-5 text-muted-foreground">
              {(historyQuery.data?.events ?? []).map((ev) => (
                <li key={ev.id}>{formatStageHistoryLine(ev)}</li>
              ))}
            </ul>
          )}

          {/* G4 — سجل نقل المراحل الكامل: المنفِّذ والملاحظة بترقيم صفحات */}
          <StageMovesLog contractId={contractId} />
        </CardContent>
      </Card>

      {/* ===== محادثة المعاملة (followup.py:624–654 + 1277–1299) ===== */}
      <Card>
        <CardHeader className="p-4 pb-1">
          <CardTitle className="text-sm text-primary-ink">💬 محادثة المعاملة</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 p-4 pt-1">
          {msgsQuery.isLoading ? (
            <Skeleton className="h-12 rounded-lg" />
          ) : (msgsQuery.data?.messages?.length ?? 0) === 0 ? (
            <p className="py-2 text-center text-xs text-muted-foreground">
              لا رسائل بعد · اكتب أول رسالة للمشاركين
            </p>
          ) : (
            <div className="max-h-64 space-y-1.5 overflow-y-auto pe-1">
              {(msgsQuery.data?.messages ?? []).map((m) => {
                const mine = m.username === username;
                return (
                  <div
                    key={m.id}
                    className={`max-w-[85%] rounded-lg px-3 py-2 text-xs leading-5 ${
                      mine ? "bg-primary/10" : "bg-muted/60"
                    }`}
                  >
                    <span className="font-bold text-muted-foreground">
                      {m.username || "مستخدم"} · {m.createdAt.slice(0, 16).replace("T", " ")}
                    </span>
                    <span className="block whitespace-pre-wrap">{m.body}</span>
                  </div>
                );
              })}
            </div>
          )}
          <div className="flex items-center gap-2">
            <Input
              className="h-9"
              placeholder="اكتب رسالتك للمشاركين..."
              value={msgText}
              onChange={(e) => setMsgText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  if (msgText.trim() && !msgMutation.isPending) msgMutation.mutate();
                }
              }}
              aria-label="رسالة المحادثة"
            />
            <Button
              size="sm"
              className="h-9 shrink-0"
              disabled={!msgText.trim() || msgMutation.isPending}
              onClick={() => msgMutation.mutate()}
            >
              {msgMutation.isPending ? "جارٍ الإرسال…" : "إرسال"}
            </Button>
          </div>
        </CardContent>
      </Card>
    </>
  );
}

// ===================================================================
// الصفحة 3: الدفعات والمقاولون — _tab_pay (919) + _sec_pay (1389)
// المال فقط — بنود الكميات BOQ لها صفحة مستقلة (BoqPage)
// ===================================================================
function PayPage({
  manager,
  cur,
  contractId,
  onActionError,
  payView,
  payViewLoading,
  payViewError,
  stageNameById,
  subs,
  contractNumber,
  contractAmount,
  onAddPay,
  onDeletePay,
  onEditPayRefs,
  onReceipt,
  onPayment,
  onExport,
  exporting,
  onSubDetail,
  onNewSub,
}: {
  manager: boolean;
  cur: string;
  contractId: number;
  /** أخطاء أقسام التنفيذ الميداني — نفس fail في الجذر (401 + توست) */
  onActionError: (e: unknown, title: string) => void;
  payView: ContractPayViewResponse | null;
  payViewLoading: boolean;
  payViewError: string;
  /** Task 82: stageId ⇒ اسم المرحلة — لشارة الربط على سطور الدفعات */
  stageNameById: Map<number, string>;
  subs: SubContractsResponse["items"];
  contractNumber: string;
  contractAmount: number;
  onAddPay: () => void;
  onDeletePay: (id: number) => void;
  /** ربط القوائم المرجعية — فتح نافذة تعديل روابط بنود القوائم على سطر دفعة */
  onEditPayRefs: (line: { id: number; title: string; refItems?: RefTagLite[] }) => void;
  // قرار المالك 2026-11: الربط بالمرحلة وشرطه من القوائم المرجعية — لا زر ربط داخل العقد
  onReceipt: () => void;
  onPayment: (subContractId?: number, subLabel?: string) => void;
  onExport: () => void;
  /** المرحلة 8: حالة جارٍ تصدير xlsx — يبدّل الأيقونة لسبينر ويُعطل الزر */
  exporting?: boolean;
  onSubDetail: (id: number) => void;
  onNewSub: () => void;
}) {
  const m = payView;
  // (جولة 5 — P0-7) «اكتمل المسار ✓» بشرط الاكتمال الحقيقي (pathComplete من الخادم) —
  // لا عرضه على مسار لم تبدأ أي مرحلة منه (كان يُستنتج من خلو currentStageName)
  const modeText = m
    ? m.manualPath
      ? `🔧 مسار يدوي — المنجز ${m.manual.done} من ${m.manual.total} · ${m.manual.pct}٪`
      : m.pathComplete
        ? "📏 مسار إجباري — اكتمل المسار ✓"
        : m.currentStageName
          ? `📏 مسار إجباري — الحالية: ${m.currentStageName}`
          : "📏 مسار إجباري — لم تبدأ المراحل بعد"
    : "";
  // النوت الصغير — آخر ملاحظة على المعاملة (V5.9)
  const lastNote = (m?.client.lines ?? []).filter((l) => (l.notes || "").trim()).slice(-1)[0]?.notes || "";

  const sumText = m
    ? `لنا: مستحق ${formatKWD(m.totals.clientDue)} · مسدَّد ${formatKWD(m.totals.clientCollected)} · متبقٍ ${formatKWD(m.totals.clientRemaining)} ${cur}` +
      `    |    عليهم (مقاولون): مستحق ${formatKWD(m.totals.subsDue)} · مسدَّد ${formatKWD(m.totals.subsPaid)} · متبقٍ ${formatKWD(m.totals.subsRemaining)} ${cur}` +
      (m.totals.subsWaiting > 0 ? ` · بانتظار تحصيل العميل ${formatKWD(m.totals.subsWaiting)}` : "")
    : "";

  return (
    <div className="space-y-3">
      {/* ① الشريط العلوي المختصر + زر سند القبض (939–974) */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/30 bg-primary/5 p-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold">{modeText}{lastNote ? ` · 📝 ${lastNote.length <= 48 ? lastNote : `${lastNote.slice(0, 46)}…`}` : ""}</p>
          <p className="mt-0.5 text-xs text-muted-foreground" title="عرض فقط — القبض من زر سند القبض هنا، والصرف من زر كل مقاول في كتلته">
            {sumText}
          </p>
        </div>
        {manager && (
          <div className="flex shrink-0 items-center gap-1.5">
            <Button
              size="sm"
              className="h-9 gap-1.5"
              onClick={onReceipt}
              title="تحصيل من العميل — تختار الدفعة المستحقة بنفسك من داخل السند"
            >
              <HandCoins className="size-4" />
              ＋ سند قبض
            </Button>
            <Button
              variant="outline"
              size="icon"
              className="size-9"
              disabled={exporting}
              onClick={onExport}
              title="تصدير دفعات العميل والمقاولين إلى Excel"
              aria-label="تصدير كتل الدفعات"
            >
              {exporting ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
            </Button>
          </div>
        )}
      </div>

      {payViewLoading ? (
        <div className="space-y-2">
          <Skeleton className="h-24 rounded-xl" />
          <Skeleton className="h-48 rounded-xl" />
        </div>
      ) : payViewError ? (
        <Card>
          <CardContent className="p-4 text-center text-sm text-destructive">تعذر تحميل كتل الدفعات — {payViewError}</CardContent>
        </Card>
      ) : m ? (
        <>
          {/* ② كتلة العميل «دفعاتنا على العميل» */}
          <PayBlockCard
            title="دفعاتنا على العميل"
            titleTone="text-primary-ink"
            action={
              manager ? (
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 gap-1"
                  onClick={() => onPayment()}
                  title="صرف لمقاول الباطن — تختار الدفعة المستحقة بنفسك من داخل السند"
                >
                  <Banknote className="size-3.5" />
                  ＋ سند صرف
                </Button>
              ) : undefined
            }
          >
            <p className="text-xs text-muted-foreground">
              خطة دفعات العميل الكاملة — ولكل مقاول باطن جدوله الموحّد: دفعات العميل مقابل دفعاته على نفس السطر.
            </p>
            {m.blocks.length === 0 && (
              <p className="text-xs text-muted-foreground">
                لا عقود باطن على هذا العقد بعد — أنشئها من صفحة «مقاولو الباطن» ثم يُعرض لكل مقاول جدوله الأول بدفعاته مقابل دفعاته من العميل.
              </p>
            )}
            <PlanTable
              lines={m.client.lines.map((l) => ({
                ...l,
                stageName: l.stageId != null ? stageNameById.get(l.stageId) : undefined,
              }))}
              manager={manager}
              onDelete={onDeletePay}
              onAdd={onAddPay}
              onEditRefs={onEditPayRefs}
            />
            <p className="text-xs text-muted-foreground">
              {m.client.lines.length > 0
                ? `الإجمالي ${formatKWD(m.totals.clientDue)} ${cur} · مسدَّد ${formatKWD(m.totals.clientCollected)} · متبقٍ ${formatKWD(m.totals.clientRemaining)}`
                : "لا خطة دفعات لهذا العقد بعد · تُدخل من شاشة العقد"}
            </p>
          </PayBlockCard>

          {/* المرحلة (أ) — المحتجزات والدفعة المقدمة ومستخلصات الباطن (docs/retention-subipc-advance-design.md §5.3) */}
          {m.phaseA && (
            <PhaseAPayCard contractId={contractId} manager={manager} phaseA={m.phaseA} onActionError={onActionError} />
          )}

          {/* ③ كتلة لكل مقاول باطن (1202–1249) */}
          {/* كشف المقاول الموحّد — لكل مقاول جدول واحد: بنوده + دفعاته مقابل دفعات العميل (Task 63) */}
          {m.blocks.map((b) => (
            <SubcontractorLedger
              key={b.id}
              name={b.name}
              subCode={b.subCode}
              amount={b.amount}
              status={b.status}
              items={b.items}
              itemsTotal={b.items.reduce((s, it) => s + it.amount, 0)}
              clientLines={m.client.lines.filter((cl) => (b.plan?.lines ?? []).some((sl) => (sl.sourceIds || []).includes(cl.id)))}
              subLines={b.plan?.lines ?? []}
              planTotal={b.plan?.planTotal ?? 0}
              paid={b.paid}
              waiting={b.waiting}
              contractRemaining={b.contractRemaining}
              unbilledDue={b.remaining}
              advance={b.advance}
              currency={cur}
              manager={manager}
              onPay={() => onPayment(b.id, b.name)}
              onManageItems={() => onSubDetail(b.id)}
            />
          ))}

          {/* دفعات العميل غير المرتبطة بمقاول (1274–1284) */}
          {m.blocks.length > 0 && m.freeClientIds.length > 0 && (
            <PayBlockCard title="دفعات العميل غير المرتبطة بمقاول" titleTone="text-muted-foreground">
              <p className="text-xs text-muted-foreground">
                هذه الدفعات لم تُربط بأي مقاول بعد — تُربط عند إنشاء أو تعديل عقد الباطن من صفحة «مقاولو الباطن».
              </p>
              <PlanTable
                lines={m.client.lines.filter((l) => m.freeClientIds.includes(l.id))}
                manager={false}
                onDelete={() => {}}
                readOnly
              />
            </PayBlockCard>
          )}

          {/* سطر الإجماليات السفلي (1286–1312) */}
          <p className="text-xs text-muted-foreground">
            {m.blocks.length > 0
              ? `الإجمالي ${formatKWD(m.totals.subsDue)} ${cur} · مسدَّد ${formatKWD(m.totals.subsPaid)} · متبقٍ ${formatKWD(m.totals.subsRemaining)}${m.totals.subsWaiting > 0 ? ` · بانتظار تحصيل العميل ${formatKWD(m.totals.subsWaiting)}` : ""}`
              : "لا عقود باطن على هذا العقد بعد"}
          </p>
        </>
      ) : null}

      {/* ④ قسم مقاولي الباطن (القائمة القديمة تبقى كقسم) */}
      <Card className="p-4">
        <CardHeader className="p-0 pb-2">
          <CardTitle className="flex flex-wrap items-center justify-between gap-2 text-base">
            <span className="flex items-center gap-1.5">
              <HardHat className="size-4 text-primary-ink/70" />
              مقاولو الباطن
            </span>
            {manager && (
              <Button size="sm" className="h-9 gap-1.5" onClick={onNewSub}>
                <Plus className="size-4" />
                عقد باطن جديد
              </Button>
            )}
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {subs.length === 0 ? (
            <p className="p-2 text-center text-sm text-muted-foreground">
              لا عقود باطنة على هذا العقد — أضف عقدًا باطنًا لمقاول مع بنوده وخطة دفعاته.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {subs.map((s) => (
                <div key={s.id} className="rounded-lg border p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 font-semibold">
                      <HardHat className="size-4 text-primary-ink/70" />
                      {s.subcontractor?.name ?? "—"}
                      {s.subcontractor?.subCode && (
                        <span className="text-xs font-normal text-muted-foreground" dir="ltr">({s.subcontractor.subCode})</span>
                      )}
                    </span>
                    <StatusBadge status={s.status || ""} className="text-[11px]" />
                  </div>
                  <div className="mt-2 grid grid-cols-3 gap-2 text-xs">
                    <div>
                      <div className="text-muted-foreground">القيمة</div>
                      <div className="font-bold tabular-nums" dir="ltr">{formatKWD(s.amount)}</div>
                    </div>
                    <div>
                      <div className="text-muted-foreground">المدفوع</div>
                      <div className="font-bold tabular-nums text-status-done" dir="ltr">{formatKWD(s.paid)}</div>
                    </div>
                    <div>
                      <div className="text-muted-foreground">المتبقي</div>
                      <div className="font-bold tabular-nums text-status-warn" dir="ltr">{formatKWD(s.remaining)}</div>
                    </div>
                  </div>
                  <div className="mt-2 flex justify-end">
                    <Button variant="outline" size="sm" className="h-8 gap-1.5" onClick={() => onSubDetail(s.id)}>
                      <Eye className="size-3.5" />
                      تفاصيل العقد الباطن
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* ⑤-م م1 — قسم «التنبؤ بالأعمال»: المصالحة بين الرسمي والميداني + التحذيرات + منحنى S
          (docs/daily-report-forecast-design.md §3.3 — قراءة حصرًا: مقترحات لا أفعال) */}
      <ForecastSection contractId={contractId} />

      {/* ⑤-ب البرنامج الزمني والتنفيذ الميداني انتقلا لصفحة «بنود الكميات BOQ» المستقلة */}
    </div>
  );
}

// ===================================================================
// الصفحة 4: بنود الكميات BOQ — صفحة مستقلة (قلب التحكم الكمي للعقد)
// جدول البنود + البرنامج الزمني CPM + التنفيذ الميداني — الكميات كلها بمكان واحد
// فصل نظيف: الدفعات والمقاولون = المال · بنود الكميات = الكميات
// ===================================================================

/** ز3 — أيقونات أحداث خط الزمن (نمط أيقونات الأحداث في ملف العميل) */
const TIMELINE_ICONS: Record<string, string> = {
  "ملحق معتمد": "📎",
  "فتح مستخلص": "🟢",
  "تقديم مستخلص": "📤",
  "اعتماد مستخلص": "✅",
  "إلغاء مستخلص": "❌",
};

/** ز3 — صف عرض موحد للبند: بيانات العرض الحية أو التاريخية + أعمدة الحالة الزمنية */
type BoqStateViewRow = BoqItemDTO & { priorQty: number; currentQty: number; totalPct: number };

/** ب+ج — بطاقة «BOQ المرتبط» (docs/boq-doc-design.md §9): هوية الأصل + شارات الملخص
 *  + جدول الفروق مع الأصل الحالي — قراءة حصراً (التعديلات اللاحقة على الأصل لا تلمس
 *  العقد: مقترحات لا أفعال). بلا بطاقة للعقود غير المربوطة — صفر تشويش على القائم. */
function BoqLinkCard({ contractId }: { contractId: number }) {
  const linkQuery = useQuery<BoqDocLinkResponse>({
    queryKey: ["contract", contractId, "boq-doc-link"],
    queryFn: () => apiGet<BoqDocLinkResponse>(`/api/contracts/${contractId}/boq-doc-link`),
  });
  if (!linkQuery.data?.linked || !linkQuery.data.doc || !linkQuery.data.summary) return null;
  const { doc, summary, copiedCount } = linkQuery.data;
  const diffs = (linkQuery.data.rows ?? []).filter((r) => r.kind !== "same");
  const kindMeta: Record<string, { label: string; cls: string }> = {
    same: { label: "مطابق", cls: "bg-status-done-bg text-status-done" },
    changed: { label: "معدّل على الأصل", cls: "bg-status-warn-bg text-status-warn" },
    added_in_doc: { label: "مضاف بالأصل بعد الربط", cls: "bg-status-info-bg text-status-info" },
    missing_in_doc: { label: "أصل محذوف من الوثيقة", cls: "bg-status-danger-bg text-status-danger" },
  };
  return (
    <Card className="border-border/70">
      <CardContent className="space-y-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <Link2 className="size-4 text-muted-foreground" aria-hidden />
          <span className="text-sm font-bold">BOQ المرتبط</span>
          <span className="text-sm" dir="auto">{doc.name}</span>
          <Badge variant="outline" className="text-[11px]">
            {doc.status === "ready" ? "جاهزة" : "مسودة"}
          </Badge>
          <Badge variant="outline" className="text-[11px] tabular-nums">
            نُسخ {copiedCount ?? 0} بنداً لحظة الربط
          </Badge>
          {doc.projectName && (
            <Badge variant="outline" className="text-[11px]" dir="auto">{doc.projectName}</Badge>
          )}
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {doc.clientName && <span>المالك: <span dir="auto">{doc.clientName}</span></span>}
          {doc.consultantName && <span>الاستشاري: <span dir="auto">{doc.consultantName}</span></span>}
          <span>إجمالي الأصل الحالي: <span className="tabular-nums" dir="ltr">{formatKWD(doc.grandTotal)}</span> د.ك بـ{doc.itemCount} بنداً</span>
        </div>
        <div className="flex flex-wrap gap-2">
          <Badge className={`text-[11px] ${kindMeta.same.cls}`}>مطابق {summary.same}</Badge>
          <Badge className={`text-[11px] ${kindMeta.changed.cls}`}>معدّل على الأصل {summary.changed}</Badge>
          <Badge className={`text-[11px] ${kindMeta.added_in_doc.cls}`}>مضاف بالأصل {summary.addedInDoc}</Badge>
          <Badge className={`text-[11px] ${kindMeta.missing_in_doc.cls}`}>أصل محذوف {summary.missingInDoc}</Badge>
        </div>
        {diffs.length === 0 ? (
          <p className="text-xs text-status-done">النسخة مطابقة للأصل حرفيًا — لا فروق.</p>
        ) : (
          <div className="rounded-lg border border-border/60">
            {/* جدول الفروق سطح المكتب */}
            <Table className="hidden md:table">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-28 text-start">البند</TableHead>
                  <TableHead className="text-start">الوصف</TableHead>
                  <TableHead className="w-44 text-start">الحالة</TableHead>
                  <TableHead className="text-start">الفروق (الأصل ⇒ العقد)</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {diffs.map((r, i) => (
                  <TableRow key={`${r.kind}-${i}`}>
                    <TableCell className="text-xs" dir="ltr">{r.itemNo || "—"}</TableCell>
                    <TableCell className="text-xs" dir="auto">{r.description}</TableCell>
                    <TableCell>
                      <Badge className={`text-[11px] ${kindMeta[r.kind].cls}`}>{kindMeta[r.kind].label}</Badge>
                    </TableCell>
                    <TableCell className="text-xs leading-5">
                      {r.kind === "changed" ? (
                        <ul className="space-y-0.5">
                          {r.diffs.map((d) => (
                            <li key={d.field}>
                              {d.field}: <span dir="auto">{d.docValue}</span> ⇒ <span dir="auto">{d.contractValue}</span>
                            </li>
                          ))}
                        </ul>
                      ) : r.kind === "added_in_doc" ? (
                        "بند أُضيف إلى الوثيقة بعد الربط — ليس في العقد (بأوامر التغيير إن لزم)"
                      ) : (
                        "أصل البند حُذف من الوثيقة بعد الربط — البند قائم بالعقد كما نُسخ"
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {/* بطاقات الجوال */}
            <div className="space-y-2 p-2 md:hidden">
              {diffs.map((r, i) => (
                <div key={`${r.kind}-m-${i}`} className="rounded-md border border-border/50 p-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs tabular-nums" dir="ltr">{r.itemNo || "—"}</span>
                    <Badge className={`text-[10px] ${kindMeta[r.kind].cls}`}>{kindMeta[r.kind].label}</Badge>
                  </div>
                  <p className="mt-1 text-xs" dir="auto">{r.description}</p>
                  {r.kind === "changed" && (
                    <ul className="mt-1 space-y-0.5 text-[11px] text-muted-foreground">
                      {r.diffs.map((d) => (
                        <li key={d.field}>
                          {d.field}: <span dir="auto">{d.docValue}</span> ⇒ <span dir="auto">{d.contractValue}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
        <p className="text-[11px] text-muted-foreground">
          التعديلات اللاحقة على الأصل لا تلمس العقد — التعديل بأوامر التغيير المعتمدة (نسخ لحظة الربط لا ربط مرجع).
        </p>
      </CardContent>
    </Card>
  );
}


function BoqPage({
  manager,
  cur,
  contractId,
  onActionError,
  boq,
  boqLoading,
  contractAmount,
  stageOptions,
  onAddBoq,
  onImportBoq,
  onImportSchedule,
  scheduleRefreshKey,
  onDeleteBoq,
}: {
  manager: boolean;
  cur: string;
  contractId: number;
  /** أخطاء الأقسام — نفس fail في الجذر (401 + توست) */
  onActionError: (e: unknown, title: string) => void;
  boq: BoqResponse["items"];
  boqLoading: boolean;
  contractAmount: number;
  /** سيناريو المالك 2026-11 — مراحل العقد لربط البند بمرحلة أو أكثر */
  stageOptions: { id: number; name: string; isSkipped?: boolean }[];
  onAddBoq: () => void;
  onImportBoq: () => void;
  /** ب1 — فتح حوار استيراد البرنامج الزمني + مفتاح إبطال حالة القسم */
  onImportSchedule: () => void;
  scheduleRefreshKey: number;
  onDeleteBoq: (id: number) => void;
}) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const boqTotal = boq.reduce((s, it) => s + Number(it.amount), 0);
  const coverage = contractAmount > 0 ? Math.round((boqTotal / contractAmount) * 100) : 0;

  // ز3 — محرك الحالة الزمنية: وضع «افتح كما كان في…» + شريط الأحداث (docs/boq-state-timeline-design.md §5)
  // الحاضر: معتمد = سابق ومسودة/مقدم = حالي — التاريخي: الاسترجاع الزمني كاملًا مع شارات «ساق»
  const [asOf, setAsOf] = React.useState<string | null>(null);
  const [asOfDraft, setAsOfDraft] = React.useState("");
  const historical = asOf !== null;
  const stateQuery = useQuery<BoqStateResponse>({
    queryKey: ["contract", contractId, "boq-state", asOf ?? "live"],
    queryFn: () =>
      apiGet<BoqStateResponse>(`/api/contracts/${contractId}/boq/state${asOf ? `?asOf=${asOf}` : ""}`),
    enabled: boq.length > 0,
  });
  const timelineQuery = useQuery<BoqTimelineResponse>({
    queryKey: ["contract", contractId, "boq-timeline"],
    queryFn: () => apiGet<BoqTimelineResponse>(`/api/contracts/${contractId}/boq/timeline`),
    enabled: boq.length > 0,
  });
  const stateItems = stateQuery.data?.items ?? [];
  const stateById = new Map(stateItems.map((i) => [i.id, i]));
  // العمودان يظهران للعقود ذات مستخلصات مرتبطة بالبنود حصرًا (قرار §5) — بلا أسطر مرتبطة لا قيمة للأصفار
  const showStateCols = stateItems.some((i) => i.priorQty > 0 || i.currentQty > 0);
  const events = timelineQuery.data?.events ?? [];

  // الصفوف الموحدة: التاريخي يُقرأ من محرك الحالة (البنية كما كانت — قراءة فقط)، والحاضر من GET /boq مع خريطة الحالة
  const rows: BoqStateViewRow[] = historical
    ? stateItems
        .filter((i) => i.visible)
        .map((i) => ({
          id: i.id,
          contractId,
          itemNo: i.itemNo,
          divisionCode: i.divisionCode,
          divisionName: i.divisionName,
          description: i.description,
          qty: i.qty,
          unit: i.unit,
          unitPrice: i.unitPrice,
          amount: i.amount,
          plannedQty: 0,
          plannedStart: "",
          plannedFinish: "",
          stageLinks: [],
          priorQty: i.priorQty,
          currentQty: i.currentQty,
          totalPct: i.totalPct,
        }))
    : boq.map((it) => {
        const s = stateById.get(it.id);
        return { ...it, priorQty: s?.priorQty ?? 0, currentQty: s?.currentQty ?? 0, totalPct: s?.totalPct ?? 0 };
      });

  // سيناريو المالك 2026-11 — محرر ربط البند بالمراحل (واحدة أو أكثر) عبر PATCH stageIds
  const [stageEditItem, setStageEditItem] = React.useState<BoqItemDTO | null>(null);
  const [stageEditIds, setStageEditIds] = React.useState<number[]>([]);
  const saveStagesMutation = useMutation({
    mutationFn: () =>
      apiPatch(`/api/contracts/${contractId}/boq?itemId=${stageEditItem?.id ?? 0}`, { stageIds: stageEditIds }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["contract", contractId, "boq"] });
      toast({
        title: "تم التحديث",
        description:
          stageEditIds.length > 0
            ? `وُربط البند بـ${stageEditIds.length} مرحلة — «${stageOptions.find((s) => s.id === stageEditIds[0])?.name ?? ""}» أساسية`
            : "فُكّ ربط البند بكل المراحل",
      });
      setStageEditItem(null);
    },
    onError: (e) => onActionError(e, "تعذر تحديث مراحل البند"),
  });

  // ج1 المتبقي — محرر النافذة المخططة للبند (docs/schedule-import-design.md §8.3):
  // حقلان تاريخ + «مطابقة قسمه» من نوافذ الأقسام المشتقة + إفراغ صريح — بلا جداول جديدة
  const [windowEditItem, setWindowEditItem] = React.useState<BoqItemDTO | null>(null);
  const [winStart, setWinStart] = React.useState("");
  const [winFinish, setWinFinish] = React.useState("");
  const scheduleWinQuery = useQuery<ScheduleStateDTO>({
    queryKey: ["contract", contractId, "schedule", scheduleRefreshKey],
    queryFn: () => apiGet<ScheduleStateDTO>(`/api/contracts/${contractId}/schedule`),
    enabled: windowEditItem !== null, // نوافذ الأقسام لزر «مطابقة قسمه» حصرًا — مشاركة كاش القسم
  });
  const divisionWindow = React.useMemo(() => {
    if (!windowEditItem) return null;
    const code = windowEditItem.divisionCode ?? "";
    if (!code) return null;
    return scheduleWinQuery.data?.divisions.find((d) => d.code === code) ?? null;
  }, [windowEditItem, scheduleWinQuery.data]);
  const winCheck = React.useMemo(() => validatePlannedWindow(winStart, winFinish), [winStart, winFinish]);
  const saveWindowMutation = useMutation({
    mutationFn: () =>
      apiPatch(`/api/contracts/${contractId}/boq?itemId=${windowEditItem?.id ?? 0}`, {
        plannedStart: winStart.trim(),
        plannedFinish: winFinish.trim(),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["contract", contractId, "boq"] });
      toast({
        title: "تم تعيين النافذة",
        description:
          winStart && winFinish
            ? `«${windowEditItem?.itemNo || windowEditItem?.description || ""}»: ${winStart.slice(2)} ← ${winFinish.slice(2)}`
            : "فُرّغت نافذة البند",
      });
      setWindowEditItem(null);
    },
    onError: (e) => onActionError(e, "تعذر تعيين نافذة البند"),
  });
  const openWindowEdit = (it: BoqItemDTO) => {
    setWindowEditItem(it);
    setWinStart(it.plannedStart ?? "");
    setWinFinish(it.plannedFinish ?? "");
  };
  return (
    <div className="space-y-3">
      {/* ① الشريط التوضيحي — BOQ قلب النظام: منه المستخلصات والتنفيذ والتنبؤ */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/30 bg-primary/5 p-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold">📐 بنود الكميات (BOQ) — قلب التحكم الكمي للعقد</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            جدول الكميات هو أساس كل شيء: منه تُبنى المستخلصات والفواتير، وعليه يُسجَّل التنفيذ الميداني،
            ومنه يُشتق التنبؤ (سابق / حالي / ساقف) — والبرنامج الزمني يضع نافذة كل بند.
          </p>
        </div>
        {boq.length > 0 && (
          <div className="shrink-0 text-end">
            <p className="text-xs text-muted-foreground">إجمالي البنود مقابل قيمة العقد {formatKWD(contractAmount)} {cur}</p>
            <p className="text-sm font-bold tabular-nums" dir="ltr">
              {formatKWD(boqTotal)} · {coverage}٪
            </p>
          </div>
        )}
      </div>

      {/* ب+ج — بطاقة «BOQ المرتبط»: هوية الأصل ومقارنة الفروق (docs/boq-doc-design.md §9) */}
      <BoqLinkCard contractId={contractId} />

      {/* ①½ ز3 — خط زمن حالة BOQ: منتقي «افتح كما كان في…» + شريط الأحداث (docs/boq-state-timeline-design.md §5) */}
      <Card className="p-3">
        <div className="flex flex-wrap items-center gap-2">
          <History className="size-4 text-muted-foreground" aria-hidden />
          <span className="text-sm font-bold">خط زمن الحالة</span>
          {historical ? (
            <>
              <Badge variant="warn" className="text-[11px]">وضع تاريخي — قراءة فقط</Badge>
              <Badge variant="outline" className="text-[11px] tabular-nums" dir="ltr">{asOf}</Badge>
              <Button
                size="sm"
                variant="outline"
                className="h-8"
                onClick={() => {
                  setAsOf(null);
                  setAsOfDraft("");
                }}
              >
                <RotateCcw className="size-3.5" />
                العودة إلى الحاضر
              </Button>
            </>
          ) : (
            <div className="flex items-center gap-1.5">
              <Input
                type="date"
                className="h-8 w-40"
                value={asOfDraft}
                max={todayStr()}
                aria-label="افتح كما كان في تاريخ"
                onChange={(e) => setAsOfDraft(e.target.value)}
              />
              <Button
                size="sm"
                variant="outline"
                className="h-8"
                disabled={!asOfDraft}
                onClick={() => setAsOf(asOfDraft)}
              >
                افتح كما كان في…
              </Button>
            </div>
          )}
        </div>
        {events.length > 0 && (
          <>
            {/* سطح المكتب: شريط أفقي — نقطة لكل حدث، الضغط يقفز إلى حالته عند ذلك التاريخ */}
            <div className="mt-3 hidden gap-1.5 overflow-x-auto pb-1 md:flex" role="list" aria-label="أحداث خط زمن حالة البنود">
              {events.map((ev, i) => {
                const active = ev.date === asOf;
                return (
                  <button
                    key={i}
                    type="button"
                    onClick={() => {
                      setAsOf(ev.date);
                      setAsOfDraft(ev.date);
                    }}
                    title={`${ev.kind} — ${ev.label}`}
                    aria-label={`${ev.kind} في ${ev.date}`}
                    className={`flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] transition-colors ${
                      active ? "border-primary bg-primary/10 font-bold" : "border-border hover:bg-muted/60"
                    }`}
                  >
                    <span aria-hidden>{TIMELINE_ICONS[ev.kind] ?? "•"}</span>
                    <span className="tabular-nums" dir="ltr">{ev.date.slice(5)}</span>
                    <span className="text-muted-foreground">{ev.kind}</span>
                  </button>
                );
              })}
            </div>
            {/* الجوال: قائمة منسدلة بأحداث خط الزمن */}
            <details className="mt-3 md:hidden">
              <summary className="cursor-pointer text-xs font-medium text-muted-foreground">
                أحداث خط الزمن ({events.length})
              </summary>
              <div className="mt-2 space-y-1">
                {events.map((ev, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => {
                      setAsOf(ev.date);
                      setAsOfDraft(ev.date);
                    }}
                    className={`flex w-full items-center gap-2 rounded-md border p-2 text-start text-xs hover:bg-muted/60 ${
                      ev.date === asOf ? "border-primary bg-primary/10" : ""
                    }`}
                  >
                    <span aria-hidden>{TIMELINE_ICONS[ev.kind] ?? "•"}</span>
                    <span className="shrink-0 tabular-nums text-muted-foreground" dir="ltr">{ev.date}</span>
                    <span className="shrink-0 font-bold">{ev.kind}</span>
                    <span className="min-w-0 flex-1 truncate text-muted-foreground">{ev.label}</span>
                  </button>
                ))}
              </div>
            </details>
          </>
        )}
        {/* المستخلصات عند التاريخ التاريخي — دور كل مستخلص + شارة «ساق» (من أغلقته اعتمادات أحدث) */}
        {historical && (stateQuery.data?.invoices.length ?? 0) > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t pt-2">
            <span className="text-xs text-muted-foreground">المستخلصات عند {asOf}:</span>
            {stateQuery.data!.invoices.map((inv) => (
              <Badge key={inv.id} variant={inv.sakat ? "warn" : inv.role === "سابق" ? "success" : "outline"} className="gap-1 text-[11px]">
                <span dir="ltr" className="tabular-nums">{inv.invoiceNumber}</span>
                {inv.role === "سابق" && <span>سابق</span>}
                {inv.role === "حالي" && <span>{inv.sakat ? "ساق" : "حالي"}</span>}
                {inv.role === "لاحق" && <span>لاحق</span>}
              </Badge>
            ))}
          </div>
        )}
      </Card>

      {/* ② جدول البنود — استيراد من ملف BOQ أو إضافة يدوية (سطر «بنود: N» كالمكتبي 1232) */}
      <Card className="p-4">
        <CardHeader className="p-0 pb-2">
          <CardTitle className="flex flex-wrap items-center justify-between gap-2 text-base">
            <span>بنود الكميات · بنود: {boq.length}</span>
            {manager && !historical && (
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" variant="outline" className="h-9 gap-1.5" onClick={onImportBoq}>
                  <Upload className="size-4" />
                  استيراد ملف BOQ
                </Button>
                <Button size="sm" className="h-9 gap-1.5" onClick={onAddBoq}>
                  <Plus className="size-4" />
                  إضافة بند
                </Button>
              </div>
            )}
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {boqLoading ? (
            <div className="space-y-2">
              {Array.from({ length: 3 }).map((_, i) => (
                <Skeleton key={i} className="h-10 rounded-lg" />
              ))}
            </div>
          ) : boq.length === 0 ? (
            <div className="space-y-2 p-4 text-center">
              <p className="text-sm font-medium">لا بنود كميات على هذا العقد بعد.</p>
              <p className="text-xs text-muted-foreground">
                ابدأ باستيراد ملف BOQ من الإكسل (يتعرف على الأقسام وبنوده آليًا) أو أضف بندًا يدويًا —
                كله من الأزرار أعلاه{manager ? "" : " (تُتاح للمدير)"}.
              </p>
            </div>
          ) : (
            <>
              {/* سطح المكتب: الجدول الكامل — يخفى في الجوال لصالح البطاقات */}
              <Card className="hidden overflow-hidden md:block">
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-24">رقم البند</TableHead>
                      <TableHead className="min-w-40">الوصف</TableHead>
                      <TableHead className="w-28">القسم</TableHead>
                      <TableHead className="w-36 text-center">النافذة المخططة</TableHead>
                      <TableHead className="w-20 text-center">الكمية</TableHead>
                      <TableHead className="w-20 text-center">مخطط</TableHead>
                      <TableHead className="w-20 text-center">الوحدة</TableHead>
                      <TableHead className="w-28 text-end">سعر الوحدة</TableHead>
                      <TableHead className="w-28 text-end">الإجمالي</TableHead>
                      {/* ق3 — الباطن/الهامش المشتقان (عرض حي حصراً — التاريخي قراءة محرك الحالة بلا باطن) */}
                      {!historical && (
                        <>
                          <TableHead className="w-24 text-end">سعر الباطن</TableHead>
                          <TableHead className="w-20 text-center">الهامش</TableHead>
                        </>
                      )}
                      {showStateCols && (
                        <>
                          <TableHead className="w-16 text-center">سابق</TableHead>
                          <TableHead className="w-16 text-center">حالي</TableHead>
                          <TableHead className="w-16 text-center">النسبة</TableHead>
                        </>
                      )}
                      {manager && !historical && <TableHead className="w-16 text-center">حذف</TableHead>}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.map((it) => (
                      <TableRow key={it.id}>
                        <TableCell className="tabular-nums text-muted-foreground" dir="ltr">{it.itemNo || "—"}</TableCell>
                        <TableCell>
                          <div className="font-medium">{it.description}</div>
                          {/* سيناريو المالك 2026-11 — شارات مراحل البند (الأساسية أولًا) + محرر الربط */}
                          {(it.stageLinks?.length ?? 0) > 0 ? (
                            <div className="mt-1 flex flex-wrap items-center gap-1">
                              {it.stageLinks!.map((st, i) => (
                                <Badge
                                  key={st.id}
                                  variant="outline"
                                  className={`text-[10px] ${i === 0 ? "border-primary/40 bg-primary/10 text-primary-ink" : "text-muted-foreground"}`}
                                  title={i === 0 ? "المرحلة الأساسية للبند" : "مرحلة إضافية مرتبطة بالبند"}
                                >
                                  <Layers className="me-0.5 size-2.5" aria-hidden />
                                  {st.name}
                                  {i === 0 && it.stageLinks!.length > 1 ? " ★" : ""}
                                </Badge>
                              ))}
                            </div>
                          ) : (
                            it.stageName && <div className="text-xs text-muted-foreground">المرحلة: {it.stageName}</div>
                          )}
                          {manager && !historical && stageOptions.length > 0 && (
                            <Button
                              variant="link"
                              size="sm"
                              className="h-5 px-0 text-[11px]"
                              onClick={() => {
                                setStageEditItem(it);
                                setStageEditIds((it.stageLinks ?? []).map((s) => s.id));
                              }}
                            >
                              ربط المراحل
                            </Button>
                          )}
                        </TableCell>
                        <TableCell>
                          {it.divisionName ? (
                            <Badge variant="outline" className="whitespace-nowrap text-[11px]">
                              <span className="tabular-nums me-1 opacity-70" dir="ltr">{it.divisionCode}</span>
                              {it.divisionName}
                            </Badge>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        <TableCell className="text-center">
                          {it.plannedStart && it.plannedFinish ? (
                            <button
                              type="button"
                              disabled={!manager || historical}
                              onClick={() => openWindowEdit(it)}
                              title={manager && !historical ? "تعديل النافذة المخططة" : undefined}
                              className={`text-xs tabular-nums text-muted-foreground ${manager && !historical ? "rounded-md underline decoration-dotted underline-offset-4 hover:text-primary" : "cursor-default"}`}
                              dir="ltr"
                            >
                              {it.plannedStart.slice(2)} ← {it.plannedFinish.slice(2)}
                            </button>
                          ) : manager && !historical ? (
                            <Button
                              variant="link"
                              size="sm"
                              className="h-6 px-1 text-[11px]"
                              onClick={() => openWindowEdit(it)}
                            >
                              تعيين نافذة
                            </Button>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        <TableCell className="text-center tabular-nums" dir="ltr">{Number(it.qty)}</TableCell>
                        <TableCell className="text-center tabular-nums" dir="ltr">{Number(it.plannedQty || 0) || "—"}</TableCell>
                        <TableCell className="text-center">{it.unit || "—"}</TableCell>
                        <TableCell className="text-end tabular-nums" dir="ltr">{formatKWD(it.unitPrice)}</TableCell>
                        <TableCell className="text-end font-bold tabular-nums" dir="ltr">{formatKWD(it.amount)}</TableCell>
                        {/* ق3 — سعر الباطن المشتق (متوسط مرجح بالكمية) + الهامش — السالب يظهر سالباً (فجوة باتجاهين) */}
                        {!historical && (
                          <>
                            <TableCell className="text-end tabular-nums" dir="ltr">
                              {it.subUnitPrice !== null && it.subUnitPrice !== undefined ? (
                                formatKWD(it.subUnitPrice)
                              ) : (
                                <Badge variant="outline" className="text-[10px]" title="لا بند باطن مرتبط بهذا البند">
                                  غير مفوَّض للباطن
                                </Badge>
                              )}
                            </TableCell>
                            <TableCell className="text-center">
                              {it.marginPct !== null && it.marginPct !== undefined ? (
                                <span
                                  className={`text-xs font-bold tabular-nums ${it.marginPct < 0 ? "text-destructive" : ""}`}
                                  title={it.marginPct < 0 ? "هامش سالب — بيع تحت الباطن (فجوة باتجاهين)" : "الهامش = (سعرنا − الباطن) ÷ سعرنا"}
                                  dir="ltr"
                                >
                                  {it.marginPct}٪
                                </span>
                              ) : (
                                <span className="text-muted-foreground">—</span>
                              )}
                            </TableCell>
                          </>
                        )}
                        {showStateCols && (
                          <>
                            <TableCell className="text-center font-bold tabular-nums" dir="ltr">{it.priorQty}</TableCell>
                            <TableCell className="text-center tabular-nums text-muted-foreground" dir="ltr">{it.currentQty}</TableCell>
                            <TableCell className="text-center">
                              <span
                                className={`text-xs font-bold tabular-nums ${it.totalPct > 100 ? "text-destructive" : ""}`}
                                title={it.totalPct > 100 ? "تنفيذ زائد — إشارة حقيقية لا تُخفى" : "النسبة الكلية (سابق + حالي) ÷ التعاقدي"}
                                dir="ltr"
                              >
                                {it.totalPct}٪
                              </span>
                            </TableCell>
                          </>
                        )}
                        {manager && !historical && (
                          <TableCell className="text-center">
                            <Button
                              variant="ghost"
                              size="icon"
                              className="size-8 text-destructive hover:text-destructive"
                              onClick={() => onDeleteBoq(it.id)}
                              aria-label="حذف البند"
                            >
                              <Trash2 className="size-4" />
                            </Button>
                          </TableCell>
                        )}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              </Card>
              {/* الجوال: بطاقة لكل بند — سابق/حالي/النسبة كاملة بلا تمرير أفقي */}
              <div className="space-y-2 md:hidden">
                {rows.map((it) => (
                  <Card key={it.id} className="p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {it.itemNo && (
                            <span className="text-xs tabular-nums text-muted-foreground" dir="ltr">{it.itemNo}</span>
                          )}
                          {it.divisionName && (
                            <Badge variant="outline" className="text-[10px]">{it.divisionName}</Badge>
                          )}
                        </div>
                        <div className="mt-0.5 text-sm font-medium leading-snug">{it.description}</div>
                      </div>
                      <div className="shrink-0 text-end text-sm font-bold tabular-nums" dir="ltr">{formatKWD(it.amount)}</div>
                    </div>
                    <div className="mt-2 grid grid-cols-4 gap-1.5 text-center text-xs">
                      <div className="rounded-md bg-muted/50 p-1.5">
                        <div className="text-[10px] text-muted-foreground">الكمية</div>
                        <div className="font-bold tabular-nums" dir="ltr">{Number(it.qty)}</div>
                      </div>
                      <div className="rounded-md bg-muted/50 p-1.5">
                        <div className="text-[10px] text-muted-foreground">سابق</div>
                        <div className="font-bold tabular-nums" dir="ltr">{it.priorQty}</div>
                      </div>
                      <div className="rounded-md bg-muted/50 p-1.5">
                        <div className="text-[10px] text-muted-foreground">حالي</div>
                        <div className="tabular-nums" dir="ltr">{it.currentQty}</div>
                      </div>
                      <div className="rounded-md bg-muted/50 p-1.5">
                        <div className="text-[10px] text-muted-foreground">النسبة</div>
                        <div className={`font-bold tabular-nums ${it.totalPct > 100 ? "text-destructive" : ""}`} dir="ltr">
                          {it.totalPct}٪
                        </div>
                      </div>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1 text-[11px] text-muted-foreground">
                      <span>{it.unit || "—"} · سعر {formatKWD(it.unitPrice)}</span>
                      {/* ق3 — سطر الباطن/الهامش بالبطاقة */}
                      {!historical && it.subUnitPrice != null && it.marginPct != null ? (
                        <span className={`tabular-nums ${it.marginPct < 0 ? "font-bold text-destructive" : ""}`} dir="ltr">
                          الباطن {formatKWD(it.subUnitPrice)} · الهامش {it.marginPct}٪
                        </span>
                      ) : !historical && it.notAssignedToSub ? (
                        <Badge variant="outline" className="text-[10px]">غير مفوَّض للباطن</Badge>
                      ) : null}
                      {it.plannedStart && it.plannedFinish ? (
                        <span dir="ltr" className="tabular-nums">{it.plannedStart.slice(2)} ← {it.plannedFinish.slice(2)}</span>
                      ) : it.stageName ? (
                        <span>المرحلة: {it.stageName}</span>
                      ) : null}
                    </div>
                  </Card>
                ))}
              </div>
              {/* ز3 — إجماليات الحالة: السابق المُجمَّد · الحالي قيد الإعداد · النسبة الكلية (§4) */}
              {showStateCols && stateQuery.data && (
                <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md border bg-muted/30 px-3 py-2 text-xs">
                  <span>
                    قيمة البنود الظاهرة: <b dir="ltr">{formatKWD(stateQuery.data.totals.contractAmount)}</b> {cur}
                  </span>
                  <span>
                    السابق (معتمد): <b dir="ltr">{formatKWD(stateQuery.data.totals.priorAmount)}</b> {cur}
                  </span>
                  <span>
                    الحالي قيد الإعداد: <b dir="ltr">{formatKWD(stateQuery.data.totals.currentAmount)}</b> {cur}
                  </span>
                  <span>
                    النسبة الكلية: <b dir="ltr">{stateQuery.data.totals.pct}٪</b>
                  </span>
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>

      {/* ③ البرنامج الزمني CPM — نوافذ الأقسام المخططة مقابل قيم BOQ (docs/schedule-import-design.md ب1) */}
      <ScheduleSection
        contractId={contractId}
        manager={manager}
        refreshKey={scheduleRefreshKey}
        onImportClick={onImportSchedule}
        onAuthError={(e) => onActionError(e, "تعذر قراءة البرنامج الزمني")}
      />

      {/* ④ التنفيذ الميداني — مقايسة مشتقة لحظيًا + سجل تنفيذ (بند NOVA 5 — docs/field-execution-design.md) */}
      <FieldExecutionSection contractId={contractId} manager={manager} cur={cur} onActionError={onActionError} />

      {/* سيناريو المالك 2026-11 — نافذة ربط البند بمرحلة أو أكثر (الأولى أساسية) */}
      <Dialog open={stageEditItem !== null} onOpenChange={(o) => !o && setStageEditItem(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>ربط البند بمراحل العمل</DialogTitle>
            <DialogDescription>
              اختر مرحلة أو أكثر — الأولى بالترتيب تصبح المرحلة الأساسية، وترتبط الدفعات والاستحقاقات بها.
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-64 space-y-1.5 overflow-y-auto rounded-md border p-2">
            {stageOptions.filter((s) => !s.isSkipped).map((s, i) => {
              const picked = stageEditIds.includes(s.id);
              return (
                <label key={s.id} className="flex items-center gap-2 rounded-md p-1.5 text-sm hover:bg-muted/60">
                  <Checkbox
                    checked={picked}
                    onCheckedChange={(c) =>
                      setStageEditIds((prev) => (c ? [...prev, s.id] : prev.filter((x) => x !== s.id)))
                    }
                  />
                  <span className="tabular-nums text-xs text-muted-foreground" dir="ltr">{i + 1}</span>
                  <span className="min-w-0 flex-1 truncate">{s.name}</span>
                  {picked && stageEditIds.indexOf(s.id) === 0 && (
                    <Badge className="bg-primary/15 text-[10px] text-primary-ink">أساسية</Badge>
                  )}
                </label>
              );
            })}
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" className="h-9" onClick={() => setStageEditItem(null)} disabled={saveStagesMutation.isPending}>
              إلغاء
            </Button>
            <Button className="h-9" onClick={() => saveStagesMutation.mutate()} disabled={saveStagesMutation.isPending}>
              {saveStagesMutation.isPending ? "جارٍ الحفظ…" : "حفظ الربط"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ج1 المتبقي — حوار تعيين النافذة المخططة للبند (docs/schedule-import-design.md §8.3) */}
      <Dialog open={windowEditItem !== null} onOpenChange={(o) => !o && setWindowEditItem(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>النافذة المخططة للبند</DialogTitle>
            <DialogDescription>
              تاريخا بدء ونهاية البند «{windowEditItem?.itemNo || windowEditItem?.description || ""}» —
              تُعبّئ آليًا من نافذة قسمه عند استيراد البرنامج الزمني، والتحرير هنا يدوي صريح فوقها.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2.5">
            {divisionWindow && (
              <button
                type="button"
                onClick={() => {
                  setWinStart(divisionWindow.start);
                  setWinFinish(divisionWindow.finish);
                }}
                className="flex w-full items-center justify-between gap-2 rounded-md border border-primary/40 bg-primary/5 px-3 py-2 text-xs hover:bg-primary/10"
              >
                <span>مطابقة قسمه ({divisionWindow.code})</span>
                <span dir="ltr" className="tabular-nums font-bold">
                  {divisionWindow.start.slice(2)} ← {divisionWindow.finish.slice(2)}
                </span>
              </button>
            )}
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label htmlFor="win-start">تاريخ البداية</Label>
                <Input
                  id="win-start"
                  type="date"
                  className="h-9"
                  value={winStart}
                  onChange={(e) => setWinStart(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="win-finish">تاريخ النهاية</Label>
                <Input
                  id="win-finish"
                  type="date"
                  className="h-9"
                  value={winFinish}
                  onChange={(e) => setWinFinish(e.target.value)}
                />
              </div>
            </div>
            {!winCheck.ok && <p className="text-xs text-destructive">{winCheck.error}</p>}
          </div>
          <DialogFooter className="gap-2">
            <Button
              variant="outline"
              className="h-9"
              onClick={() => {
                setWinStart("");
                setWinFinish("");
              }}
              disabled={saveWindowMutation.isPending}
            >
              إفراغ
            </Button>
            <Button variant="outline" className="h-9" onClick={() => setWindowEditItem(null)} disabled={saveWindowMutation.isPending}>
              إلغاء
            </Button>
            <Button
              className="h-9"
              onClick={() => saveWindowMutation.mutate()}
              disabled={saveWindowMutation.isPending || !winCheck.ok}
            >
              {saveWindowMutation.isPending ? "جارٍ الحفظ…" : "حفظ النافذة"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/**
 * FieldExecutionSection — قسم ⑥ «التنفيذ الميداني» (بند NOVA 5 — docs/field-execution-design.md):
 * مقايسة التنفيذ المشتقة لحظيًا من الصفوف (درس G9 — لا عدّاد مخزّن) + سجل آخر 15 تنفيذ +
 * نافذة تسجيل (تاريخ/كمية/موثق/GPS/صورة/ملاحظة). لا نافذة تعديل — التصحيح حذف وإعادة
 * إضافة (G3/G5) والعدادات تُشتق من جديد. الأزرار الحساسة للمدير كما أقسام بنود الكميات.
 */
function FieldExecutionSection({
  contractId,
  manager,
  cur,
  onActionError,
}: {
  contractId: number;
  manager: boolean;
  cur: string;
  onActionError: (e: unknown, title: string) => void;
}) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const takeoffQuery = useQuery<TakeoffResponse>({
    queryKey: ["contract", contractId, "takeoff"],
    queryFn: () => apiGet<TakeoffResponse>(`/api/contracts/${contractId}/takeoff`),
  });
  const t = takeoffQuery.data?.totals;

  // ===== نافذة تسجيل تنفيذ =====
  const [target, setTarget] = React.useState<TakeoffItemDTO | null>(null);
  const [form, setForm] = React.useState({ executionDate: "", qty: "", documented: false, gpsLat: "", gpsLng: "", note: "" });
  const [attFile, setAttFile] = React.useState<File | null>(null);
  const [attName, setAttName] = React.useState("");

  const openCreate = (it: TakeoffItemDTO) => {
    setTarget(it);
    setForm({ executionDate: new Date().toISOString().slice(0, 10), qty: "", documented: false, gpsLat: "", gpsLng: "", note: "" });
    setAttFile(null);
    setAttName("");
  };

  // التقاط الموقع من المتصفح — عند الرفض/الفشل تُدخل الإحداثيات يدويًا
  const captureGps = () => {
    if (!navigator.geolocation) {
      toast({ title: "تعذر تحديد الموقع — أدخل الإحداثيات يدويًا" });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => setForm((f) => ({ ...f, gpsLat: pos.coords.latitude.toFixed(6), gpsLng: pos.coords.longitude.toFixed(6) })),
      () => toast({ title: "تعذر تحديد الموقع — أدخل الإحداثيات يدويًا" }),
      { enableHighAccuracy: true, timeout: 8000 },
    );
  };

  const createMutation = useMutation<{ execution?: ExecutionLogDTO; stageQuantum?: StageQuantumDTO; becameComplete?: boolean }>({
    mutationFn: async (): Promise<{ execution?: ExecutionLogDTO; stageQuantum?: StageQuantumDTO; becameComplete?: boolean }> => {
      // الصورة تُرفع أولًا عبر مرفقات العقود القائمة (نمط ملف العميل) ثم يُربط معرفها بالسجل
      let attachmentId: number | undefined;
      if (attFile) {
        const b64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || "").replace(/^data:[^;]+;base64,/, ""));
          reader.onerror = () => reject(new ApiError("تعذر قراءة الصورة", 400));
          reader.readAsDataURL(attFile);
        });
        const up = await apiPost<{ attachment?: { id: number } }>("/api/attachments", {
          contractId,
          fileName: attFile.name,
          dataBase64: b64,
        });
        attachmentId = up.attachment?.id;
      }
      return apiPost(`/api/contracts/${contractId}/executions`, {
        boqItemId: target?.boqItemId,
        executionDate: form.executionDate,
        qty: Number(form.qty || 0),
        documented: form.documented,
        gpsLat: form.gpsLat.trim(),
        gpsLng: form.gpsLng.trim(),
        note: form.note.trim(),
        ...(attachmentId ? { attachmentId } : {}),
      });
    },
    onSuccess: (res: { execution?: ExecutionLogDTO; stageQuantum?: StageQuantumDTO; becameComplete?: boolean }) => {
      qc.invalidateQueries({ queryKey: ["contract", contractId, "takeoff"] });
      qc.invalidateQueries({ queryKey: ["contract", contractId, "forecast"] });
      // بند NOVA 6: إن كان هذا السجل هو الذي أكمّل مرحلته كمّيًا ⇒ إشعار مميز يربط التنفيذ بالاستحقاق
      if (res.becameComplete) {
        toast({
          title: "🎯 المرحلة اكتملت كمّيًا",
          description: "كل بنود المرحلة نُفذت بالكامل — جاهزة للإقفال من تبويب المتابعة (يُطلق استحقاق دفعاتها)",
        });
      } else {
        toast({ title: "تم تسجيل التنفيذ", description: "أُضيف السجل وتحدّثت عدادات المقايسة" });
      }
      setTarget(null);
    },
    onError: (e) => onActionError(e, "تعذر تسجيل التنفيذ"),
  });

  // ===== حذف سجل بنافذة تأكيد — الحذف آمن: العدادات تُشتق من الصفوف لحظيًا (G9) =====
  const [deleteRow, setDeleteRow] = React.useState<ExecutionLogDTO | null>(null);
  const deleteMutation = useMutation({
    mutationFn: (id: number) => apiDelete(`/api/contracts/${contractId}/executions?executionId=${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["contract", contractId, "takeoff"] });
      qc.invalidateQueries({ queryKey: ["contract", contractId, "forecast"] });
      toast({ title: "تم الحذف", description: "أُعيد احتساب عدادات المقايسة من الصفوف" });
      setDeleteRow(null);
    },
    onError: (e) => {
      setDeleteRow(null);
      onActionError(e, "تعذر حذف السجل");
    },
  });

  const items = takeoffQuery.data?.items ?? [];
  const executions = takeoffQuery.data?.executions ?? [];
  // الحالة الكمّية للمراحل (NOVA 6) — أسماء المراحل من صفوف المقايسة نفسها
  const stageQuantum = takeoffQuery.data?.stageQuantum ?? [];
  const stageNameById = new Map<number, string>();
  for (const r of items) if (r.stageId) stageNameById.set(r.stageId, r.stageName);

  return (
    <>
      <Card className="p-4">
        <CardHeader className="p-0 pb-2">
          <CardTitle className="flex flex-wrap items-center justify-between gap-2 text-base">
            <span>📐 التنفيذ الميداني</span>
            {t && (
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <Badge variant="outline" className="tabular-nums">التعاقدي {formatKWD(t.contractAmount)}</Badge>
                <Badge variant="outline" className="tabular-nums">التغييري {formatKWD(t.changeAmount)}</Badge>
                <Badge variant="outline" className="bg-status-done-bg tabular-nums text-status-done">
                  المنفذ {formatKWD(t.executedAmount)} ({t.progressPct}%)
                </Badge>
                <Badge variant="outline" className="tabular-nums" title="التنفيذ الذي وثّقه مهندس الموقع، وليس المستخلصات">الموثق ميدانيًا {formatKWD(t.documentedAmount)}</Badge>
                <Badge variant="outline" className="tabular-nums">المفوتر {formatKWD(t.invoicedAmount)}</Badge>
              </div>
            )}
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {takeoffQuery.isLoading ? (
            <Skeleton className="h-24 rounded-lg" />
          ) : items.length === 0 ? (
            <p className="p-2 text-center text-sm text-muted-foreground">
              لا بنود كميات على هذا العقد — أضف بنودًا أولًا لتسجيل التنفيذ عليها.
            </p>
          ) : (
            <Card className="overflow-hidden">
              {/* الحالة الكمّية للمراحل (NOVA 6) — مشتقة من نفس الصفوف: ✓ للمكتملة والنسبة للناقصة */}
              {stageQuantum.length > 0 && (
                <div className="flex flex-wrap gap-1.5 border-b bg-muted/30 px-3 py-2">
                  {stageQuantum.map((q) => {
                    const name = stageNameById.get(q.stageId) || `مرحلة #${q.stageId}`;
                    const tip = q.complete
                      ? `المرحلة «${name}» مكتملة كمّيًا — كل ${q.itemsCount} بند نُفذ بالكامل`
                      : `المرحلة «${name}» ناقصة (${q.executedPct}٪):\n${q.shortfall.map((s) => `• ${s.description}: ينقص ${s.remaining}`).join("\n")}`;
                    return (
                      <span
                        key={q.stageId}
                        title={tip}
                        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-bold ${
                          q.complete
                            ? "border-status-done/30 bg-status-done-bg text-status-done"
                            : "border-status-warn/30 bg-status-warn-bg text-status-warn"
                        }`}
                      >
                        {q.complete ? "✓" : "⏳"} {name} · {q.itemsCount} بند ·{" "}
                        <span className="tabular-nums" dir="ltr">
                          {q.executedPct}%
                        </span>
                      </span>
                    );
                  })}
                </div>
              )}
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="min-w-40">البند</TableHead>
                      <TableHead className="w-16 text-center">الوحدة</TableHead>
                      <TableHead className="w-20 text-center">التعاقدي</TableHead>
                      <TableHead className="w-20 text-center">مخطط</TableHead>
                      <TableHead className="w-20 text-center">تغييري</TableHead>
                      <TableHead className="w-32 text-center">منفذ</TableHead>
                      <TableHead className="w-20 text-center">الموثق</TableHead>
                      <TableHead className="w-20 text-center">مفوتر</TableHead>
                      {manager && <TableHead className="w-20 text-center">تسجيل</TableHead>}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {items.map((r) => (
                      <TableRow key={r.boqItemId}>
                        <TableCell>
                          <div className="font-medium">{r.description}</div>
                          {r.stageName && <div className="text-xs text-muted-foreground">المرحلة: {r.stageName}</div>}
                        </TableCell>
                        <TableCell className="text-center">{r.unit || "—"}</TableCell>
                        <TableCell className="text-center tabular-nums" dir="ltr">{r.contractQty}</TableCell>
                        <TableCell className="text-center tabular-nums" dir="ltr">{r.plannedQty || "—"}</TableCell>
                        <TableCell className="text-center tabular-nums" dir="ltr">{r.changeQty || "—"}</TableCell>
                        <TableCell>
                          <div className="flex items-center justify-center gap-1.5">
                            <span className="tabular-nums" dir="ltr">{r.executedQty || "—"}</span>
                            <div className="h-1.5 w-14 overflow-hidden rounded-full bg-muted">
                              <div className="h-full bg-status-done-bg" style={{ width: `${Math.max(0, Math.min(100, r.progressPct))}%` }} />
                            </div>
                            <span className="text-[10px] tabular-nums text-muted-foreground" dir="ltr">{r.progressPct}%</span>
                          </div>
                        </TableCell>
                        <TableCell className="text-center tabular-nums" dir="ltr">{r.documentedQty || "—"}</TableCell>
                        {/* ز1 — عداد المفوتر بالبند: Σ كميات أسطر فواتير العميل المرتبطة بالبند */}
                        <TableCell className={`text-center tabular-nums ${r.invoicedQty ? "font-bold text-primary-ink" : ""}`} dir="ltr">
                          {r.invoicedQty || "—"}
                        </TableCell>
                        {manager && (
                          <TableCell className="text-center">
                            <Button size="sm" variant="outline" className="h-8 gap-1" onClick={() => openCreate(r)}>
                              <Plus className="size-3.5" />
                              تسجيل
                            </Button>
                          </TableCell>
                        )}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </Card>
          )}

          {/* سجل التنفيذ — آخر 15 سجلًا (الحذف يعيد اشتقاق العدادات آليًا — G9) */}
          <div className="space-y-1.5 pt-3">
            <p className="text-xs text-muted-foreground">
              آخر {executions.length} من سجلات التنفيذ — العدادات تُشتق من الصفوف لحظيًا، وحذف أي سجل يعيد الاحتساب آليًا.
            </p>
            {executions.length === 0 ? (
              <p className="text-center text-xs text-muted-foreground">لا سجلات تنفيذ بعد.</p>
            ) : (
              <div className="max-h-72 space-y-1.5 overflow-y-auto pe-1">
                {executions.map((e) => (
                  <div key={e.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/30 px-2.5 py-1.5 text-xs">
                    <div className="min-w-0">
                      <p className="truncate font-bold">
                        <span className="tabular-nums" dir="ltr">{e.executionDate}</span>
                        {" · "}
                        {e.description}
                        {" — "}
                        <span className="tabular-nums" dir="ltr">{e.qty}</span> {e.unit || ""}
                        {e.documented && <Badge className="ms-1 bg-status-done-bg text-status-done">موثق</Badge>}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {e.note ? e.note : "بلا ملاحظة"} · بواسطة {e.createdBy || "—"}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {e.gpsLat && e.gpsLng && (
                        <a
                          href={`https://maps.google.com/?q=${e.gpsLat},${e.gpsLng}`}
                          target="_blank"
                          rel="noreferrer"
                          className="text-primary-ink hover:underline"
                        >
                          📍 الموقع
                        </a>
                      )}
                      {e.attachmentId && (
                        <a
                          href={`/api/attachments?id=${e.attachmentId}&download=1`}
                          target="_blank"
                          rel="noreferrer"
                          className="text-primary-ink hover:underline"
                        >
                          {e.attachmentName || "صورة"}
                        </a>
                      )}
                      {manager && (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-7 text-destructive hover:text-destructive"
                          onClick={() => setDeleteRow(e)}
                          aria-label="حذف السجل"
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* نافذة تسجيل تنفيذ ميداني — سجل جديد يغذي المقايسة المشتقة فورًا */}
      <Dialog open={!!target} onOpenChange={(v) => !v && setTarget(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>تسجيل تنفيذ ميداني</DialogTitle>
            <DialogDescription>
              سجل كمّي ميداني يغذي عدادات المقايسة المشتقة — الحذف/التعديل آمن لأن الاحتساب من الصفوف دائمًا.
            </DialogDescription>
          </DialogHeader>
          <p className="rounded-lg bg-muted/60 px-3 py-2 text-sm">
            البند: <span className="font-bold">{target?.description}</span>
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>التاريخ *</Label>
              <Input type="date" value={form.executionDate} onChange={(e) => setForm((f) => ({ ...f, executionDate: e.target.value }))} />
            </div>
            <div className="space-y-1.5">
              <Label>الكمية *</Label>
              <Input
                type="number"
                min="0"
                step="any"
                dir="ltr"
                className="tabular-nums"
                value={form.qty}
                onChange={(e) => setForm((f) => ({ ...f, qty: e.target.value }))}
              />
            </div>
            <div className="flex items-center gap-2 sm:col-span-2">
              <Switch id="fx-documented" checked={form.documented} onCheckedChange={(v) => setForm((f) => ({ ...f, documented: v }))} />
              <Label htmlFor="fx-documented">موثق من مهندس الموقع</Label>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label>الموقع (GPS)</Label>
              <div className="flex items-center gap-2">
                <Input
                  className="h-9"
                  dir="ltr"
                  placeholder="lat"
                  aria-label="خط العرض"
                  value={form.gpsLat}
                  onChange={(e) => setForm((f) => ({ ...f, gpsLat: e.target.value }))}
                />
                <Input
                  className="h-9"
                  dir="ltr"
                  placeholder="lng"
                  aria-label="خط الطول"
                  value={form.gpsLng}
                  onChange={(e) => setForm((f) => ({ ...f, gpsLng: e.target.value }))}
                />
                <Button type="button" variant="outline" size="sm" className="h-9 shrink-0 gap-1" onClick={captureGps}>
                  📍 التقاط الموقع
                </Button>
              </div>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="fx-photo">صورة الموقع (اختياري)</Label>
              <Input
                id="fx-photo"
                type="file"
                accept="image/*"
                className="h-9"
                onChange={(e) => {
                  setAttFile(e.target.files?.[0] ?? null);
                  setAttName(e.target.files?.[0]?.name ?? "");
                }}
              />
              {attName && <p className="text-[11px] text-muted-foreground">الصورة المختارة: {attName}</p>}
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label>ملاحظة</Label>
              <Input value={form.note} onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))} placeholder="اختياري" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTarget(null)} disabled={createMutation.isPending}>
              تراجع
            </Button>
            <Button
              onClick={() => createMutation.mutate()}
              disabled={createMutation.isPending || !form.executionDate || !(Number(form.qty) > 0)}
            >
              {createMutation.isPending && <Loader2 className="size-4 animate-spin" />}
              تسجيل
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* تأكيد حذف سجل تنفيذ */}
      <AlertDialog open={!!deleteRow} onOpenChange={(v) => !v && setDeleteRow(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>حذف سجل التنفيذ؟</AlertDialogTitle>
            <AlertDialogDescription>
              سيُحذف سجل {deleteRow?.executionDate} — {deleteRow?.description} ({deleteRow?.qty}). العدادات تُشتق من الصفوف فتعود لحظيًا بعد الحذف.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="h-9">إلغاء</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (deleteRow) deleteMutation.mutate(deleteRow.id);
              }}
            >
              حذف
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function FinCard({
  icon: Icon,
  label,
  value,
  hint,
  tone,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
  hint?: string;
  tone?: string;
}) {
  return (
    <Card className="gap-1 p-4">
      <div className="flex items-center justify-between">
        <span className="text-xs text-muted-foreground">{label}</span>
        <Icon className="size-4 text-primary-ink/70" />
      </div>
      <div className={`text-lg font-bold tabular-nums ${tone || ""}`} dir="ltr">
        {value}
      </div>
      {hint && <div className="text-[10px] text-muted-foreground">{hint}</div>}
    </Card>
  );
}

function SumRow({ label, value, tone, tooltip }: { label: string; value: string; tone?: string; tooltip?: string }) {
  return (
    <div className="flex items-center justify-between gap-3 py-0.5 text-sm" title={tooltip}>
      <span className="text-muted-foreground">{label}</span>
      <span className={`font-bold tabular-nums ${tone || ""}`} dir="auto">
        {value || "—"}
      </span>
    </div>
  );
}

function DetailSkeleton() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-28 rounded-xl" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-20 rounded-xl" />
        ))}
      </div>
      <Skeleton className="h-10 rounded-lg" />
      <Skeleton className="h-64 rounded-xl" />
      <div className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" />
        جارٍ تحميل العقد…
      </div>
    </div>
  );
}

/**
 * ReadyIpcBlock — جسر الإنجاز إلى الفوترة (docs/revisions-ipc-design.md §2.4 — بند 2 من خريطة NOVA):
 * سطور خطة السداد المُثارة بإغلاق مرحلة وبلا فاتورة نشطة — لكل سطر زر «جهّز مستخلصًا»
 * يفتح نافذة مملوءة مسبقًا (وصف/مبلغ/تواريخ) والإصدار فعل صريح ينشر قيده الآلي —
 * لا فاتورة آلية إطلاقًا (نمط د9 في الصيانة حرفيًا).
 */
function ReadyIpcBlock({
  items,
  cur,
  customerId,
  contractId,
  onIssued,
  onActionError,
}: {
  items: ReadyIpcItem[];
  cur: string;
  customerId: number;
  contractId: number;
  onIssued: () => void;
  onActionError: (e: unknown, title: string) => void;
}) {
  const { toast } = useToast();
  const [target, setTarget] = React.useState<ReadyIpcItem | null>(null);
  const [form, setForm] = React.useState({ invoiceDate: "", dueDate: "", description: "", amount: "", notes: "" });

  const openIssue = (it: ReadyIpcItem) => {
    setTarget(it);
    setForm({
      invoiceDate: new Date().toISOString().slice(0, 10),
      dueDate: it.dueDate || new Date().toISOString().slice(0, 10),
      description: `مستخلص إنجاز — ${it.title} (${it.stageName})`,
      amount: String(it.amount),
      notes: "",
    });
  };

  const issueMutation = useMutation({
    mutationFn: (v: typeof form) =>
      apiPost<{ invoice?: { invoiceNumber?: string; entryNo?: number } }>("/api/invoices", {
        customerId,
        contractId,
        paymentId: target?.lineId,
        invoiceDate: v.invoiceDate,
        dueDate: v.dueDate,
        description: v.description,
        notes: v.notes,
        items: [{ description: v.description || "مستخلص إنجاز مرحلة", quantity: 1, unitPrice: Number(v.amount) || 0, discountPct: 0 }],
      }),
    onSuccess: (res) => {
      setTarget(null);
      onIssued();
      toast({
        title: "صدر مستخلص الإنجاز",
        description: `${res.invoice?.invoiceNumber ?? ""} — قيد آلي #${res.invoice?.entryNo ?? ""} (مدين ذمم / دائن إيراد)`,
      });
    },
    onError: (e) => onActionError(e, "تعذر إصدار المستخلص"),
  });

  const amountN = Number(form.amount.replace(/,/g, "")) || 0;
  const money = (n: number) => moneyWithCurrency(n, cur);

  return (
    <>
      <Card className="border-status-warn/40 bg-status-warn-bg/40">
        <CardHeader className="p-4 pb-1">
          <CardTitle className="flex items-center gap-2 text-sm text-status-warn">
            <FileText className="size-4" />
            جاهز للمستخلص — مراحل أُنجزت ولم تُفوتر ({items.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 p-4 pt-1">
          <p className="text-xs text-muted-foreground">
            سطور خطة السداد التي أثارها إغلاق مرحلتها — جهّز مستخلصها بضغطة، والإصدار يبقى فعلًا صريحًا بقيد آلي.
          </p>
          {items.map((it) => (
            <div key={it.lineId} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-background p-2.5">
              <div className="min-w-0">
                <p className="truncate text-sm font-bold">{it.title}</p>
                <p className="text-[11px] tabular-nums text-muted-foreground">
                  مرحلة «{it.stageName}» · أُنجزت {it.finishDate} · مستحق {it.dueDate || "—"}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <span className="text-sm font-bold tabular-nums text-status-warn">{money(it.amount)}</span>
                <Button size="sm" className="h-8 gap-1" onClick={() => openIssue(it)}>
                  <FileText className="size-3.5" />
                  جهّز مستخلصًا
                </Button>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      {/* نافذة إصدار المستخلص — مملوءة مسبقًا وقابلة للتعديل قبل الإصدار الصريح */}
      <Dialog open={!!target} onOpenChange={(v) => !v && setTarget(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>إصدار مستخلص إنجاز</DialogTitle>
            <DialogDescription>
              مملوء من الدفعة المُثارة — عدّل ما يلزم ثم أصدر. الإصدار ينشر القيد الآلي (مدين ذمم العملاء / دائن إيراد العقود).
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>تاريخ الفاتورة *</Label>
              <Input type="date" value={form.invoiceDate} onChange={(e) => setForm((f) => ({ ...f, invoiceDate: e.target.value }))} />
            </div>
            <div className="space-y-1.5">
              <Label>تاريخ الاستحقاق</Label>
              <Input type="date" value={form.dueDate} onChange={(e) => setForm((f) => ({ ...f, dueDate: e.target.value }))} />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label>الوصف *</Label>
              <Input value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} />
            </div>
            <div className="space-y-1.5">
              <Label>المبلغ ({cur}) *</Label>
              <Input
                value={form.amount}
                onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))}
                inputMode="decimal"
                dir="ltr"
                className="tabular-nums"
              />
            </div>
            <div className="space-y-1.5">
              <Label>ملاحظات</Label>
              <Input value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} placeholder="اختياري" />
            </div>
          </div>
          <p className="text-[11px] text-muted-foreground">
            السقف محروس: صافي المستخلص ≤ المتبقي من قيمة العقد — وربط الدفعة يمنع تكرار فوترتها.
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTarget(null)} disabled={issueMutation.isPending}>
              تراجع
            </Button>
            <Button
              onClick={() => issueMutation.mutate(form)}
              disabled={issueMutation.isPending || !form.invoiceDate || !form.description.trim() || amountN <= 0}
            >
              {issueMutation.isPending && <Loader2 className="size-4 animate-spin" />}
              إصدار الفاتورة
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
