"use client";

import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  MAX_REVIEW_NOTE, OBLIGATIONS, REVIEW_STATES, sameObligationReviews,
  type ObligationId, type ObligationResponse, type ObligationReviews, type ReviewState,
} from "@/lib/annual-obligations-core";
import { ApiError, apiFetch } from "./api";
import { errMessage } from "./contrack-types";

const endpoint = "/api/annual-obligations";

type Draft = { expectedVersion: number; reviews: ObligationReviews };

export function AnnualObligationsView({ companyId, onAuthError, onDirtyChange }: {
  companyId: number; onAuthError: () => void; onDirtyChange: (dirty: boolean) => void;
}) {
  const key = ["annual-obligations", companyId];
  const qc = useQueryClient();
  const query = useQuery({ queryKey: key, enabled: companyId > 0, queryFn: () => apiFetch<ObligationResponse>(endpoint, { expectedCompanyId: companyId }) });
  const snapshot = query.data?.companyId === companyId && query.data.available ? query.data.snapshot : null;
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [notice, setNotice] = useState("");
  const dirty = !!draft && (!snapshot || draft.expectedVersion !== snapshot.version || !sameObligationReviews(draft.reviews, snapshot.reviews));
  useEffect(() => {
    onDirtyChange(dirty && !saving);
    return () => onDirtyChange(false);
  }, [dirty, saving, onDirtyChange]);
  useEffect(() => {
    if (!dirty && !saving) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, saving]);
  useEffect(() => { if (query.error instanceof ApiError && query.error.status === 401) onAuthError(); }, [query.error, onAuthError]);

  function edit(id: ObligationId, change: Partial<ObligationReviews[ObligationId]>) {
    if (!snapshot || saving) return;
    setDraft((prior) => {
      const base = prior ?? { expectedVersion: snapshot.version, reviews: snapshot.reviews };
      return { ...base, reviews: { ...base.reviews, [id]: { ...base.reviews[id], ...change } } };
    });
    setSaveError("");
    setNotice("");
  }

  async function save() {
    if (!draft || !snapshot || query.isError || !dirty || saving) return;
    setSaving(true);
    setSaveError("");
    setNotice("");
    try {
      await qc.cancelQueries({ queryKey: key, exact: true });
      const result = await apiFetch<ObligationResponse>(endpoint, { method: "PUT", expectedCompanyId: companyId, body: draft });
      if (result.companyId !== companyId || !result.available || !result.snapshot) throw new Error("لم يتم تأكيد الحفظ. أعد تحميل الصفحة.");
      qc.setQueryData(key, result);
      setDraft(null);
      setNotice("حُفظت مراجعة الالتزامات لهذه الشركة.");
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) onAuthError();
      setSaveError(errMessage(error));
    } finally {
      setSaving(false);
    }
  }

  async function discard() {
    setDraft(null);
    setSaveError("");
    setNotice("");
    await query.refetch();
  }

  return (
    <main className="mx-auto max-w-4xl space-y-4" dir="rtl">
      <header>
        <h1 className="text-xl font-bold">المراجعة الداخلية للالتزامات السنوية</h1>
        <p className="mt-1 text-sm text-muted-foreground">حدّد لكل التزام هل ينطبق على هذه الشركة. يحفظ الزر قرار المراجعة والملاحظة الاختيارية فقط. لا يحسب مبالغ، ولا يُعدّ إقرارًا أو يرسله، ولا ينشئ قيودًا، ولا يغيّر ضريبة الفواتير أو إعداد ضريبة القيمة المضافة.</p>
      </header>
      {companyId <= 0 && <p role="status" className="text-sm">اختر شركة أولًا.</p>}
      {companyId > 0 && query.isLoading && <Skeleton className="h-40 w-full" />}
      {query.isError && <p role="alert" className="text-sm text-destructive">{errMessage(query.error)}</p>}
      {query.data && !snapshot && <p role="status" className="text-sm">إعداد الالتزامات السنوية غير متاح لهذه الشركة حاليًا.</p>}
      {(query.isError || (query.data && !snapshot)) && <Button variant="outline" onClick={() => void query.refetch()} disabled={query.isFetching}>إعادة المحاولة</Button>}
      {snapshot && (
        <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); void save(); }}>
          {OBLIGATIONS.map(({ id, label }) => {
            const item = (draft?.reviews ?? snapshot.reviews)[id];
            return (
              <Card key={id}>
                <CardContent className="space-y-2 p-4">
                  <h2 className="font-semibold">{label}</h2>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="grid content-start gap-1 text-sm">هل ينطبق على الشركة؟
                      <select aria-label={`حالة مراجعة ${label}`} className="min-h-10 rounded-md border bg-background px-2" value={item.state} disabled={saving} onChange={(e) => edit(id, { state: e.target.value as ReviewState })}>
                        {REVIEW_STATES.map(({ value, label: stateLabel }) => <option key={value} value={value}>{stateLabel}</option>)}
                      </select>
                    </label>
                    <label className="grid gap-1 text-sm">ملاحظة أو مرجع (اختياري)
                      <textarea aria-label={`ملاحظة ${label}`} className="min-h-12 scroll-mt-16 rounded-md border bg-background px-2 py-1 sm:min-h-16" maxLength={MAX_REVIEW_NOTE} value={item.note} disabled={saving} onChange={(e) => edit(id, { note: e.target.value })} />
                    </label>
                  </div>
                </CardContent>
              </Card>
            );
          })}
          {draft && draft.expectedVersion !== snapshot.version && <p role="status" className="text-sm">تغيّرت القيم المحفوظة. ألغِ تعديلاتك المحلية لتحميل القيم الحالية.</p>}
          {saveError && <p role="alert" className="text-sm text-destructive">{saveError}</p>}
          {notice && <p role="status" className="text-sm">{notice}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={!dirty || saving || query.isError || draft?.expectedVersion !== snapshot.version}>{saving ? "جارٍ الحفظ…" : "حفظ المراجعة"}</Button>
            {draft && <Button type="button" variant="outline" disabled={saving || query.isFetching} onClick={() => void discard()}>إلغاء التعديلات وإعادة التحميل</Button>}
          </div>
        </form>
      )}
    </main>
  );
}
