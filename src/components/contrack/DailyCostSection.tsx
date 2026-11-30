"use client";

/**
 * ق4 — تقرير مصروفات المشروع يوم بيوم (docs/project-controls-design.md §9):
 * قسم قراءة حصرًا فوق GET /api/contracts/[id]/daily-cost?from=&to= — الدمج الثلاثي
 * باليوم: السندات المصروفية + المواد (صرف − مرتجع) + العمالة المشتقة من ق2
 * (المقام الموثق ÷30 وحضور بلا تكليف إلى سلة «غير مخصص» موسومة خارج العقد —
 * الفجوة تُرى لا تُخفى). جدول سطح المكتب + بطاقات الجوال بنفس النمط الموثق،
 * ومنتقي نطاق تاريخ (الافتراضي آخر 30 يوماً — سقف 366 يوماً خادمي).
 * G9: اشتقاق لحظي — صفر جداول وصفر كتابة (مقترحات لا أفعال).
 */

import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { CalendarRange, Coins, Layers, Receipt, Users } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
import { apiGet } from "./api";
import { errMessage } from "./contrack-types";
import { formatKWD } from "@/lib/format";

interface DailyCostDayDTO {
  date: string;
  vouchers: number;
  materials: number;
  labor: number;
  total: number;
  voucherCount: number;
  docCount: number;
  employeeCount: number;
}

interface DailyCostResponse {
  range: { from: string; to: string };
  days: DailyCostDayDTO[];
  totals: { vouchers: number; materials: number; labor: number; total: number };
  unassigned: { date: string; amount: number; employees: { id: number; name: string }[] }[];
  unassignedTotal: number;
}

function todayStr(): string {
  return new Date().toISOString().slice(0, 10);
}

function daysAgoStr(n: number): string {
  return new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
}

/** مكون قيمة مع تأشير السالب — المواد المرتجعة والهوامش السالبة تُرى لا تُقنَّع */
function money(n: number): React.ReactNode {
  const cls = n < 0 ? "text-destructive font-bold" : "";
  return <span className={`tabular-nums ${cls}`} dir="ltr">{formatKWD(n)}</span>;
}

export function DailyCostSection({ contractId, cur }: { contractId: number; cur: string }) {
  const [from, setFrom] = React.useState(daysAgoStr(29));
  const [to, setTo] = React.useState(todayStr());
  const [applied, setApplied] = React.useState({ from: daysAgoStr(29), to: todayStr() });

  const q = useQuery<DailyCostResponse>({
    queryKey: ["contract", contractId, "daily-cost", applied.from, applied.to],
    queryFn: () =>
      apiGet<DailyCostResponse>(`/api/contracts/${contractId}/daily-cost?from=${applied.from}&to=${applied.to}`),
  });

  const days = q.data?.days ?? [];
  const totals = q.data?.totals;
  const unassigned = q.data?.unassigned ?? [];
  const rangeDays =
    Math.round((new Date(`${applied.to}T00:00:00Z`).getTime() - new Date(`${applied.from}T00:00:00Z`).getTime()) / 86400000) + 1;

  return (
    <Card className="border-border/70" id="doc-print-area-daily-cost">
      <CardHeader className="p-4 pb-0 md:p-6 md:pb-0">
        <CardTitle className="flex flex-wrap items-center justify-between gap-2 text-base">
          <span className="flex items-center gap-1.5">
            <Receipt className="size-4 text-muted-foreground" aria-hidden />
            مصروفات المشروع يوم بيوم
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            <Input
              type="date"
              className="h-8 w-36"
              value={from}
              max={to}
              aria-label="من تاريخ"
              onChange={(e) => setFrom(e.target.value)}
            />
            <span className="text-xs text-muted-foreground">←</span>
            <Input
              type="date"
              className="h-8 w-36"
              value={to}
              min={from}
              max={todayStr()}
              aria-label="إلى تاريخ"
              onChange={(e) => setTo(e.target.value)}
            />
            <Button
              size="sm"
              variant="outline"
              className="h-8"
              disabled={!from || !to || from > to || rangeDays > 366}
              onClick={() => setApplied({ from, to })}
            >
              <CalendarRange className="size-3.5" />
              تطبيق
            </Button>
          </div>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 p-4 md:p-6">
        <p className="text-xs text-muted-foreground">
          الدمج الثلاثي باليوم: سندات الصرف المصروفية + المواد (الصرف − المرتجع) + العمالة المشتقة من الحضور
          والتكليف (المقام الموثق ÷30) — قراءة حصراً لا تلمس أي مسار كتابة.
        </p>

        {/* الملخص الثلاثي */}
        {q.data && totals && (
          <div className="flex flex-wrap gap-2">
            <Badge variant="outline" className="gap-1 text-[11px]">
              <Coins className="size-3" aria-hidden />
              سندات: <b dir="ltr">{formatKWD(totals.vouchers)}</b> {cur}
            </Badge>
            <Badge variant="outline" className="gap-1 text-[11px]">
              <Layers className="size-3" aria-hidden />
              مواد: <b dir="ltr">{formatKWD(totals.materials)}</b> {cur}
            </Badge>
            <Badge variant="outline" className="gap-1 text-[11px]">
              <Users className="size-3" aria-hidden />
              عمالة: <b dir="ltr">{formatKWD(totals.labor)}</b> {cur}
            </Badge>
            <Badge className="gap-1 bg-primary/10 text-[11px] text-primary-ink">
              الإجمالي: <b dir="ltr">{formatKWD(totals.total)}</b> {cur}
            </Badge>
            {q.data.unassignedTotal > 0 && (
              <Badge variant="warn" className="gap-1 text-[11px]">
                حضور بلا تكليف (خارج العقد): <b dir="ltr">{formatKWD(q.data.unassignedTotal)}</b>
              </Badge>
            )}
          </div>
        )}

        {q.isLoading ? (
          <div className="space-y-2">
            {Array.from({ length: 3 }).map((_, i) => (
              <Skeleton key={i} className="h-10 rounded-lg" />
            ))}
          </div>
        ) : q.error ? (
          <p className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
            {errMessage(q.error)}
          </p>
        ) : days.length === 0 ? (
          <p className="rounded-md border border-dashed p-4 text-center text-sm text-muted-foreground">
            لا حركة مصروفات في النطاق المختار ({applied.from.slice(2)} ← {applied.to.slice(2)}) — لا سندات ولا مواد ولا عمالة محمّلة.
          </p>
        ) : (
          <div className="rounded-lg border border-border/60">
            {/* سطح المكتب */}
            <Table className="hidden md:table">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-28 text-start">اليوم</TableHead>
                  <TableHead className="text-end">سندات</TableHead>
                  <TableHead className="text-end">مواد</TableHead>
                  <TableHead className="text-end">عمالة</TableHead>
                  <TableHead className="text-end">إجمالي اليوم</TableHead>
                  <TableHead className="w-40 text-center">مكونات اليوم</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {days.map((d) => (
                  <TableRow key={d.date}>
                    <TableCell className="tabular-nums" dir="ltr">{d.date.slice(2)}</TableCell>
                    <TableCell className="text-end">{money(d.vouchers)}</TableCell>
                    <TableCell className="text-end">{money(d.materials)}</TableCell>
                    <TableCell className="text-end">{money(d.labor)}</TableCell>
                    <TableCell className="text-end font-bold">{money(d.total)}</TableCell>
                    <TableCell className="text-center text-[11px] text-muted-foreground">
                      {d.voucherCount > 0 && <span>سندات {d.voucherCount}</span>}
                      {d.docCount > 0 && <span> · أذون {d.docCount}</span>}
                      {d.employeeCount > 0 && <span> · موظفون {d.employeeCount}</span>}
                      {d.voucherCount === 0 && d.docCount === 0 && d.employeeCount === 0 && "—"}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {/* الجوال: بطاقة لكل يوم */}
            <div className="space-y-2 p-2 md:hidden">
              {days.map((d) => (
                <div key={d.date} className="rounded-md border border-border/50 p-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold tabular-nums" dir="ltr">{d.date.slice(2)}</span>
                    <span className="text-sm font-bold">{money(d.total)}</span>
                  </div>
                  <div className="mt-1.5 grid grid-cols-3 gap-1.5 text-center text-xs">
                    <div className="rounded-md bg-muted/50 p-1.5">
                      <div className="text-[10px] text-muted-foreground">سندات</div>
                      <div className="tabular-nums" dir="ltr">{formatKWD(d.vouchers)}</div>
                    </div>
                    <div className="rounded-md bg-muted/50 p-1.5">
                      <div className="text-[10px] text-muted-foreground">مواد</div>
                      <div className="tabular-nums" dir="ltr">{formatKWD(d.materials)}</div>
                    </div>
                    <div className="rounded-md bg-muted/50 p-1.5">
                      <div className="text-[10px] text-muted-foreground">عمالة</div>
                      <div className="tabular-nums" dir="ltr">{formatKWD(d.labor)}</div>
                    </div>
                  </div>
                  <div className="mt-1 text-[10px] text-muted-foreground">
                    {d.voucherCount > 0 && <span>سندات {d.voucherCount} · </span>}
                    {d.docCount > 0 && <span>أذون {d.docCount} · </span>}
                    {d.employeeCount > 0 && <span>موظفون {d.employeeCount}</span>}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* سلة غير المخصص — الفجوة تُرى لا تُخفى (قرار §2.3-2) — خارج نطاق العقد */}
        {q.data && unassigned.length > 0 && (
          <details className="rounded-md border border-dashed p-3">
            <summary className="cursor-pointer text-xs font-bold text-status-warn">
              حضور بلا تكليف سارٍ أو نسبة غير مغطاة — غير مخصص (خارج هذا العقد):{" "}
              <b dir="ltr" className="tabular-nums">{formatKWD(q.data.unassignedTotal)}</b> {cur}
            </summary>
            <ul className="mt-2 space-y-1">
              {unassigned.map((u) => (
                <li key={u.date} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="tabular-nums text-muted-foreground" dir="ltr">{u.date.slice(2)}</span>
                  <span className="min-w-0 flex-1 truncate text-muted-foreground">
                    {u.employees.map((e) => e.name).join(" · ")}
                  </span>
                  <b className="tabular-nums" dir="ltr">{formatKWD(u.amount)}</b>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-[11px] text-muted-foreground">
              لا توزيع تلقائي — الفجوة تُظهر حضوراً بلا تكليف سارٍ أو نسبة تكليف أقل من 100% (قرار §2.3-2 الموثق).
            </p>
          </details>
        )}
      </CardContent>
    </Card>
  );
}
