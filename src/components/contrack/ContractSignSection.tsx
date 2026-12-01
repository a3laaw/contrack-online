"use client";

/**
 * ContractSignSection — مكوّن التوقيع الإلكتروني بصفحة العقد (ر6-أ — docs/e-signature-design.md §1):
 * ثلاثة أوجه بمكوّن واحد يُصدَّر كلها:
 *  1. `SignatureBadge` — شارة الرأس بالحالة المشتقة (أحدث سجل — د3): موقّع/بانتظار/مرفوض/منتهي
 *     — **بلا شارة عند لا سجل** (صفر تشويش — نمط «بلا بطاقة» الموثق). التلميح يحمل وقتم
 *     القرار وIPه وسبب الرفض عند وجوده.
 *  2. `ContractSignSection` — قسم «سجل التوقيع الإلكتروني» بعد البطاقات المالية: الأحدث
 *     خمسة (حد عرض — الدليل كامل بالسجل حد 20 خادميًا) + زر «إرسال للتوقيع».
 *  3. حوار الإرسال: منتقي الصلاحية 7/14/30 (الافتراض 14) + توليد الرابط الكامل وعرضه
 *     **مرة واحدة حواريًا حصرًا** مع زر نسخ (د1 — نمط ر5-أ حرفيًا).
 * كل الحارسة على المسار screen_contracts — النداء على apiGet/apiPost بنمط الصفحة.
 */

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BadgeCheck, CircleX, Copy, Loader2, PenLine } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { apiGet, apiPost } from "./api";
import { errMessage } from "./contrack-types";
import { useToast } from "@/hooks/use-toast";

/* ==================== الأنواع (مرآة الرد الخادمي) ==================== */

interface SignatureRowDTO {
  id: number;
  status: string;
  sentAt: string;
  expiresAt: string;
  decidedAt: string | null;
  decidedIp: string;
  decidedNote: string;
  sentBy: string;
}

interface SignatureListResponse {
  items: SignatureRowDTO[];
}

interface SendSignatureResponse {
  state: string;
  latest: SignatureRowDTO | null;
  token: string;
  url: string;
}

/* ==================== التسميات الموحدة ==================== */

const STATE_AR: Record<string, string> = {
  none: "لم يُرسل",
  awaiting: "بانتظار التوقيع",
  expired: "منتهي الصلاحية",
  signed: "موقّع إلكترونيًا",
  rejected: "مرفوض",
};

const STATUS_AR: Record<string, string> = {
  pending: "بانتظار التوقيع",
  signed: "موقّع",
  rejected: "مرفوض",
};

/** الحالة المشتقة من أحدث سجل — انطباق النواة deriveSignatureState زمنيًا حصرًا */
function deriveState(items: SignatureRowDTO[], now = Date.now()): string {
  if (!items.length) return "none";
  const latest = items[0];
  if (latest.status === "signed") return "signed";
  if (latest.status === "rejected") return "rejected";
  return new Date(latest.expiresAt).getTime() > now ? "awaiting" : "expired";
}

function fmtDateTime(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/* ==================== الشارة ==================== */

export function SignatureBadge({ contractId }: { contractId: number }) {
  const q = useQuery<SignatureListResponse>({
    queryKey: ["contract-signatures", contractId],
    queryFn: () => apiGet<SignatureListResponse>(`/api/contracts/${contractId}/signatures`),
  });

  if (q.isLoading) return null; // لا شارة أثناء التحميل — صفر تشويش
  const state = deriveState(q.data?.items ?? []);
  if (state === "none") return null; // لا سجل ⇒ لا شارة حصرًا

  if (state === "signed") {
    const sig = q.data?.items?.[0];
    return (
      <Badge
        className="gap-1 bg-status-done-bg px-2 py-0.5 text-[11px] text-status-done"
        title={sig ? `وُقّع: ${fmtDateTime(sig.decidedAt)} — IP: ${sig.decidedIp}${sig.decidedNote ? ` — الملاحظة: ${sig.decidedNote}` : ""}` : undefined}
      >
        <BadgeCheck className="size-3" aria-hidden />
        ✅ موقّع إلكترونيًا
      </Badge>
    );
  }
  if (state === "rejected") {
    const sig = q.data?.items?.[0];
    return (
      <Badge
        className="gap-1 bg-status-danger/15 px-2 py-0.5 text-[11px] text-status-danger"
        title={sig ? `رُفض: ${fmtDateTime(sig.decidedAt)} — IP: ${sig.decidedIp}${sig.decidedNote ? ` — السبب: ${sig.decidedNote}` : ""}` : undefined}
      >
        <CircleX className="size-3" aria-hidden />
        ✖ مرفوض
      </Badge>
    );
  }
  if (state === "expired") {
    return (
      <Badge variant="secondary" className="px-2 py-0.5 text-[11px]" title={`انتهت الصلاحية: ${fmtDateTime(q.data?.items?.[0]?.expiresAt ?? null)}`}>
        ⏱ منتهي الصلاحية
      </Badge>
    );
  }
  return (
    <Badge className="gap-1 bg-status-warn-bg px-2 py-0.5 text-[11px] text-status-warn" title={`الصلاحية حتى: ${fmtDateTime(q.data?.items?.[0]?.expiresAt ?? null)}`}>
      <PenLine className="size-3" aria-hidden />
      🟡 بانتظار التوقيع
    </Badge>
  );
}

/* ==================== القسم + الحوار ==================== */

const VALIDITY_CHOICES = [7, 14, 30] as const;

export function ContractSignSection({
  contractId,
  contractNumber,
  onAuthError,
}: {
  contractId: number;
  contractNumber: string;
  onAuthError?: (message?: string) => void;
}) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [sendOpen, setSendOpen] = React.useState(false);
  const [days, setDays] = React.useState<7 | 14 | 30>(14);
  const [sent, setSent] = React.useState<{ url: string; expiresAt: string } | null>(null);
  const [copied, setCopied] = React.useState(false);

  const listQ = useQuery<SignatureListResponse>({
    queryKey: ["contract-signatures", contractId],
    queryFn: () => apiGet<SignatureListResponse>(`/api/contracts/${contractId}/signatures`),
  });

  const sendMutation = useMutation<SendSignatureResponse, Error, void>({
    mutationFn: async () => {
      const res = await apiPost<SendSignatureResponse>(`/api/contracts/${contractId}/signature`, { days });
      return res;
    },
    onSuccess: (data) => {
      setSent({ url: data.url, expiresAt: data.latest?.expiresAt ?? "" });
      setCopied(false);
      void qc.invalidateQueries({ queryKey: ["contract-signatures", contractId] });
      void qc.invalidateQueries({ queryKey: ["contract-events", contractId] });
    },
    onError: (e) => {
      toast({ variant: "destructive", title: "تعذر إرسال التوقيع", description: errMessage(e) });
      if (e instanceof Error && e.message.includes("401")) onAuthError?.();
    },
  });

  const items = listQ.data?.items ?? [];
  const state = deriveState(items);
  const latest = items[0] ?? null;
  const shown = items.slice(0, 5); // حد عرض القسم — الأحدث خمسة (السجل كامل خادميًا)

  async function copyLink() {
    if (!sent) return;
    const full = `${window.location.origin}${sent.url}`;
    try {
      await navigator.clipboard.writeText(full);
      setCopied(true);
    } catch {
      // الحوار يعرض الرابط نصًا قابلًا للنسخ اليدوي على أي حال
      setCopied(false);
    }
  }

  return (
    <Card>
      <CardHeader className="gap-1.5 p-4 pb-0">
        <CardTitle className="flex flex-wrap items-center justify-between gap-2 text-base">
          <span className="flex items-center gap-1.5">
            <PenLine className="size-4 text-primary-ink" aria-hidden />
            سجل التوقيع الإلكتروني
          </span>
          <Button
            variant="outline"
            size="sm"
            className="h-8 gap-1.5"
            onClick={() => {
              setSent(null);
              setDays(14);
              setSendOpen(true);
            }}
          >
            <PenLine className="size-3.5" aria-hidden />
            {state === "awaiting" ? "إعادة الإرسال (الأحدث يحكم)" : "إرسال للتوقيع"}
          </Button>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2 p-4">
        {listQ.isLoading ? (
          <div className="flex items-center justify-center gap-2 py-4 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" aria-hidden />
            جارٍ التحميل…
          </div>
        ) : !items.length ? (
          <p className="py-2 text-center text-sm text-muted-foreground">
            لم يُرسل هذا العقد للتوقيع الإلكتروني بعد — «إرسال للتوقيع» يولّد رابطًا آمنًا للعميل بلا تسجيل دخول.
          </p>
        ) : (
          <ul className="space-y-1.5">
            {shown.map((sig) => (
              <li
                key={sig.id}
                className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-lg border px-3 py-2 text-sm"
              >
                <span className="flex items-center gap-1.5">
                  {sig.status === "signed" ? (
                    <BadgeCheck className="size-4 text-status-done" aria-hidden />
                  ) : sig.status === "rejected" ? (
                    <CircleX className="size-4 text-status-danger" aria-hidden />
                  ) : new Date(sig.expiresAt).getTime() > Date.now() ? (
                    <PenLine className="size-4 text-status-warn" aria-hidden />
                  ) : (
                    <span className="text-muted-foreground" aria-hidden>⏱</span>
                  )}
                  <span className="font-medium">{STATUS_AR[sig.status] ?? sig.status}</span>
                  <span className="text-xs text-muted-foreground">— مرسل: {sig.sentBy || "—"}</span>
                </span>
                <span className="text-xs text-muted-foreground" dir="ltr">
                  أُرسل {fmtDateTime(sig.sentAt)}
                  {sig.decidedAt ? ` · قرار ${fmtDateTime(sig.decidedAt)}` : ""}
                </span>
                {sig.decidedNote && (
                  <span className="w-full truncate text-xs text-muted-foreground">
                    {sig.status === "rejected" ? "السبب: " : "الملاحظة: "}
                    {sig.decidedNote}
                  </span>
                )}
              </li>
            ))}
            {items.length > shown.length && (
              <li className="text-center text-xs text-muted-foreground">
                والأقدم {items.length - shown.length} سجلًا — الكامل بتبويب الأحداث والسجل الخادمي.
              </li>
            )}
          </ul>
        )}
        {latest && state === "awaiting" && (
          <p className="text-xs text-muted-foreground">
            الصلاحية الحالية حتى {fmtDateTime(latest.expiresAt)} — إعادة الإرسال تنشئ رابطًا جديدًا ويحكم الأحدث (د3).
          </p>
        )}
      </CardContent>

      {/* حوار الإرسال — الرابط مرة واحدة حواريًا حصرًا (د1) */}
      <Dialog open={sendOpen} onOpenChange={(o) => { if (!sendMutation.isPending) { setSendOpen(o); if (!o) setSent(null); } }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>إرسال التوقيع الإلكتروني</DialogTitle>
            <DialogDescription>
              يُولّد رابطًا آمنًا بلا تسجيل دخول للعميل على العقد {contractNumber} — القرار يوثّق بالوقت
              وعنوان الشبكة ولا يقلب حالة العقد.
            </DialogDescription>
          </DialogHeader>

          {sent ? (
            <div className="space-y-3">
              <p className="rounded-lg border border-status-done/40 bg-status-done-bg p-3 text-sm">
                تولّد الرابط — <span className="font-bold">يُعرض مرة واحدة هذه فقط</span> (لا يُخزن إطلاقًا إلا هاشه):
              </p>
              <div className="flex items-center gap-2">
                <code className="min-w-0 flex-1 truncate rounded-md bg-muted px-2 py-2 text-xs" dir="ltr">
                  {window.location.origin}{sent.url}
                </code>
                <Button variant="outline" size="sm" className="h-9 shrink-0 gap-1" onClick={() => void copyLink()}>
                  <Copy className="size-3.5" aria-hidden />
                  {copied ? "نُسخ ✓" : "نسخ"}
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                صلاحيته حتى {fmtDateTime(sent.expiresAt)} — انسخه وأرسله للعميل بأي قناة.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <div>
                <Label className="mb-1.5 block text-sm">صلاحية الرابط</Label>
                <div className="flex gap-2" role="radiogroup" aria-label="صلاحية الرابط بالأيام">
                  {VALIDITY_CHOICES.map((d) => (
                    <button
                      key={d}
                      type="button"
                      role="radio"
                      aria-checked={days === d}
                      onClick={() => setDays(d)}
                      className={`min-h-[44px] flex-1 rounded-lg border px-3 text-sm transition-colors ${
                        days === d ? "border-primary bg-primary/10 font-bold text-primary-ink" : "border-border hover:bg-muted/60"
                      }`}
                    >
                      {d} يومًا
                    </button>
                  ))}
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                الافتراض 14 يومًا — الحكم خادمي لحظة كل طلب فلا تحويل صامت.
              </p>
            </div>
          )}

          <DialogFooter>
            {sent ? (
              <Button className="h-9" onClick={() => { setSendOpen(false); setSent(null); }}>
                تم — إغلاق
              </Button>
            ) : (
              <>
                <Button variant="outline" className="h-9" disabled={sendMutation.isPending} onClick={() => setSendOpen(false)}>
                  إلغاء
                </Button>
                <Button className="h-9 gap-1.5" disabled={sendMutation.isPending} onClick={() => sendMutation.mutate()}>
                  {sendMutation.isPending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <PenLine className="size-4" aria-hidden />}
                  توليد الرابط
                </Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
