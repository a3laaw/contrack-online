"use client";

import * as React from "react";
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { fetchBlobDownload } from "@/lib/download-blob";
import { formatKWD } from "@/lib/format";
import { apiGet, getStoredToken } from "./api";
import type { ArchiveSearchTarget, BoqItemDTO, CustomerFileContract, ExecutionLogDTO, StatementTarget, SubContractsResponse, TakeoffResponse } from "./contrack-types";

function Items<T, R extends { id: number }>({ title, query, items, row }: {
  title: string; query: UseQueryResult<T>; items: (v: T) => R[]; row: (item: R) => React.ReactNode;
}) {
  const data = query.data ? items(query.data) : [];
  return <section className="space-y-2">
    <h3 className="font-semibold">{title}</h3>
    {query.isPending ? <p>جارٍ التحميل…</p> : query.isError ? <p>تعذر عرض السجل.</p> : data.length ?
      <ul className="divide-y rounded-md border px-3">{data.map((x) => <li key={x.id} className="py-2 text-sm">{row(x)}</li>)}</ul> : <p className="text-sm text-muted-foreground">لا سجلات.</p>}
  </section>;
}

type Claim = { id: number; claimNumber: string; title: string; amount: number; statusLabel: string; notes: string };
type ClaimDetails = Claim & { dueDate: string; directionLabel: string; voucherRef: string; postponedUntil: string };
type Certificate = { id: number; certNumber: string; certDate: string; netAmount: number; status: string };
type CertificateDetails = Omit<Certificate, "netAmount"> & {
  netAmount: string; grossAmount: string; retentionAmount: string; advanceRecovery: string; otherDeductions: string;
  notes: string; periodFrom: string; periodTo: string; otherDeductionNote: string; cancelReason: string;
  paidVoucher: { voucherNumber: string } | null;
  subContract: { id: number; contractId: number };
  lines: { id: number; description: string; qty: string; unitPrice: string; amount: string }[];
};

function RecordHeading({ children, onOpen }: { children: React.ReactNode; onOpen: () => void }) {
  return <button type="button" onClick={onOpen} className="text-start font-medium text-primary-ink underline underline-offset-2">{children}</button>;
}

function ExecutionInfo({ row, detailed = false }: { row: ExecutionLogDTO; detailed?: boolean }) {
  return <>
    <p>{row.executionDate} · {row.description} · {row.qty} {row.unit}{row.documented ? " · موثق ميدانيًا" : ""}</p>
    {row.note && <p className="whitespace-pre-wrap break-words text-muted-foreground">{row.note}</p>}
    {detailed && row.createdBy && <p>سجّله: {row.createdBy}</p>}
    {detailed && row.attachmentName && <p>المرفق: {row.attachmentName}</p>}
  </>;
}

export function ContractingArchive({ customerId, contracts, selected, target, onSelect, canSub, canStatement, onOpenStatement }: {
  customerId: number; contracts: CustomerFileContract[]; selected: number | null; target: ArchiveSearchTarget | null;
  onSelect: (id: number) => void; canSub: boolean; canStatement: boolean; onOpenStatement: (target: StatementTarget) => void;
}) {
  const visible = useQuery({ queryKey: ["contracting-archive", "contracts", customerId],
    queryFn: () => apiGet<{ contracts: { id: number }[] }>(`/api/contracts?customerId=${customerId}&archive=1`) });
  const ids = new Set(visible.data?.contracts.map((c) => c.id));
  const archive = contracts.filter((c) => ids.has(c.id));
  const contract = archive.find((c) => c.id === selected) ?? (target ? undefined : archive[0]);
  const id = contract?.id;
  if (visible.isPending) return <p className="p-3">جارٍ تحميل سجل المقاولات…</p>;
  if (visible.isError) return <p className="p-3">تعذر عرض سجل المقاولات.</p>;
  if (!contract || id == null) return <p className="p-3 text-muted-foreground">{target ? "السجل المطلوب غير متاح." : "لا توجد عقود في السجل السابق."}</p>;

  return <Card><CardContent className="space-y-5 p-4">
    <div><h2 className="text-lg font-bold">سجل المقاولات السابق</h2><p className="text-sm text-muted-foreground">للقراءة والتصدير فقط حسب صلاحية الحساب.</p></div>
    <label className="block space-y-1"><span>العقد</span><select className="block w-full rounded-md border bg-background p-2" value={id} onChange={(e) => onSelect(Number(e.target.value))}>
      {archive.map((c) => <option key={c.id} value={c.id}>{c.contractNumber} · {c.name}</option>)}
    </select></label>
    <p className="text-sm">{contract.status} · {contract.contractType} · {formatKWD(contract.current)}</p>
    <ArchiveRecords key={id} customerId={customerId} id={id} target={target} canSub={canSub} canStatement={canStatement} onOpenStatement={onOpenStatement} />
  </CardContent></Card>;
}

function ArchiveRecords({ customerId, id, target, canSub, canStatement, onOpenStatement }: {
  customerId: number; id: number; target: ArchiveSearchTarget | null; canSub: boolean; canStatement: boolean;
  onOpenStatement: (target: StatementTarget) => void;
}) {
  const [record, setRecord] = React.useState(target);
  const [subId, setSubId] = React.useState(target?.kind === "certificate" ? target.subContractId : undefined);
  const [cursors, setCursors] = React.useState<number[]>([]);
  const [status, setStatus] = React.useState("");
  const detailPanel = React.useRef<HTMLElement>(null);
  React.useEffect(() => {
    setRecord(target);
    if (target?.kind === "certificate") setSubId(target.subContractId);
  }, [target]);
  React.useEffect(() => {
    if (record && record.kind !== "contract") detailPanel.current?.focus();
  }, [record]);

  const claims = useQuery({ queryKey: ["contracting-archive", "claims", id],
    queryFn: () => apiGet<{ claims: Claim[] }>(`/api/claims?contractId=${id}`) });
  const boq = useQuery({ queryKey: ["contracting-archive", "boq", id],
    queryFn: () => apiGet<{ items: BoqItemDTO[] }>(`/api/contracts/${id}/boq`) });
  const beforeId = cursors.at(-1);
  const executionLog = useQuery({ queryKey: ["contracting-archive", "execution-log", id, beforeId],
    queryFn: () => apiGet<TakeoffResponse>(`/api/contracts/${id}/takeoff?archiveLog=1${beforeId ? `&beforeId=${beforeId}` : ""}`) });
  const nextBeforeId = executionLog.data?.nextExecutionBeforeId;
  const subs = useQuery({ queryKey: ["contracting-archive", "subcontracts", id], enabled: canSub,
    queryFn: () => apiGet<SubContractsResponse>(`/api/sub-contracts?contractId=${id}`) });
  const activeSub = subs.data?.items.find((s) => s.id === subId) ?? subs.data?.items[0];
  const certs = useQuery({ queryKey: ["contracting-archive", "certificates", id, activeSub?.id], enabled: canSub && !!activeSub,
    queryFn: () => apiGet<{ certificates: Certificate[] }>(`/api/sub-certificates?subContractId=${activeSub?.id}`) });
  const claimId = record?.kind === "claim" && claims.data?.claims.some((c) => c.id === record.id) ? record.id : undefined;
  const claim = useQuery({ queryKey: ["contracting-archive", "claim-detail", id, claimId], enabled: !!claimId,
    queryFn: () => apiGet<{ claim: ClaimDetails }>(`/api/claims/${claimId}`) });
  const certId = canSub && record?.kind === "certificate" ? record.id : undefined;
  const cert = useQuery({ queryKey: ["contracting-archive", "certificate-detail", id, certId], enabled: !!certId,
    queryFn: () => apiGet<{ certificate: CertificateDetails }>(`/api/sub-certificates/${certId}`) });
  const executionId = record?.kind === "execution" ? record.id : undefined;
  const execution = useQuery({ queryKey: ["contracting-archive", "execution-detail", id, executionId], enabled: !!executionId,
    queryFn: () => apiGet<TakeoffResponse>(`/api/contracts/${id}/takeoff?archiveLog=1&executionId=${executionId}`) });
  const boqDetail = record?.kind === "boq" ? boq.data?.items.find((item) => item.id === record.id) : undefined;
  const boqExecution = boqDetail ? executionLog.data?.items.find((item) => item.boqItemId === boqDetail.id) : undefined;
  const claimDetail = claim.data?.claim;
  const certCandidate = cert.data?.certificate;
  const certDetail = record?.kind === "certificate" && certCandidate?.subContract.contractId === id
    && certCandidate.subContract.id === record.subContractId ? certCandidate : undefined;
  const executionDetail = execution.data?.executions[0];
  const recordPending = record?.kind === "boq" ? boq.isPending
    : record?.kind === "execution" ? execution.isPending
    : record?.kind === "claim" ? claims.isPending || (!!claimId && claim.isPending)
    : record?.kind === "certificate" && canSub ? !!certId && cert.isPending : false;

  async function exportPlan() {
    setStatus("");
    try {
      await fetchBlobDownload({ url: `/api/contracts/${id}/pay-export?format=xlsx`, token: getStoredToken(), filename: `contract-plan-${id}.xlsx` });
    } catch {
      setStatus("تعذر تصدير خطة العقد.");
    }
  }

  return <>
    <div className="flex flex-wrap gap-2">
      {canStatement && <Button variant="outline" onClick={() => onOpenStatement({ kind: "contract", id })}>كشف حساب العقد</Button>}
      <Button variant="outline" onClick={exportPlan}>تصدير خطة الدفعات</Button>
    </div>
    {status && <p role="status" className="text-sm">{status}</p>}
    {record && record.kind !== "contract" && <section aria-label="تفاصيل السجل السابق" ref={detailPanel} tabIndex={-1} className="space-y-2 rounded-md border bg-card p-3 text-sm">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">تفاصيل السجل السابق</h3>
        <Button size="sm" variant="outline" onClick={() => setRecord(null)}>إغلاق التفاصيل</Button>
      </div>
      {recordPending ? <p>جارٍ التحميل…</p>
        : boqDetail ? <>
          <p>{boqDetail.itemNo} · {boqDetail.description}</p>
          <p>{boqDetail.divisionName}{boqDetail.stageName && ` · ${boqDetail.stageName}`}</p>
          <p>الكمية {boqDetail.qty} {boqDetail.unit} · سعر الوحدة {formatKWD(boqDetail.unitPrice)} · الإجمالي {formatKWD(boqDetail.amount)}</p>
          {boqExecution && <p>المنفذ {boqExecution.executedQty} · الموثق ميدانيًا {boqExecution.documentedQty}</p>}
        </> : executionDetail ? <ExecutionInfo row={executionDetail} detailed />
        : claimDetail ? <>
          <p>{claimDetail.claimNumber} · {claimDetail.title} · {claimDetail.statusLabel}</p>
          <p>{claimDetail.directionLabel} · {formatKWD(claimDetail.amount)}{claimDetail.dueDate && ` · الاستحقاق ${claimDetail.dueDate}`}</p>
          {claimDetail.postponedUntil && <p>مؤجلة حتى {claimDetail.postponedUntil}</p>}
          {claimDetail.voucherRef && <p>السند: {claimDetail.voucherRef}</p>}
          {claimDetail.notes && <p className="whitespace-pre-wrap break-words">{claimDetail.notes}</p>}
        </> : certDetail ? <>
          <p>{certDetail.certNumber} · {certDetail.certDate} · {certDetail.status}</p>
          {(certDetail.periodFrom || certDetail.periodTo) && <p>الفترة: {certDetail.periodFrom || "—"} / {certDetail.periodTo || "—"}</p>}
          <p>الإجمالي {formatKWD(Number(certDetail.grossAmount))} · المحتجز {formatKWD(Number(certDetail.retentionAmount))} · استرداد الدفعة المقدمة {formatKWD(Number(certDetail.advanceRecovery))}</p>
          <p>خصومات أخرى {formatKWD(Number(certDetail.otherDeductions))} · الصافي {formatKWD(Number(certDetail.netAmount))}</p>
          {certDetail.paidVoucher && <p>سند الصرف: {certDetail.paidVoucher.voucherNumber}</p>}
          {certDetail.otherDeductionNote && <p>{certDetail.otherDeductionNote}</p>}
          {certDetail.cancelReason && <p>سبب الإلغاء: {certDetail.cancelReason}</p>}
          {certDetail.notes && <p className="whitespace-pre-wrap break-words">{certDetail.notes}</p>}
          {!!certDetail.lines.length && <ul className="divide-y rounded-md border px-3">{certDetail.lines.map((line) => <li key={line.id} className="py-2">{line.description} · {line.qty} × {formatKWD(Number(line.unitPrice))} = {formatKWD(Number(line.amount))}</li>)}</ul>}
        </> : <p>السجل المطلوب غير متاح.</p>}
    </section>}
    <Items title="المطالبات" query={claims} items={(v) => v.claims} row={(c) => <>
      <RecordHeading onOpen={() => setRecord({ kind: "claim", id: c.id, customerId, contractId: id })}>{c.claimNumber} · {c.title}</RecordHeading> · {c.statusLabel} · {formatKWD(c.amount)}
    </>} />
    <Items title="بنود الكميات" query={boq} items={(v) => v.items} row={(r) => <>
      <RecordHeading onOpen={() => setRecord({ kind: "boq", id: r.id, customerId, contractId: id })}>{r.itemNo} · {r.description}</RecordHeading> · {r.qty} {r.unit} · {formatKWD(r.amount)}
    </>} />
    <Items title="التنفيذ الميداني السابق" query={executionLog} items={(v) => v.executions} row={(e) => <>
      <RecordHeading onOpen={() => setRecord({ kind: "execution", id: e.id, customerId, contractId: id })}>{e.executionDate} · {e.description}</RecordHeading> · {e.qty} {e.unit}{e.documented ? " · موثق ميدانيًا" : ""}
    </>} />
    <div className="flex flex-wrap gap-2">
      {!!cursors.length && <Button size="sm" variant="outline" onClick={() => setCursors(cursors.slice(0, -1))}>السجلات الأحدث</Button>}
      {!!nextBeforeId && <Button size="sm" variant="outline" onClick={() => setCursors([...cursors, nextBeforeId])}>سجلات أقدم</Button>}
    </div>
    {canSub && <>
      <Items title="عقود الباطن" query={subs} items={(v) => v.items} row={(s) => <>{s.subcontractor.name} · {s.status} · {formatKWD(s.amount)} · متبقٍ {formatKWD(s.remaining)}</>} />
      {!!subs.data?.items.length && <label className="block space-y-1"><span>شهادات عقد الباطن</span><select className="block w-full rounded-md border bg-background p-2" value={activeSub?.id} onChange={(e) => { setSubId(Number(e.target.value)); setRecord(null); }}>
        {subs.data.items.map((s) => <option key={s.id} value={s.id}>{s.subcontractor.name} · #{s.id}</option>)}
      </select></label>}
      {activeSub && <Items title="الشهادات السابقة" query={certs} items={(v) => v.certificates} row={(c) => <>
        <RecordHeading onOpen={() => setRecord({ kind: "certificate", id: c.id, subContractId: activeSub.id, customerId, contractId: id })}>{c.certNumber}</RecordHeading> · {c.certDate} · {c.status} · {formatKWD(c.netAmount)}
      </>} />}
    </>}
  </>;
}
