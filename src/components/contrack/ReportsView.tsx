"use client";

import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import {
  BarChart3,
  Download,
  FileSpreadsheet,
  Loader2,
  ScrollText,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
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
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { reportForPresentation } from "@/lib/report-presentation";
import { useToast } from "@/hooks/use-toast";
import { ApiError, apiGet, getStoredToken } from "./api";
import type { ReportCellValue, ReportResponse, User } from "./contrack-types";
import { errMessage } from "./contrack-types";
import { fetchBlobDownload } from "@/lib/download-blob";
import { REPORT_PERM } from "./nav-structure";
import { permAllows, type PermsMap } from "./nav-perms";
import { isManagerRole } from "./contrack-types";
import { REPORTS, reportCategory, visibleReports } from "./reports-list";
import { useFeatureFlags } from "./FeatureFlagsProvider";
import { formatKWD } from "@/lib/format";
import { monthlyChartData } from "@/lib/cashflow-modes-core";
import { CashflowChart } from "./CashflowChart";

interface ReportsViewProps {
  user: User;
  perms?: PermsMap;
  onAuthError: () => void;
  /** التقرير المحدد — محكوم من الأعلى ليشاركه بند القائمة الجانبية الرسمية */
  selected: string;
  onSelect: (key: string) => void;
  /** (جولة 9 — R9-b) فتح قائمة السندات المعنية من رابط التقرير (مصروفات بلا عقد 5xxx) */
  onOpenUnlinkedVouchers?: () => void;
}

function todayStr(): string {
  return new Date().toISOString().slice(0, 10);
}

/** قيمة «الكل» الحسنية — Radix يمنع قيمة فارغة في SelectItem */
const ALL = "__all__";

/** أول يوم من الشهر الحالي — افتراض «من» للتقارير الفترية */
function monthStart(): string {
  return `${todayStr().slice(0, 7)}-01`;
}

/** صف الإجماليات: يدعم مصفوفة أو كائنًا مرسلًا من الخلفي */
function normalizeTotals(data: ReportResponse): ReportCellValue[] | null {
  if (!data.totals) return null;
  if (Array.isArray(data.totals)) {
    return data.totals.length > 0 ? data.totals : null;
  }
  const rec = data.totals as Record<string, ReportCellValue>;
  const byHeads = data.heads.map((h) => (h in rec ? rec[h] : ""));
  if (byHeads.filter((v) => v !== "").length > 1) return byHeads;
  const vals = Object.values(rec);
  return vals.length > 0 ? vals : null;
}

/** تنزيل CSV عبر POST /api/reports/export — blob باسم من عنوان التقرير */
async function downloadCsv(report: string, params: Record<string, string>, title: string): Promise<void> {
  const token = getStoredToken();
  const res = await fetch("/api/reports/export", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    credentials: "include",
    body: JSON.stringify({ report, params }),
  });
  if (res.status === 401) throw new ApiError("انتهت الجلسة — أعد تسجيل الدخول", 401);
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(data?.error || `فشل التصدير (${res.status})`);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${title.replace(/\s+/g, "-") || "تقرير"}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function ReportsView({ user, perms, onAuthError, selected, onOpenUnlinkedVouchers }: ReportsViewProps) {
  const { toast } = useToast();
  // المرحلة 3/ب: التقارير المرئية حسب مزاياها rep_* (المنسدلة والافتراضي — والقائمة الرسمية تخفي من nav)
  const { enabled: flagOn } = useFeatureFlags();
  const contractingOn = user.modules == null || user.modules.includes("contracting");
  const manager = isManagerRole(user.role);
  const visReports = React.useMemo(() => visibleReports(flagOn).filter((r) =>
    (!r.contractingOnly || contractingOn || user.contractingArchive === true)
    && (!REPORT_PERM[r.key] || permAllows(perms, REPORT_PERM[r.key], manager)),
  ), [flagOn, contractingOn, user.contractingArchive, perms, manager]);

  const [from, setFrom] = React.useState("");
  const [to, setTo] = React.useState("");
  const [option, setOption] = React.useState("");
  const [exporting, setExporting] = React.useState(false);

  const allowed = visReports.find((r) => r.key === selected) ?? visReports.find((r) => !r.contractingOnly);
  const def = allowed ?? REPORTS[0];

  // إعادة ضبط الفلاتر عند تبديل التقرير
  React.useEffect(() => {
    setOption("");
    if (def.period) {
      setFrom(monthStart());
      setTo("");
    } else {
      setFrom("");
      setTo("");
    }
  }, [def]);

  const params = React.useMemo(() => {
    const p: Record<string, string> = {};
    if (def.period && from) p.from = from;
    if (def.period && to) p.to = to;
    if (def.selectParam && option) p[def.selectParam] = option;
    return p;
  }, [def, from, to, option]);

  const qs = new URLSearchParams(params).toString();
  const reportQuery = useQuery<ReportResponse>({
    queryKey: ["report", def.key, qs],
    queryFn: () => apiGet<ReportResponse>(`/api/reports/${def.key}${qs ? `?${qs}` : ""}`),
    enabled: Boolean(allowed),
  });

  React.useEffect(() => {
    const e = reportQuery.error;
    if (e instanceof ApiError && e.status === 401) onAuthError();
  }, [reportQuery.error, onAuthError]);

  const data = React.useMemo(() => reportQuery.data ? reportForPresentation(reportQuery.data) : null, [reportQuery.data]);
  const totalsRow = data ? normalizeTotals(data) : null;
  const footerRows = [...(data?.outputSummaryRows ?? []), ...(totalsRow ? [totalsRow] : [])];
  // Keep the shared index where the report supplies it; other reports retain the UI index.
  const showUiRowNumber = !data?.hasOutputIndex;
  const numberCols = React.useMemo(() => new Set(data?.numberCols ?? []), [data]);
  const accents = React.useMemo(() => new Set(data?.accentRows ?? []), [data]);

  const onExport = async () => {
    try {
      setExporting(true);
      await downloadCsv(def.key, params, data?.title || def.label);
      toast({ title: "تم التصدير", description: "نُزّل ملف CSV بنجاح" });
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) onAuthError();
      toast({ variant: "destructive", title: "تعذر التصدير", description: errMessage(e) });
    } finally {
      setExporting(false);
    }
  };

  // ===== المرحلة 8: xlsx حقيقي (نفس نموذج الجدول الذي يغذي CSV) =====
  const [exportingXlsx, setExportingXlsx] = React.useState(false);
  const onExportXlsx = async () => {
    try {
      setExportingXlsx(true);
      await fetchBlobDownload({
        url: "/api/reports/export?format=xlsx",
        method: "POST",
        token: getStoredToken(),
        body: { report: def.key, params },
        filename: `${(data?.title || def.label).replace(/\s+/g, "-") || "تقرير"}.xlsx`,
      });
      toast({ title: "تم التصدير", description: "نُزّل ملف Excel بنجاح" });
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) onAuthError();
      const status = (e as { status?: number }).status;
      if (status === 401) onAuthError();
      toast({ variant: "destructive", title: "تعذر التصدير", description: errMessage(e) });
    } finally {
      setExportingXlsx(false);
    }
  };

  if (!allowed) return <p className="p-4 text-sm text-muted-foreground">لا توجد تقارير متاحة لهذا الحساب.</p>;
  return (
    <div className="space-y-4">
      {/* الترويسة */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary-ink">
            <BarChart3 className="size-5" />
          </div>
          <div>
            <h1 className="text-lg font-bold leading-tight">مركز التقارير</h1>
            <p className="text-xs text-muted-foreground">تقارير محسوبة لحظيًا من الحركات — لا أرصدة مخزنة</p>
          </div>
        </div>
      </div>

      <div className="space-y-3">
        {/* الجلسة 15 — بلا مبدّل تقارير داخل الصفحة: الشريط العلوي (التقارير ▾ / منسدلة الوحدة في الموبايل) هو الملاحّ الوحيد */}

        {/* الفلاتر */}
          <Card>
            <CardContent className="flex flex-wrap items-end gap-3 p-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <def.icon className="size-4 shrink-0 text-primary-ink" />
                  <h2 className="text-sm font-bold">{data?.title || def.label}{def.contractingOnly && !contractingOn ? " · سجل سابق" : ""}</h2>
                  <Badge variant="outline" className="h-5 px-1.5 text-[10px] font-normal text-muted-foreground">
                    {reportCategory(def.category).label}
                  </Badge>
                </div>
                <p className="mt-0.5 text-xs text-muted-foreground">{def.desc}</p>
              </div>

              {def.period && (
                <>
                  <div className="w-36 space-y-1">
                    <Label className="text-xs text-muted-foreground">من تاريخ</Label>
                    <Input
                      type="date"
                      dir="ltr"
                      className="h-9"
                      value={from}
                      onChange={(e) => setFrom(e.target.value)}
                    />
                  </div>
                  <div className="w-36 space-y-1">
                    <Label className="text-xs text-muted-foreground">إلى تاريخ</Label>
                    <Input
                      type="date"
                      dir="ltr"
                      className="h-9"
                      value={to}
                      onChange={(e) => setTo(e.target.value)}
                    />
                  </div>
                </>
              )}

              {def.selectParam && def.options && (
                <div className="w-44 space-y-1">
                  <Label className="text-xs text-muted-foreground">{def.selectLabel}</Label>
                  <Select value={option ? option : ALL} onValueChange={(v) => setOption(v === ALL ? "" : v)}>
                    <SelectTrigger className="h-9">
                      <SelectValue placeholder="الكل" />
                    </SelectTrigger>
                    <SelectContent>
                      {def.options.map((o) => (
                        <SelectItem key={o.value || ALL} value={o.value || ALL}>
                          {o.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              <Button
                size="sm"
                variant="outline"
                className="h-9 gap-1.5"
                disabled={exportingXlsx || reportQuery.isLoading}
                onClick={onExportXlsx}
              >
                {exportingXlsx ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <FileSpreadsheet className="size-4" />
                )}
                {exportingXlsx ? "جارٍ التصدير…" : "⬇ Excel"}
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="h-9 gap-1.5"
                disabled={exporting || reportQuery.isLoading}
                onClick={onExport}
              >
                <Download className="size-4" />
                {exporting ? "جارٍ التصدير…" : "تصدير CSV"}
              </Button>
            </CardContent>
          </Card>

          {/* الرسم الشهري — مرآة CashflowChart المكتبي (أخضر وارد / أحمر منصرف) */}
          {def.key === "cashflow" && option === "monthly" && data && data.rows.length > 0 && (
            <Card className="p-0">
              <CardContent className="p-3">
                <p className="mb-2 text-xs font-semibold text-muted-foreground">الوارد والمنصرف شهريًا</p>
                <CashflowChart data={monthlyChartData(data.rows)} />
              </CardContent>
            </Card>
          )}

          {/* الجدول الموحد */}
          <Card className="p-0">
            <CardContent className="p-2 sm:p-3">
              {reportQuery.isLoading ? (
                <div className="space-y-2 p-1">
                  <Skeleton className="h-9 w-full" />
                  {Array.from({ length: 8 }).map((_, i) => (
                    <Skeleton key={i} className="h-8 w-full" />
                  ))}
                </div>
              ) : reportQuery.isError ? (
                <div className="py-10 text-center text-sm text-destructive">
                  تعذر تحميل التقرير — {errMessage(reportQuery.error)}
                </div>
              ) : !data || data.rows.length === 0 ? (
                <div className="flex flex-col items-center gap-2 py-12 text-center">
                  <ScrollText className="size-8 text-muted-foreground/40" />
                  <p className="text-sm font-medium">لا بيانات في هذه الفترة</p>
                  <p className="text-xs text-muted-foreground">جرّب توسيع الفترة أو تغيير خيارات العرض</p>
                </div>
              ) : (
                <>
                  <div className="max-h-[60vh] overflow-auto rounded-md border">
                    <Table>
                      <TableHeader className="sticky top-0 z-10 bg-muted">
                        <TableRow>
                          {showUiRowNumber && <TableHead className="w-12 text-center">#</TableHead>}
                          {data.heads.map((h, hi) => (
                            <TableHead
                              key={hi}
                              className={`whitespace-nowrap ${numberCols.has(hi) ? "text-start" : ""}`}
                            >
                              {h}
                            </TableHead>
                          ))}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {data.rows.map((row, ri) => (
                          <TableRow
                            key={ri}
                            className={accents.has(ri) ? "bg-status-done-bg font-medium" : undefined}
                          >
                            {showUiRowNumber && <TableCell className="text-center text-xs text-muted-foreground">{ri + 1}</TableCell>}
                            {row.map((cell, ci) => (
                              <TableCell
                                key={ci}
                                className={`whitespace-nowrap ${
                                  numberCols.has(ci) ? "text-start tabular-nums" : ""
                                }`}
                              >
                                {numberCols.has(ci) && typeof cell === "number"
                                  ? formatKWD(cell)
                                  : String(cell ?? "")}
                              </TableCell>
                            ))}
                          </TableRow>
                        ))}
                      </TableBody>
                      {footerRows.length > 0 && (
                        <TableFooter>
                          {footerRows.map((footerRow, ri) => (
                            <TableRow key={ri} className={`${footerRows.length === 1 ? "sticky bottom-0 " : ""}bg-muted font-semibold`}>
                              {showUiRowNumber && <TableCell className="text-center">—</TableCell>}
                              {footerRow.map((cell, ci) => (
                                <TableCell
                                  key={ci}
                                  className={`whitespace-nowrap ${
                                    numberCols.has(ci) ? "text-start tabular-nums" : ""
                                  }`}
                                >
                                  {numberCols.has(ci) && typeof cell === "number"
                                    ? formatKWD(cell)
                                    : String(cell ?? "")}
                                </TableCell>
                              ))}
                            </TableRow>
                          ))}
                        </TableFooter>
                      )}
                    </Table>
                  </div>
                  {data.note && (
                    <p className="mt-2 text-xs leading-relaxed text-muted-foreground">📝 {data.note}</p>
                  )}
                  {/* (جولة 9 — R9-b) رابط قائمة السندات المعنية — من التقرير إلى الشاشة المقصودة */}
                  {data.link?.action === "unlinked-expense-vouchers" && onOpenUnlinkedVouchers && (
                    <div className="mt-2">
                      <Button variant="outline" size="sm" className="h-8 gap-1.5" onClick={onOpenUnlinkedVouchers}>
                        <ScrollText className="size-3.5" />
                        {data.link.label}
                      </Button>
                    </div>
                  )}
                </>
              )}
            </CardContent>
          </Card>
      </div>
    </div>
  );
}
