"use client";

import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Banknote,
  FileDown,
  FileSpreadsheet,
  HandCoins,
  HardHat,
  Loader2,
  LockKeyhole,
  Printer,
  ScrollText,
  Users as UsersIcon,
  Wallet,
  X,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { ApiError, apiGet, getStoredToken } from "./api";
import { SearchableSelect } from "./SearchableSelect";
import { StatementTable } from "./StatementTable";
import { fetchBlobDownload } from "@/lib/download-blob";
import type {
  ContractStatementResponse,
  CustomerStatementResponse,
  CustomersResponse,
  StatementTarget,
  SubContractorsResponse,
  SubcontractorStatementResponse,
  User,
} from "./contrack-types";
import { errMessage, isManagerRole } from "./contrack-types";
import { canPrintStatementPerms, contractingEnabledPerms, permAllows, type PermsMap } from "./nav-perms";
import { formatKWD } from "@/lib/format";
import { reportPeriodText } from "@/lib/report-period";

interface StatementViewProps {
  user: User;
  onAuthError: () => void;
  /** بند ب — صلاحيات المستخدم (الطباعة/الـPDF تختفي لمن بلا إجراءها) */
  perms?: PermsMap;
  /** هدف مسبق (عقد/عميل/مقاول) — من تفاصيل العقد أو البحث الشامل */
  presetTarget?: StatementTarget | null;
  onConsumePreset?: () => void;
}

type FinCardDef = {
  label: string;
  value: number | null;
  icon: React.ComponentType<{ className?: string }>;
  tone?: string;
  featured?: boolean;
  asOf?: string;
  detail?: string;
  incomplete?: boolean;
};

function FinCards({ cards }: { cards: FinCardDef[] }) {
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
      {cards.map((c) => {
        const Icon = c.icon;
        return (
          <Card key={c.label} className={c.featured ? "col-span-2 border-primary/30 bg-primary/5 lg:col-span-1" : undefined}>
            <CardContent className="flex items-center gap-3 p-3">
              <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary-ink">
                <Icon className="size-4" />
              </div>
              <div className="min-w-0">
                <div className="text-[11px] text-muted-foreground">
                  {c.label}{c.asOf && <> <bdi dir="ltr" className="whitespace-nowrap">{c.asOf}</bdi></>}
                </div>
                {c.detail && <div className="text-[11px] text-muted-foreground">{c.detail}</div>}
                {c.incomplete && (
                  <span className="my-0.5 inline-block whitespace-nowrap rounded bg-status-danger-bg px-1.5 text-[10px] font-semibold text-status-danger">
                    غير مكتمل
                  </span>
                )}
                <div className={`truncate text-sm font-bold tabular-nums ${c.incomplete ? "text-status-danger" : c.tone || ""}`} dir="ltr">
                  {c.value === null ? "—" : formatKWD(c.value)}
                </div>
              </div>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}

export function StatementView({ user, onAuthError, perms, presetTarget, onConsumePreset }: StatementViewProps) {
  // بند ب — الطباعة/الـPDF لمن يملك إجراء الطباعة (المدير دائمًا)
  const manager = isManagerRole(user.role);
  const canPrint = canPrintStatementPerms(perms, manager);
  const contractingOn = contractingEnabledPerms(user.modules);
  const subcontractorHistory = !contractingOn && user.contractingArchive === true;
  const canViewSubcontractors = (contractingOn || subcontractorHistory)
    && permAllows(perms, "screen_subcontractors", manager);
  const { toast } = useToast();

  const [selectedKind, setKind] = React.useState<"customer" | "subcontractor">("customer");
  const kind = canViewSubcontractors ? selectedKind : "customer";
  const [customerId, setCustomerId] = React.useState("");
  const [contractId, setContractId] = React.useState("all");
  const [subId, setSubId] = React.useState("");
  const [from, setFrom] = React.useState("");
  const [to, setTo] = React.useState("");

  // بحث العميل (select مع بحث)
  const [custSearch, setCustSearch] = React.useState("");
  const [dq, setDq] = React.useState("");
  React.useEffect(() => {
    const t = setTimeout(() => setDq(custSearch.trim()), 300);
    return () => clearTimeout(t);
  }, [custSearch]);

  // هدف مسبق (تبويب كشف الحساب ⇒ «فتح في شاشة الكشوفات»)
  const [directContractId, setDirectContractId] = React.useState<number | null>(null);
  React.useEffect(() => {
    if (!presetTarget) return;
    if (presetTarget.kind === "contract") setDirectContractId(presetTarget.id);
    else if (presetTarget.kind === "customer") {
      setKind("customer");
      setCustomerId(String(presetTarget.id));
      setContractId("all");
    } else if (canViewSubcontractors) {
      setKind("subcontractor");
      setDirectContractId(null);
      setSubId(String(presetTarget.id));
    }
    onConsumePreset?.();
  }, [presetTarget, onConsumePreset, canViewSubcontractors]);

  // ===== قوائم المراجع =====
  const customersQuery = useQuery<CustomersResponse>({
    queryKey: ["customers", dq],
    queryFn: () => apiGet<CustomersResponse>(`/api/customers?q=${encodeURIComponent(dq)}`),
  });

  const customerDetailQuery = useQuery<{
    customer: { id: number; name: string };
    contracts: { id: number; contractNumber: string; contractName: string; status: string }[];
  }>({
    queryKey: ["customer", customerId, "brief"],
    queryFn: () => apiGet(`/api/customers/${customerId}`),
    enabled: kind === "customer" && customerId !== "" && directContractId === null,
  });

  const subsQuery = useQuery<SubContractorsResponse>({
    queryKey: ["subcontractors"],
    queryFn: () => apiGet<SubContractorsResponse>("/api/subcontractors"),
    enabled: kind === "subcontractor",
  });

  // ===== الاستعلام الفعلي للكشف =====
  const periodQs = React.useMemo(() => {
    const p = new URLSearchParams();
    if (from) p.set("from", from);
    if (to) p.set("to", to);
    return p.toString();
  }, [from, to]);

  // كشف العقد المحدد (اختيار عقد بعينه أو هدف مسبق)
  const effectiveContractId = directContractId ?? (kind === "customer" && contractId !== "all" ? Number(contractId) : null);
  const contractStatementQuery = useQuery<ContractStatementResponse>({
    queryKey: ["statement", "contract", effectiveContractId, periodQs],
    queryFn: () => apiGet<ContractStatementResponse>(`/api/statement/contract/${effectiveContractId}${periodQs ? `?${periodQs}` : ""}`),
    enabled: effectiveContractId !== null && !Number.isNaN(effectiveContractId),
  });

  // كشف العميل الشامل (كل العقود بأقسام)
  const customerStatementQuery = useQuery<CustomerStatementResponse>({
    queryKey: ["statement", "customer", customerId, periodQs],
    queryFn: () => {
      const extra = periodQs ? `?${periodQs}` : "";
      return apiGet<CustomerStatementResponse>(`/api/statement/customer/${customerId}${extra}`);
    },
    enabled: kind === "customer" && customerId !== "" && contractId === "all" && directContractId === null,
  });

  // كشف المقاول
  const subStatementQuery = useQuery<SubcontractorStatementResponse>({
    queryKey: ["statement", "subcontractor", subId, periodQs],
    queryFn: () => apiGet<SubcontractorStatementResponse>(`/api/statement/subcontractor/${subId}${periodQs ? `?${periodQs}` : ""}`),
    enabled: kind === "subcontractor" && subId !== "",
  });

  React.useEffect(() => {
    for (const e of [contractStatementQuery.error, customerStatementQuery.error, subStatementQuery.error]) {
      if (e instanceof ApiError && e.status === 401) onAuthError();
    }
  }, [contractStatementQuery.error, customerStatementQuery.error, subStatementQuery.error, onAuthError]);

  // ===== كشف العميل الشامل: مدمج زمنيًا من الخادم مع «إجمالي العقد» لكل عقد و«الإجمالي العام" =====
  const customerRows = customerStatementQuery.data?.rows ?? [];

  const contractData = contractStatementQuery.data ?? null;
  const subData = subStatementQuery.data ?? null;

  const loading =
    (effectiveContractId !== null && contractStatementQuery.isLoading) ||
    (kind === "customer" && customerId !== "" && contractId === "all" && directContractId === null && customerStatementQuery.isLoading) ||
    (kind === "subcontractor" && subId !== "" && subStatementQuery.isLoading);

  const hasSelection =
    effectiveContractId !== null ||
    (kind === "customer" && customerId !== "" && contractId === "all") ||
    (kind === "subcontractor" && subId !== "");

  const selectedCustomerName =
    customerDetailQuery.data?.customer.name ||
    customersQuery.data?.customers.find((c) => String(c.id) === customerId)?.name ||
    "";

  const canPrintSelection = canPrint || (kind === "subcontractor" && effectiveContractId === null);
  const onPrint = () => {
    if (!canPrintSelection) return;
    if (!hasSelection) {
      toast({ title: "اختر طرفًا أولًا", description: "حدد العميل/المقاول ثم اطبع الكشف" });
      return;
    }
    window.print();
  };

  // ===== المرحلة 8: PDF خادميًا (كشف العقد أو الكشف الشامل للعميل) =====
  const [pdfBusy, setPdfBusy] = React.useState(false);
  const pdfSupported =
    effectiveContractId !== null ||
    (kind === "customer" && customerId !== "" && contractId === "all" && directContractId === null);

  const onPdfExport = async () => {
    if (!canPrint || !pdfSupported || pdfBusy) return;
    const isContract = effectiveContractId !== null;
    const url = isContract
      ? `/api/statement/contract/${effectiveContractId}/pdf${periodQs ? `?${periodQs}` : ""}`
      : `/api/statement/customer/${customerId}/pdf${periodQs ? `?${periodQs}` : ""}`;
    const base = isContract
      ? `كشف حساب ${contractData?.contract?.contractNumber || effectiveContractId}`
      : `كشف حساب شامل ${selectedCustomerName || customerId}`;
    try {
      setPdfBusy(true);
      await fetchBlobDownload({ url, token: getStoredToken(), filename: `${base}.pdf` });
      toast({ title: "تم إنشاء PDF", description: "نُزّل ملف الكشف بنجاح" });
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) onAuthError();
      const status = (e as { status?: number }).status;
      if (status === 401) onAuthError();
      toast({ variant: "destructive", title: "تعذر إنشاء PDF", description: errMessage(e) });
    } finally {
      setPdfBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* الترويسة */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary-ink">
            <FileSpreadsheet className="size-5" />
          </div>
          <div>
            <h1 className="text-lg font-bold leading-tight">كشوف الحساب</h1>
            <p className="text-xs text-muted-foreground">
              {kind === "subcontractor"
                ? "صافي رصيد الكشف = المتبقي للمقاول − رصيد المحتجز"
                : "الفواتير «للعلم» فقط ولا تخفض المديونية — المتبقي = القيمة الحالية − المحصّل"}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 print-hidden">
          {canPrint && pdfSupported && (
            <Button
              variant="outline"
              size="sm"
              className="h-9 gap-1.5"
              disabled={pdfBusy || loading || !hasSelection}
              onClick={onPdfExport}
            >
              {pdfBusy ? <Loader2 className="size-4 animate-spin" /> : <FileDown className="size-4" />}
              {pdfBusy ? "جارٍ إنشاء PDF…" : "▦ كشف PDF"}
            </Button>
          )}
          {canPrintSelection && (
            <Button variant="outline" size="sm" className="h-9 gap-1.5" onClick={onPrint}>
              <Printer className="size-4" />
              طباعة
            </Button>
          )}
        </div>
      </div>

      {/* الفلاتر */}
      <Card className="print-hidden">
        <CardContent className="space-y-3 p-3">
          {/* الطرف: عميل / مقاول */}
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { v: "customer", label: "عميل", icon: UsersIcon },
                ...(canViewSubcontractors ? [{ v: "subcontractor", label: subcontractorHistory ? "مقاول باطن (سجل سابق)" : "مقاول باطن", icon: HardHat }] : []),
              ] as { v: "customer" | "subcontractor"; label: string; icon: typeof UsersIcon }[]
            ).map((t) => {
              const Icon = t.icon;
              const active = kind === t.v;
              return (
                <Button
                  key={t.v}
                  type="button"
                  size="sm"
                  variant={active ? "secondary" : "ghost"}
                  className={`h-9 gap-1.5 ${active ? "font-semibold text-primary-ink" : "text-muted-foreground"}`}
                  onClick={() => {
                    setKind(t.v);
                    setDirectContractId(null);
                    setContractId("all");
                  }}
                >
                  <Icon className="size-4" />
                  {t.label}
                </Button>
              );
            })}

            <div className="ms-auto flex flex-wrap items-end gap-2">
              <div className="w-36 space-y-1">
                <Label className="text-xs text-muted-foreground">من تاريخ</Label>
                <Input type="date" dir="ltr" className="h-9" value={from} onChange={(e) => setFrom(e.target.value)} />
              </div>
              <div className="w-36 space-y-1">
                <Label className="text-xs text-muted-foreground">إلى تاريخ</Label>
                <Input type="date" dir="ltr" className="h-9" value={to} onChange={(e) => setTo(e.target.value)} />
              </div>
            </div>
          </div>

          {kind === "customer" ? (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground">بحث عن عميل</Label>
                <Input
                  className="h-9"
                  placeholder="اسم / هاتف / كود…"
                  value={custSearch}
                  onChange={(e) => setCustSearch(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground">العميل</Label>
                <SearchableSelect
                  value={customerId}
                  onValueChange={(v) => {
                    setCustomerId(v);
                    setContractId("all");
                  }}
                  options={(customersQuery.data?.customers ?? []).map((c) => ({
                    value: String(c.id),
                    label: `${c.name}${c.customerCode ? ` — ${c.customerCode}` : ""}`,
                  }))}
                  placeholder={customersQuery.isLoading ? "جارٍ التحميل…" : "اختر العميل"}
                  searchPlaceholder="ابحث بالاسم أو الكود…"
                  emptyText="لا نتائج مطابقة"
                  allowClear
                  clearLabel="إلغاء التحديد — كشف شامل"
                />
              </div>
              {/* بند ج — فلتر العقود («كل العقود — كشف شامل») لوحدة المقاولات المفعّلة حصرًا */}
              {contractingOn && (
                <div className="space-y-1">
                  <Label className="text-xs text-muted-foreground">العقد</Label>
                  <SearchableSelect
                    value={contractId}
                    onValueChange={setContractId}
                    disabled={customerId === "" || directContractId !== null}
                    options={[
                      { value: "all", label: "كل العقود (كشف شامل)" },
                      ...(customerDetailQuery.data?.contracts ?? []).map((ct) => ({ value: String(ct.id), label: `${ct.contractNumber} — ${ct.contractName || "بدون اسم"}` })),
                    ]}
                    placeholder="اختر العقد"
                    searchPlaceholder="ابحث برقم/اسم العقد…"
                    emptyText="لا نتائج مطابقة"
                  />
                </div>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground">المقاول</Label>
                <SearchableSelect
                  value={subId}
                  onValueChange={setSubId}
                  options={((subsQuery.data?.subcontractors ?? subsQuery.data?.items ?? [])).map((s) => ({ value: String(s.id), label: `${s.name} — ${s.subCode}` }))}
                  placeholder={subsQuery.isLoading ? "جارٍ التحميل…" : "اختر المقاول"}
                  loading={subsQuery.isLoading}
                  searchPlaceholder="ابحث باسم/كود المقاول…"
                  emptyText="لا نتائج مطابقة"
                />
              </div>
            </div>
          )}

          {directContractId !== null && (
            <div className="flex items-center justify-between gap-2 rounded-md border border-dashed bg-primary/5 px-3 py-2 text-xs">
              <span>
                معروض كشف العقد محدد مسبقًا <span dir="ltr">#{directContractId}</span> — اختر عميلًا للتبديل.
              </span>
              <Button variant="ghost" size="sm" className="h-7 gap-1 px-2" onClick={() => setDirectContractId(null)}>
                <X className="size-3.5" />
                إلغاء التحديد
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* المحتوى */}
      {!hasSelection ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-2 p-10 text-center">
            <ScrollText className="size-8 text-muted-foreground/40" />
            <p className="text-sm font-medium">{canViewSubcontractors ? "اختر عميلًا أو مقاولًا لعرض كشف الحساب" : "اختر عميلًا لعرض كشف الحساب"}</p>
            <p className="text-xs text-muted-foreground">
              {contractingOn ? "كشف العميل الشامل يجمع الحركات مع مجموع لكل عقد." : "يعرض كشف العميل حركاته وأرصدته في الفترة المختارة."}
            </p>
          </CardContent>
        </Card>
      ) : loading ? (
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
            {Array.from({ length: 3 }).map((_, i) => (
              <Skeleton key={i} className="h-16 w-full" />
            ))}
          </div>
          {Array.from({ length: 7 }).map((_, i) => (
            <Skeleton key={i} className="h-9 w-full" />
          ))}
        </div>
      ) : effectiveContractId !== null ? (
        contractStatementQuery.isError ? (
          <Card>
            <CardContent className="py-8 text-center text-sm text-destructive">
              تعذر تحميل الكشف — {errMessage(contractStatementQuery.error)}
            </CardContent>
          </Card>
        ) : contractData ? (
          <div className="space-y-3">
            <FinCards
              cards={[
                { label: "القيمة الحالية", value: contractData.totals?.current ?? 0, icon: Wallet },
                { label: "المحصّل", value: contractData.totals?.collected ?? 0, icon: HandCoins },
                {
                  label: "المتبقي",
                  value: contractData.totals?.remaining ?? 0,
                  icon: Banknote,
                  tone: (contractData.totals?.remaining ?? 0) > 0.001 ? "text-status-warn" : "text-status-done",
                },
              ]}
            />
            {/* (جولة 6 — P2-6) أسطر الملخص المحاسبي — تطابق الكشف مع الدفتر */}
            {contractData.summary && (
              <div className="rounded-lg border bg-muted/20 p-3">
                <p className="text-xs font-semibold text-muted-foreground mb-2">الملخص المحاسبي (حسب الدفتر بأبعاد العقد)</p>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3 text-xs">
                  <span>المفوتر: <b className="text-foreground" dir="ltr">{formatKWD(contractData.summary.billed)}</b></span>
                  <span>المحتجز المعلق: <b className="text-foreground" dir="ltr">{formatKWD(contractData.summary.pendingRetention)}</b></span>
                  <span>المسترد من الدفعات المقدمة: <b className="text-foreground" dir="ltr">{formatKWD(contractData.summary.advanceRecovered)}</b></span>
                  <span>الرصيد المدين الفعلي حسب الدفتر: <b className="text-foreground" dir="ltr">{formatKWD(contractData.summary.ledgerReceivable)}</b></span>
                  <span>غير المفوتر: <b className="text-foreground" dir="ltr">{formatKWD(contractData.summary.unbilled)}</b></span>
                </div>
              </div>
            )}
            {contractData.contract?.customerName && (
              <p className="text-xs text-muted-foreground">
                العميل: <span className="font-medium text-foreground">{contractData.contract.customerName}</span>
                {contractData.contract.contractNumber && (
                    <> — العقد <span className="font-medium text-foreground" dir="ltr">{contractData.contract.contractNumber}</span></>
                )}
                {selectedCustomerName && contractData.contract.customerName !== selectedCustomerName && ` · ${selectedCustomerName}`}
              </p>
            )}
            <StatementTable
              rows={contractData.rows ?? []}
              totals={contractData.totals ?? null}
              loading={contractStatementQuery.isLoading}
              emptyMessage="لا حركات على هذا العقد في هذه الفترة"
            />
          </div>
        ) : null
      ) : kind === "customer" ? (
        customerStatementQuery.isError ? (
          <Card>
            <CardContent className="py-8 text-center text-sm text-destructive">
              تعذر تحميل الكشف — {errMessage(customerStatementQuery.error)}
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-3">
            <FinCards
              cards={[
                { label: "إجمالي المدين", value: customerStatementQuery.data?.totals?.debit ?? 0, icon: Wallet },
                { label: "إجمالي الدائن", value: customerStatementQuery.data?.totals?.credit ?? 0, icon: HandCoins },
                {
                  label: "المتبقي",
                  value: customerStatementQuery.data?.totals?.remaining ?? 0,
                  icon: Banknote,
                  tone: (customerStatementQuery.data?.totals?.remaining ?? 0) > 0.001 ? "text-status-warn" : "text-status-done",
                },
              ]}
            />
            {selectedCustomerName && (
              <p className="text-xs text-muted-foreground">
                الكشف الشامل للعميل: <span className="font-medium text-foreground">{selectedCustomerName}</span>
                {(contractingOn || (customerStatementQuery.data?.contractsCount ?? 0) > 0) && <> · {customerStatementQuery.data?.contractsCount ?? 0} عقد</>}
              </p>
            )}
            {customerStatementQuery.data && (
              <p className="hidden text-sm print:block">
                الفترة: {reportPeriodText(customerStatementQuery.data.dateFrom, customerStatementQuery.data.dateTo)}
              </p>
            )}
            <StatementTable
              rows={customerRows}
              totals={customerStatementQuery.data?.totals ?? null}
              loading={customerStatementQuery.isLoading}
              emptyMessage="لا حركات لهذا العميل في هذه الفترة"
            />
          </div>
        )
      ) : subStatementQuery.isError ? (
        <Card>
          <CardContent className="py-8 text-center text-sm text-destructive">
            تعذر تحميل الكشف — {errMessage(subStatementQuery.error)}
          </CardContent>
        </Card>
      ) : (
        subData && (
          <div className="space-y-3">
            <div className="space-y-1.5 print:break-inside-avoid">
              {subData.subcontractor && (
                <p className="hidden text-sm font-semibold print:block">
                  مقاول الباطن: {subData.subcontractor.name} (<bdi>{subData.subcontractor.subCode}</bdi>)
                </p>
              )}
              <FinCards
                cards={[
                  {
                    label: subData.dateFrom ? "استحقاق الفترة (المدين)" : "إجمالي الاستحقاق (المدين)",
                    value: subData.totals.debit, icon: Wallet, incomplete: subData.grossIncomplete,
                  },
                  {
                    label: subData.dateFrom ? "المدفوع خلال الفترة (الدائن)" : "المدفوع (الدائن)",
                    value: subData.totals.credit, icon: HandCoins, incomplete: subData.grossIncomplete,
                  },
                  {
                    label: "المتبقي للمقاول (قبل خصم المحتجز)",
                    detail: "الرصيد الختامي يشمل رصيد أول الفترة",
                    value: subData.totals.remaining, icon: Banknote, incomplete: subData.grossIncomplete,
                  },
                  {
                    label: "رصيد المحتجز حتى", asOf: subData.asOf, value: subData.totals.currentRetention, icon: LockKeyhole,
                    tone: (subData.totals.currentRetention ?? 0) < 0 ? "text-status-danger" : undefined,
                  },
                  {
                    label: "صافي رصيد الكشف بعد الاحتجاز حتى", asOf: subData.asOf,
                    value: subData.totals.netAfterRetention, icon: Banknote, featured: true,
                  },
                ]}
              />
              <p className="text-xs text-muted-foreground">للعرض فقط، وليس إذنًا بالدفع</p>
              <p className="text-xs text-muted-foreground">الكشوفات التاريخية تستخدم حالة الإلغاء الحالية لعقود الباطن والسندات، وليست لقطة ثابتة.</p>
              {subData.retentionNeedsReconciliation && (
                <p role="alert" className="text-sm font-medium text-status-danger">
                  توجد قيود محتجزات لعقود ملغاة أو بلا ربط صالح. يلزم تسويتها قبل عرض رصيد المحتجز والصافي.
                </p>
              )}
              {subData.invalidRetentionDates && (
                <p role="alert" className="text-sm font-medium text-status-danger">
                  استُبعدت قيود محتجزات بلا تاريخ صالح. يلزم مراجعة تواريخها قبل عرض رصيد المحتجز والصافي.
                </p>
              )}
              {subData.grossIncomplete && (
                <p role="alert" className="text-sm font-medium text-status-danger">
                  استُبعدت حركات بلا تاريخ صالح. المتبقي الإجمالي غير مكتمل، والصافي غير معروض.
                </p>
              )}
              {(subData.totals.currentRetention ?? 0) < 0 && (
                <p role="alert" className="text-sm font-medium text-status-danger">
                  رصيد المحتجز مدين. يلزم تسويته محاسبيًا قبل عرض الصافي.
                </p>
              )}
            </div>
            <StatementTable
              rows={subData.rows ?? []}
              totals={subData.totals ?? null}
              loading={subStatementQuery.isLoading}
              footerLabel="إجماليات حركة الفترة"
              footerNote={subData.grossIncomplete
                ? "الرصيد الختامي غير مكتمل، ويشمل رصيد أول الفترة."
                : "الرصيد الختامي يشمل رصيد أول الفترة."}
              emptyMessage="لا حركات على هذا المقاول في هذه الفترة"
            />
          </div>
        )
      )}
    </div>
  );
}
