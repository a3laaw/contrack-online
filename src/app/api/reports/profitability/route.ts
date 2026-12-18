import { contractingOperationGuard } from "@/lib/contracting-operation-server";
// GET /api/reports/profitability?groupBy=contract|customer&customerId=
// الربحية (profitability_report): لكل عقد غير ملغى/مسودة:
//   value = amount + صافي ملحقات معتمدة  (بلا تمديد الإشراف — كالأصل)
//   collected = قبض سارٍ · paid = صرف سارٍ على حسابات includeInProfitability=1
//   other_paid = paid بغير جهة subcontractor · subs_total = عقود باطن غير ملغاة
//   expected_cost = subs + other_paid · expected_profit = value − expected_cost
//   (جولة 8 — F-3 قرار المالك: الاستحقاق أساسًا والنقدي توضيحًا)
//   invoiced = إيراد مستحق (فواتير معتمدة غير ملغاة)
//   accrued_cost = صافي مدين 5xxx بأبعاد العقد من قيود posted (يشمل 5120 مستخلصات الباطن
//                  و5110 المواد — العكس يطرح آليًا) · comprehensive_profit = invoiced − accrued − labor
//   actual_profit = الربح النقدي التوضيحي = collected − paid · margin = actual/collected×100
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { authGuard } from '@/lib/api-utils'
import { round3 } from '@/lib/format'
import { netAddendumsMap, receiptsByContract } from '../_server'
import { subCostAccountIds } from '@/lib/sub-certificate-server'
import { accruedCostByContract, invoicedByContract } from '@/lib/profit-accrual-server'
import { computeAccruedProfit } from '@/lib/profit-accrual-core'
import type { ProfitabilityDTO, ProfitabilityRow } from '@/lib/report-types'

export async function GET(req: NextRequest) {
  const g = await authGuard(req, "report_contracts")
  if ('response' in g) return g.response
  const entitlement = await contractingOperationGuard(g.user, "history");
  if (entitlement) return entitlement;

  const sp = req.nextUrl.searchParams
  const groupBy = (sp.get('groupBy') ?? 'contract').trim() === 'customer' ? 'customer' : 'contract'
  const customerId = Number(sp.get('customerId') ?? '') || undefined

  const where: Record<string, unknown> = { status: { notIn: ['ملغى', 'مسودة'] } }
  if (customerId) where.customerId = customerId
  const contracts = await db.contract.findMany({
    where,
    orderBy: [{ contractDate: 'asc' }, { id: 'asc' }],
    select: {
      id: true, contractNumber: true, contractName: true, description: true,
      contractType: true, amount: true, customerId: true,
      customer: { select: { id: true, name: true } },
    },
  })
  const ids = contracts.map((c) => c.id)

  // (جولة 6 — P0-2) تكلفة الباطن المستحقة لكل عقد: صافي مدين 5120 بأبعاد العقد (العكس يطرح آليًا)
  // — عمود تفصيلي داخل التكلفة المستحقة الشاملة (5xxx) — جولة 8 F-3
  const subCostAccIds = ids.length ? await subCostAccountIds(db) : []
  const subCostByContract = new Map<number, number>()
  if (ids.length && subCostAccIds.length) {
    const subCostRows = await db.journalLine.groupBy({
      by: ['contractId'],
      where: { contractId: { in: ids }, accountId: { in: subCostAccIds }, entry: { status: 'posted' } },
      _sum: { debit: true, credit: true },
    })
    for (const r of subCostRows) {
      if (r.contractId != null) {
        subCostByContract.set(r.contractId, round3(Number(r._sum.debit ?? 0) - Number(r._sum.credit ?? 0)))
      }
    }
  }

  // (جولة 8 — F-3) الإيراد المستحق والتكلفة المستحقة الشاملة (5xxx بأبعاد العقد) — مصدر واحد
  const [invoicedMap, accruedCostMap] = ids.length
    ? await Promise.all([invoicedByContract(db, ids), accruedCostByContract(db, ids)])
    : [new Map<number, number>(), new Map<number, number>()]

  const [addendums, receipts, payments, subTotals, laborTotals, stockDocs] = await Promise.all([
    netAddendumsMap(ids),
    receiptsByContract(ids),
    // المنصرف الفعلي: صرف سارٍ على حسابات تُحتسب في الربحية (الافتراضي 1)
    db.voucher.findMany({
      where: { vtype: 'payment', cancelled: false, contractId: { in: ids } },
      select: { contractId: true, amount: true, partyType: true, accountId: true, accountRef: { select: { includeInProfitability: true } } },
    }),
    db.subContract.groupBy({
      by: ['contractId'],
      where: { contractId: { in: ids }, status: { notIn: ['ملغى', 'ملغي'] } },
      _sum: { amount: true },
    }),
    // HR-3 — تكلفة العمالة المخصصة: من دفعات مسير معتمدة/مدفوعة فقط (الملغاة شفافة — د1/د5)
    ids.length
      ? db.laborAllocation.groupBy({
          by: ['contractId'],
          where: { contractId: { in: ids }, batch: { status: { in: ['approved', 'paid'] } } },
          _sum: { amount: true },
        })
      : Promise.resolve([] as { contractId: number; _sum: { amount: unknown } }[]),
    // المخازن — تكلفة المواد: صرف المرحّل على العقد − مرتجعاته (لقطات مجففة على الرأس — د8)
    ids.length
      ? db.stockDoc.findMany({
          where: { status: 'posted', contractId: { in: ids }, kind: { in: ['issue', 'entry'] } },
          select: { contractId: true, kind: true, entrySource: true, totalAmount: true },
        })
      : Promise.resolve([] as { contractId: number | null; kind: string; entrySource: string; totalAmount: unknown }[]),
  ])
  const laborByContract = new Map<number, number>()
  for (const l of laborTotals) {
    if (l.contractId != null) laborByContract.set(l.contractId, round3(Number((l._sum as { amount?: unknown })?.amount ?? 0)))
  }
  const subsByContract = new Map<number, number>()
  for (const s of subTotals) {
    if (s.contractId != null) subsByContract.set(s.contractId, round3(Number(s._sum.amount ?? 0)))
  }
  // المخازن — تكلفة المواد بالعقد: Σ صرف − Σ مرتجع موقعي (أذون posted حصرًا)
  const materialsByContract = new Map<number, number>()
  for (const d of stockDocs) {
    if (d.contractId == null) continue
    const amt = round3(Number(d.totalAmount ?? 0))
    if (d.kind === 'issue') materialsByContract.set(d.contractId, round3((materialsByContract.get(d.contractId) ?? 0) + amt))
    else if (d.kind === 'entry' && d.entrySource === 'return')
      materialsByContract.set(d.contractId, round3((materialsByContract.get(d.contractId) ?? 0) - amt))
  }

  const paidByContract = new Map<number, number>()
  const otherPaidByContract = new Map<number, number>()
  for (const v of payments) {
    if (v.contractId == null) continue
    const include = v.accountRef ? v.accountRef.includeInProfitability : true
    if (!include) continue
    paidByContract.set(v.contractId, round3((paidByContract.get(v.contractId) ?? 0) + Number(v.amount)))
    if ((v.partyType || '') !== 'subcontractor') {
      otherPaidByContract.set(v.contractId, round3((otherPaidByContract.get(v.contractId) ?? 0) + Number(v.amount)))
    }
  }

  type Calc = {
    value: number; collected: number; cost: number
    expectedCost: number; expectedProfit: number; actualProfit: number; margin: number
    subcontracts: number; otherExpenses: number; laborCost: number; materialsCost: number
    invoiced: number; accruedCost: number; comprehensiveProfit: number
    subCertCost: number
  }
  const calc = new Map<number, Calc>()
  const contractRows: (ProfitabilityRow & { customerId: number; customerName: string })[] = []
  for (const c of contracts) {
    const netAdd = addendums.get(c.id)?.net ?? 0
    const value = round3(Number(c.amount) + netAdd)
    const collected = receipts.get(c.id) ?? 0
    const paid = paidByContract.get(c.id) ?? 0
    const otherPaid = otherPaidByContract.get(c.id) ?? 0
    const subs = subsByContract.get(c.id) ?? 0
    const laborCost = laborByContract.get(c.id) ?? 0
    const materialsCost = materialsByContract.get(c.id) ?? 0
    const subCertCost = subCostByContract.get(c.id) ?? 0
    const expectedCost = round3(subs + otherPaid)
    const expectedProfit = round3(value - expectedCost)
    // الربح النقدي التوضيحي (F-3-ج): بقي بنفس التعريف لكن التسمية صارت صريحة في الواجهة
    const actualProfit = round3(collected - paid)
    // (جولة 8 — F-3) الربح الاستحقاقي (الأساسي): إيراد مفوتر − تكلفة مستحقة (5xxx) − عمالة
    const invoiced = invoicedMap.get(c.id) ?? 0
    const accruedCost = accruedCostMap.get(c.id) ?? 0
    const comprehensiveProfit = computeAccruedProfit({ invoiced, accruedCost, laborCost }).accruedProfit
    const margin = collected > 0.001 ? round3((actualProfit / collected) * 100) : 0
    calc.set(c.id, { value, collected, cost: paid, expectedCost, expectedProfit, actualProfit, margin, subcontracts: subs, otherExpenses: otherPaid, laborCost, materialsCost, invoiced, accruedCost, comprehensiveProfit, subCertCost })
    // (جولة 4 — P3-13): اسم العرض = اسم العقد الحالي دائمًا — الوصف حقل منفصل
    const name = (c.contractName || '').trim() || c.contractNumber
    contractRows.push({
      id: c.id, customerId: c.customer.id, customerName: c.customer.name,
      contractNumber: c.contractNumber, contractName: name,
      contractType: c.contractType || 'غير محدد',
      value, collected, subcontracts: subs, otherExpenses: otherPaid,
      cost: paid, profit: actualProfit, laborCost, materialsCost,
      invoiced, accruedCost, comprehensiveProfit,
      subCertCost,
      expectedCost, expectedProfit, margin,
    })
  }

  let rows: ProfitabilityRow[]
  if (groupBy === 'customer') {
    rows = []
    const byCustomer = new Map<number, typeof contractRows>()
    for (const r of contractRows) {
      const list = byCustomer.get(r.customerId) ?? []
      list.push(r)
      byCustomer.set(r.customerId, list)
    }
    for (const [cid, list] of byCustomer) {
      const agg = list.reduce(
        (a, r) => ({
          value: round3(a.value + r.value),
          collected: round3(a.collected + r.collected),
          cost: round3(a.cost + r.cost),
          laborCost: round3(a.laborCost + r.laborCost),
          materialsCost: round3(a.materialsCost + r.materialsCost),
          subCertCost: round3(a.subCertCost + r.subCertCost),
          invoiced: round3(a.invoiced + r.invoiced),
          accruedCost: round3(a.accruedCost + r.accruedCost),
          expectedCost: round3(a.expectedCost + r.expectedCost),
          expectedProfit: round3(a.expectedProfit + r.expectedProfit),
          profit: round3(a.profit + r.profit),
        }),
        { value: 0, collected: 0, cost: 0, laborCost: 0, materialsCost: 0, subCertCost: 0, invoiced: 0, accruedCost: 0, expectedCost: 0, expectedProfit: 0, profit: 0 },
      )
      const margin = agg.collected > 0.001 ? round3((agg.profit / agg.collected) * 100) : 0
      rows.push({
        id: -cid,
        customerId: cid,
        customerName: list[0].customerName,
        contractNumber: `— (${list.length} عقد)`,
        contractName: list.map((r) => r.contractNumber).join('، '),
        contractType: '—',
        value: agg.value, collected: agg.collected,
        subcontracts: round3(list.reduce((s, r) => s + r.subcontracts, 0)),
        otherExpenses: round3(list.reduce((s, r) => s + r.otherExpenses, 0)),
        cost: agg.cost, profit: agg.profit,
        laborCost: agg.laborCost, materialsCost: agg.materialsCost, subCertCost: agg.subCertCost,
        invoiced: agg.invoiced, accruedCost: agg.accruedCost,
        comprehensiveProfit: computeAccruedProfit({ invoiced: agg.invoiced, accruedCost: agg.accruedCost, laborCost: agg.laborCost }).accruedProfit,
        expectedCost: agg.expectedCost, expectedProfit: agg.expectedProfit,
        margin,
      })
    }
  } else {
    rows = contractRows.map(({ customerId: _c, customerName: _n, ...rest }) => {
      void _c
      void _n
      return rest
    })
  }

  const t = rows.reduce(
    (a, r) => ({
      value: round3(a.value + r.value),
      collected: round3(a.collected + r.collected),
      cost: round3(a.cost + r.cost),
      profit: round3(a.profit + r.profit),
      laborCost: round3(a.laborCost + r.laborCost),
      materialsCost: round3(a.materialsCost + r.materialsCost),
      subCertCost: round3(a.subCertCost + r.subCertCost),
      invoiced: round3(a.invoiced + r.invoiced),
      accruedCost: round3(a.accruedCost + r.accruedCost),
      expectedCost: round3(a.expectedCost + r.expectedCost),
      expectedProfit: round3(a.expectedProfit + r.expectedProfit),
    }),
    { value: 0, collected: 0, cost: 0, profit: 0, laborCost: 0, materialsCost: 0, subCertCost: 0, invoiced: 0, accruedCost: 0, expectedCost: 0, expectedProfit: 0 },
  )
  const body: ProfitabilityDTO = {
    groupBy,
    rows,
    totals: {
      ...t,
      laborCost: t.laborCost,
      materialsCost: t.materialsCost,
      subCertCost: t.subCertCost,
      invoiced: t.invoiced,
      accruedCost: t.accruedCost,
      // (جولة 8 — F-3) الإجمالي الاستحقاقي من مجاميع الإيراد/التكلفة/العمالة لا طرح أعمدة نقدية
      comprehensiveProfit: computeAccruedProfit({ invoiced: t.invoiced, accruedCost: t.accruedCost, laborCost: t.laborCost }).accruedProfit,
      margin: t.collected > 0.001 ? round3((t.profit / t.collected) * 100) : 0,
      expectedMargin: t.expectedProfit !== 0 && t.value !== 0
        ? round3((t.expectedProfit / t.value) * 100)
        : 0,
    },
  }
  return NextResponse.json(body)
}
