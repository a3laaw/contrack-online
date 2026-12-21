"use client";

import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { ListChecks, RefreshCw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { CounterSnapshot, DocumentReference, DocumentSequence, JournalReference, NumberingResponse } from "@/lib/numbering-sequences-core";
import { apiFetch, ApiError } from "./api";
import { errMessage } from "./contrack-types";

const journalStates: Record<string, string> = { draft: "مسودة", posted: "منشور", cancelled: "ملغى" };

function Evidence({ row }: { row: DocumentReference | null }) {
  return row ? <span className="inline-flex flex-wrap items-center gap-2"><bdi className="font-mono">{row.number}</bdi><span className="text-xs font-medium text-muted-foreground">{row.state}</span></span>
    : <span className="text-sm text-muted-foreground">لا يوجد مستند محفوظ بهذا الترقيم</span>;
}

function CounterValue({ counter }: { counter: CounterSnapshot }) {
  return counter.kind === "missing" ? <span className="text-sm text-muted-foreground">لا توجد قيمة مسجّلة للعدّاد</span> : <span>{counter.value === 0 && "القيمة المسجّلة: "}<bdi className="font-mono">{counter.value}</bdi></span>;
}

function SavedEvidence({ row }: { row: DocumentSequence }) {
  return <>{row.latestLedgerIssue !== undefined && <p className="mb-1 text-xs text-muted-foreground">آخر فاتورة محفوظة</p>}<Evidence row={row.latestSaved} />{row.latestLedgerIssue !== undefined && (
    <div className="mt-2 border-t pt-2 text-xs"><span className="me-2 text-muted-foreground">آخر فاتورة لها قيد إصدار:</span><Evidence row={row.latestLedgerIssue} /></div>
  )}</>;
}

function JournalEvidence({ row }: { row: JournalReference | null }) {
  return row ? <Evidence row={{ number: `#${row.entryNo}`, state: journalStates[row.status] ?? row.status }} /> : <span className="text-sm text-muted-foreground">لا قيد مطابق</span>;
}

export function NumberingSequencesView({ companyId, onAuthError }: { companyId: number; onAuthError: () => void }) {
  const { data, error, isLoading, isFetching, refetch } = useQuery({
    queryKey: ["numbering-sequences", companyId],
    queryFn: () => apiFetch<NumberingResponse>("/api/numbering-sequences", { expectedCompanyId: companyId }),
    enabled: companyId > 0,
    staleTime: 0,
  });
  useEffect(() => { if (error instanceof ApiError && error.status === 401) onAuthError(); }, [error, onAuthError]);
  const snapshot = !error && data?.companyId === companyId ? data : undefined;
  return (
    <main className="space-y-5" dir="rtl">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold md:text-2xl"><ListChecks aria-hidden="true" className="h-6 w-6 text-primary-ink" />تسلسل الأرقام</h1>
          <p className="mt-1 text-sm text-muted-foreground">عرض ترقيم السندات والفواتير والقيود لهذه الشركة فقط.</p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="outline">للقراءة فقط</Badge>
          <Button type="button" size="sm" variant="outline" onClick={() => void refetch()} disabled={isFetching || companyId <= 0}>
            <RefreshCw aria-hidden="true" className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`} /> إعادة تحميل العرض
          </Button>
        </div>
      </header>
      {companyId <= 0 && <p role="status" className="text-sm text-muted-foreground">اختر شركة لعرض تسلسل أرقامها.</p>}
      {error && <p role="alert" className="rounded-lg border border-destructive/40 p-4 text-sm">تعذر قراءة تسلسل الأرقام: {errMessage(error)}</p>}
      {isLoading && <Skeleton className="h-40 w-full" />}
      {snapshot && <>
        <Card>
          <CardHeader>
            <CardTitle>أرقام المستندات</CardTitle>
            <CardDescription>نعرض آخر مستند أُضيف بهذا الترقيم، حتى لو كان تاريخ المستند أقدم. لا تكفي قيمة العدّاد ولا آخر مستند محفوظ لتوقّع أرقام مستندات جديدة.</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="space-y-3 md:hidden">
              {snapshot.documents.map((row) => <li key={row.id} className="rounded-lg border p-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2"><span className="font-semibold">{row.title}</span><bdi className="font-mono text-sm">{row.format}</bdi></div>
                <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{row.usage}</p>
                <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 border-t pt-3 text-sm">
                  <dt className="text-muted-foreground">قيمة العدّاد المخزنة</dt><dd><CounterValue counter={row.counter} /></dd>
                  <dt className="text-muted-foreground">آخر سجل محفوظ</dt><dd className="min-w-0"><SavedEvidence row={row} /></dd>
                </dl>
              </li>)}
            </ul>
            <div className="hidden md:block">
            <Table className="min-w-[41rem]">
              <TableHeader><TableRow><TableHead>السلسلة</TableHead><TableHead>الصيغة</TableHead><TableHead>قيمة العدّاد المخزنة</TableHead><TableHead>آخر سجل محفوظ</TableHead></TableRow></TableHeader>
              <TableBody>
                {snapshot.documents.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell className="w-[38%] align-top"><span className="font-semibold">{row.title}</span><p className="mt-1 whitespace-normal text-xs leading-relaxed text-muted-foreground">{row.usage}</p></TableCell>
                    <TableCell className="align-top"><bdi className="font-mono">{row.format}</bdi></TableCell>
                    <TableCell className="align-top"><CounterValue counter={row.counter} /></TableCell>
                    <TableCell className="align-top"><SavedEvidence row={row} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>أرقام القيود اليومية</CardTitle><CardDescription>تُقرأ من القيود نفسها، لا من عدّادات المستندات. المسودة قد تحمل رقمًا دون أن تكون منشورة.</CardDescription></CardHeader>
          <CardContent>
            <dl className="grid gap-4 sm:grid-cols-2">
              <div><dt className="mb-1 text-sm font-medium">أكبر رقم قيد محفوظ</dt><dd><JournalEvidence row={snapshot.journal.greatestAssigned} /></dd></div>
              <div><dt className="mb-1 text-sm font-medium">أكبر رقم قيد منشور</dt><dd><JournalEvidence row={snapshot.journal.greatestPosted} /></dd></div>
            </dl>
          </CardContent>
        </Card>
      </>}
    </main>
  );
}
