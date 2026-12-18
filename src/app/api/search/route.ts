import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { authGuard, contractingInactiveForCompany, normalizeArabic, ok } from "@/lib/api-utils";
import { hasPermission } from "@/lib/auth";
import { VOUCHER_TYPE_LABELS } from "@/lib/voucher-server";
import { r3 } from "@/lib/contrack-core";
import { hasContractingArchive } from "@/lib/modules-server";
import type { ArchiveSearchTarget } from "@/components/contrack/contrack-types";

interface SearchItem {
  id: number;
  title: string;
  subtitle: string;
  href: string;
  archiveTarget?: ArchiveSearchTarget;
}
interface SearchGroup {
  type: string;
  label: string;
  items: SearchItem[];
}

/** البحث الشامل — GET /api/search?q=&limit=8 (تطبيع عربي على 6 كيانات) */
export async function GET(req: NextRequest) {
  const guard = await authGuard(req);
  if ("response" in guard) return guard.response;

  const sp = req.nextUrl.searchParams;
  const q = (sp.get("q") || "").trim();
  const limit = Math.min(50, Math.max(1, Number(sp.get("limit") || 8) || 8));
  const nq = normalizeArabic(q);
  // البحث يعمل للاستعلام ≥ حرفين (كالمصدر search_service)
  if (nq.length < 2) return ok({ groups: [], query: q });
  const { user } = guard;
  const contracting = !contractingInactiveForCompany(user);
  const mayOpen = (permission: string) => hasPermission(user.id, user.role, permission);
  // Authorization for summaries follows the selected destination, before any data query.
  const [showCustomers, showVouchers, showInvoices, mayReadContracts, mayReadSubcontractors, archiveEntitled] = await Promise.all([
    mayOpen("screen_customers"),
    mayOpen("screen_vouchers"),
    mayOpen("screen_invoices"),
    mayOpen("screen_contracts"),
    mayOpen("screen_subcontractors"),
    !contracting && hasContractingArchive(user.companyId, user.modules),
  ]);

  // The archive opens inside the customer file. Match both screens' permissions,
  // and the subcontractor permission used by its certificate section.
  const archive = archiveEntitled && showCustomers && mayReadContracts;
  const showContracts = contracting && mayReadContracts;
  const showSubcontractors = contracting && mayReadSubcontractors;
  const archiveItem = (id: number, title: string, subtitle: string, archiveTarget: ArchiveSearchTarget): SearchItem => ({
    id, title, subtitle, archiveTarget,
    href: `customer-file?id=${archiveTarget.customerId}&archive=${archiveTarget.contractId}&kind=${archiveTarget.kind}&record=${id}`,
  });
  const hit = (...fields: (string | null | undefined)[]): boolean =>
    fields.some((f) => f && normalizeArabic(f).includes(nq));

  // 1) العملاء: name/phone/code (+ بريد/عنوان كالمصدر)
  const customers = !showCustomers ? [] : (await db.customer.findMany({
    select: { id: true, name: true, customerCode: true, phone: true, email: true, address: true },
    orderBy: { id: "asc" },
    take: 5000,
  }))
    .filter((c) => hit(c.name, c.customerCode, c.phone, c.email, c.address))
    .slice(0, limit)
    .map<SearchItem>((c) => ({
      id: c.id,
      title: c.name,
      subtitle: `${c.customerCode}${c.phone ? ` · ${c.phone}` : ""}`,
      href: `customers?id=${c.id}`,
    }));

  // 2) العقود: number/name/description + اسم/هاتف/كود العميل (المبلغ = القيمة الأصلية + ملاحق معتمدة)
  const contracts = !showContracts && !archive ? [] : (
    await db.contract.findMany({
      select: {
        id: true, contractNumber: true, contractName: true, description: true, amount: true,
        customer: { select: { id: true, name: true, phone: true, customerCode: true } },
        addendums: { where: { status: "معتمد" }, select: { amountAdd: true, amountDeduct: true } },
      },
      orderBy: { id: "asc" },
      take: 5000,
    })
  )
    .filter((c) => hit(c.contractNumber, c.contractName, c.description, c.customer.name, c.customer.phone, c.customer.customerCode))
    .slice(0, limit)
    .map<SearchItem>((c) => {
      const addNet = c.addendums.reduce((s, a) => s + Number(a.amountAdd) - Number(a.amountDeduct), 0);
      if (archive) return archiveItem(c.id, c.contractNumber + (c.contractName ? ` · ${c.contractName}` : ""), c.customer.name,
        { kind: "contract", customerId: c.customer.id, contractId: c.id });
      return {
        id: c.id,
        title: `${c.contractNumber}${c.contractName ? ` — ${c.contractName}` : ""}`,
        subtitle: `${c.customer.name} · ${r3(Number(c.amount) + addNet)}`,
        href: `contracts?id=${c.id}`,
      };
    });

  // 3) السندات: number/party/description (+ حسابات وأرقام العقود)
  const vouchers = !showVouchers ? [] : (
    await db.voucher.findMany({
      select: {
        id: true, voucherNumber: true, vtype: true, party: true, description: true, amount: true, account: true,
        accountSnapshot: true,
        contract: { select: { contractNumber: true } },
      },
      orderBy: { id: "asc" },
      take: 8000,
    })
  )
    .filter((v) => hit(v.voucherNumber, v.party, v.description, v.account, v.accountSnapshot, v.contract?.contractNumber))
    .slice(0, limit)
    .map<SearchItem>((v) => ({
      id: v.id,
      title: `${v.voucherNumber} · ${VOUCHER_TYPE_LABELS[v.vtype] || v.vtype}`,
      subtitle: `${v.party || "—"} · ${r3(Number(v.amount))}${v.description ? ` · ${v.description}` : ""}`,
      href: `vouchers?id=${v.id}`,
    }));

  // 4) المقاولون: name/code/phone/activity
  const subs = !showSubcontractors ? [] : (await db.subcontractor.findMany({
    select: { id: true, name: true, subCode: true, phone: true, activity: true },
    orderBy: { id: "asc" },
    take: 5000,
  }))
    .filter((s) => hit(s.name, s.subCode, s.phone, s.activity))
    .slice(0, limit)
    .map<SearchItem>((s) => ({
      id: s.id,
      title: s.name,
      subtitle: `${s.subCode}${s.activity ? ` · ${s.activity}` : s.phone ? ` · ${s.phone}` : ""}`,
      href: `subcontractors?id=${s.id}`,
    }));

  // 5) الفواتير: number/description + بيانات العميل
  const invoices = !showInvoices ? [] : (
    await db.invoice.findMany({
      select: {
        id: true, invoiceNumber: true, description: true, total: true, status: true,
        customer: { select: { name: true, phone: true } },
      },
      orderBy: { id: "asc" },
      take: 5000,
    })
  )
    .filter((i) => hit(i.invoiceNumber, i.description, i.customer.name, i.customer.phone))
    .slice(0, limit)
    .map<SearchItem>((i) => ({
      id: i.id,
      title: `${i.invoiceNumber}${i.description ? ` — ${i.description}` : ""}`,
      subtitle: `${i.customer.name} · ${r3(Number(i.total))}${i.status === "void" ? " · ملغاة" : ""}`,
      href: `invoices?id=${i.id}`,
    }));

  // 6) المطالبات: number/title (+ رقم العقد)
  const claims = !showContracts && !archive ? [] : (
    await db.claim.findMany({
      select: {
        id: true, claimNumber: true, title: true, amount: true, status: true,
        contract: { select: { id: true, customerId: true, contractNumber: true } },
      },
      orderBy: { id: "asc" },
      take: 5000,
    })
  )
    .filter((c) => hit(c.claimNumber, c.title, c.contract?.contractNumber))
    .slice(0, limit)
    .map<SearchItem>((c) => archive ? archiveItem(c.id, `${c.claimNumber} · ${c.title}`, c.contract.contractNumber,
      { kind: "claim", id: c.id, customerId: c.contract.customerId, contractId: c.contract.id }) : ({
      id: c.id,
      title: `${c.claimNumber} · ${c.title}`,
      subtitle: `${c.contract?.contractNumber || "—"} · ${r3(Number(c.amount))}`,
      href: `claims?id=${c.id}`,
    }));

  const contractRef = { select: { id: true, customerId: true, contractNumber: true } } as const;
  const [boqRows, executionRows, certificateRows] = await Promise.all([
    archive ? db.boqItem.findMany({ where: { deleted: false }, orderBy: { id: "asc" }, take: 5000,
      select: { id: true, description: true, itemNo: true, contract: contractRef } }) : [],
    archive ? db.fieldExecution.findMany({ orderBy: { id: "desc" }, take: 5000,
      select: { id: true, note: true, executionDate: true, contract: contractRef,
        boqItem: { select: { description: true, itemNo: true } } } }) : [],
    archive && mayReadSubcontractors ? db.subCertificate.findMany({ orderBy: { id: "asc" }, take: 5000,
      select: { id: true, certNumber: true, certDate: true, notes: true,
        subContract: { select: { id: true, contract: contractRef, subcontractor: { select: { name: true } } } } } }) : [],
  ]);
  const boq = boqRows.filter((r) => hit(r.itemNo, r.description, r.contract.contractNumber)).slice(0, limit)
    .map((r) => archiveItem(r.id, [r.itemNo, r.description].filter(Boolean).join(" · "), r.contract.contractNumber,
      { kind: "boq", id: r.id, customerId: r.contract.customerId, contractId: r.contract.id }));
  const executions = executionRows.filter((r) => hit(r.boqItem.itemNo, r.boqItem.description, r.note, r.executionDate, r.contract.contractNumber)).slice(0, limit)
    .map((r) => archiveItem(r.id, `${r.boqItem.description} · ${r.executionDate}`, r.contract.contractNumber,
      { kind: "execution", id: r.id, customerId: r.contract.customerId, contractId: r.contract.id }));
  const certificates = certificateRows.filter((r) => hit(r.certNumber, r.certDate, r.notes, r.subContract.subcontractor.name, r.subContract.contract.contractNumber)).slice(0, limit)
    .map((r) => archiveItem(r.id, r.certNumber, r.subContract.subcontractor.name,
      { kind: "certificate", id: r.id, subContractId: r.subContract.id, customerId: r.subContract.contract.customerId, contractId: r.subContract.contract.id }));

  const all: SearchGroup[] = [
    { type: "customer", label: "العملاء", items: customers },
    { type: archive ? "archive-contract" : "contract", label: archive ? "سجل العقود السابق" : "العقود", items: contracts },
    { type: "voucher", label: "السندات", items: vouchers },
    { type: "subcontractor", label: "المقاولون", items: subs },
    { type: "invoice", label: "الفواتير", items: invoices },
    { type: archive ? "archive-claim" : "claim", label: archive ? "المطالبات السابقة" : "المطالبات", items: claims },
    { type: "archive-boq", label: "بنود الكميات السابقة", items: boq },
    { type: "archive-execution", label: "التنفيذ الميداني السابق", items: executions },
    { type: "archive-certificate", label: "شهادات الباطن السابقة", items: certificates },
  ].filter((g) => g.items.length > 0);

  return ok({ groups: all, query: q });
}
