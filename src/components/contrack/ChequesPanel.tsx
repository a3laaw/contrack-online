"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Landmark, RefreshCw } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { ApiError, apiGet, apiPost } from "./api";
import type { User } from "./contrack-types";
import { formatKWD } from "@/lib/format";
import {
  CHEQUE_CANCELLED,
  CHEQUE_COLLECTED,
  CHEQUE_DEPOSITED,
  CHEQUE_PAYMENT_STATUSES,
  CHEQUE_RECEIPT_STATUSES,
  CHEQUE_RETURNED,
  CHEQUE_SPENT,
  CHEQUE_UNDER_COLLECTION,
  CHEQUE_ISSUED,
  CHEQUE_ACTION_LABELS,
  chequeAllowedTargets,
  chequeStatusBadgeClass,
} from "@/lib/cheque-constants";

interface ChequesPanelProps {
  user: User;
  onAuthError: () => void;
}

interface ChequeRow {
  id: number;
  voucherId: number;
  direction: string;
  chequeNumber: string;
  bankName: string;
  dueDate: string;
  amount: number;
  status: string;
  statusChangedAt: string;
  depositAccountId: number | null;
  depositAccountName: string;
  collectedAt: string;
  returnedAt: string;
  returnFee: number | null;
  notes: string;
  voucher: {
    id: number;
    voucherNumber: string;
    vtype: string;
    vdate: string;
    party: string;
    amount: number;
    description: string;
    cancelled: boolean;
  };
}

interface ChequesResponse {
  cheques: ChequeRow[];
}

interface BankAccountsResponse {
  accounts: { id: number; code: string; name: string }[];
}

interface TransitionResult {
  cheque: { id: number; status: string; statusChangedAt: string; voucherId: number };
  entryNos: number[];
}

const DIRECTION_LABELS: Record<string, string> = { receipt: "قبض", payment: "صرف" };

const STATUS_FILTERS: { v: string; label: string }[] = [
  { v: "", label: "كل الحالات" },
  ...CHEQUE_RECEIPT_STATUSES.map((s) => ({ v: s, label: s })),
  ...CHEQUE_PAYMENT_STATUSES.map((s) => ({ v: s, label: s })),
];

/** أيام حتى الاستحقاق — موجب قادم، صفر اليوم، سالب متأخر */
function daysUntilDue(dueDate: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) return 0;
  const today = new Date();
  const t = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  const d = Date.UTC(Number(dueDate.slice(0, 4)), Number(dueDate.slice(5, 7)) - 1, Number(dueDate.slice(8, 10)));
  return Math.round((d - t) / 86_400_000);
}

/** عمود «مستحق خلال X يوم» — بتلوين الحالات المتأخرة */
function dueLabel(dueDate: string): { text: string; overdue: boolean } {
  const n = daysUntilDue(dueDate);
  if (n > 0) return { text: `${dueDate} — مستحق خلال ${n} يوم`, overdue: false };
  if (n === 0) return { text: `${dueDate} — استحق اليوم`, overdue: false };
  return { text: `${dueDate} — متأخر ${Math.abs(n)} يوم`, overdue: true };
}

/**
 * لوحة الشيكات — جولة 12 (12-1): أزرار الانتقال المسموح فقط حسب الحالة والاتجاه
 * (من خريطة cheque-constants المغلقة)، وكل انتقال مالي يرحّل قيده من الخادم.
 */
export function ChequesPanel({ user, onAuthError }: ChequesPanelProps) {
  const { toast } = useToast();
  const qc = useQueryClient();

  const [status, setStatus] = React.useState("");
  const [direction, setDirection] = React.useState("");
  const [dueFrom, setDueFrom] = React.useState("");
  const [dueTo, setDueTo] = React.useState("");
  const [q, setQ] = React.useState("");
  const [dq, setDq] = React.useState("");
  React.useEffect(() => {
    const t = setTimeout(() => setDq(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);

  const listQuery = useQuery<ChequesResponse>({
    queryKey: ["cheques", status, direction, dueFrom, dueTo, dq],
    queryFn: () => {
      const p = new URLSearchParams();
      if (status) p.set("status", status);
      if (direction) p.set("direction", direction);
      if (dueFrom) p.set("dueFrom", dueFrom);
      if (dueTo) p.set("dueTo", dueTo);
      if (dq) p.set("q", dq);
      return apiGet<ChequesResponse>(`/api/cheques?${p.toString()}`);
    },
  });

  const bankAccountsQuery = useQuery<BankAccountsResponse>({
    queryKey: ["cheques", "accounts"],
    queryFn: () => apiGet<BankAccountsResponse>("/api/cheques?accounts=1"),
    staleTime: 60_000,
  });

  // نافذة الانتقال — أزرار الانتقال المسموح فقط حسب الحالة
  const [dlg, setDlg] = React.useState<{ cheque: ChequeRow; target: string } | null>(null);
  const [accountId, setAccountId] = React.useState("");
  const [returnFee, setReturnFee] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [reason, setReason] = React.useState("");

  const openDialog = (cheque: ChequeRow, target: string) => {
    setAccountId(target === CHEQUE_COLLECTED && cheque.depositAccountId ? String(cheque.depositAccountId) : "");
    setReturnFee("");
    setNotes("");
    setReason("");
    setDlg({ cheque, target });
  };

  const transition = useMutation<TransitionResult, unknown, Record<string, unknown> & { id: number }>({
    mutationFn: ({ id, ...body }) => apiPost<TransitionResult>(`/api/cheques/${id}/transition`, body),
    onSuccess: (_data, vars) => {
      toast({
        title: "تم تنفيذ الانتقال",
        description: `الشيك ${vars.id} — الحالة الجديدة وفق الخادم، ورقم القيد في التفاصيل عند وجوده`,
      });
      qc.invalidateQueries({ queryKey: ["cheques"] });
      setDlg(null);
    },
    onError: (e) => {
      if (e instanceof ApiError && e.status === 401) {
        onAuthError();
        return;
      }
      toast({
        title: "تعذر تنفيذ الانتقال",
        description: e instanceof ApiError ? e.message : "خطأ غير متوقع",
        variant: "destructive",
      });
    },
  });

  const submitTransition = () => {
    if (!dlg) return;
    const body: Record<string, unknown> = { to: dlg.target };
    if (dlg.target === CHEQUE_CANCELLED) {
      if (!reason.trim()) {
        toast({ title: "سبب الإلغاء مطلوب", variant: "destructive" });
        return;
      }
      body.reason = reason.trim();
    } else {
      if (dlg.target === CHEQUE_DEPOSITED) {
        if (accountId) body.depositAccountId = Number(accountId);
      } else {
        // التحصيل/الصرف/الارتجاع — حساب البنك (إلزامي للتحصيل والصرف، واختياري للارتجاع برسوم)
        if (accountId) body.accountId = Number(accountId);
        if (dlg.target === CHEQUE_RETURNED && returnFee !== "") body.returnFee = Number(returnFee);
      }
      if (notes.trim()) body.notes = notes.trim();
    }
    transition.mutate({ id: dlg.cheque.id, ...body });
  };

  const rows = listQuery.data?.cheques ?? [];
  const bankAccounts = bankAccountsQuery.data?.accounts ?? [];
  const bankSelect = (
    <div className="space-y-1.5">
      <Label htmlFor="cheque-bank">حساب البنك</Label>
      <Select value={accountId} onValueChange={setAccountId}>
        <SelectTrigger id="cheque-bank" className="h-9 w-full">
          <SelectValue placeholder="اختر حساب البنك" />
        </SelectTrigger>
        <SelectContent className="max-h-64">
          {bankAccounts.map((a) => (
            <SelectItem key={a.id} value={String(a.id)}>
              {a.code} {a.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );

  return (
    <div className="space-y-4">
      {/* الفلاتر */}
      <div className="flex flex-wrap items-end gap-2">
        <div className="space-y-1.5">
          <Label htmlFor="cheque-status">الحالة</Label>
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger id="cheque-status" className="h-9 w-40">
              <SelectValue placeholder="كل الحالات" />
            </SelectTrigger>
            <SelectContent className="max-h-64">
              {STATUS_FILTERS.map((s) => (
                <SelectItem key={s.v || "all"} value={s.v || "all"}>
                  {s.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="cheque-direction">الاتجاه</Label>
          <Select value={direction} onValueChange={setDirection}>
            <SelectTrigger id="cheque-direction" className="h-9 w-32">
              <SelectValue placeholder="الكل" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">الكل</SelectItem>
              <SelectItem value="receipt">قبض</SelectItem>
              <SelectItem value="payment">صرف</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="cheque-due-from">استحقاق من</Label>
          <Input id="cheque-due-from" type="date" className="h-9 w-36" dir="ltr" value={dueFrom} onChange={(e) => setDueFrom(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="cheque-due-to">إلى</Label>
          <Input id="cheque-due-to" type="date" className="h-9 w-36" dir="ltr" value={dueTo} onChange={(e) => setDueTo(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="cheque-q">بحث</Label>
          <Input id="cheque-q" className="h-9 w-48" placeholder="رقم الشيك/السند/الطرف" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <Button variant="outline" size="icon" className="size-9" onClick={() => listQuery.refetch()} aria-label="تحديث">
          <RefreshCw className={listQuery.isFetching ? "size-4 animate-spin" : "size-4"} />
        </Button>
      </div>

      {/* القائمة — حد أقصى مع تمرير */}
      <div className="max-h-[65vh] overflow-y-auto rounded-md border">
        {listQuery.isLoading ? (
          <div className="space-y-2 p-4">
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-2/3" />
          </div>
        ) : rows.length === 0 ? (
          <div className="p-8 text-center text-sm text-muted-foreground">
            لا شيكات — تُنشأ آليًا عند حفظ سند قبض/صرف بطريقة «شيك»
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="text-right">الشيك</TableHead>
                <TableHead className="text-right">السند</TableHead>
                <TableHead className="text-right">الاتجاه</TableHead>
                <TableHead className="text-right">الطرف</TableHead>
                <TableHead className="text-right">البنك</TableHead>
                <TableHead className="text-right">القيمة</TableHead>
                <TableHead className="text-right">الاستحقاق</TableHead>
                <TableHead className="text-right">الحالة</TableHead>
                <TableHead className="text-right">حساب الإيداع</TableHead>
                <TableHead className="text-right">الانتقالات المسموحة</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => {
                const due = dueLabel(r.dueDate);
                const targets = chequeAllowedTargets(r.direction, r.status);
                return (
                  <TableRow key={r.id}>
                    <TableCell className="whitespace-nowrap font-medium">{r.chequeNumber || `#${r.id}`}</TableCell>
                    <TableCell className="whitespace-nowrap">
                      <span className="font-mono text-xs">{r.voucher.voucherNumber}</span>
                      {r.voucher.cancelled ? <Badge className="ms-1 bg-status-danger-bg text-status-danger">ملغى</Badge> : null}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">{DIRECTION_LABELS[r.direction] || r.direction}</TableCell>
                    <TableCell className="max-w-40 truncate">{r.voucher.party || "—"}</TableCell>
                    <TableCell className="max-w-36 truncate">{r.bankName || "—"}</TableCell>
                    <TableCell className="whitespace-nowrap">{formatKWD(r.amount)}</TableCell>
                    <TableCell className={`whitespace-nowrap ${due.overdue ? "text-status-danger" : "text-muted-foreground"}`}>
                      {due.text}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <Badge className={chequeStatusBadgeClass(r.status)}>{r.status}</Badge>
                    </TableCell>
                    <TableCell className="max-w-36 truncate text-xs text-muted-foreground">{r.depositAccountName || "—"}</TableCell>
                    <TableCell className="whitespace-nowrap">
                      {targets.length === 0 ? (
                        <span className="text-xs text-muted-foreground">—</span>
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          {targets.map((t) => (
                            <Button
                              key={t}
                              size="sm"
                              variant={t === CHEQUE_CANCELLED ? "outline" : "default"}
                              className={t === CHEQUE_CANCELLED ? "h-8 text-status-danger" : "h-8"}
                              onClick={() => openDialog(r, t)}
                            >
                              {t === CHEQUE_COLLECTED || t === CHEQUE_SPENT ? <Landmark className="size-3.5" /> : null}
                              {CHEQUE_ACTION_LABELS[t] || t}
                            </Button>
                          ))}
                        </div>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </div>

      {/* نافذة الانتقال */}
      <Dialog open={dlg != null} onOpenChange={(v) => !v && setDlg(null)}>
        <DialogContent className="sm:max-w-md">
          {dlg ? (
            <>
              <DialogHeader>
                <DialogTitle>
                  {CHEQUE_ACTION_LABELS[dlg.target] || dlg.target} — الشيك {dlg.cheque.chequeNumber || `#${dlg.cheque.id}`}
                </DialogTitle>
                <DialogDescription>
                  سند {dlg.cheque.voucher.voucherNumber} · {formatKWD(dlg.cheque.amount)} · الحالة الحالية «{dlg.cheque.status}»
                  {dlg.target === CHEQUE_CANCELLED
                    ? " — الإلغاء يلغي السند المرتبط ويعكس قيوده بقيد عكسي مربوط"
                    : dlg.target === CHEQUE_RETURNED
                      ? " — الارتجاع يعكس قيود الشيك حسب المرحلة بقيد عكسي مربوط"
                      : dlg.target === CHEQUE_COLLECTED || dlg.target === CHEQUE_SPENT
                        ? " — يُرحَّل قيد التحصيل/الصرف عبر محرك الأستاذ"
                        : " — الإيداع انتقال حالي بلا قيد"}
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-3">
                {dlg.target === CHEQUE_DEPOSITED ? (
                  <div className="space-y-1.5">
                    <Label htmlFor="cheque-deposit">حساب الإيداع (اختياري — يُستخدم عند التحصيل)</Label>
                    <Select value={accountId} onValueChange={setAccountId}>
                      <SelectTrigger id="cheque-deposit" className="h-9 w-full">
                        <SelectValue placeholder="اختر حساب البنك" />
                      </SelectTrigger>
                      <SelectContent className="max-h-64">
                        {bankAccounts.map((a) => (
                          <SelectItem key={a.id} value={String(a.id)}>
                            {a.code} {a.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                ) : null}

                {dlg.target === CHEQUE_COLLECTED || dlg.target === CHEQUE_SPENT ? bankSelect : null}

                {dlg.target === CHEQUE_RETURNED ? (
                  <>
                    {bankSelect}
                    <div className="space-y-1.5">
                      <Label htmlFor="cheque-fee">رسوم الارتجاع (اختياري — تُرحَّل عمولات بنكية)</Label>
                      <Input
                        id="cheque-fee"
                        type="number"
                        step="0.001"
                        min="0"
                        className="h-9"
                        dir="ltr"
                        value={returnFee}
                        onChange={(e) => setReturnFee(e.target.value)}
                        placeholder="0.000"
                      />
                    </div>
                  </>
                ) : null}

                {dlg.target === CHEQUE_CANCELLED ? (
                  <div className="space-y-1.5">
                    <Label htmlFor="cheque-reason">سبب الإلغاء</Label>
                    <Textarea
                      id="cheque-reason"
                      className="min-h-20"
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      placeholder="سبب إلغاء السند والشيك"
                    />
                  </div>
                ) : null}

                {dlg.target !== CHEQUE_CANCELLED ? (
                  <div className="space-y-1.5">
                    <Label htmlFor="cheque-notes">ملاحظات (اختياري)</Label>
                    <Input id="cheque-notes" className="h-9" value={notes} onChange={(e) => setNotes(e.target.value)} />
                  </div>
                ) : null}
              </div>

              <DialogFooter>
                <Button variant="outline" className="h-9" onClick={() => setDlg(null)}>
                  تراجع
                </Button>
                <Button className="h-9 gap-1.5" onClick={submitTransition} disabled={transition.isPending}>
                  {transition.isPending ? "جارٍ التنفيذ…" : `تأكيد ${CHEQUE_ACTION_LABELS[dlg.target] || dlg.target}`}
                </Button>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
