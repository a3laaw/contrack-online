// repair-round4-accounts.ts — إصلاح مراجع الحسابات العابرة للشركات في قيود الإصلاح (قراءة ثم إصلاح مقيّد)
// الجذر: تشغيل المحرك من سكربت بلا سياق شركة ⇒ الحسم بالكود عالميًا (التقط حسابات شركة 23)
// وإنشاء الأصل الجديد سقط على الافتراضي 1. في التطبيق الحقيقي الغلاف يحقن companyId تلقائيًا.
import { PrismaClient } from "@prisma/client";
const db = new PrismaClient();
const TARGET = 27;

(async () => {
  // 1) حسابات 27 الصحيحة بالأكواد
  const acc27 = async (code: string) =>
    db.account.findFirst({ where: { companyId: TARGET, code }, select: { id: true, name: true, isLeaf: true, allowPosting: true } });
  const cash = await acc27("1111");
  const ar2140 = await acc27("2140");
  const sub2121 = await acc27("2121");
  const sup2111 = await acc27("2111");
  const p1140 = await acc27("1140");
  console.log("حسابات 27:", JSON.stringify({ cash, ar2140, sub2121, sup2111, p1140 }));
  if (!cash || !ar2140 || !sub2121 || !sup2111 || !p1140) {
    console.log("حساب ناقص على 27 — أوقف قبل أي تعديل");
    await db.$disconnect();
    process.exit(1);
  }

  // 2) ورقة السلف الأصل تحت 1140 على 27 (إن غابت)
  let advAsset = await db.account.findFirst({
    where: { companyId: TARGET, parentId: p1140.id, type: "asset", name: { contains: "سلف" } },
    select: { id: true, name: true },
  });
  if (!advAsset) {
    advAsset = await db.account.create({
      data: {
        companyId: TARGET,
        code: "114001",
        name: "سلف الموظفين",
        type: "asset",
        nature: "debit",
        parentId: p1140.id,
        isLeaf: true,
        allowPosting: true,
        isActive: true,
        isSystem: false,
        includeInProfitability: false,
        notes: "أصل سلف الموظفين — جولة 4 (قرار المالك P0-3)",
        xbrlElement: "kw:EmployeeAdvancesReceivable",
      },
    });
    console.log("أُنشئ أصل السلف على 27:", advAsset.id);
  }

  // 3) SELECT — الأسطر الخاطئة قبل التعديل
  const wrong = await db.$queryRawUnsafe<Record<string, unknown>[]>(
    `SELECT jl.id, jl.entry_id, jl.account_id, a.company_id AS acc_company, a.code
     FROM journal_lines jl JOIN accounts a ON a.id = jl.account_id
     WHERE jl.entry_id BETWEEN 105 AND 114 AND a.company_id <> 27`
  );
  console.log("أسطر بمراجع عابرة:", JSON.stringify(wrong));
  if (wrong.length === 0) { console.log("لا شيء للإصلاح"); await db.$disconnect(); return; }

  // 4) UPDATE مقيّد بالمعرفات الظاهرة في SELECT حصرًا
  const remap = new Map<number, number>();
  for (const w of wrong) {
    const code = String(w.code);
    const target =
      code === "2140" ? ar2140.id :
      code === "2121" ? sub2121.id :
      code === "2111" ? sup2111.id :
      code === "114001" ? advAsset.id :
      code === "1111" ? cash.id : null;
    if (target == null) { console.log(`⚠ كود بلا مقابل على 27: ${code} — توقف`); await db.$disconnect(); process.exit(1); }
    remap.set(Number(w.account_id), target);
  }
  for (const [fromId, toId] of remap) {
    const u = await db.$executeRawUnsafe(
      `UPDATE journal_lines SET account_id = ${toId} WHERE entry_id BETWEEN 105 AND 114 AND account_id = ${fromId}`
    );
    console.log(`أُعيد توجيه account ${fromId} → ${toId} على ${u} سطرًا`);
  }

  // 5) تنظيف الشركة 1 — الحساب الشارد 1439 إن كان بلا أسطر (إعادتها لحالة ما قبل الخطأ)
  const stray = await db.account.findFirst({ where: { companyId: 1, code: "114001" } });
  if (stray) {
    const used = await db.journalLine.count({ where: { companyId: 1, accountId: stray.id } });
    if (used === 0) {
      await db.account.delete({ where: { id: stray.id } });
      console.log("حُذف الحساب الشارد من الشركة 1 (كان بلا أسطر)");
    } else {
      console.log(`⚠ الحساب الشارد على 1 عليه ${used} سطرًا — لا حذف، راجع يدويًا`);
    }
  }

  // 6) تدقيق
  await db.auditLog.create({
    data: {
      username: "سكربت جولة 4 — شركة اختبار", action: "إصلاح مراجع حسابات عابرة للشركات",
      entityType: "journal_line", entityId: 0, entityName: "قيود الإصلاح 105-114 على شركة 27",
      reason: "حسم بالكود بلا سياق شركة من سكربت — أعيد توجيهه لحسابات الشركة 27 نفسها",
    },
  });

  // 7) تحقق نهائي — الأرصدة على 27
  const tb = await db.$queryRawUnsafe<Record<string, unknown>[]>(
    `SELECT a.code, a.name, SUM(jl.debit)::float8 d, SUM(jl.credit)::float8 c
     FROM journal_lines jl JOIN journal_entries je ON je.id = jl.entry_id JOIN accounts a ON a.id = jl.account_id
     WHERE je.company_id = 27 AND je.status <> 'cancelled' AND a.company_id = 27
       AND a.code IN ('1111','1100','2999','2140','2111','2121','114001')
     GROUP BY a.code, a.name ORDER BY a.code`
  );
  console.log("الأرصدة النهائية على 27:", JSON.stringify(tb));
  await db.$disconnect();
})();
