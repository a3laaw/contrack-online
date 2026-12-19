"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, ShieldCheck } from "lucide-react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { CRM_ACTION_LABELS, CRM_MEMBERSHIP_ACTIONS, CRM_STATE_LABELS, crmMembershipTransition } from "@/lib/permissions-v4-crm-memberships";
import type { CrmMembershipPreview, CrmMembershipScreen, CrmMembershipSelection } from "@/lib/permissions-v4-crm-memberships";
import { apiGet, apiPost, apiPut } from "./api";
import { errMessage } from "./contrack-types";

const endpoint = "/api/permissions-v4/crm-pilot";
const time = (value: string) => new Date(value).toLocaleString("ar-KW", { timeZone: "Asia/Kuwait" });

export function CrmPilotMemberships({ companyId, onBack }: { companyId: number; onBack: () => void }) {
  const queryClient = useQueryClient();
  const key = ["permissions-v4-local-crm-memberships", companyId];
  const list = useQuery({ queryKey: key, queryFn: () => apiGet<CrmMembershipScreen>(endpoint), retry: false });
  const [status, setStatus] = useState<string>();
  const preview = useMutation({ mutationFn: async (selection: CrmMembershipSelection) => ({ selection, preview: await apiPost<CrmMembershipPreview>(endpoint, selection) }) });
  const save = useMutation({ mutationFn: (review: NonNullable<typeof preview.data>) => apiPut<{ targetId: number; state: keyof typeof CRM_STATE_LABELS; auditId: string }>(endpoint, { selection: review.selection, previewToken: review.preview.token }),
    onSuccess: result => {
      preview.reset();
      setStatus(`تغيّرت الحالة إلى «${CRM_STATE_LABELS[result.state]}». أُبطلت الجلسات السابقة وسُجّل التغيير.`);
      void queryClient.invalidateQueries({ queryKey: key });
    },
    onError: () => { preview.reset(); void queryClient.invalidateQueries({ queryKey: key }); },
  });
  const busy = preview.isPending || save.isPending;
  const review = preview.data;

  return <section dir="rtl" className="mx-auto max-w-5xl space-y-4 pb-8" aria-label="حسابات تجربة فرص البيع">
    <Button type="button" variant="ghost" size="sm" onClick={onBack} disabled={busy}><ArrowRight className="size-4" /> مراجعة الصلاحيات</Button>
    <header className="space-y-2"><Badge variant="secondary"><ShieldCheck className="size-3" /> اختبار محلي فقط</Badge>
      <h1 className="text-2xl font-bold sm:text-3xl">حسابات تجربة فرص البيع</h1>
      <p className="text-sm text-muted-foreground">{list.data?.company.name ?? "الشركة الحالية"} · إدارة حالة الحسابات التجريبية الموجودة. لا يمكن تعيين مستخدم جديد أو تغيير دوره من هنا.</p>
    </header>
    {list.isPending && <p role="status" className="text-sm text-muted-foreground">تحميل الحسابات التجريبية…</p>}
    {(list.isError || preview.isError || save.isError) && <p role="alert" className="rounded-md border border-destructive p-3 text-sm">{errMessage(list.error ?? preview.error ?? save.error)}</p>}
    {status && <p role="status" className="rounded-md border bg-muted p-3 text-sm">{status}</p>}
    {list.data && <>
      {!list.data.crmOn && <p className="rounded-md border bg-muted p-3 text-sm">فرص البيع متوقفة. يمكنك إيقاف الحساب أو سحب تعيينه، ولكن لا يمكن إعادة تفعيله الآن.</p>}
      <Card className="gap-2 p-4"><h2 className="text-lg font-semibold">الحسابات</h2>
        {!list.data.members.length && <p className="text-sm text-muted-foreground">لا توجد حسابات اختبار في هذه الشركة.</p>}
        {list.data.members.map(member => <article key={member.id} data-pilot-account={member.id} className="grid gap-2 rounded-md border p-3 sm:grid-cols-[1fr_auto]">
          <div className="min-w-0 space-y-1"><div className="flex flex-wrap items-center gap-2"><bdi className="break-all text-sm font-semibold">{member.username}</bdi><Badge variant="outline">{CRM_STATE_LABELS[member.state]}</Badge></div>
            {member.binding ? <p className="text-xs text-muted-foreground">{member.binding.name} · إصدار {member.binding.revision}</p> : <p className="text-xs text-muted-foreground">لا يوجد دور معيّن.</p>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {CRM_MEMBERSHIP_ACTIONS.filter(action => crmMembershipTransition(member.state, action, list.data?.crmOn === true)).map(action => <Button key={action} type="button" size="sm" variant={action === "revoke" ? "destructive" : "outline"} data-action={action} disabled={busy || list.isFetching} onClick={() => {
              save.reset(); setStatus(undefined); preview.mutate({ targetId: member.id, expectedVersion: member.version, action });
            }}>{CRM_ACTION_LABELS[action]}</Button>)}
          </div>
        </article>)}
      </Card>
      <Card className="gap-2 p-4"><h2 className="text-lg font-semibold">سجل تغييرات الاختبار</h2>
        {!list.data.audit.length && <p className="text-sm text-muted-foreground">لا توجد تغييرات محفوظة.</p>}
        <ol className="divide-y">{list.data.audit.map(event => <li key={event.id} className="flex flex-wrap justify-between gap-2 py-2 text-sm">
          <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5"><strong>{CRM_ACTION_LABELS[event.action]}</strong><bdi>{event.targetName}</bdi><span className="whitespace-nowrap">من {CRM_STATE_LABELS[event.previous]} إلى {CRM_STATE_LABELS[event.next]}</span></span>
          <span className="text-xs text-muted-foreground"><bdi>{event.actorName}</bdi> · {time(event.createdAt)}</span>
        </li>)}</ol>
      </Card>
    </>}
    <AlertDialog open={Boolean(review)} onOpenChange={open => { if (!open && !save.isPending) preview.reset(); }}>
      <AlertDialogContent dir="rtl">
        <AlertDialogHeader className="text-start sm:text-start"><AlertDialogTitle>{review ? `مراجعة الإجراء: ${CRM_ACTION_LABELS[review.preview.action]}` : "مراجعة حساب الاختبار"}</AlertDialogTitle>
          <AlertDialogDescription>يخص هذا التغيير حساب الاختبار داخل الشركة المعروضة. سيبطل الجلسات السابقة ولن يمنح أي دور جديد.</AlertDialogDescription>
        </AlertDialogHeader>
        {review && <dl className="grid gap-2 rounded-md border p-3 text-sm">
          <div><dt className="text-muted-foreground">الشركة والحساب</dt><dd>{review.preview.company.name} · <bdi>{review.preview.target.username}</bdi></dd></div>
          <div><dt className="text-muted-foreground">الحالة قبل وبعد</dt><dd>من {CRM_STATE_LABELS[review.preview.before]} إلى {CRM_STATE_LABELS[review.preview.after]}</dd></div>
          <div><dt className="text-muted-foreground">الدور الحالي</dt><dd>{review.preview.binding.name} · إصدار {review.preview.binding.revision}</dd></div>
          {review.preview.action === "revoke" && <div><dt className="sr-only">أثر سحب التعيين</dt><dd className="text-xs text-destructive">يُزال التعيين ويُوقف الحساب. لا يمكن إعادته للتجربة من هذه الشاشة.</dd></div>}
          {review.preview.action === "reactivate" && <div><dt className="sr-only">أثر إعادة التفعيل</dt><dd className="text-xs text-muted-foreground">سيحتاج الحساب إلى تسجيل دخول جديد.</dd></div>}
        </dl>}
        <AlertDialogFooter><AlertDialogCancel disabled={save.isPending}>إلغاء</AlertDialogCancel><AlertDialogAction id="confirm-local-crm-membership" disabled={!review || save.isPending} onClick={event => {
          event.preventDefault(); if (review) save.mutate(review);
        }}>{save.isPending ? "جارٍ الحفظ…" : "تأكيد التغيير التجريبي"}</AlertDialogAction></AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </section>;
}
