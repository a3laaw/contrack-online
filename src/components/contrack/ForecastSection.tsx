"use client";

/**
 * م1 — قسم «التنبؤ بالأعمال» في صفحة الدفعات (docs/daily-report-forecast-design.md §3.3/§9.3):
 * الرؤيتان المتقابلتان فوق القائم حصرًا — مؤشرات عليا (المستخلص القادم المتوقع ·
 * الفجوة الكلية · تغطية الرسمي للميداني) + جدول البنود (تعاقدي/ميداني/موثق/رسمي/فجوة)
 * + منحنى S (ميداني × رسمي تراكميًا ماليًا) + بطاقات التحذيرات الثلاثة المشتقة لحظيًا.
 * م2 §10 — المحرك: زر «حوّل التنبؤ إلى مسودة مستخلص» (حوار النموذج الجاهز — الإنشاء
 * فوق POST /api/invoices القائم بـstate=مسودة وعلامة fromForecast) + قسم «مطابقة
 * الباطن بالميدان» المشتق لحظيًا من شهادات SubIPC المعتمدة/المدفوعة — صفر جداول
 * ولا أعمدة، والمال يعبر حصرًا عبر اعتماد موقّع (مقترحات لا أفعال — حراسة التصور §3).
 * م3 §11 — التشغيل الكامل: ثلاثة أقسام قراءة حصرًا بعد قسم الباطن — «الطلب على
 * المواد» (المتبقي × الاستهلاك المعياري المشتق من سجل الصرف الفعلي — المرتجع
 * يُخصم، وبلا سجل ⇒ بلا صف) + «العمالة والأطقم» (أفق من أقصى إتمام متوقع ×
 * تكلفة توزيعات المسيرات المعتمدة) + «النقد المتوقع» (الإجمالي − محتجز − استرداد
 * دفعة + الأرصدة الثلاثة) — لا حركة مخزنية ولا مالية تلقائية إطلاقًا.
 */

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Banknote, Building2, FilePlus2, Hourglass, Package, RotateCcw, Sparkles, TrendingDown, Users, Wallet } from "lucide-react";
import { CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { useToast } from "@/hooks/use-toast";
import { apiGet, apiPost } from "./api";
import { errMessage } from "./contrack-types";
import type { ForecastResponse, ForecastWarningDTO } from "./contrack-types";
import { deriveDraftProposal, type DraftProposalLine } from "@/lib/forecast-core";
import { formatKWD } from "@/lib/format";

/** منتقي as-of — نفس نمط ز3 (افتح كما كان في…) */
function todayStr(): string {
  return new Date().toISOString().slice(0, 10);
}

const WARNING_ICON: Record<ForecastWarningDTO["kind"], React.ComponentType<{ className?: string }>> = {
  late_billing: Banknote,
  overrun: TrendingDown,
  stalled: Hourglass,
};

const chartConfig = {
  fieldCum: { label: "الميداني", color: "var(--chart-2)" },
  officialCum: { label: "الرسمي", color: "var(--chart-1)" },
} satisfies ChartConfig;

/** صياغة رقم بإشارته للفجوة — الموجبة بلا + تكفي، والسالبة بإشارة النص */
function signed(n: number): string {
  return n < 0 ? `−${Math.abs(n)}` : `${n}`;
}

export function ForecastSection({ contractId }: { contractId: number }) {
  const [asOf, setAsOf] = React.useState<string | null>(null);
  const [asOfDraft, setAsOfDraft] = React.useState("");
  const historical = asOf !== null;
  const qc = useQueryClient();
  const { toast } = useToast();

  // م2 — حالة حوار التحويل (النموذج الجاهز: يقترح — والمالك يحرر ثم يقدّم ويعتمد)
  const [convertOpen, setConvertOpen] = React.useState(false);
  const [invoiceDate, setInvoiceDate] = React.useState("");
  const [description, setDescription] = React.useState("");

  const q = useQuery<ForecastResponse>({
    queryKey: ["contract", contractId, "forecast", asOf ?? "live"],
    queryFn: () => apiGet<ForecastResponse>(`/api/contracts/${contractId}/forecast${asOf ? `?asOf=${asOf}` : ""}`),
  });

  const t = q.data?.totals;
  const rows = q.data?.rows ?? [];
  const warnings = q.data?.warnings ?? [];
  const sCurve = q.data?.sCurve ?? [];
  const subMatch = q.data?.subMatch ?? [];
  const draftInvoice = q.data?.draftInvoice ?? null;
  const contract = q.data?.contract;
  // م3 §11 — التشغيل الكامل: المواد/العمالة/النقد/الأطقم السارية
  const materialsByItem = q.data?.materials?.byStockItem ?? [];
  const labor = q.data?.labor;
  const cash = q.data?.cash;
  const assignedCrew = q.data?.assignedCrew ?? [];

  // م2 §10.1 — أسطر المسودة المقترحة تُشتق لحظيًا من صفوف التنبؤ نفسها (النواة النقية نفسها)
  const proposal = React.useMemo(() => deriveDraftProposal(rows), [rows]);
  const canConvert = !historical && proposal.lines.length > 0 && !draftInvoice;
  const convertBlockReason = draftInvoice
    ? `لديك مسودة مستخلص قائمة (${draftInvoice.invoiceNumber}) — حرّرها أو ألغِها قبل التحويل من جديد`
    : proposal.lines.length === 0
      ? "لا فجوات موجبة للتحويل — التنفيذ المستخلص يغطي الميداني"
      : "";

  const openConvert = () => {
    setInvoiceDate(q.data?.today || todayStr());
    setDescription(`مستخلص مقترح من التنبؤ — فجوات موجبة${contract?.contractNumber ? ` — عقد ${contract.contractNumber}` : ""}`);
    setConvertOpen(true);
  };

  const createDraft = useMutation({
    mutationFn: () =>
      apiPost<{ invoice: { invoiceNumber: string } }>("/api/invoices", {
        customerId: contract?.customerId,
        contractId,
        invoiceDate,
        description,
        notes: "مقترح آلي من التنبؤ بالأعمال (م2) — الفجوات الموجبة لحظة التحويل",
        state: "مسودة",
        fromForecast: true,
        items: proposal.lines.map((l) => ({
          description: `${l.itemNo} — ${l.description}`,
          quantity: l.proposedQty,
          unitPrice: l.unitPrice,
          boqItemId: l.boqItemId,
        })),
      }),
    onSuccess: (r) => {
      toast({
        title: "أُنشئت المسودة",
        description: `مسودة ${r.invoice.invoiceNumber} — حرّرها ثم قدّمها واعتمدها`,
      });
      setConvertOpen(false);
      qc.invalidateQueries({ queryKey: ["contract", contractId] });
      qc.invalidateQueries({ queryKey: ["invoices"] });
    },
    onError: (e) => toast({ variant: "destructive", title: "تعذر إنشاء المسودة", description: errMessage(e) }),
  });

  return (
    <Card>
      <CardHeader className="p-0 pb-2">
        <CardTitle className="flex flex-wrap items-center justify-between gap-2 text-base">
          <span className="flex items-center gap-1.5">
            <Sparkles className="size-4 text-primary-ink/70" aria-hidden />
            التنبؤ بالأعمال — المصالحة
          </span>
          {historical ? (
            <span className="flex flex-wrap items-center gap-1.5">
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
            </span>
          ) : (
            <span className="flex items-center gap-1.5">
              <Input
                type="date"
                className="h-8 w-40"
                value={asOfDraft}
                max={todayStr()}
                aria-label="المصالحة كما كانت في تاريخ"
                onChange={(e) => setAsOfDraft(e.target.value)}
              />
              <Button size="sm" variant="outline" className="h-8" disabled={!asOfDraft} onClick={() => setAsOf(asOfDraft)}>
                كما كانت في…
              </Button>
            </span>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent className="p-0">
        {q.isLoading ? (
          <div className="space-y-2 p-3" aria-busy="true">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-40 w-full" />
          </div>
        ) : q.isError ? (
          <p className="p-3 text-sm text-destructive">{errMessage(q.error)}</p>
        ) : rows.length === 0 ? (
          <p className="p-3 text-center text-sm text-muted-foreground">
            لا بنود ظاهرة للمصالحة — أضف بنود مقايسة أو سجلات تنفيذ ثم عُد.
          </p>
        ) : (
          <div className="space-y-3 p-3">
            {/* ① المؤشرات العليا — §3.3: المتوقع القادم · الفجوة الكلية · التغطية */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-lg border p-3">
                <p className="text-xs text-muted-foreground">المستخلص القادم المتوقع</p>
                <p className="mt-1 text-lg font-bold tabular-nums text-primary-ink" dir="ltr">
                  {formatKWD(t?.expectedNextIpc ?? 0)}
                </p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">فجوات موجبة: أعمال منفذة لم تُستخلص بعد</p>
              </div>
              <div className="rounded-lg border p-3">
                <p className="text-xs text-muted-foreground">الفجوة الكلية (ميداني − رسمي)</p>
                <p
                  className={`mt-1 text-lg font-bold tabular-nums ${((t?.totalGapValue ?? 0) < 0 ? "text-destructive" : "")}`}
                  dir="ltr"
                >
                  {formatKWD(t?.totalGapValue ?? 0)}
                </p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  ميداني {formatKWD(t?.fieldAmount ?? 0)} · رسمي {formatKWD(t?.officialAmount ?? 0)}
                </p>
              </div>
              <div className="rounded-lg border p-3">
                <p className="text-xs text-muted-foreground">تغطية الرسمي للميداني</p>
                <p
                  className={`mt-1 text-lg font-bold tabular-nums ${
                    (t?.coveragePct ?? 0) > 100 ? "text-destructive" : (t?.coveragePct ?? 0) >= 95 ? "text-status-done" : "text-status-warn"
                  }`}
                  dir="ltr"
                >
                  {(t?.coveragePct ?? 0).toLocaleString("en-US", { maximumFractionDigits: 1 })}٪
                </p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  {(t?.coveragePct ?? 0) > 100 ? "فوترة تتجاوز الميدان — استباق مقلق" : "النقص = أعمال غير مستخلصة"}
                </p>
              </div>
            </div>

            {/* ② بطاقات التحذيرات الثلاثة — مشتقة لحظيًا لا مخزنة (§3.2) */}
            {warnings.length > 0 && (
              <div className="space-y-2" role="list" aria-label="تحذيرات التنبؤ">
                {warnings.map((w) => {
                  const Icon = WARNING_ICON[w.kind];
                  const tone =
                    w.kind === "stalled" || w.kind === "overrun"
                      ? "border-destructive/40 bg-destructive/5 text-destructive"
                      : "border-warn-soft bg-warn-soft text-warn-ink";
                  return (
                    <div key={`${w.kind}-${w.boqItemId}`} role="listitem" className={`flex items-start gap-2 rounded-lg border p-2.5 ${tone}`}>
                      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
                      <div className="min-w-0">
                        <p className="text-xs font-bold">{w.title}</p>
                        <p className="text-[11px] leading-relaxed opacity-90">{w.message}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            {warnings.length === 0 && (
              <p className="text-center text-[11px] text-muted-foreground">لا تحذيرات — الرؤيتان متوافقتان حاليًا.</p>
            )}

            {/* ③ منحنى S — الميداني × الرسمي تراكميًا ماليًا عبر الزمن */}
            <div className="rounded-lg border p-3">
              <p className="text-xs font-bold">منحنى S — التراكمي الميداني × الرسمي</p>
              {sCurve.length < 2 ? (
                <p className="py-6 text-center text-xs text-muted-foreground">
                  نقاط المنحنى تُشتق من تواريخ التنفيذ والاعتمادات — تحتاج حركتين مؤرختين على الأقل.
                </p>
              ) : (
                <ChartContainer config={chartConfig} className="mt-2 h-56 w-full">
                  <LineChart data={sCurve} margin={{ top: 8, left: 8, right: 8, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                    <XAxis
                      dataKey="date"
                      tickFormatter={(v: string) => v.slice(5)}
                      tick={{ fontSize: 10 }}
                      reversed={false}
                    />
                    <YAxis
                      width={56}
                      tick={{ fontSize: 10 }}
                      tickFormatter={(v: number) => (Math.abs(v) >= 1000 ? `${Math.round(v / 1000)}k` : `${v}`)}
                    />
                    <ChartTooltip content={<ChartTooltipContent indicator="line" />} />
                    <Line type="monotone" dataKey="fieldCum" stroke="var(--color-fieldCum)" strokeWidth={2} dot={false} isAnimationActive={false} />
                    <Line type="monotone" dataKey="officialCum" stroke="var(--color-officialCum)" strokeWidth={2} dot={false} isAnimationActive={false} />
                  </LineChart>
                </ChartContainer>
              )}
            </div>

            {/* ④ جدول البنود — الرؤيتان لكل بند (سطح المكتب) */}
            <p className="text-[11px] text-muted-foreground">الميداني من سجلات التنفيذ، والموثق ميدانيًا منها ما وثّقه مهندس الموقع. الرسمي من المستخلصات المعتمدة المرتبطة ببند الكميات.</p>
            <div className="hidden md:block">
              <p className="mb-1.5 text-xs font-bold">الرؤيتان لكل بند</p>
              <div className="max-h-96 overflow-y-auto rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="sticky top-0 bg-card">البند</TableHead>
                      <TableHead className="sticky top-0 bg-card text-center">التعاقدي</TableHead>
                      <TableHead className="sticky top-0 bg-card text-center">الميداني</TableHead>
                      <TableHead className="sticky top-0 bg-card text-center">موثق ميدانيًا</TableHead>
                      <TableHead className="sticky top-0 bg-card text-center">الرسمي</TableHead>
                      <TableHead className="sticky top-0 bg-card text-center">الفجوة</TableHead>
                      <TableHead className="sticky top-0 bg-card text-end">قيمة الفجوة</TableHead>
                      <TableHead className="sticky top-0 bg-card text-center">إنجاز متوقع</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.map((r) => (
                      <TableRow key={r.boqItemId}>
                        <TableCell>
                          <span className="block text-xs tabular-nums text-muted-foreground" dir="ltr">{r.itemNo}</span>
                          <span className="line-clamp-1 text-xs">{r.description}</span>
                        </TableCell>
                        <TableCell className="text-center text-xs tabular-nums" dir="ltr">{r.contractQty}</TableCell>
                        <TableCell className="text-center text-xs tabular-nums" dir="ltr">
                          {r.fieldQty}
                          <span className="ms-1 text-[10px] text-muted-foreground">{r.unit}</span>
                        </TableCell>
                        <TableCell className="text-center text-xs tabular-nums text-muted-foreground" dir="ltr">{r.documentedQty}</TableCell>
                        <TableCell className="text-center text-xs tabular-nums" dir="ltr">{r.officialQty}</TableCell>
                        <TableCell className={`text-center text-xs font-bold tabular-nums ${r.gapQty < 0 ? "text-destructive" : r.gapQty > 0 ? "text-warn-ink" : ""}`} dir="ltr">
                          {signed(r.gapQty)}
                        </TableCell>
                        <TableCell className={`text-end text-xs font-bold tabular-nums ${r.gapValue < 0 ? "text-destructive" : r.gapValue > 0 ? "text-primary-ink" : ""}`} dir="ltr">
                          {formatKWD(r.gapValue)}
                        </TableCell>
                        <TableCell className="text-center text-xs tabular-nums" dir="ltr">
                          {r.expectedFinish || "—"}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </div>

            {/* بطاقات الجوال — تناسق 390 بلا تمرير أفقي (لمس 44px) */}
            <div className="space-y-2 md:hidden">
              <p className="text-xs font-bold">الرؤيتان لكل بند</p>
              {rows.map((r) => (
                <div key={r.boqItemId} className="rounded-lg border p-3">
                  <div className="flex items-start justify-between gap-2">
                    <span className="min-w-0 text-sm font-bold">
                      <span className="me-1.5 tabular-nums text-muted-foreground" dir="ltr">{r.itemNo}</span>
                      {r.description}
                    </span>
                    <span className={`shrink-0 text-sm font-bold tabular-nums ${r.gapValue < 0 ? "text-destructive" : r.gapValue > 0 ? "text-primary-ink" : ""}`} dir="ltr">
                      {formatKWD(r.gapValue)}
                    </span>
                  </div>
                  <div className="mt-2 grid grid-cols-4 gap-2 text-center text-xs">
                    <div>
                      <div className="text-[10px] text-muted-foreground">تعاقدي</div>
                      <div className="font-bold tabular-nums" dir="ltr">{r.contractQty}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-muted-foreground">ميداني</div>
                      <div className="font-bold tabular-nums" dir="ltr">{r.fieldQty}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-muted-foreground">موثق ميدانيًا</div>
                      <div className="tabular-nums" dir="ltr">{r.documentedQty}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-muted-foreground">رسمي</div>
                      <div className="font-bold tabular-nums" dir="ltr">{r.officialQty}</div>
                    </div>
                  </div>
                  <p className="mt-2 text-[11px] text-muted-foreground">
                    الفجوة{" "}
                    <span className={`font-bold tabular-nums ${r.gapQty < 0 ? "text-destructive" : ""}`} dir="ltr">
                      {signed(r.gapQty)} {r.unit}
                    </span>
                    {r.expectedFinish && (
                      <>
                        {" · "}إنجاز متوقع <span className="tabular-nums" dir="ltr">{r.expectedFinish}</span>
                      </>
                    )}
                  </p>
                </div>
              ))}
            </div>

            {/* ⑤ م2 §10.1/§10.3 — زر التحويل: النموذج الجاهز (مقترحات لا أفعال — بضغطة صريحة) */}
            {!historical && (
              <div className="flex flex-col gap-1.5 rounded-lg border bg-muted/30 p-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="text-xs font-bold">تحويل الفجوات الموجبة إلى مسودة مستخلص</p>
                  <p className="text-[11px] text-muted-foreground">
                    {canConvert
                      ? `${proposal.lines.length} بندًا مقترحًا بإجمالي ${formatKWD(proposal.total)} — حوار جاهز يحرَّره ثم يقدّمه ويعتمده`
                      : convertBlockReason}
                  </p>
                </div>
                <Button size="sm" className="h-9 shrink-0" disabled={!canConvert} onClick={openConvert}>
                  <FilePlus2 className="size-4" aria-hidden />
                  حوّل التنبؤ إلى مسودة مستخلص
                </Button>
              </div>
            )}
            {historical && (
              <p className="text-[11px] text-muted-foreground">
                وضع تاريخي — قراءة فقط. التحويل إلى مسودة متاح من العرض الحي حصرًا.
              </p>
            )}

            {/* ⑥ م2 §10.1/§10.3 — مطابقة الباطن بالميدان (شهادات SubIPC المعتمدة/المدفوعة) */}
            {subMatch.length > 0 && (
              <div className="rounded-lg border p-3">
                <p className="flex items-center gap-1.5 text-xs font-bold">
                  <Building2 className="size-4 text-muted-foreground" aria-hidden />
                  مطابقة الباطن بالميدان — شهادات SubIPC المعتمدة/المدفوعة
                </p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  المقارنة الحاكمة بالكمية — مبلغ الباطن بأسعاره عرض مرجعي حصرًا (أسعار الباطن ليست أسعار العقد).
                </p>
                {/* سطح المكتب */}
                <div className="mt-2 hidden max-h-96 overflow-y-auto rounded-lg border md:block">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="sticky top-0 bg-card">البند</TableHead>
                        <TableHead className="sticky top-0 bg-card text-center">الميداني</TableHead>
                        <TableHead className="sticky top-0 bg-card text-center">فوتره الباطن</TableHead>
                        <TableHead className="sticky top-0 bg-card text-center">الفجوة الباطنية</TableHead>
                        <TableHead className="sticky top-0 bg-card text-end">مبلغ الباطن (مرجعي)</TableHead>
                        <TableHead className="sticky top-0 bg-card">المعنى</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {subMatch.map((m) => (
                        <TableRow key={m.boqItemId}>
                          <TableCell>
                            <span className="block text-xs tabular-nums text-muted-foreground" dir="ltr">{m.itemNo}</span>
                            <span className="line-clamp-1 text-xs">{m.description}</span>
                          </TableCell>
                          <TableCell className="text-center text-xs tabular-nums" dir="ltr">
                            {m.fieldQty}
                            <span className="ms-1 text-[10px] text-muted-foreground">{m.unit}</span>
                          </TableCell>
                          <TableCell className="text-center text-xs tabular-nums" dir="ltr">{m.subBilledQty}</TableCell>
                          <TableCell className={`text-center text-xs font-bold tabular-nums ${m.gapQty < 0 ? "text-destructive" : m.gapQty > 0 ? "text-warn-ink" : ""}`} dir="ltr">
                            {signed(m.gapQty)}
                          </TableCell>
                          <TableCell className="text-end text-xs tabular-nums text-muted-foreground" dir="ltr">
                            {formatKWD(m.subBilledAmount)}
                          </TableCell>
                          <TableCell className="text-[11px] text-muted-foreground">{m.meaning || "متوافق"}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
                {/* بطاقات الجوال */}
                <div className="mt-2 space-y-2 md:hidden">
                  {subMatch.map((m) => (
                    <div key={m.boqItemId} className="rounded-lg border p-3">
                      <div className="flex items-start justify-between gap-2">
                        <span className="min-w-0 text-sm font-bold">
                          <span className="me-1.5 tabular-nums text-muted-foreground" dir="ltr">{m.itemNo}</span>
                          {m.description}
                        </span>
                        <span className={`shrink-0 text-sm font-bold tabular-nums ${m.gapQty < 0 ? "text-destructive" : m.gapQty > 0 ? "text-warn-ink" : ""}`} dir="ltr">
                          {signed(m.gapQty)} {m.unit}
                        </span>
                      </div>
                      <div className="mt-2 grid grid-cols-3 gap-2 text-center text-xs">
                        <div>
                          <div className="text-[10px] text-muted-foreground">ميداني</div>
                          <div className="font-bold tabular-nums" dir="ltr">{m.fieldQty}</div>
                        </div>
                        <div>
                          <div className="text-[10px] text-muted-foreground">فوتره الباطن</div>
                          <div className="font-bold tabular-nums" dir="ltr">{m.subBilledQty}</div>
                        </div>
                        <div>
                          <div className="text-[10px] text-muted-foreground">مبلغه (مرجعي)</div>
                          <div className="tabular-nums" dir="ltr">{formatKWD(m.subBilledAmount)}</div>
                        </div>
                      </div>
                      {m.meaning && <p className="mt-2 text-[11px] text-muted-foreground">{m.meaning}</p>}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* ⑦ م3 §11.3 — الطلب على المواد: المتبقي × الاستهلاك المعياري من سجل الصرف الفعلي */}
            <div className="rounded-lg border p-3">
              <p className="flex items-center gap-1.5 text-xs font-bold">
                <Package className="size-4 text-muted-foreground" aria-hidden />
                الطلب على المواد — المتبقي × الاستهلاك المعياري
              </p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                المعدل مشتق من إذون الصرف المرتبطة بالبنود (المرتجع يُخصم — صافي الاستهلاك هو الحقيقي) — بلا سجل صرف ⇒ بلا صف (مشتق لا خريطة مخزنة — G9).
              </p>
              {materialsByItem.length === 0 ? (
                <p className="py-3 text-center text-xs text-muted-foreground">
                  لا استهلاك مسجل بعد على بنود جارية — الخريطة تُشتق تلقائيًا من إذون الصرف المرتبطة بالبنود.
                </p>
              ) : (
                <>
                  {/* سطح المكتب */}
                  <div className="mt-2 hidden max-h-96 overflow-y-auto rounded-lg border md:block">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead className="sticky top-0 bg-card">الصنف</TableHead>
                          <TableHead className="sticky top-0 bg-card text-center">المصروف حتى الآن</TableHead>
                          <TableHead className="sticky top-0 bg-card text-center">الطلب المتوقع</TableHead>
                          <TableHead className="sticky top-0 bg-card text-end">قيمة الطلب</TableHead>
                          <TableHead className="sticky top-0 bg-card">بنود المصدر</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {materialsByItem.map((m) => (
                          <TableRow key={m.itemId}>
                            <TableCell>
                              <span className="text-xs font-bold">{m.itemName}</span>
                              {m.itemUnit && <span className="ms-1 text-[10px] text-muted-foreground">({m.itemUnit})</span>}
                            </TableCell>
                            <TableCell className="text-center text-xs tabular-nums text-muted-foreground" dir="ltr">
                              {m.consumedQty}
                            </TableCell>
                            <TableCell className="text-center text-xs font-bold tabular-nums text-primary-ink" dir="ltr">
                              {m.demandQty}
                            </TableCell>
                            <TableCell className="text-end text-xs font-bold tabular-nums" dir="ltr">
                              {formatKWD(m.demandValue)}
                            </TableCell>
                            <TableCell className="text-[11px] tabular-nums text-muted-foreground" dir="ltr">{m.sources}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                  {/* بطاقات الجوال */}
                  <div className="mt-2 space-y-2 md:hidden">
                    {materialsByItem.map((m) => (
                      <div key={m.itemId} className="rounded-lg border p-3">
                        <div className="flex items-start justify-between gap-2">
                          <span className="min-w-0 text-sm font-bold">
                            {m.itemName}
                            {m.itemUnit && <span className="ms-1 text-[10px] font-normal text-muted-foreground">({m.itemUnit})</span>}
                          </span>
                          <span className="shrink-0 text-sm font-bold tabular-nums text-primary-ink" dir="ltr">
                            {m.demandQty}
                          </span>
                        </div>
                        <p className="mt-1.5 text-[11px] text-muted-foreground">
                          مصروف حتى الآن <span className="tabular-nums" dir="ltr">{m.consumedQty}</span>
                          {" · "}قيمة الطلب <span className="font-bold tabular-nums" dir="ltr">{formatKWD(m.demandValue)}</span>
                        </p>
                        <p className="mt-1 text-[11px] tabular-nums text-muted-foreground" dir="ltr">{m.sources}</p>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>

            {/* ⑧ م3 §11.3 — العمالة والأطقم: الأفق والتكلفة المتوقعة للإتمام */}
            <div className="rounded-lg border p-3">
              <p className="flex items-center gap-1.5 text-xs font-bold">
                <Users className="size-4 text-muted-foreground" aria-hidden />
                العمالة والأطقم — الأفق والتكلفة المتوقعة
              </p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                الأفق من أقصى إتمام متوقع بالبنود النشطة — التكلفة بمتوسط آخر 3 شهور بها توزيع من مسيرات معتمدة/مدفوعة (تقدير لا يختلق).
              </p>
              <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
                <div className="rounded-lg border bg-muted/30 p-3">
                  <p className="text-[11px] text-muted-foreground">التكلفة الشهرية الحالية</p>
                  <p className="mt-1 text-base font-bold tabular-nums" dir="ltr">
                    {labor?.monthlyCostAvg != null ? formatKWD(labor.monthlyCostAvg) : "—"}
                  </p>
                  <p className="mt-0.5 text-[10px] text-muted-foreground">
                    {labor?.monthlyCostAvg != null ? `${labor.monthsUsed} شهر بها توزيع` : "لا توزيعات عمالة معتمدة للعقد"}
                  </p>
                </div>
                <div className="rounded-lg border bg-muted/30 p-3">
                  <p className="text-[11px] text-muted-foreground">الإتمام المتوقع للأطقم</p>
                  <p className="mt-1 text-base font-bold tabular-nums" dir="ltr">
                    {labor?.expectedFinishDate ?? "—"}
                  </p>
                  <p className="mt-0.5 text-[10px] text-muted-foreground">
                    {labor?.monthsRemaining != null ? `≈ ${labor.monthsRemaining} شهر عمل متبقٍ` : "لا بنود نشطة بأفق إتمام"}
                  </p>
                </div>
                <div className="rounded-lg border bg-muted/30 p-3">
                  <p className="text-[11px] text-muted-foreground">تكلفة العمالة المتوقعة للإتمام</p>
                  <p className="mt-1 text-base font-bold tabular-nums text-primary-ink" dir="ltr">
                    {labor?.expectedLaborCost != null ? formatKWD(labor.expectedLaborCost) : "—"}
                  </p>
                  <p className="mt-0.5 text-[10px] text-muted-foreground">الشهرية × الشهور المتبقية — تقدير لحظي</p>
                </div>
              </div>
              {assignedCrew.length > 0 && (
                <div className="mt-2">
                  <p className="text-[11px] font-bold text-muted-foreground">الأطقم السارية على العقد (سياق عرض — لا توليد تكليفات)</p>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {assignedCrew.map((c) => (
                      <Badge key={c.employeeId} variant="outline" className="text-[11px]">
                        {c.name}
                        {c.role ? ` — ${c.role}` : ""}
                        <span className="ms-1 tabular-nums text-muted-foreground" dir="ltr">{c.allocationPct}٪</span>
                      </Badge>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* ⑨ م3 §11.3 — النقد المتوقع: صيغة المالك — الإجمالي − محتجز − استرداد دفعة */}
            <div className="rounded-lg border p-3">
              <p className="flex items-center gap-1.5 text-xs font-bold">
                <Wallet className="size-4 text-muted-foreground" aria-hidden />
                النقد المتوقع — المستخلص القادم بعد المحتجزات واسترداد الدفعة
              </p>
              <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-4">
                <div className="rounded-lg border-2 border-primary/30 bg-primary/5 p-3">
                  <p className="text-[11px] text-muted-foreground">النقد الصافي المتوقع</p>
                  <p className="mt-1 text-lg font-bold tabular-nums text-primary-ink" dir="ltr">
                    {formatKWD(cash?.netExpected ?? 0)}
                  </p>
                  <p className="mt-0.5 text-[10px] leading-relaxed text-muted-foreground">
                    إجمالي {formatKWD(cash?.gross ?? 0)} − محتجز{" "}
                    <span className="tabular-nums" dir="ltr">{cash?.retentionRateUsedPct ?? 0}٪</span> ({formatKWD(cash?.retentionNext ?? 0)}) − استرداد دفعة{" "}
                    {formatKWD(cash?.advanceRecoveryNext ?? 0)}
                  </p>
                </div>
                <div className="rounded-lg border bg-muted/30 p-3">
                  <p className="text-[11px] text-muted-foreground">المحتجزات المتراكمة المحتفظ بها</p>
                  <p className="mt-1 text-base font-bold tabular-nums" dir="ltr">
                    {formatKWD(cash?.retentionHeld ?? 0)}
                  </p>
                  <p className="mt-0.5 text-[10px] text-muted-foreground">نقد مؤجل حتى الإفراج (معتمد حصرًا)</p>
                </div>
                <div className="rounded-lg border bg-muted/30 p-3">
                  <p className="text-[11px] text-muted-foreground">الذمم المفتوحة غير المحصلة</p>
                  <p className="mt-1 text-base font-bold tabular-nums" dir="ltr">
                    {formatKWD(cash?.openReceivables ?? 0)}
                  </p>
                  <p className="mt-0.5 text-[10px] text-muted-foreground">المعتمد ناقص ما حُصّل منه</p>
                </div>
                <div className="rounded-lg border bg-muted/30 p-3">
                  <p className="text-[11px] text-muted-foreground">الدفعة المتبقية للسداد</p>
                  <p className="mt-1 text-base font-bold tabular-nums" dir="ltr">
                    {formatKWD(cash?.advanceRemaining ?? 0)}
                  </p>
                  <p className="mt-0.5 text-[10px] text-muted-foreground">
                    مسترد منها حتى الآن {formatKWD(cash?.advanceRecoveredToDate ?? 0)}
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}
      </CardContent>

      {/* حوار التحويل — النموذج الجاهز §10.3: جدول المقترح + التاريخ + الوصف ثم POST فوق القائم */}
      <Dialog open={convertOpen} onOpenChange={setConvertOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>تحويل التنبؤ إلى مسودة مستخلص</DialogTitle>
            <DialogDescription>
              الأسطر المقترحة من الفجوات الموجبة حصرًا — الكمية لا تتجاوز متاح البند. المسودة تُنشأ بلا قيد مالي
              ولا لقطات (ز2) — التقديم والاعتماد يبقيان قرارك الموقّع.
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-64 overflow-y-auto rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>البند</TableHead>
                  <TableHead className="text-center">الكمية المقترحة</TableHead>
                  <TableHead className="text-end">السعر</TableHead>
                  <TableHead className="text-end">القيمة</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {proposal.lines.map((l: DraftProposalLine) => (
                  <TableRow key={l.boqItemId}>
                    <TableCell>
                      <span className="block text-xs tabular-nums text-muted-foreground" dir="ltr">{l.itemNo}</span>
                      <span className="line-clamp-1 text-xs">{l.description}</span>
                      {l.cappedToAvailable && (
                        <Badge variant="warn" className="mt-1 text-[10px]">قُصّت إلى متاح البند</Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-center text-xs font-bold tabular-nums" dir="ltr">
                      {l.proposedQty}
                      <span className="ms-1 text-[10px] font-normal text-muted-foreground">{l.unit}</span>
                    </TableCell>
                    <TableCell className="text-end text-xs tabular-nums" dir="ltr">{l.unitPrice}</TableCell>
                    <TableCell className="text-end text-xs font-bold tabular-nums" dir="ltr">{formatKWD(l.amount)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <div className="flex items-center justify-between rounded-lg border bg-muted/30 px-3 py-2 text-sm">
            <span className="font-bold">إجمالي المسودة المقترحة</span>
            <span className="font-bold tabular-nums text-primary-ink" dir="ltr">{formatKWD(proposal.total)}</span>
          </div>
          <div className="grid grid-cols-1 gap-3">
            <div>
              <label className="mb-1 block text-xs font-bold" htmlFor="forecast-draft-date">تاريخ المستخلص</label>
              <Input
                id="forecast-draft-date"
                type="date"
                value={invoiceDate}
                max={todayStr()}
                onChange={(e) => setInvoiceDate(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold" htmlFor="forecast-draft-desc">الوصف</label>
              <Input
                id="forecast-draft-desc"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                maxLength={200}
              />
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setConvertOpen(false)} disabled={createDraft.isPending}>
              إلغاء
            </Button>
            <Button onClick={() => createDraft.mutate()} disabled={createDraft.isPending || !invoiceDate}>
              {createDraft.isPending ? "جارٍ الإنشاء…" : "إنشاء المسودة"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
