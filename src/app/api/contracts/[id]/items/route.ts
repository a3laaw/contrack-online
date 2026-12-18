import { contractingOperationGuard } from "@/lib/contracting-operation-server";
// GET  /api/contracts/[id]/items — بنود العقد غير المحذوفة + الإجماليات والفرق
// POST /api/contracts/[id]/items — إضافة بند جديد (مع حدث «إضافة بند»)
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { authGuard, jsonError } from '@/lib/api-utils'
import { formatKWD, round3 } from '@/lib/format'

/** تحويل قيمة مدخل إلى رقم — null إن كانت غير رقمية (بديل محلي) */
function parseAmount(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v)
    return Number.isFinite(n) ? n : null
  }
  return null
}

/** حدث على العقد (بديل محلي) */
async function addContractEvent(contractId: number, eventType: string, description: string, username: string) {
  await db.contractEvent.create({ data: { contractId, eventType, description, username } })
}

async function loadContract(cid: number) {
  return db.contract.findUnique({ where: { id: cid }, select: { id: true, amount: true } })
}

/** يطبع stageId القادم من الطلب: null/''/0 تعني «بدون مرحلة» */
function normalizeStageId(v: unknown): number | null | 'invalid' {
  if (v == null || v === '' || v === 0 || v === '0') return null
  const n = Number(v)
  if (!Number.isInteger(n) || n <= 0) return 'invalid'
  return n
}

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await authGuard(req, "screen_contracts")
  if ('response' in g) return g.response
  const entitlement = await contractingOperationGuard(g.user, "history");
  if (entitlement) return entitlement;

  const { id } = await ctx.params
  const cid = Number(id)
  if (!Number.isInteger(cid)) return jsonError('معرّف غير صالح', 400)

  const contract = await loadContract(cid)
  if (!contract) return jsonError('العقد غير موجود', 404)

  const items = await db.boqItem.findMany({
    where: { contractId: cid, deleted: false },
    orderBy: { id: 'asc' },
    include: { stage: { select: { name: true } } },
  })

  let itemsTotal = 0
  const rows = items.map((it) => {
    // البنود المستوردة من BOQ (لها رقم بند) تحمل مبلغ الملف الحقيقي (عمود الإجمالي) —
    // قد يخالف كميه×سعره في بنود الدمج والمشمولات (INCLUDED)؛ واليدوية تُحسب كميه×سعره كما كانت
    const total = it.itemNo ? round3(Number(it.amount)) : round3(Number(it.qty) * Number(it.unitPrice))
    itemsTotal += total
    return {
      id: it.id,
      itemNo: it.itemNo,
      divisionCode: it.divisionCode,
      divisionName: it.divisionName,
      description: it.description,
      qty: it.qty,
      unit: it.unit,
      unitPrice: it.unitPrice,
      amount: round3(Number(it.amount)),
      total,
      stageId: it.stageId,
      stageName: it.stage?.name ?? null,
    }
  })
  itemsTotal = round3(itemsTotal)
  const contractAmount = round3(Number(contract.amount))

  return NextResponse.json({
    items: rows,
    itemsTotal,
    contractAmount,
    diff: round3(itemsTotal - contractAmount),
  })
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await authGuard(req, "action_edit_contract")
  if ('response' in g) return g.response
  const entitlement = await contractingOperationGuard(g.user, "write");
  if (entitlement) return entitlement;

  const { id } = await ctx.params
  const cid = Number(id)
  if (!Number.isInteger(cid)) return jsonError('معرّف غير صالح', 400)

  const contract = await loadContract(cid)
  if (!contract) return jsonError('العقد غير موجود', 404)

  let body: Record<string, unknown>
  try {
    body = (await req.json()) as Record<string, unknown>
  } catch {
    return jsonError('طلب غير صالح', 400)
  }

  const description = typeof body.description === 'string' ? body.description.trim() : ''
  if (!description) return jsonError('وصف البند إلزامي', 400)

  const qty = parseAmount(body.qty)
  if (qty == null || qty <= 0) return jsonError('الكمية يجب أن تكون رقمًا أكبر من صفر', 400)

  const unitPrice = parseAmount(body.unitPrice)
  if (unitPrice == null) return jsonError('سعر الوحدة يجب أن يكون رقمًا غير سالب', 400)

  const unit = typeof body.unit === 'string' ? body.unit.trim() : ''

  const norm = normalizeStageId(body.stageId)
  if (norm === 'invalid') return jsonError('معرّف المرحلة غير صالح', 400)
  let stageId: number | null = null
  if (norm != null) {
    const stage = await db.contractStage.findUnique({ where: { id: norm } })
    if (!stage || stage.contractId !== cid) {
      return jsonError('المرحلة المحددة لا تنتمي إلى هذا العقد', 400)
    }
    stageId = norm
  }

  const item = await db.boqItem.create({
    data: { contractId: cid, description, qty, unit, unitPrice, stageId },
  })

  const total = round3(qty * unitPrice)
  await addContractEvent(
    cid,
    'إضافة بند',
    `إضافة بند «${description}» — ${qty} ${unit || 'بدون وحدة'} × ${formatKWD(unitPrice)} = ${formatKWD(total)}`,
    g.user.username,
  )

  return NextResponse.json({ id: item.id }, { status: 201 })
}
