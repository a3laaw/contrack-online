"use client";

/**
 * صفحة السند — تحويل VoucherDialog (نافذة) إلى صفحة كاملة بنفس منطق الأعمال حرفيًا:
 * سند قبض/صرف/تحويل/إرجاع عهدة/خصم راتب + جدول «الربط بالدفعات» + شريط إجراءات سفلي.
 * لا مسار جديد — تُعرض داخل VouchersView مباشرة.
 */

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, BadgeCheck, Banknote, Loader2, Wand2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { ApiError, apiGet, apiPost } from "./api";
import { errMessage, isManagerRole } from "./contrack-types";
import { contractingEnabledPerms } from "./nav-perms";
import { SearchableSelect } from "./SearchableSelect";
import { round3 } from "@/lib/format";
import type {
  AccountDTO,
  ChartAccountsResponse,
  ContractsResponse,
  CustomerContractRow,
  CustomerDetailResponse,
  EmployeesApiResponse,
  PaymentLinkResponse,
  PaymentLinkValidateResult,
  PaymentMethodDTO,
  PayLinkLine,
  PaymentMethodsResponse,
  SubContractDetailResponse,
  SubContractsResponse,
  User,
  VoucherItem,
  VoucherType,
} from "./contrack-types";
import { VOUCHER_TYPE_LABEL } from "./contrack-types";
import { formatKWD } from "@/lib/format";

export interface VoucherPagePreset {
  vtype?: VoucherType;
  contractId?: number;
  contractNumber?: string;
  customerId?: number;
  customerName?: string;
  subContractId?: number;
  subLabel?: string;
  /** فتح قسم «باطن» ضمن الصرف معبأً مسبقًا */
  subMode?: boolean;
}

export interface VoucherPageProps {
  user: User;
  onAuthError: () => void;
  /** الوضع المبدئي من القائمة: سندات القبض / سندات الصرف (يحدد النوع الافتراضي) */
  mode?: "receipt" | "payment";
  /** تهيئة مسبقة (مصروف على باطن/عقد/عميل) — نفس عقد VoucherDialog */
  preset?: VoucherPagePreset;
  /** سند قيد التعديل — منطق التعديل غير موجود في VoucherDialog الأصلي (إنشاء فقط)، يُستخدم للعنوان */
  editing?: VoucherItem | null;
  onSaved?: () => void;
  onCancel?: () => void;
}

type PayKind = "expense" | "custody" | "subcontract" | "partner" | "supplier";

/** (جولة 6 — P1-4) مورد مع رصيده المستحق من /api/vouchers/supplier-balance */
interface SupplierBalanceRow {
  id: number;
  name: string;
  supplierCode: string;
  active: boolean;
  balance: number;
}

const VOUCHER_TYPES: VoucherType[] = ["receipt", "payment", "transfer", "custody_return", "salary_deduction"];
const ACCOUNT_OPTIONS = ["صندوق", "بنك"];

function todayStr(): string {
  return new Date().toISOString().slice(0, 10);
}

/** الرسوم البنكية المتوقعة من طريقة الدفع (حساب محلي توضيحي — الخلفي هو المرجع) */
function localBankFee(method: PaymentMethodDTO | null, amount: number): number {
  if (!method || amount <= 0) return 0;
  if (method.feeType === "percent") return round3((amount * Number(method.feeValue || 0)) / 100);
  if (method.feeType === "amount") return round3(Number(method.feeValue || 0));
  return 0;
}

export function VoucherPage({ user, onAuthError, mode, editing, preset, onSaved, onCancel }: VoucherPageProps) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const manager = isManagerRole(user.role);
  // Preserve the existing entitled Maintenance / explicit contract receipt workflows.
  const showReceiptContract = contractingEnabledPerms(user.modules)
    || user.modules?.includes("maintenance") === true
    || user.contractingArchive === true || Boolean(preset?.contractId);

  const [vtype, setVtype] = React.useState<VoucherType>(preset?.vtype ?? mode ?? "receipt");
  const [payKind, setPayKind] = React.useState<PayKind>(preset?.subMode ? "subcontract" : "expense");
  // (جولة 6 — P1-4) سند صرف لمورد
  const [supplierId, setSupplierId] = React.useState<string>("none");

  // حقول مشتركة
  const [amount, setAmount] = React.useState("");
  const [vdate, setVdate] = React.useState(todayStr());
  const [description, setDescription] = React.useState("");
  const [methodId, setMethodId] = React.useState("");
  const [chequeDueDate, setChequeDueDate] = React.useState("");
  // جولة 12 — 12-1: بيانات الشيك (الرقم والبنك المسحوب عليه)
  const [chequeNumber, setChequeNumber] = React.useState("");
  const [chequeBankName, setChequeBankName] = React.useState("");

  // قبض
  const [customerId, setCustomerId] = React.useState<string>(preset?.customerId ? String(preset.customerId) : "none");
  const [contractId, setContractId] = React.useState<string>(preset?.contractId ? String(preset.contractId) : "none");
  const [links, setLinks] = React.useState<{ lineId: number; amount: string }[]>([]);
  const [overpay, setOverpay] = React.useState<{ message: string; remaining: number } | null>(null);

  // صرف — مصروف
  const [expParent, setExpParent] = React.useState("none");
  const [expChild, setExpChild] = React.useState("none");
  const [expAccountText, setExpAccountText] = React.useState("");
  const [expCustomerId, setExpCustomerId] = React.useState("none");
  const [expContractId, setExpContractId] = React.useState("none");

  // صرف — عهدة / إرجاع عهدة
  const [custodyAccountId, setCustodyAccountId] = React.useState("none");
  const [custodyText, setCustodyText] = React.useState("");

  // صرف — باطن
  const [subCustomerId, setSubCustomerId] = React.useState("none");
  const [subContractId, setSubContractId] = React.useState(preset?.subContractId ? String(preset.subContractId) : "");
  const [subCapRemaining, setSubCapRemaining] = React.useState<number | null>(null);

  // صرف — شريك
  const [partnerName, setPartnerName] = React.useState("");

  // تحويل
  const [fromAccount, setFromAccount] = React.useState("");
  const [toAccount, setToAccount] = React.useState("");

  // خصم راتب
  const [employeeId, setEmployeeId] = React.useState("none");
  const [employeeText, setEmployeeText] = React.useState("");

  // ===== استعلامات مرجعية =====
  const methodsQuery = useQuery<PaymentMethodsResponse>({
    queryKey: ["payment-methods"],
    queryFn: () => apiGet<PaymentMethodsResponse>("/api/payment-methods"),
  });
  // (إصلاح م1-الجولة الثانية): لا نترك المستخدم بلا طريقة اختيار — إن كان جدول
  // طرق الدفع فارغًا نعرض احتياطيًا نقدية/بنك (ترحيلهما صندوق/بنك حسب الاسم).
  const FALLBACK_METHODS: PaymentMethodDTO[] = [
    { id: -1, name: "نقدية", feeType: "amount", feeValue: 0, isActive: true },
    { id: -2, name: "بنك", feeType: "amount", feeValue: 0, isActive: true },
  ];
  const methods = methodsQuery.data?.methods?.length ? methodsQuery.data.methods : FALLBACK_METHODS;
  const selectedMethod: PaymentMethodDTO | null = methods.find((m) => String(m.id) === methodId) ?? null;
  const isCheque = (selectedMethod?.name || "").includes("شيك");

  const customersQuery = useQuery<{ customers: { id: number; name: string }[] }>({
    queryKey: ["customers", ""],
    queryFn: () => apiGet<{ customers: { id: number; name: string }[] }>("/api/customers"),
    enabled: vtype === "receipt" || (vtype === "payment" && payKind === "expense") || (vtype === "payment" && payKind === "subcontract"),
  });

  const contractsQuery = useQuery<ContractsResponse>({
    queryKey: ["contracts", "", ""],
    queryFn: () => apiGet<ContractsResponse>("/api/contracts"),
    enabled: (vtype === "receipt" && showReceiptContract) || (vtype === "payment" && payKind === "subcontract") || (vtype === "payment" && payKind === "expense"),
  });

  const custContractsQuery = useQuery<CustomerDetailResponse>({
    queryKey: ["customer", customerId],
    queryFn: () => apiGet<CustomerDetailResponse>(`/api/customers/${customerId}`),
    enabled: vtype === "receipt" && showReceiptContract && customerId !== "none",
  });

  // عقود العميل لسند الصرف ← باطن (تصفية «عقد العميل» حسب العميل المختار)
  const subCustContractsQuery = useQuery<CustomerDetailResponse>({
    queryKey: ["customer", subCustomerId],
    queryFn: () => apiGet<CustomerDetailResponse>(`/api/customers/${subCustomerId}`),
    enabled: vtype === "payment" && payKind === "subcontract" && subCustomerId !== "none",
  });

  const subContractsQuery = useQuery<SubContractsResponse>({
    queryKey: ["sub-contracts", "contract", contractId],
    // (إصلاح عطل M5-ج) منتقي السند يعرض عقود الباطن النشطة حصرًا للعقد المختار
    queryFn: () => apiGet<SubContractsResponse>(`/api/sub-contracts?contractId=${contractId}&status=${encodeURIComponent("نشط")}`),
    enabled: vtype === "payment" && payKind === "subcontract" && contractId !== "none" && contractId !== "",
  });

  const subDetailQuery = useQuery<SubContractDetailResponse>({
    queryKey: ["sub-contract", subContractId],
    queryFn: () => apiGet<SubContractDetailResponse>(`/api/sub-contracts/${subContractId}`),
    enabled: !!subContractId,
  });

  // دليل الحسابات الموحد (Task 105) — المصروفات والعُهد من الدليل نفسه؛
  // إن تعذّر التحميل ⇒ input نصي احتياطي كما كان
  const chartAccQuery = useQuery<ChartAccountsResponse>({
    queryKey: ["accounts"],
    queryFn: () => apiGet<ChartAccountsResponse>("/api/accounts"),
    enabled: vtype === "payment" || vtype === "custody_return",
    retry: false,
  });
  const chartAccounts: AccountDTO[] = chartAccQuery.data?.accounts ?? [];
  // حسابات الصرف ← مصروف: أوراق نشطة تستقبل القيود من نوع مصروف
  const expenseLeaves = chartAccounts.filter(
    (a) => a.isLeaf && a.isActive && a.allowPosting && a.type === "expense"
  );
  const expenseReady = chartAccQuery.isSuccess && expenseLeaves.length > 0;
  // واجهة الأب ← ابن من شجرة الدليل: الأب = ولي الورقة مباشرة (قد يتعدى مستويان في الدليل الموحد)
  const chartById = new Map(chartAccounts.map((a) => [a.id, a]));
  const expRoots = [...new Set(expenseLeaves.map((a) => a.parentId).filter((id): id is number => id != null))]
    .map((id) => chartById.get(id))
    .filter((a): a is AccountDTO => !!a && a.isActive);
  const expChildrenOf = (id: number) => expenseLeaves.filter((a) => a.parentId === id);
  // حسابات العُهد: عقد/أوراق بدور custody في الدليل الموحد
  const custodyAccountsList = chartAccounts.filter((a) => a.isActive && a.accountRole === "custody");

  // (جولة 9 — R9-b) حسم حساب المصروف المختار — نفس منطق الحفظ حرفيًا (ابن ← أب ورقة قابل
  // للنشر ← نص محسوم بالدليل) — يُستخدم لتحذير «مصروف بلا عقد» على حسابات الربحية حصرًا.
  const expResolvedAccount = (() => {
    if (vtype !== "payment" || payKind !== "expense") return null;
    const child = expChild !== "none" ? chartAccounts.find((a) => String(a.id) === expChild) : null;
    const parent = expParent !== "none" ? chartAccounts.find((a) => String(a.id) === expParent) : null;
    const parentPostable = Boolean(parent && parent.isLeaf && parent.allowPosting && parent.type === "expense");
    const textMatch = !child && !parent && expAccountText.trim()
      ? chartAccounts.find((a) => a.name === expAccountText.trim() || a.code === expAccountText.trim()) ?? null
      : null;
    return child ?? (parentPostable ? parent : null) ?? textMatch;
  })();
  // التحذير: مصروف على حساب يدخل الربحية (includeInProfitability ≠ false) بلا عقد مختار
  const expUnlinkedWarn =
    vtype === "payment" &&
    payKind === "expense" &&
    expContractId === "none" &&
    !!expResolvedAccount &&
    expResolvedAccount.includeInProfitability !== false;

  // (جولة 6 — P0-0) /api/employees يعيد كائنًا { employees, totals } لا مصفوفة —
  // القراءة القديمة كمصفوفة كانت تُسقط «eA.find is not a function» عند الحفظ
  // وتُخفي قائمة الموظفين، فلا يُرسل advanceEmployeeId أبدًا ولا يعمل حسم
  // أصل السلف 1140 (إصلاح الجولة 5 P0-3). النشطون حصرًا في القائمة المنسدلة.
  const employeesQuery = useQuery<EmployeesApiResponse>({
    queryKey: ["employees"],
    queryFn: () => apiGet<EmployeesApiResponse>("/api/employees"),
    enabled: vtype === "salary_deduction",
    retry: false,
  });
  const employees = (employeesQuery.data?.employees ?? []).filter((e) => e.active);

  // (جولة 6 — P1-4) الموردون مع أرصدتهم — مسار شاشة السندات (بلا صلاحية الشراء)
  const suppliersQuery = useQuery<{ suppliers: SupplierBalanceRow[] }>({
    queryKey: ["voucher-suppliers"],
    queryFn: () => apiGet<{ suppliers: SupplierBalanceRow[] }>("/api/vouchers/supplier-balance"),
    enabled: vtype === "payment" && payKind === "supplier",
    retry: false,
  });
  const supplierList = (suppliersQuery.data?.suppliers ?? []).filter((s) => s.active);
  const selectedSupplier = supplierList.find((s) => String(s.id) === supplierId) ?? null;

  // خطوط الربط بالدفعات (قبض على عقد)
  const contractIdNum = contractId !== "none" && contractId !== "" ? Number(contractId) : null;
  const payLinkQuery = useQuery<PaymentLinkResponse>({
    queryKey: ["payment-link", "receipt", contractIdNum],
    queryFn: () => apiGet<PaymentLinkResponse>(`/api/payment-link?contractId=${contractIdNum}&kind=receipt`),
    enabled: vtype === "receipt" && showReceiptContract && contractIdNum !== null,
    retry: false,
  });
  const payLines: PayLinkLine[] = payLinkQuery.data?.lines ?? [];
  const eligibleLines = payLines.filter((l) => l.eligible !== false && !l.gated);

  React.useEffect(() => {
    if (subDetailQuery.data?.item) setSubCapRemaining(subDetailQuery.data.item.capRemaining ?? subDetailQuery.data.item.remaining ?? null);
    else if (subContractsQuery.data && subContractId) {
      const row = subContractsQuery.data.items.find((i) => String(i.id) === subContractId);
      setSubCapRemaining(row ? row.remaining : null);
    }
  }, [subDetailQuery.data, subContractsQuery.data, subContractId]);

  // ===== الربط اليدوي =====
  const toggleLink = (lineId: number) => {
    setLinks((prev) => {
      if (prev.some((l) => l.lineId === lineId)) return prev.filter((l) => l.lineId !== lineId);
      return [...prev, { lineId, amount: "" }];
    });
  };
  const setLinkAmount = (lineId: number, amount: string) =>
    setLinks((prev) => prev.map((l) => (l.lineId === lineId ? { ...l, amount } : l)));
  const linksTotal = round3(
    links.reduce((s, l) => {
      const line = eligibleLines.find((x) => x.id === l.lineId);
      const a = Number(l.amount || 0);
      return s + (a > 0 ? a : Math.min(Number(amount || 0), line?.room ?? line?.remaining ?? 0));
    }, 0)
  );

  // ===== التوزيع التلقائي =====
  const autoDistribute = async () => {
    if (!contractIdNum || !(Number(amount) > 0)) {
      toast({ variant: "destructive", title: "أكمل المبلغ والعقد أولًا" });
      return;
    }
    try {
      const res = await apiPost<PaymentLinkValidateResult>("/api/payment-link", {
        action: "validate",
        contractId: contractIdNum,
        kind: "receipt",
        amount: Number(amount),
      });
      if (res.suggested && res.suggested.length > 0) {
        setLinks(res.suggested.map((s) => ({ lineId: s.lineId, amount: String(s.amount) })));
        // (إصلاح م6-أ) رسالة دقيقة: اسم كل دفعة + مبلغ ربطها + متبقيها بعده + الفائض دفعةً مقدمة
        const byId = new Map(eligibleLines.map((l) => [l.id, l]));
        const detail = res.suggested
          .map((s) => {
            const l = byId.get(s.lineId);
            if (!l) return null;
            const room = l.room ?? l.remaining;
            const after = Math.max(0, room - s.amount);
            return `${l.title}: ${formatKWD(s.amount)}${after > 0 ? ` — المتبقي بعده ${formatKWD(after)}` : " — كاملة"}`;
          })
          .filter(Boolean)
          .join(" · ");
        const advanceNote = (res.advance ?? 0) > 0 ? ` · الفائض يُسجل دفعةً مقدمة ${formatKWD(res.advance)}` : "";
        toast({
          title: "تم التوزيع التلقائي",
          description: `${detail}${advanceNote}` || res.message || "وُزّع المبلغ على الدفعات المستحقة",
        });
      } else {
        toast({ title: "لا توزيع مطلوب", description: res.message || "لا خطوط مستحقة قابلة للتوزيع — سيغطي السند الفائض كدفعة مقدمة" });
      }
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) onAuthError();
      toast({ variant: "destructive", title: "تعذر التوزيع", description: errMessage(e) });
    }
  };

  // ===== بناء جسم الطلب حسب النوع =====
  const buildBody = (): Record<string, unknown> => {
    const base: Record<string, unknown> = {
      vtype,
      vdate,
      amount: Number(amount || 0),
      description: description.trim(),
    };
    const method = selectedMethod?.name || "";
    if (method) base.method = method;
    if (isCheque && chequeDueDate) base.chequeDueDate = chequeDueDate;
    if (isCheque && chequeNumber.trim()) base.chequeNumber = chequeNumber.trim();
    if (isCheque && chequeBankName.trim()) base.chequeBankName = chequeBankName.trim();

    if (vtype === "receipt") {
      if (customerId !== "none") base.partyId = Number(customerId);
      base.partyType = customerId !== "none" ? "customer" : null;
      base.party = customerId !== "none" ? customersQuery.data?.customers.find((c) => String(c.id) === customerId)?.name : "";
      if (showReceiptContract && contractIdNum) base.contractId = contractIdNum;
      base.links = (showReceiptContract ? links : [])
        .map((l) => {
          const line = eligibleLines.find((x) => x.id === l.lineId);
          const a = Number(l.amount || 0) > 0 ? Number(l.amount) : Math.min(Number(amount || 0), line?.room ?? line?.remaining ?? 0);
          return { lineId: l.lineId, kind: "receipt", amount: a };
        })
        .filter((l) => l.amount > 0);
    } else if (vtype === "payment") {
      if (payKind === "expense") {
        const child = expChild !== "none" ? chartAccounts.find((a) => String(a.id) === expChild) : null;
        const parent = expParent !== "none" ? chartAccounts.find((a) => String(a.id) === expParent) : null;
        // (إصلاح م6-ي): الأب التجميعي (5000/5100/5200…) غير قابل للترحيل — يمر حصرًا
        // إن كان نفسه ورقة قابلة للنشر، وإلا فالفرع إلزامي قبل الحفظ.
        const parentPostable = Boolean(
          parent && parent.isLeaf && parent.allowPosting && parent.type === "expense"
        );
        // (إصلاح م1-الجولة الثانية): اسم المصروف يُرسل في accountId حصرًا — لا يُكتب أبدًا
        // في base.account لأن حقل voucher.account يعني «الصندوق/البنك» وكتابة اسم المصروف
        // فيه كانت تجعل الترحيل مدين=دائن على حساب المصروف نفسه. النص اليدوي يُحسم
        // إلى حساب الدليل بالاسم/الكود إن وُجد ليبقى مدخل النص صالحًا.
        const textMatch = !child && !parent && expAccountText.trim()
          ? chartAccounts.find((a) => a.name === expAccountText.trim() || a.code === expAccountText.trim()) ?? null
          : null;
        const selected = child ?? (parentPostable ? parent : null) ?? textMatch;
        base.accountId = selected ? selected.id : null;
        if (expCustomerId !== "none") {
          base.partyType = "customer";
          base.partyId = Number(expCustomerId);
        }
        if (expContractId !== "none") base.contractId = Number(expContractId);
      } else if (payKind === "custody") {
        const acc = custodyAccountId !== "none" ? custodyAccountsList.find((a) => String(a.id) === custodyAccountId) : null;
        base.custodyAccountId = acc ? acc.id : null;
        base.account = acc?.name || custodyText.trim();
      } else if (payKind === "subcontract") {
        base.subContractId = Number(subContractId);
        base.partyType = "subcontractor";
        base.partyId = subDetailQuery.data?.item?.subcontractor?.id;
        base.party = subDetailQuery.data?.item?.subcontractor?.name;
      } else if (payKind === "partner") {
        base.partyType = "partner";
        base.party = partnerName.trim();
      } else if (payKind === "supplier") {
        // (جولة 6 — P1-4) صرف لمورد — بلا حساب مصروف: المدين مثبت 2111 بالمحرك
        const sup = supplierList.find((s) => String(s.id) === supplierId);
        base.partyType = "supplier";
        base.supplierId = sup ? sup.id : undefined;
        base.party = sup?.name || "";
      }
    } else if (vtype === "transfer") {
      base.method = fromAccount;
      base.account = fromAccount;
      base.toAccount = toAccount;
    } else if (vtype === "custody_return") {
      const acc = custodyAccountId !== "none" ? custodyAccountsList.find((a) => String(a.id) === custodyAccountId) : null;
      base.custodyAccountId = acc ? acc.id : null;
      base.account = acc?.name || custodyText.trim();
    } else if (vtype === "salary_deduction") {
      const emp = employees.find((e) => String(e.id) === employeeId);
      base.advanceEmployeeId = emp ? emp.id : null;
      base.employeeName = emp?.name || employeeText.trim();
      base.party = emp?.name || employeeText.trim();
    }
    return base;
  };

  const bodyValid = (): boolean => {
    if (!(Number(amount) > 0) || !vdate) return false;
    if (vtype === "transfer") return !!fromAccount && !!toAccount && fromAccount !== toAccount;
    if (vtype === "receipt") return true;
    if (vtype === "payment") {
      // (إصلاح م6-ي): الابن إلزامي إن كان الأب تجميعيًا غير قابل للترحيل —
      // يكفي أبٌ ورقة قابلة للنشر، أو فرع، أو نص محسوم بالدليل.
      if (payKind === "expense") {
        const parentAcc = expParent !== "none" ? chartAccounts.find((a) => String(a.id) === expParent) : null;
        const parentPostable = Boolean(parentAcc && parentAcc.isLeaf && parentAcc.allowPosting && parentAcc.type === "expense");
        return (expChild !== "none" || parentPostable || (!!expAccountText.trim() && expParent === "none"));
      }
      if (payKind === "custody") return custodyAccountId !== "none" || !!custodyText.trim();
      if (payKind === "subcontract") return !!subContractId;
      if (payKind === "partner") return !!partnerName.trim();
      if (payKind === "supplier") return supplierId !== "none";
    }
    if (vtype === "custody_return") return custodyAccountId !== "none" || !!custodyText.trim();
    if (vtype === "salary_deduction") return employeeId !== "none" || !!employeeText.trim();
    return true;
  };

  // ===== الإنشاء =====
  const createMutation = useMutation({
    mutationFn: ({ allowOverpay }: { allowOverpay: boolean }) => {
      const body = buildBody();
      if (allowOverpay) body.allowOverpay = true;
      return apiPost<{ item: { voucherNumber: string } }>("/api/vouchers", body);
    },
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ["vouchers"] });
      qc.invalidateQueries({ queryKey: ["payment-link"] });
      qc.invalidateQueries({ queryKey: ["sub-contracts"] });
      qc.invalidateQueries({ queryKey: ["sub-contract"] });
      qc.invalidateQueries({ queryKey: ["contract"] });
      qc.invalidateQueries({ queryKey: ["contracts"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      toast({ title: "تم إنشاء السند", description: `رقم السند: ${(res as { voucher?: { voucherNumber?: string }; item?: { voucherNumber?: string } }).voucher?.voucherNumber ?? res.item?.voucherNumber ?? ""}` });
      onSaved?.();
      onCancel?.();
    },
    onError: (e) => {
      if (e instanceof ApiError && e.status === 401) onAuthError();
      if (e instanceof ApiError && e.status === 422 && e.overpay) {
        setOverpay({ message: e.message, remaining: 0 });
        return;
      }
      toast({ variant: "destructive", title: "تعذر إنشاء السند", description: errMessage(e) });
    },
  });

  const fee = vtype === "receipt" ? localBankFee(selectedMethod, Number(amount || 0)) : 0;

  const receiptContracts: CustomerContractRow[] =
    (custContractsQuery.data?.contracts ?? []).filter((c) => !["ملغى", "مغلق"].includes(c.status));

  const subContracts = subContractsQuery.data?.items ?? [];

  // خيارات «عقد العميل» في الصرف ← باطن: تُصفّى حسب العميل المختار إن وُجد
  const subContractOptions = (subCustomerId !== "none"
    ? (subCustContractsQuery.data?.contracts ?? [])
    : (contractsQuery.data?.contracts ?? [])
  )
    .filter((c) => !["ملغى", "مغلق"].includes(c.status))
    .map((c) => ({ value: String(c.id), label: `${c.contractNumber} — ${c.contractName}` }));

  // خيارات «عقد اختياري» في الصرف ← مصروف: تُصفّى حسب «عميل تعرضية» إن اختير
  const expContractOptions = (contractsQuery.data?.contracts ?? [])
    .filter((c) => expCustomerId === "none" || String(c.customerId) === expCustomerId)
    .map((c) => ({ value: String(c.id), label: c.contractNumber }));

  const pageTitle = editing
    ? `تعديل سند ${editing.voucherNumber}`
    : vtype === "receipt"
      ? "سند قبض جديد"
      : vtype === "payment"
        ? "سند صرف جديد"
        : `سند جديد — ${VOUCHER_TYPE_LABEL[vtype]}`;

  return (
    <div className="space-y-4">
      {/* ===== رأس الصفحة ===== */}
      <div>
        <p className="text-xs text-muted-foreground">المحاسبة ← السندات</p>
        <h1 className="text-xl font-bold">{pageTitle}</h1>
        <p className="text-sm text-muted-foreground">سند القبض يربط بالدفعات تلقائيًا أو يدويًا، والصرف يُختار حسابه حسب النوع.</p>
      </div>

      <Card>
        <CardContent className="space-y-3 p-4 md:p-6">
          {/* ===== اختيار النوع ===== */}
          <div className="flex flex-wrap gap-1.5">
            {VOUCHER_TYPES.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setVtype(t)}
                className={`rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  vtype === t ? "border-primary bg-primary/10 text-primary-ink" : "text-muted-foreground hover:bg-muted"
                }`}
              >
                {VOUCHER_TYPE_LABEL[t]}
              </button>
            ))}
          </div>

          <div className="space-y-3">
            {/* ===== القبض ===== */}
            {vtype === "receipt" && (
              <>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label>العميل (اختياري)</Label>
                    <SearchableSelect
                      value={customerId}
                      onValueChange={(v) => {
                        setCustomerId(v);
                        setContractId("none");
                      }}
                      options={[
                        { value: "none", label: "بدون عميل" },
                        ...(customersQuery.data?.customers ?? []).map((c) => ({ value: String(c.id), label: c.name })),
                      ]}
                      placeholder="بدون عميل"
                      searchPlaceholder="ابحث بالاسم…"
                      emptyText="لا نتائج مطابقة"
                      loading={customersQuery.isLoading}
                    />
                  </div>
                  {showReceiptContract && <div className="space-y-1.5">
                    <Label>العقد</Label>
                    <SearchableSelect
                      value={contractId}
                      onValueChange={setContractId}
                      disabled={customerId === "none"}
                      options={[
                        { value: "none", label: "بدون عقد" },
                        ...receiptContracts.map((c) => ({ value: String(c.id), label: `${c.contractNumber} — ${c.contractName}` })),
                      ]}
                      placeholder={customerId === "none" ? "بدون عقد" : "اختر العقد"}
                      searchPlaceholder="ابحث برقم/اسم العقد…"
                      emptyText="لا نتائج مطابقة"
                    />
                  </div>}
                </div>
                {showReceiptContract && customerId !== "none" && custContractsQuery.isLoading && (
                  <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Loader2 className="size-3 animate-spin" /> جارٍ تحميل عقود العميل…
                  </p>
                )}

                {showReceiptContract && contractIdNum !== null && (
                  <div className="space-y-2 rounded-lg border bg-muted/30 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold">الربط بالدفعات</span>
                      <Button type="button" size="sm" variant="outline" className="h-8 gap-1.5" onClick={autoDistribute}>
                        <Wand2 className="size-3.5" />
                        توزيع تلقائي
                      </Button>
                    </div>
                    {payLinkQuery.isLoading ? (
                      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        <Loader2 className="size-3 animate-spin" /> جارٍ تحميل خطوط الخطة…
                      </p>
                    ) : payLinkQuery.isError ? (
                      <p className="text-xs text-status-warn">تعذر تحميل خطوط الربط — سيُربط السند بالتغطية التلقائية FIFO.</p>
                    ) : eligibleLines.length === 0 ? (
                      <p className="text-xs text-muted-foreground">لا خطوط مستحقة قابلة للربط — الفائض يُسجل دفعة مقدمة.</p>
                    ) : (
                      <div className="max-h-44 space-y-1.5 overflow-y-auto pe-1">
                        {eligibleLines.map((l) => {
                          const checked = links.some((x) => x.lineId === l.id);
                          return (
                            <div key={l.id} className="rounded-md border bg-card p-2">
                              <div className="flex items-start gap-2">
                                <Checkbox className="mt-0.5" checked={checked} onCheckedChange={() => toggleLink(l.id)} />
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
                                    <span className="font-medium">{l.title}</span>
                                    <span className="text-start font-mono tabular-nums text-muted-foreground" dir="ltr">
                                      متبقٍ {formatKWD(l.room ?? l.remaining)}
                                    </span>
                                  </div>
                                  <div className="text-[11px] text-muted-foreground">
                                    {l.dueDate?.slice(0, 10)} — {l.stateLabel || l.state}
                                  </div>
                                  {checked && (
                                    <Input
                                      className="mt-1 h-8"
                                      dir="ltr"
                                      type="number"
                                      min="0"
                                      step="0.001"
                                      placeholder={`مبلغ الربط (افتراضي ${formatKWD(Math.min(Number(amount || 0), l.room ?? l.remaining))})`}
                                      value={links.find((x) => x.lineId === l.id)?.amount ?? ""}
                                      onChange={(e) => setLinkAmount(l.id, e.target.value)}
                                    />
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                    {links.length > 0 && (
                      <p className="text-start font-mono text-xs tabular-nums text-muted-foreground" dir="ltr">
                        Σ الربط: {formatKWD(linksTotal)} — سند: {formatKWD(Number(amount || 0))}
                      </p>
                    )}
                  </div>
                )}
              </>
            )}

            {/* ===== الصرف ===== */}
            {vtype === "payment" && (
              <>
                <div className="flex flex-wrap gap-1.5">
                  {([
                    { k: "expense", label: "مصروف" },
                    { k: "custody", label: "عهدة" },
                    { k: "subcontract", label: "باطن" },
                    { k: "supplier", label: "مورد" },
                    ...(manager ? [{ k: "partner", label: "شريك" }] : []),
                  ] as { k: PayKind; label: string }[]).map((s) => (
                    <button
                      key={s.k}
                      type="button"
                      onClick={() => setPayKind(s.k)}
                      className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                        payKind === s.k ? "border-primary bg-primary/10 text-primary-ink" : "text-muted-foreground hover:bg-muted"
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>

                {payKind === "expense" && (
                  <div className="space-y-3 rounded-lg border bg-muted/30 p-3">
                    {expenseReady ? (
                      <>
                        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                          <div className="space-y-1.5">
                            <Label>حساب رئيسي</Label>
                            <SearchableSelect
                              value={expParent}
                              onValueChange={(v) => {
                                setExpParent(v);
                                setExpChild("none");
                              }}
                              options={[
                                { value: "none", label: "—" },
                                ...expRoots.map((a) => ({ value: String(a.id), label: `${a.code} — ${a.name}` })),
                              ]}
                              placeholder="اختر"
                              searchPlaceholder="ابحث باسم الحساب…"
                              emptyText="لا نتائج مطابقة"
                            />
                          </div>
                          <div className="space-y-1.5">
                            <Label>حساب فرعي</Label>
                            <SearchableSelect
                              value={expChild}
                              onValueChange={setExpChild}
                              disabled={expParent === "none"}
                              options={[
                                { value: "none", label: "—" },
                                ...expChildrenOf(Number(expParent)).map((a) => ({ value: String(a.id), label: `${a.code} — ${a.name}` })),
                              ]}
                              placeholder={expParent === "none" ? "—" : "اختر"}
                              searchPlaceholder="ابحث باسم الحساب…"
                              emptyText="لا نتائج مطابقة"
                            />
                          </div>
                        </div>
                        {/* Task 105 — الحساب المختار هو حساب الدليل الموحد نفسه — شارة كود/اسم عرضًا */}
                        {(() => {
                          const sel =
                            expChild !== "none"
                              ? chartAccounts.find((a) => String(a.id) === expChild)
                              : expParent !== "none"
                                ? chartAccounts.find((a) => String(a.id) === expParent)
                                : null;
                          return sel ? (
                            <Badge variant="outline" className="w-fit gap-1.5 border-status-info/40 bg-status-info-bg text-[11px] text-status-info">
                              <span className="font-mono" dir="ltr">{sel.code}</span> — {sel.name}
                            </Badge>
                          ) : null;
                        })()}
                      </>
                    ) : (
                      <div className="space-y-1.5">
                        <Label>اسم حساب المصروف</Label>
                        <Input className="h-9" placeholder="مثال: مصاريف كهرباء" value={expAccountText} onChange={(e) => setExpAccountText(e.target.value)} />
                      </div>
                    )}
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                      <div className="space-y-1.5">
                        <Label>عميل تعرضية (اختياري)</Label>
                        <SearchableSelect
                          value={expCustomerId}
                          onValueChange={(v) => { setExpCustomerId(v); setExpContractId("none"); }}
                          options={[
                            { value: "none", label: "—" },
                            ...(customersQuery.data?.customers ?? []).map((c) => ({ value: String(c.id), label: c.name })),
                          ]}
                          placeholder="—"
                          searchPlaceholder="ابحث بالاسم…"
                          emptyText="لا نتائج مطابقة"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label>عقد اختياري</Label>
                        <div id="r9b-exp-contract-field">
                          <SearchableSelect
                            value={expContractId}
                            onValueChange={setExpContractId}
                            options={[
                              { value: "none", label: "—" },
                              ...expContractOptions,
                            ]}
                            placeholder="—"
                            searchPlaceholder="ابحث برقم العقد…"
                            emptyText="لا نتائج مطابقة"
                          />
                        </div>
                      </div>
                    </div>
                    {/* (جولة 9 — R9-b) تحذير مصروف بلا عقد — تحذير فقط لا يمنع الحفظ (قرار المالك) */}
                    {expUnlinkedWarn && (
                      <div
                        role="status"
                        className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-status-warn/50 bg-status-warn-bg px-3 py-2 text-xs font-medium text-status-warn"
                      >
                        <span>⚠ هذا المصروف غير مرتبط بعقد ولن يدخل ربحية أي عقد — الحفظ متاح والتحذير تنبيه فقط.</span>
                        <button
                          type="button"
                          className="h-7 shrink-0 rounded-md border border-status-warn/60 px-2.5 text-[11px] font-bold text-status-warn hover:bg-status-warn/10"
                          onClick={() =>
                            document.getElementById("r9b-exp-contract-field")?.scrollIntoView({ behavior: "smooth", block: "center" })
                          }
                        >
                          اختيار عقد
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {payKind === "custody" && (
                  <div className="space-y-3 rounded-lg border bg-muted/30 p-3">
                    {custodyAccountsList.length > 0 ? (
                      <div className="space-y-1.5">
                        <Label>حساب العهدة</Label>
                        <Select value={custodyAccountId} onValueChange={setCustodyAccountId}>
                          <SelectTrigger className="h-9">
                            <SelectValue placeholder="اختر حساب عهدة" />
                          </SelectTrigger>
                          <SelectContent>
                            {custodyAccountsList.map((a) => (
                              <SelectItem key={a.id} value={String(a.id)}>
                                {a.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        <Label>اسم حساب العهدة</Label>
                        <Input className="h-9" placeholder="عهدة عامة" value={custodyText} onChange={(e) => setCustodyText(e.target.value)} />
                      </div>
                    )}
                  </div>
                )}

                {payKind === "subcontract" && (
                  <div className="space-y-3 rounded-lg border bg-muted/30 p-3">
                    <div className="space-y-1.5">
                      <Label>العميل</Label>
                      <SearchableSelect
                        value={subCustomerId}
                        onValueChange={(v) => { setSubCustomerId(v); setContractId("none"); setSubContractId(""); }}
                        options={[
                          { value: "none", label: "— أي عميل —" },
                          ...(customersQuery.data?.customers ?? []).map((c) => ({ value: String(c.id), label: c.name })),
                        ]}
                        placeholder="— أي عميل —"
                        searchPlaceholder="ابحث بالاسم…"
                        emptyText="لا نتائج مطابقة"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label>عقد العميل</Label>
                      <SearchableSelect
                        value={contractId}
                        onValueChange={(v) => { setContractId(v); setSubContractId(""); }}
                        options={subContractOptions}
                        placeholder={subCustomerId !== "none" && subCustContractsQuery.isLoading ? "جارٍ تحميل عقود العميل…" : "اختر العقد"}
                        loading={subCustomerId !== "none" && subCustContractsQuery.isLoading}
                        searchPlaceholder="ابحث برقم/اسم العقد…"
                        emptyText="لا نتائج مطابقة"
                      />
                    </div>
                    {contractId !== "none" && (
                      <div className="space-y-1.5">
                        <Label>عقد الباطن</Label>
                        <SearchableSelect
                          value={subContractId}
                          onValueChange={setSubContractId}
                          disabled={subContractsQuery.isLoading}
                          options={subContracts.map((s) => ({ value: String(s.id), label: `${s.subcontractor.name} — متبقٍ ${formatKWD(s.remaining)}` }))}
                          placeholder={subContractsQuery.isLoading ? "جارٍ التحميل…" : "اختر"}
                          loading={subContractsQuery.isLoading}
                          searchPlaceholder="ابحث باسم المقاول…"
                          emptyText="لا نتائج مطابقة"
                        />
                      </div>
                    )}
                    {subContractId && subCapRemaining !== null && Number(amount) > subCapRemaining && (
                      <p className="flex items-start gap-1.5 rounded-md bg-status-warn-bg p-2 text-xs text-status-warn">
                        <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                        تحذير: المبلغ يتجاوز سقف الصرف المتبقي ({formatKWD(subCapRemaining)}) — قد يتحول الفائض لدفعة مقدمة للمقاول.
                      </p>
                    )}
                    {subContractId && subCapRemaining !== null && (
                      <p className="text-start font-mono text-xs tabular-nums text-muted-foreground" dir="ltr">
                        سقف الصرف المتبقي: {formatKWD(subCapRemaining)}
                      </p>
                    )}
                  </div>
                )}

                {payKind === "supplier" && (
                  <div className="space-y-2 rounded-lg border bg-muted/30 p-3">
                    <Label>المورد</Label>
                    {supplierList.length > 0 ? (
                      <SearchableSelect
                        value={supplierId}
                        onValueChange={setSupplierId}
                        options={supplierList.map((s) => ({ value: String(s.id), label: `${s.supplierCode} — ${s.name}` }))}
                        placeholder="اختر المورد"
                        searchPlaceholder="ابحث باسم المورد…"
                        emptyText="لا نتائج مطابقة"
                      />
                    ) : (
                      <p className="text-xs text-muted-foreground">
                        {suppliersQuery.isLoading ? "جارٍ تحميل الموردين…" : "لا موردين نشطين — أضف موردًا من شاشة الشراء أولًا."}
                      </p>
                    )}
                    {selectedSupplier && (
                      <p className="text-xs text-muted-foreground">
                        الرصيد المستحق للمورد:{" "}
                        <span dir="ltr" className="font-semibold text-foreground">{formatKWD(selectedSupplier.balance)}</span>
                        {" "}— السداد ضمنه مباشرة، والزيادة تُسجَّل (دفعة مقدمة للمورد) بعد تأكيد التحذير.
                      </p>
                    )}
                    <p className="text-[11px] text-muted-foreground">
                      القيد الآلي: مدين «الموردون 2111» / دائن النقد — لا حساب مصروف (جولة 6 — P1-4).
                    </p>
                  </div>
                )}

                {payKind === "partner" && (
                  <div className="space-y-1.5">
                    <Label>اسم الطرف (شريك)</Label>
                    <Input className="h-9" value={partnerName} onChange={(e) => setPartnerName(e.target.value)} />
                  </div>
                )}
              </>
            )}

            {/* ===== التحويل ===== */}
            {vtype === "transfer" && (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                <div className="space-y-1.5">
                  <Label>من حساب</Label>
                  <Select value={fromAccount} onValueChange={setFromAccount}>
                    <SelectTrigger className="h-9">
                      <SelectValue placeholder="اختر" />
                    </SelectTrigger>
                    <SelectContent>
                      {ACCOUNT_OPTIONS.map((a) => (
                        <SelectItem key={a} value={a}>
                          {a}
                        </SelectItem>
                      ))}
                      {methods.map((m) => (
                        <SelectItem key={`m-${m.id}`} value={m.name}>
                          {m.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>إلى حساب</Label>
                  <Select value={toAccount} onValueChange={setToAccount}>
                    <SelectTrigger className="h-9">
                      <SelectValue placeholder="اختر" />
                    </SelectTrigger>
                    <SelectContent>
                      {ACCOUNT_OPTIONS.map((a) => (
                        <SelectItem key={a} value={a}>
                          {a}
                        </SelectItem>
                      ))}
                      {methods.map((m) => (
                        <SelectItem key={`m-${m.id}`} value={m.name}>
                          {m.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                {fromAccount && toAccount && fromAccount === toAccount && (
                  <p className="text-xs text-status-danger md:col-span-2 lg:col-span-3">يجب اختيار حسابين مختلفين (صندوق ≠ بنك).</p>
                )}
              </div>
            )}

            {/* ===== إرجاع عهدة / خصم راتب ===== */}
            {vtype === "custody_return" && (
              <div className="rounded-lg border bg-muted/30 p-3">
                {custodyAccountsList.length > 0 ? (
                  <div className="space-y-1.5">
                    <Label>حساب العهدة</Label>
                    <Select value={custodyAccountId} onValueChange={setCustodyAccountId}>
                      <SelectTrigger className="h-9">
                        <SelectValue placeholder="اختر حساب عهدة" />
                      </SelectTrigger>
                      <SelectContent>
                        {custodyAccountsList.map((a) => (
                          <SelectItem key={a.id} value={String(a.id)}>
                            {a.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <p className="text-[11px] text-muted-foreground">الإرجاع بسقف المتبقي — الخلفية ترفض التجاوز.</p>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <Label>اسم حساب العهدة</Label>
                    <Input className="h-9" placeholder="عهدة عامة" value={custodyText} onChange={(e) => setCustodyText(e.target.value)} />
                  </div>
                )}
              </div>
            )}

            {vtype === "salary_deduction" && (
              <div className="rounded-lg border bg-muted/30 p-3">
                {employees.length > 0 ? (
                  <div className="space-y-1.5">
                    <Label>الموظف</Label>
                    <SearchableSelect
                      value={employeeId}
                      onValueChange={setEmployeeId}
                      options={employees.map((e) => ({ value: String(e.id), label: e.name }))}
                      placeholder="اختر الموظف"
                      searchPlaceholder="ابحث باسم الموظف…"
                      emptyText="لا نتائج مطابقة"
                    />
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <Label>اسم الموظف</Label>
                    <Input className="h-9" value={employeeText} onChange={(e) => setEmployeeText(e.target.value)} />
                  </div>
                )}
              </div>
            )}

            {/* ===== الحقول المشتركة ===== */}
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="vp-amount">المبلغ *</Label>
                <Input
                  id="vp-amount"
                  className="h-9"
                  dir="ltr"
                  type="number"
                  min="0"
                  step="0.001"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="vp-date">التاريخ *</Label>
                <Input id="vp-date" className="h-9" dir="ltr" type="date" value={vdate} onChange={(e) => setVdate(e.target.value)} />
              </div>
              {vtype !== "transfer" && (
                <div className="space-y-1.5">
                  <Label>الطريقة</Label>
                  <Select value={methodId} onValueChange={setMethodId}>
                    <SelectTrigger className="h-9">
                      <SelectValue placeholder="— نقد/أخرى —" />
                    </SelectTrigger>
                    <SelectContent>
                      {methods.map((m) => (
                        <SelectItem key={m.id} value={String(m.id)}>
                          {m.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
              {isCheque && (
                <div className="space-y-1.5">
                  <Label htmlFor="vp-cheque">تاريخ استحقاق الشيك</Label>
                  <Input id="vp-cheque" className="h-9" dir="ltr" type="date" value={chequeDueDate} onChange={(e) => setChequeDueDate(e.target.value)} />
                  <Label htmlFor="vp-cheque-no">رقم الشيك</Label>
                  <Input id="vp-cheque-no" className="h-9" dir="ltr" value={chequeNumber} onChange={(e) => setChequeNumber(e.target.value)} placeholder="الرقم كما هو على الشيك" />
                  <Label htmlFor="vp-cheque-bank">بنك الشيك</Label>
                  <Input id="vp-cheque-bank" className="h-9" value={chequeBankName} onChange={(e) => setChequeBankName(e.target.value)} placeholder="اسم البنك المسحوب عليه" />
                </div>
              )}
              <div className={"space-y-1.5 " + (vtype !== "transfer" && !isCheque ? "md:col-span-2 lg:col-span-3" : "")}>
                <Label htmlFor="vp-desc">البيان</Label>
                <Textarea id="vp-desc" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
              </div>
            </div>

            {/* رسوم بنكية متوقعة */}
            {vtype === "receipt" && fee > 0 && (
              <p className="flex items-center gap-1.5 rounded-md bg-status-info-bg p-2 text-xs text-status-info">
                <Banknote className="size-3.5 shrink-0" />
                سيُنشئ سند رسوم بنكية: {formatKWD(fee)} (PV ابن مرتبط بالسند)
              </p>
            )}

            {/* تأكيد السقف التحذيري (overpay 422) */}
            {overpay && (
              <div className="space-y-2 rounded-md border border-status-warn/40 bg-status-warn-bg p-3 text-sm">
                <p className="flex items-start gap-1.5 font-medium text-status-warn">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                  {overpay.message}
                </p>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 gap-1.5"
                    disabled={createMutation.isPending}
                    onClick={() => createMutation.mutate({ allowOverpay: true })}
                  >
                    <BadgeCheck className="size-3.5" />
                    نعم، سجّل زيادة كدفعة مقدمة
                  </Button>
                  <Button size="sm" variant="outline" className="h-8" onClick={() => setOverpay(null)}>
                    تراجع
                  </Button>
                </div>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* ===== شريط الإجراءات السفلي ===== */}
      <div className="sticky bottom-0 z-30">
        <Card className="border bg-background/95 shadow-sm backdrop-blur">
          <CardContent className="flex items-center justify-end gap-2 p-2">
            <Button variant="outline" className="h-9" onClick={onCancel} disabled={createMutation.isPending}>
              إلغاء
            </Button>
            <Button className="h-9" disabled={createMutation.isPending || !bodyValid() || !!overpay} onClick={() => createMutation.mutate({ allowOverpay: false })}>
              {createMutation.isPending ? (
                <>
                  <Loader2 className="size-4 animate-spin" /> جارٍ الحفظ…
                </>
              ) : (
                "حفظ السند"
              )}
            </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
