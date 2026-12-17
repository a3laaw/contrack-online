/**
 * seed-r3-batch.ts — بذر بيئة دفعة الإصلاحات المعزولة (repo-r3 @ 3cea8a4+).
 *   المرحلة 1 (قبل إقلاع الخادم): bun scripts/seed-r3-batch.ts 1 — مستخدم developer مباشرة في القاعدة
 *     (قبل حلقة جاهزية الخادم حتى لا تُحتسب محاولات دخول فاشلة على المطور).
 *   المرحلة 2 (بعد إقلاع الخادم): bun scripts/seed-r3-batch.ts 2 — شركة «أساس فقط» عبر مسار
 *     التسجيل العام الحقيقي (register → dev approve) فتُنشأ الشركة والمدير والاشتراك.
 * الحالات تنشئ بياناتها عبر API لاحقًا. لا يُمس أي شيء خارج القاعدة المحلية المضمّنة.
 */
import crypto from "crypto";
import { PrismaClient } from "@prisma/client";

const db = new PrismaClient();
const BASE = "http://localhost:3100";
const DEV_PASS = "Pass@12345";

function hashPassword(password: string, salt?: string) {
  const s = salt || crypto.randomBytes(16).toString("hex");
  const hash = crypto.pbkdf2Sync(password, Buffer.from(s, "hex"), 200000, 32, "sha256").toString("hex");
  return { salt: s, hash };
}

async function api(method: string, path: string, opts: { token?: string; body?: unknown } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { "Content-Type": "application/json", ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body };
}

/** المرحلة 1 — مستخدم النظام (developer) — إن لم يوجد */
async function ensureDev(): Promise<void> {
  const dev = await db.user.findUnique({ where: { username: "dev" } });
  if (!dev) {
    const h = hashPassword(DEV_PASS);
    await db.user.create({
      data: { username: "dev", passwordHash: h.hash, salt: h.salt, role: "developer", fullName: "مدير النظام", jobTitle: "مدير النظام" },
    });
    console.log("developer «dev» أُنشئ");
  } else {
    console.log("developer «dev» موجود");
  }
}

async function main(): Promise<void> {
  const stage = process.argv[2] || "2";

  await ensureDev();
  if (stage === "1") {
    await db.$disconnect();
    return;
  }

  const devLogin = await api("POST", "/api/auth/login", { body: { username: "dev", password: DEV_PASS } });
  const devToken = (devLogin.body as { token?: string }).token;
  if (!devToken) throw new Error(`فشل دخول المطور: ${JSON.stringify(devLogin.body).slice(0, 200)}`);

  // ===== المرحلة 2 — شركة «الأساس فقط» عبر مسار التسجيل الحقيقي — باسم فريد لكل تشغيل (بند 3) =====
  const RUN_SUFFIX = new Date().toISOString().replace(/[-:TZ.]/g, "").slice(0, 14);
  const COMPANY_NAME = `شركة الخدمات المعزولة وهمية ${RUN_SUFFIX}`;
  const existing = await db.company.findFirst({ where: { name: COMPANY_NAME } });
  if (existing) {
    console.log(`الشركة موجودة (#${existing.id}) — لا بذر مكرر`);
    await db.$disconnect();
    return;
  }
  const reg = await api("POST", "/api/register", {
    body: {
      companyName: COMPANY_NAME,
      shortName: "خدمات معزولة",
      contactName: "مسؤول الدفعة",
      phone: "+96565000001",
      email: "batch@example.com",
      activityType: "professional",
      modules: [], // المصفوفة الفارغة الصريحة = «الأساس فقط» (validateModuleSelection — الرمز المحجوز لا يُمرَّر)
      requestedUsername: "batchadmin",
      password: "Admin@12345",
    },
  });
  const reqId = (reg.body as { id?: number }).id;
  if (reg.status !== 201 || !reqId) throw new Error(`فشل التسجيل: ${JSON.stringify(reg.body).slice(0, 200)}`);
  const appr = await api("POST", `/api/dev/requests/${reqId}/approve`, { token: devToken, body: {} });
  if (appr.status !== 201) throw new Error(`فشل الاعتماد: ${JSON.stringify(appr.body).slice(0, 200)}`);
  const company = await db.company.findFirst({ where: { name: COMPANY_NAME } });
  console.log(`الشركة الأساس فقط #${company?.id} أُنشئت والمدير batchadmin`);
  const mods = await db.companyModule.findMany({ where: { companyId: company!.id } });
  console.log(`company_modules: ${JSON.stringify(mods.map((m) => m.code))}`);
  await db.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
