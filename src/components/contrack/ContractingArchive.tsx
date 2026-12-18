"use client";

import * as React from "react";
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { fetchBlobDownload } from "@/lib/download-blob";
import { formatKWD } from "@/lib/format";
import { apiGet, getStoredToken } from "./api";
import type { CustomerFileContract, StatementTarget, SubContractsResponse } from "./contrack-types";

function Items<T, R>({ title, query, items, row }: {
  title: string; query: UseQueryResult<T>; items: (v: T) => R[]; row: (item: R) => React.ReactNode;
}) {
  const data = query.data ? items(query.data) : [];
  return <section className="space-y-2">
    <h3 className="font-semibold">{title}</h3>
    {query.isPending ? <p>جارٍ التحميل…</p> : query.isError ? <p>تعذر عرض السجل.</p> : data.length ?
      <ul className="divide-y rounded-md border px-3">{data.map((x, i) => <li key={i} className="py-2 text-sm">{row(x)}</li>)}</ul> : <p className="text-sm text-muted-foreground">لا سجلات.</p>}
  </section>;
}

type Claim = { claimNumber: string; title: string; amount: number; statusLabel: string; notes: string };
type Boq = { itemNo: number; description: string; qty: number; unit: string; amount: number };
type Certificate = { certNumber: string; certDate: string; netAmount: number; status: string };

export function ContractingArchive({ customerId, contracts, selected, onSelect, canSub, canStatement, onOpenStatement }: {
  customerId: number; contracts: CustomerFileContract[]; selected: number | null; onSelect: (id: number) => void;
  canSub: boolean; canStatement: boolean; onOpenStatement: (target: StatementTarget) => void;
}) {
  const visible = useQuery({ queryKey: ["contracting-archive", "contracts", customerId],
    queryFn: () => apiGet<{ contracts: { id: number }[] }>(`/api/contracts?customerId=${customerId}&archive=1`) });
  const ids = new Set(visible.data?.contracts.map((c) => c.id));
  const archive = contracts.filter((c) => ids.has(c.id));
  const contract = archive.find((c) => c.id === selected) ?? archive[0];
  const id = contract?.id;
  const [subId, setSubId] = React.useState<number>();
  const [status, setStatus] = React.useState("");
  const claims = useQuery({ queryKey: ["contracting-archive", "claims", id], enabled: !!id,
    queryFn: () => apiGet<{ claims: Claim[] }>(`/api/claims?contractId=${id}`) });
  const boq = useQuery({ queryKey: ["contracting-archive", "boq", id], enabled: !!id,
    queryFn: () => apiGet<{ items: Boq[] }>(`/api/contracts/${id}/boq`) });
  const subs = useQuery({ queryKey: ["contracting-archive", "subcontracts", id], enabled: !!id && canSub,
    queryFn: () => apiGet<SubContractsResponse>(`/api/sub-contracts?contractId=${id}`) });
  const activeSub = subs.data?.items.find((s) => s.id === subId) ?? subs.data?.items[0];
  const certs = useQuery({ queryKey: ["contracting-archive", "certificates", id, activeSub?.id], enabled: !!activeSub && canSub,
    queryFn: () => apiGet<{ certificates: Certificate[] }>(`/api/sub-certificates?subContractId=${activeSub?.id}`) });
  if (visible.isPending) return <p className="p-3">جارٍ تحميل سجل المقاولات…</p>;
  if (visible.isError) return <p className="p-3">تعذر عرض سجل المقاولات.</p>;
  if (!contract) return <p className="p-3 text-muted-foreground">لا توجد عقود في السجل السابق.</p>;

  async function exportPlan() {
    setStatus("");
    try {
      await fetchBlobDownload({ url: `/api/contracts/${id}/pay-export?format=xlsx`, token: getStoredToken(), filename: `contract-plan-${id}.xlsx` });
    } catch {
      setStatus("تعذر تصدير خطة العقد.");
    }
  }

  return <Card><CardContent className="space-y-5 p-4">
    <div><h2 className="text-lg font-bold">سجل المقاولات السابق</h2><p className="text-sm text-muted-foreground">للقراءة والتصدير فقط حسب صلاحية الحساب.</p></div>
    <label className="block space-y-1"><span>العقد</span><select className="block w-full rounded-md border bg-background p-2" value={id} onChange={(e) => { onSelect(Number(e.target.value)); setSubId(undefined); setStatus(""); }}>
      {archive.map((c) => <option key={c.id} value={c.id}>{c.contractNumber} · {c.name}</option>)}
    </select></label>
    <p className="text-sm">{contract.status} · {contract.contractType} · {formatKWD(contract.current)}</p>
    <div className="flex flex-wrap gap-2">
      {canStatement && <Button variant="outline" onClick={() => onOpenStatement({ kind: "contract", id: contract.id })}>كشف حساب العقد</Button>}
      <Button variant="outline" onClick={exportPlan}>تصدير خطة الدفعات</Button>
    </div>
    {status && <p role="status" className="text-sm">{status}</p>}
    <Items title="المطالبات" query={claims} items={(v) => v.claims} row={(c: Claim) => <>{c.claimNumber} · {c.title} · {c.statusLabel} · {formatKWD(c.amount)}{c.notes && <p>{c.notes}</p>}</>} />
    <Items title="بنود الكميات" query={boq} items={(v) => v.items} row={(r: Boq) => <>{r.itemNo} · {r.description} · {r.qty} {r.unit} · {formatKWD(r.amount)}</>} />
    {canSub && <>
      <Items title="عقود الباطن" query={subs} items={(v) => v.items} row={(s: SubContractsResponse["items"][number]) => <>{s.subcontractor.name} · {s.status} · {formatKWD(s.amount)} · متبقٍ {formatKWD(s.remaining)}</>} />
      {!!subs.data?.items.length && <label className="block space-y-1"><span>شهادات عقد الباطن</span><select className="block w-full rounded-md border bg-background p-2" value={activeSub?.id} onChange={(e) => setSubId(Number(e.target.value))}>
        {subs.data.items.map((s) => <option key={s.id} value={s.id}>{s.subcontractor.name} · #{s.id}</option>)}
      </select></label>}
      {activeSub && <Items title="الشهادات السابقة" query={certs} items={(v) => v.certificates} row={(c: Certificate) => <>{c.certNumber} · {c.certDate} · {c.status} · {formatKWD(c.netAmount)}</>} />}
    </>}
  </CardContent></Card>;
}
