import "server-only";
/**
 * modules-server.ts — خدمات الموديولات الخادمية (خطة الأنشطة — المرحلة A):
 * • قراءة أكواد الموديولات الفعّالة لشركة (للدخول وme — تصفية الشل)
 * • بذر موديولات شركة جديدة + قسم افتراضي لكل موديول (idempotent)
 * • تفعيل/إيقاف موديول من المطور (الإيقاف = تجميد، البيانات لا تُحذف)
 * كل القراءات والكتابات عبر sysDb — حوكمة عبر الشركات لا بيانات تشغيلية.
 */
import { Prisma } from "@prisma/client";
import { sysDb } from "@/lib/db";
import { lockCompanyWrite } from "@/lib/company-write-lock";
import {
  BASE_ONLY_CODE,
  BASE_ONLY_LABEL,
  CORE_MODULE_CODE,
  MODULE_CATALOG,
  moduleByCode,
  moduleSelectionLabel,
} from "./modules-catalog";

/** أكواد الموديولات الفعّالة لشركة — null = المطور/بلا سياق (الشل يعرض كل شيء) */
export async function enabledModuleCodes(
  companyId: number | null | undefined
): Promise<string[] | null> {
  if (companyId == null || companyId <= 0) return null;
  const rows = await sysDb.companyModule.findMany({
    where: { companyId, status: "active" },
    select: { code: true },
  });
  const codes = rows
    .map((r) => r.code)
    .filter((c) => moduleByCode(c)?.available && !moduleByCode(c)?.core);
  // عمود النظام مشمول دائمًا حتى بلا صفوف
  return [CORE_MODULE_CODE, ...codes];
}

/** Used by report entry points only. A disabled row distinguishes an archive from a never-enabled company. */
export async function hasContractingArchive(companyId: number, enabled: string[] | null | undefined): Promise<boolean> {
  if (companyId <= 0 || enabled == null || enabled.includes("contracting")) return false;
  const row = await sysDb.companyModule.findUnique({
    where: { companyId_code: { companyId, code: "contracting" } },
    select: { status: true },
  });
  return row?.status === "disabled";
}

/** ضمان قسم افتراضي لموديول شركة (idempotent) — «قسم <اسم النشاط>» */
async function ensureModuleDivision(tx: Prisma.TransactionClient, companyId: number, code: string): Promise<void> {
  const def = moduleByCode(code);
  if (!def || def.core) return; // الكور بلا قسم مستقل — المال العام
  const divCode = `div-${code}`;
  const existing = await tx.division.findUnique({
    where: { companyId_code: { companyId, code: divCode } },
    select: { id: true },
  });
  if (!existing) {
    await tx.division.create({
      data: { companyId, code: divCode, name: `قسم ${def.name}`, moduleCode: code },
    });
  }
}

/**
 * بذر موديولات شركة (عند الإنشاء اليدوي أو اعتماد طلب انضمام) — idempotent:
 * صف company_modules بحالة active لكل كود + قسم افتراضي لكل موديول.
 * الكور لا يُبذر له صف (مشمول بالبنية) — يُقبل في المدخل ويُتجاهل.
 */
export async function seedCompanyModules(
  companyId: number,
  codes: string[],
  by: string
): Promise<void> {
  const clean = seedableCodes(codes);
  if (!clean.length) return;
  await sysDb.$transaction(async tx => {
    if (!(await lockCompanyWrite(tx, companyId))) throw new Error("الشركة غير موجودة");
    await seedModules(tx, companyId, clean, by);
  }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 15000 });
}

function seedableCodes(codes: readonly string[]): string[] {
  return [...new Set(codes.filter(code => code !== CORE_MODULE_CODE && moduleByCode(code)?.available))];
}

/** The provisioning transaction owns this newly created company; do not start a nested transaction. */
export async function seedNewCompanyModules(tx: Prisma.TransactionClient, companyId: number, codes: readonly string[], by: string): Promise<void> {
  await seedModules(tx, companyId, seedableCodes(codes), by);
}

async function seedModules(tx: Prisma.TransactionClient, companyId: number, codes: readonly string[], by: string): Promise<void> {
  for (const code of codes) {
    const existing = await tx.companyModule.findUnique({
      where: { companyId_code: { companyId, code } },
      select: { id: true },
    });
    if (!existing) {
      await tx.companyModule.create({ data: { companyId, code, status: "active", enabledBy: by, notes: "بذر أولي" } });
    } else {
      await tx.companyModule.update({ where: { id: existing.id }, data: { status: "active" } });
    }
    await ensureModuleDivision(tx, companyId, code);
  }
}

/**
 * تفعيل/إيقاف موديول لشركة بواسطة المطور — يعيد رسالة خطأ أو null عند النجاح.
 * الإيقاف: status=disabled (الشاشات تختفي والبيانات باقية) — الكور لا يُوقف أبدًا.
 * التفعيل: ممنوع لغير المتاح في الكتالوج (قريبًا) — ويضمن القسم الافتراضي.
 */
export async function setCompanyModule(
  companyId: number,
  code: string,
  enable: boolean,
  by: string
): Promise<{ error?: string; label?: string }> {
  const def = moduleByCode(code);
  if (!def) return { error: "نشاط غير معروف" };
  if (def.core) return { error: "المحاسبة والخزينة عمود النظام — مشمولة دائمًا ولا تُوقف" };
  if (enable && !def.available) return { error: `نشاط «${def.name}» غير متاح بعد — قريبًا` };
  return sysDb.$transaction(async tx => {
    if (!(await lockCompanyWrite(tx, companyId))) return { error: "الشركة غير موجودة" };
    const existing = await tx.companyModule.findUnique({ where: { companyId_code: { companyId, code } }, select: { id: true } });
    if (enable) {
      if (existing) {
        await tx.companyModule.update({ where: { id: existing.id }, data: { status: "active", enabledBy: by, notes: "" } });
      } else {
        await tx.companyModule.create({ data: { companyId, code, status: "active", enabledBy: by, notes: "تفعيل من المطور" } });
      }
      await ensureModuleDivision(tx, companyId, code);
    } else if (existing) {
      await tx.companyModule.update({ where: { id: existing.id }, data: { status: "disabled", enabledBy: by, notes: "إيقاف من المطور — البيانات محفوظة" } });
    }
    // لا صف = لم يكن مفعّلًا أصلًا — نجاح صامت
    return { label: def.name };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
}

/** حالة موديولات شركة للعرض في لوحة المطور (الكتالوج كاملًا + الحالة الفعلية) */
export async function companyModulesState(companyId: number) {
  const rows = await sysDb.companyModule.findMany({ where: { companyId } });
  const byCode = new Map(rows.map((r) => [r.code, r]));
  return MODULE_CATALOG.filter((m) => !m.core).map((m) => {
    const row = byCode.get(m.code);
    return {
      code: m.code,
      name: m.name,
      icon: m.icon,
      available: m.available,
      status: row ? row.status : "none", // none = لم يُفعَّل قط
      enabledBy: row?.enabledBy ?? "",
      updatedAt: row?.updatedAt ?? null,
    };
  });
}

/** أكواد الطلب المخزنة JSON — مع ترجيع النشاط النصي القديم (طلبات ما قبل الكتالوج).
 *  قرار جولة التطابق (تصحيح فوق جولة الأساس):
 *  • ["base_only"] المخزنة = الاختيار الصريح «الأساس فقط» من بوابة الأنشطة ⇒ [] (بلا أنشطة اختيارية).
 *  • [] أو غياب الحقل (افتراضي المخطط في الطلبات القديمة) أو نص حر أو JSON غير صالح
 *    ⇒ افتراضي مقاولات كما كان حرفيًا — القديم الفارغ يتوافق بموديول المقاولات ولا يُعامل كأساس.
 *  • مصفوفة صالحة غير فارغة ⇒ كما هي. */
export function parseRequestModules(request: { modules: string; activity: string }): string[] {
  try {
    const parsed = JSON.parse(request.modules || "[]");
    if (Array.isArray(parsed)) {
      const codes = parsed.filter((c) => typeof c === "string" && c !== BASE_ONLY_CODE);
      if (parsed.includes(BASE_ONLY_CODE)) return codes; // الاختيار الصريح المخزن — أساس فقط
      return codes.length ? codes : ["contracting"]; // القديم الفارغ — افتراضي مقاولات كما كان
    }
  } catch {
    /* طلب قديم بنص حر */
  }
  // ترجيع: طلب قديم نصه الحر يذكر مقاولات؟ الافتراضي مقاولات (النشاط الوحيد المتاح)
  return ["contracting"];
}

/** تسمية أنشطة طلب للعرض:
 *  • ["base_only"] المخزنة = الاختيار الصريح ⇒ «الأساس فقط».
 *  • [] القديمة (افتراضي المخطط بلا قيمة مميزة) ⇒ نص النشاط المخزن أو «مقاولات» — كالعرض القديم تمامًا.
 *  • غير ذلك ⇒ تسمية الأكواد من الكتالوج. */
export function requestModulesLabel(request: { modules: string; activity: string }): string {
  try {
    const parsed = JSON.parse(request.modules || "[]");
    if (Array.isArray(parsed)) {
      if (parsed.includes(BASE_ONLY_CODE)) return BASE_ONLY_LABEL;
      const codes = parsed.filter((c) => typeof c === "string" && c !== BASE_ONLY_CODE);
      if (codes.length) return moduleSelectionLabel(codes);
      return request.activity || moduleSelectionLabel(["contracting"]); // القديم الفارغ — كالقديم
    }
  } catch {
    /* نص حر */
  }
  return request.activity || moduleSelectionLabel(["contracting"]);
}
