"use client";

/**
 * SignPageView — عرض صفحة التوقيع الإلكتروني العامة (ر6-أ — docs/e-signature-design.md §1):
 * تجلب `/api/sign/[token]` (مسار عام بنفس أنبوب التحقق) وتعرض **الحقول المعلنة حصرًا**
 * (رقم العقد · اسمه · العميل · نوعه · القيمة · الوصف مقتطعًا · التواريخ) — بلا بنود
 * BOQ ولا مبالغ تفصيلية — ثم بطاقة القرار بحالتها المشتقة:
 * awaiting → زرا «موافق»/«رفض» (الرفض يطلب سببًا حصرًا) · signed/rejected → شاشة
 * تأكيد نهائي (لا قرار ثانٍ) · expired → رسالة انتهاء واضحة (لا 404 صامت).
 * القرار POST نهائي — الرفض الموحد 404 (د4) و409 للرابط المغلق — هوية NOVA RTL
 * وجوال 390 بلا تمرير أفقي وشريط سفلي مثبت (min-h-screen flex flex-col + mt-auto).
 * بلا TanStack Query — الصفحة خارج غلاف مزوّد الجلسة عمدًا (عامة بنمط البوابة).
 */

import * as React from "react";
import { BadgeCheck, CircleX, FileText, Loader2, ShieldCheck } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";

interface SignViewData {
  contractNumber: string;
  contractName: string;
  customerName: string;
  contractType: string;
  amount: string;
  description: string;
  contractDate: string;
  startDate: string;
  endDate: string;
}

interface SignResponse {
  state: "none" | "awaiting" | "expired" | "signed" | "rejected";
  view: SignViewData;
  signature: {
    status: string;
    sentAt: string;
    expiresAt: string;
    decidedAt: string | null;
    decidedNote: string;
  };
}

/** تنسيق مبلغ بثلاث كسر من نص — بلا تحويل رقمي خاسر */
function fmtAmount(raw: string): string {
  const n = Number(raw);
  if (!Number.isFinite(n)) return raw;
  return new Intl.NumberFormat("en-US", { minimumFractionDigits: 3, maximumFractionDigits: 3 }).format(n);
}

function fmtDateTime(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export default function SignPageView({ token }: { token: string }) {
  const [data, setData] = React.useState<SignResponse | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(true);

  // حالة القرار
  const [decision, setDecision] = React.useState<"approve" | "reject" | null>(null);
  const [note, setNote] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [decideError, setDecideError] = React.useState<string | null>(null);
  const [done, setDone] = React.useState<{ state: string; note: string } | null>(null);
  // (م4-ج — الجولة الثانية): هوية الموقّع — الاسم إلزامي + لوحة توقيع مرسوم إلزامية
  const [signerName, setSignerName] = React.useState("");
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const drawingRef = React.useRef(false);
  const inkRef = React.useRef(false);
  const [hasInk, setHasInk] = React.useState(false);

  function canvasPoint(e: React.PointerEvent<HTMLCanvasElement>): { x: number; y: number } {
    const c = canvasRef.current!;
    const r = c.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * c.width, y: ((e.clientY - r.top) / r.height) * c.height };
  }
  function startDraw(e: React.PointerEvent<HTMLCanvasElement>) {
    const c = canvasRef.current;
    if (!c) return;
    e.preventDefault();
    drawingRef.current = true;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    // (جولة 9 — R9-c) لون الحبر من رمز الثيم — الكانفس لا يفهم var() مباشرة فنقرأ القيمة المحسوبة
    ctx.strokeStyle =
      getComputedStyle(document.documentElement).getPropertyValue("--text-primary").trim() || "#3C4043";
    ctx.lineWidth = 2.2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    const p = canvasPoint(e);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
  }
  function moveDraw(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawingRef.current) return;
    e.preventDefault();
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) return;
    const p = canvasPoint(e);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    if (!inkRef.current) { inkRef.current = true; setHasInk(true); }
  }
  function endDraw() {
    drawingRef.current = false;
  }
  function clearCanvas() {
    const c = canvasRef.current;
    const ctx = c?.getContext("2d");
    if (c && ctx) ctx.clearRect(0, 0, c.width, c.height);
    inkRef.current = false;
    setHasInk(false);
  }

  React.useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch(`/api/sign/${encodeURIComponent(token)}`, { cache: "no-store" });
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        if (!alive) return;
        if (!res.ok) {
          setError(body?.error || "الرابط غير صالح.");
        } else {
          setData(body as unknown as SignResponse);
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

  async function submit(kind: "approve" | "reject") {
    if (submitting) return;
    if (kind === "reject" && !note.trim()) {
      setDecideError("سبب الرفض مطلوب.");
      return;
    }
    // (م4-ج) حارس الواجهة — الاسم إلزامي والتوقيع المرسوم إلزامي للموافقة
    if (signerName.trim().length < 2) {
      setDecideError("اسم الموقّع مطلوب (حرفان فأكثر).");
      return;
    }
    let signatureImage = "";
    if (kind === "approve") {
      if (!hasInk || !canvasRef.current) {
        setDecideError("التوقيع المرسوم مطلوب — ارسم توقيعك في اللوحة قبل الحفظ.");
        return;
      }
      signatureImage = canvasRef.current.toDataURL("image/png");
    }
    setSubmitting(true);
    setDecideError(null);
    try {
      const res = await fetch(`/api/sign/${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision: kind, note: note.trim(), signerName: signerName.trim(), signatureImage }),
      });
      const body = (await res.json().catch(() => null)) as { error?: string; state?: string; decidedNote?: string } | null;
      if (!res.ok) {
        setDecideError(body?.error || "تعذر تسجيل القرار — حاول بعد قليل.");
        return;
      }
      setDone({ state: body?.state || (kind === "approve" ? "signed" : "rejected"), note: body?.decidedNote || note.trim() });
      setDecision(null);
    } catch {
      setDecideError("تعذر الاتصال — حاول بعد قليل.");
    } finally {
      setSubmitting(false);
    }
  }

  const header = (
    <header className="border-b bg-primary text-primary-foreground">
      <div className="mx-auto w-full max-w-5xl px-4 py-5">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-5 w-5" aria-hidden="true" />
          <span className="text-sm font-bold">التوقيع الإلكتروني للعقود</span>
        </div>
        <p className="mt-1 text-xs opacity-80">
          صفحة آمنة بلا تسجيل دخول — الرابط المرسل إليك هو هويتك، ولا تشاركه مع أحد.
        </p>
      </div>
    </header>
  );

  if (loading) {
    return (
      <div className="flex min-h-screen flex-col bg-background">
        {header}
        <main className="mx-auto w-full max-w-5xl flex-1 space-y-4 px-4 py-6">
          <Skeleton className="h-48 rounded-xl" />
          <Skeleton className="h-40 rounded-xl" />
        </main>
        <div className="h-2" />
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
              <h1 className="text-lg font-bold">التوقيع الإلكتروني</h1>
              <p className="text-sm text-muted-foreground" role="alert">
                {error || "الرابط غير صالح."}
              </p>
              <p className="text-xs text-muted-foreground">
                تواصل مع الشركة للحصول على رابط جديد.
              </p>
            </CardContent>
          </Card>
        </main>
        <div className="mt-auto h-2" />
      </div>
    );
  }

  const { view, signature } = data;
  // الحالة المعروضة: القرار المحلي إن حدث الآن وإلا الحالة المشتقة من الخادم
  const state: "signed" | "rejected" | "expired" | "awaiting" | "none" =
    done ? (done.state as "signed" | "rejected") : data.state;

  return (
    <div className="flex min-h-screen flex-col bg-background">
      {header}
      <main className="mx-auto w-full max-w-5xl flex-1 space-y-4 px-4 py-6">
        {/* تفاصيل العقد — الحقول المعلنة حصرًا */}
        <Card>
          <CardContent className="space-y-3 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-primary-ink" dir="ltr">{view.contractNumber}</span>
              <span className="text-xs text-muted-foreground">
                أُرسل للتوقيع: {fmtDateTime(signature.sentAt)}
              </span>
            </div>
            <h1 className="text-lg font-bold">{view.contractName || "عقد بلا اسم"}</h1>
            <div className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
              <p className="text-muted-foreground">
                العميل: <span className="font-medium text-foreground">{view.customerName || "—"}</span>
              </p>
              <p className="text-muted-foreground">
                النوع: <span className="font-medium text-foreground">{view.contractType || "—"}</span>
              </p>
              <p className="text-muted-foreground">
                تاريخ العقد: <span className="font-medium text-foreground">{view.contractDate || "—"}</span>
              </p>
              <p className="text-muted-foreground">
                المدة:{" "}
                <span className="font-medium text-foreground" dir="ltr">
                  {view.startDate || "—"} ← {view.endDate || "—"}
                </span>
              </p>
              <p className="text-muted-foreground sm:col-span-2">
                القيمة الأصلية:{" "}
                <span className="font-bold text-foreground" dir="ltr">
                  {fmtAmount(view.amount)} د.ك
                </span>
              </p>
            </div>
            {view.description && (
              <p className="whitespace-pre-wrap border-t pt-3 text-sm leading-relaxed text-muted-foreground">
                {view.description}
              </p>
            )}
          </CardContent>
        </Card>

        {/* بطاقة القرار بحالتها المشتقة */}
        {state === "signed" ? (
          <Card className="border-status-done/40">
            <CardContent className="flex flex-col items-center gap-3 p-6 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-status-done-bg text-status-done">
                <BadgeCheck className="h-6 w-6" aria-hidden="true" />
              </div>
              <h2 className="text-lg font-bold">تم توقيع العقد إلكترونيًا</h2>
              <p className="text-sm text-muted-foreground">
                وُثّقت موافقتك{done ? " للتو" : ` بتاريخ ${fmtDateTime(signature.decidedAt)}`} —
                القرار نهائي ولا يمكن التراجع عنه من هذه الصفحة.
              </p>
              {(done?.note || signature.decidedNote) && (
                <p className="text-xs text-muted-foreground">الملاحظة: {done?.note || signature.decidedNote}</p>
              )}
            </CardContent>
          </Card>
        ) : state === "rejected" ? (
          <Card className="border-status-danger/40">
            <CardContent className="flex flex-col items-center gap-3 p-6 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-status-danger/15 text-status-danger">
                <CircleX className="h-6 w-6" aria-hidden="true" />
              </div>
              <h2 className="text-lg font-bold">رُفض توقيع هذا العقد</h2>
              <p className="text-sm text-muted-foreground">
                وُثّق رفضك{done ? " للتو" : ` بتاريخ ${fmtDateTime(signature.decidedAt)}`} —
                تواصل مع الشركة لمتابعة الأمر.
              </p>
              {(done?.note || signature.decidedNote) && (
                <p className="text-xs text-muted-foreground">السبب: {done?.note || signature.decidedNote}</p>
              )}
            </CardContent>
          </Card>
        ) : state === "expired" ? (
          <Card>
            <CardContent className="flex flex-col items-center gap-3 p-6 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
                <FileText className="h-6 w-6" aria-hidden="true" />
              </div>
              <h2 className="text-lg font-bold">انتهت صلاحية رابط التوقيع</h2>
              <p className="text-sm text-muted-foreground">
                صلاحية الرابط انتهت بتاريخ {fmtDateTime(signature.expiresAt)} — تواصل مع الشركة لإرسال رابط جديد.
              </p>
            </CardContent>
          </Card>
        ) : (
          /* awaiting — بطاقة القرار الحية (لا شاشة قرارة بعد القرار المحلي) */
          !done && (
            <Card>
              <CardContent className="space-y-4 p-5">
                <h2 className="text-base font-bold">قرارك على هذا العقد</h2>
                <p className="text-xs text-muted-foreground">
                  الصلاحية حتى: {fmtDateTime(signature.expiresAt)} — القرار نهائي فور تسجيله
                  (لا قرار ثانٍ بنفس الرابط).
                </p>
                {decision === null ? (
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <Button
                      className="min-h-[44px] flex-1 gap-1.5 bg-status-done text-status-done hover:bg-status-done/90"
                      onClick={() => setDecision("approve")}
                    >
                      <BadgeCheck className="size-4" aria-hidden="true" />
                      موافق — أوقّع العقد
                    </Button>
                    <Button
                      variant="outline"
                      className="min-h-[44px] flex-1 gap-1.5 border-status-danger/50 text-status-danger hover:bg-status-danger/10"
                      onClick={() => setDecision("reject")}
                    >
                      <CircleX className="size-4" aria-hidden="true" />
                      رفض — لن أوقّع
                    </Button>
                  </div>
                ) : decision === "approve" ? (
                  <div className="space-y-3 rounded-lg border bg-muted/30 p-4">
                    <p className="text-sm font-medium">
                      تأكيد الموافقة: هل توافق على توقيع العقد المذكور أعلاه إلكترونيًا؟
                    </p>
                    {/* (م4-ج) اسم الموقّع إلزامي + لوحة توقيع مرسوم إلزامية — لا قبول بضغطة زر */}
                    <div className="space-y-1.5">
                      <label htmlFor="signer-name" className="text-xs font-medium">
                        اسم الموقّع * (يُوثّق في سجل التوقيع)
                      </label>
                      <input
                        id="signer-name"
                        type="text"
                        value={signerName}
                        onChange={(e) => setSignerName(e.target.value)}
                        placeholder="اكتب اسمك الكامل كما توقع به"
                        maxLength={120}
                        className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                        aria-required="true"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-medium">ارسم توقيعك بالفأرة أو الإصبع * </label>
                        <button
                          type="button"
                          onClick={clearCanvas}
                          className="text-xs text-muted-foreground underline underline-offset-2"
                        >
                          مسح اللوحة
                        </button>
                      </div>
                      <canvas
                        ref={canvasRef}
                        width={720}
                        height={200}
                        className="w-full touch-none rounded-md border border-dashed bg-white"
                        aria-label="لوحة التوقيع المرسوم"
                        aria-required="true"
                        onPointerDown={startDraw}
                        onPointerMove={moveDraw}
                        onPointerUp={endDraw}
                        onPointerLeave={endDraw}
                      />
                      {!hasInk && <p className="text-[11px] text-muted-foreground">التوقيع فارغ — لا يمكن الحفظ بدونه.</p>}
                    </div>
                    <Textarea
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      placeholder="ملاحظة اختيارية (تُوثّق مع القرار)"
                      rows={2}
                      maxLength={300}
                      aria-label="ملاحظة الموافقة"
                    />
                    {decideError && (
                      <p className="text-xs text-status-danger" role="alert">{decideError}</p>
                    )}
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <Button
                        className="min-h-[44px] flex-1 bg-status-done text-status-done hover:bg-status-done/90"
                        disabled={submitting}
                        onClick={() => void submit("approve")}
                      >
                        {submitting ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <BadgeCheck className="size-4" aria-hidden="true" />}
                        نعم — وثّق موافقتي نهائيًا
                      </Button>
                      <Button variant="outline" className="min-h-[44px]" disabled={submitting} onClick={() => setDecision(null)}>
                        رجوع
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3 rounded-lg border border-status-danger/40 bg-status-danger/5 p-4">
                    <p className="text-sm font-medium">سبب الرفض (إلزامي — يوثّق للشركة):</p>
                    <Textarea
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      placeholder="اكتب سبب رفض التوقيع…"
                      rows={3}
                      maxLength={300}
                      aria-label="سبب الرفض"
                    />
                    {decideError && (
                      <p className="text-xs text-status-danger" role="alert">{decideError}</p>
                    )}
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <Button
                        variant="outline"
                        className="min-h-[44px] flex-1 border-status-danger/50 text-status-danger hover:bg-status-danger/10"
                        disabled={submitting}
                        onClick={() => void submit("reject")}
                      >
                        <CircleX className="size-4" aria-hidden="true" />
                        وثّق الرفض نهائيًا
                      </Button>
                      <Button variant="outline" className="min-h-[44px]" disabled={submitting} onClick={() => setDecision(null)}>
                        رجوع
                      </Button>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          )
        )}
      </main>
      {/* الشريط السفلي المثبت — نمط البوابة حرفيًا */}
      <footer className="border-t bg-muted/40 py-3">
        <p className="text-center text-[11px] text-muted-foreground">
          توقيع إلكتروني موثق — يُسجل وقته وعنوان الشبكة لحظة القرار (أثر لا محرك حالة).
        </p>
      </footer>
      <div className="h-2" />
    </div>
  );
}
