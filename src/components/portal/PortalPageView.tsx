"use client";

/**
 * PortalPageView — عرض صفحة بوابة العميل العامة (ر5 المرحلة ب — §9):
 * تجلب `/api/portal/summary/[token]` (مسار عام بنفس أنبوب التحقق) وتعرض
 * المؤشرات الثلاثة (قيمة العقود النشطة · المستحق غير المسدد · آخر دفعة) +
 * جدول «الدفعات المستحقة الآن» (تفصيل المؤشر من محرك المستحقات القائم) +
 * زر تحميل كشف PDF (المسار العام نفسه). قراءة فقط بلا جلسة ولا أي كتابة.
 * الرفض الموحد 404 (د4) و429 برسالة الخادم — هوية NOVA RTL وجوال 390 بلا تمرير
 * أفقي وشريط سفلي مثبت (min-h-screen flex flex-col + mt-auto).
 * بلا TanStack Query — هذه الصفحة خارج غلاف مزوّد الجلسة عمدًا (عامة).
 */

import * as React from "react";
import { Download, FileText, Landmark, Receipt, Wallet } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

interface PortalDueRow {
  contractNumber: string;
  contractName: string;
  title: string;
  dueDate: string;
  amount: number;
  remaining: number;
  stateLabel: string;
  overdue: boolean;
}

interface PortalSummaryData {
  customer: { name: string; code: string };
  company: { name: string };
  currency: string;
  asOf: string;
  indicators: {
    activeValue: number;
    activeCount: number;
    dueTotal: number;
    lastPayment: { date: string; amount: number; voucherNumber: string } | null;
  };
  dues: PortalDueRow[];
}

/** تنسيق مبلغ بثلاث كسور مطابق لعرض النظام (fmt3) */
function fmt3(n: number): string {
  return new Intl.NumberFormat("en-US", { minimumFractionDigits: 3, maximumFractionDigits: 3 }).format(n);
}

function num(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

export default function PortalPageView({ token }: { token: string }) {
  const [data, setData] = React.useState<PortalSummaryData | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(true);

  React.useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch(`/api/portal/summary/${encodeURIComponent(token)}`, { cache: "no-store" });
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        if (!alive) return;
        if (!res.ok) {
          setError(body?.error || "الرابط غير صالح أو منتهي.");
        } else {
          setData(body as unknown as PortalSummaryData);
        }
      } catch {
        if (alive) setError("تعذر الاتصال — حاول بعد قليل.");
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [token]);

  if (loading) {
    return (
      <div className="flex min-h-screen flex-col bg-background">
        <div className="border-b bg-primary text-primary-foreground">
          <div className="mx-auto w-full max-w-5xl px-4 py-5">
            <Skeleton className="h-6 w-40 bg-primary-foreground/20" />
            <Skeleton className="mt-2 h-4 w-64 bg-primary-foreground/20" />
          </div>
        </div>
        <main className="mx-auto w-full max-w-5xl flex-1 space-y-4 px-4 py-6">
          <div className="grid gap-3 sm:grid-cols-3">
            <Skeleton className="h-24 rounded-xl" />
            <Skeleton className="h-24 rounded-xl" />
            <Skeleton className="h-24 rounded-xl" />
          </div>
          <Skeleton className="h-64 rounded-xl" />
        </main>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-background px-4">
        <main className="w-full max-w-md">
          <Card>
            <CardContent className="flex flex-col items-center gap-3 p-6 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
                <FileText className="h-6 w-6" aria-hidden="true" />
              </div>
              <h1 className="text-lg font-bold">بوابة العميل</h1>
              <p className="text-sm text-muted-foreground" role="alert">
                {error || "الرابط غير صالح أو منتهي."}
              </p>
              <p className="text-xs text-muted-foreground">
                تواصل مع الشركة للحصول على رابط جديد — هذه الصفحة للقراءة فقط.
              </p>
            </CardContent>
          </Card>
        </main>
      </div>
    );
  }

  const { customer, company, currency, asOf, indicators, dues } = data;
  const pdfHref = `/api/portal/statement/${encodeURIComponent(token)}`;
  const hasDue = indicators.dueTotal > 0;

  return (
    <div className="flex min-h-screen flex-col bg-background">
      {/* الرأس — الشركة والعميل */}
      <header className="border-b bg-primary text-primary-foreground">
        <div className="mx-auto w-full max-w-5xl px-4 py-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs opacity-80">{company.name || "بوابة العميل"}</p>
              <h1 className="text-lg font-bold sm:text-xl">بوابة العميل</h1>
            </div>
            <div className="text-left min-w-0">
              <p className="text-xs opacity-80">كشف حساب</p>
              <p className="truncate text-sm font-bold sm:text-base">{customer.name}</p>
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 space-y-4 px-4 py-5 sm:py-6">
        {/* المؤشرات الثلاثة (§7) */}
        <section aria-label="المؤشرات المالية" className="grid gap-3 sm:grid-cols-3">
          <Card>
            <CardContent className="p-4">
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Landmark className="h-4 w-4 text-primary" aria-hidden="true" />
                قيمة العقود النشطة
              </div>
              <p className="mt-2 text-xl font-bold tabular-nums" dir="ltr">
                {fmt3(indicators.activeValue)} <span className="text-xs font-normal text-muted-foreground">{currency}</span>
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                {indicators.activeCount > 0 ? `عقود نشطة: ${indicators.activeCount}` : "لا عقود نشطة حاليًا"}
              </p>
            </CardContent>
          </Card>

          <Card className={hasDue ? "border-amber-500/40 bg-amber-500/5" : undefined}>
            <CardContent className="p-4">
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Wallet className="h-4 w-4 text-primary" aria-hidden="true" />
                المستحق غير المسدد
              </div>
              <p className="mt-2 text-xl font-bold tabular-nums" dir="ltr">
                {fmt3(indicators.dueTotal)} <span className="text-xs font-normal text-muted-foreground">{currency}</span>
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                {hasDue ? "المستحق الآن — متأخرة ومستحقة اليوم حصرًا" : "لا مستحق مستحق عليك الآن"}
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-4">
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Receipt className="h-4 w-4 text-primary" aria-hidden="true" />
                آخر دفعة
              </div>
              {indicators.lastPayment ? (
                <>
                  <p className="mt-2 text-xl font-bold tabular-nums" dir="ltr">
                    {fmt3(num(indicators.lastPayment.amount))} <span className="text-xs font-normal text-muted-foreground">{currency}</span>
                  </p>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    بتاريخ <span dir="ltr" className="tabular-nums">{indicators.lastPayment.date}</span>
                    {indicators.lastPayment.voucherNumber ? ` — سند ${indicators.lastPayment.voucherNumber}` : ""}
                  </p>
                </>
              ) : (
                <>
                  <p className="mt-2 text-xl font-bold text-muted-foreground">—</p>
                  <p className="mt-1 text-[11px] text-muted-foreground">لا دفعات مسجلة بعد</p>
                </>
              )}
            </CardContent>
          </Card>
        </section>

        {/* الدفعات المستحقة الآن — تفصيل المؤشر من محرك المستحقات القائم */}
        <Card>
          <CardContent className="p-4 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold">الدفعات المستحقة الآن</h2>
              <span className="text-[11px] text-muted-foreground">
                حتى تاريخ <span dir="ltr" className="tabular-nums">{asOf}</span>
              </span>
            </div>

            {dues.length === 0 ? (
              <div className="mt-3 rounded-lg border border-dashed px-3 py-6 text-center text-sm text-muted-foreground">
                لا دفعات مستحقة الآن — كل ما استحق حتى اليوم مسدد.
              </div>
            ) : (
              <>
                {/* سطح المكتب */}
                <div className="mt-3 hidden md:block">
                  <div className="max-h-96 overflow-y-auto rounded-lg border">
                    <table className="w-full text-right text-xs">
                      <thead className="sticky top-0 bg-muted/80 backdrop-blur">
                        <tr className="text-muted-foreground">
                          <th className="px-3 py-2 font-bold">العقد</th>
                          <th className="px-3 py-2 font-bold">البند</th>
                          <th className="px-3 py-2 font-bold">تاريخ الاستحقاق</th>
                          <th className="px-3 py-2 font-bold">القيمة</th>
                          <th className="px-3 py-2 font-bold">المتبقي</th>
                          <th className="px-3 py-2 font-bold">الحالة</th>
                        </tr>
                      </thead>
                      <tbody>
                        {dues.map((d, i) => (
                          <tr key={`${d.contractNumber}-${d.title}-${i}`} className="border-t">
                            <td className="px-3 py-2">
                              <span dir="ltr" className="tabular-nums">{d.contractNumber}</span>
                            </td>
                            <td className="px-3 py-2">
                              {d.title}
                              {d.contractName ? (
                                <span className="block text-[10px] text-muted-foreground">{d.contractName}</span>
                              ) : null}
                            </td>
                            <td className="px-3 py-2">
                              {d.dueDate ? (
                                <span dir="ltr" className="tabular-nums">{d.dueDate}</span>
                              ) : (
                                "—"
                              )}
                            </td>
                            <td className="px-3 py-2 tabular-nums" dir="ltr">{fmt3(num(d.amount))}</td>
                            <td className="px-3 py-2 font-bold tabular-nums text-primary-ink" dir="ltr">{fmt3(num(d.remaining))}</td>
                            <td className="px-3 py-2">
                              <Badge
                                className={`shrink-0 text-[10px] ${
                                  d.overdue ? "bg-rose-600 text-white hover:bg-rose-600" : "bg-amber-500 text-white hover:bg-amber-500"
                                }`}
                              >
                                {d.stateLabel}
                              </Badge>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="mt-2 text-[11px] text-muted-foreground">
                    القيم بالدينار الكويتي — المتبقي هو ما عليك لكل دفعة حتى الآن.
                  </p>
                </div>

                {/* الجوال — بطاقات مرآة بلمس 44px */}
                <div className="mt-3 space-y-2 md:hidden">
                  {dues.map((d, i) => (
                    <div key={`${d.contractNumber}-${d.title}-${i}`} className="rounded-lg border bg-muted/20 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold" dir="ltr">{d.contractNumber}</span>
                        <Badge className={`text-[10px] ${d.overdue ? "bg-rose-600 text-white hover:bg-rose-600" : "bg-amber-500 text-white hover:bg-amber-500"}`}>
                          {d.stateLabel}
                        </Badge>
                      </div>
                      <p className="mt-1 text-sm">{d.title}</p>
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-muted-foreground">
                        <span>
                          الاستحقاق:{" "}
                          {d.dueDate ? (
                            <span dir="ltr" className="tabular-nums">{d.dueDate}</span>
                          ) : (
                            "—"
                          )}
                        </span>
                        <span>
                          القيمة: <span dir="ltr" className="tabular-nums">{fmt3(num(d.amount))}</span>
                        </span>
                        <span className="font-bold text-primary-ink">
                          المتبقي: <span dir="ltr" className="tabular-nums">{fmt3(num(d.remaining))}</span> {currency}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </CardContent>
        </Card>

        {/* زر الكشف PDF — المسار العام نفسه */}
        <section aria-label="كشف الحساب">
          <Button asChild size="lg" className="h-11 w-full gap-2 sm:w-auto">
            <a href={pdfHref} target="_blank" rel="noopener noreferrer">
              <Download className="h-4 w-4" aria-hidden="true" />
              تحميل كشف الحساب PDF
            </a>
          </Button>
          <p className="mt-2 text-[11px] text-muted-foreground">
            الكشف التفصيلي بحركة العقد كاملة — يفتح في نافذة جديدة ويمكن حفظه أو طباعته.
          </p>
        </section>
      </main>

      {/* الشريط السفلي المثبت — قراءة فقط */}
      <footer className="mt-auto border-t bg-muted/40">
        <div className="mx-auto w-full max-w-5xl px-4 py-3 text-center text-[11px] text-muted-foreground">
          هذه الصفحة للقراءة فقط · تُحدَّث لحظيًا من نظام {company.name || "الشركة"} · للاستفسار تواصل مع الشركة
        </div>
      </footer>
    </div>
  );
}
