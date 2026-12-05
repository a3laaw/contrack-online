// فحص الحسابات والاشتراكات — قراءة حصرًا (توثيق وثيقة m8 خطوة 6 + حالة ASM/MAG)
import { PrismaClient } from "@prisma/client";

const url = process.env.DIRECT_URL || process.env.DATABASE_URL || "";
if (!url) { console.error("NO_URL"); process.exit(1); }

const p = new PrismaClient({ datasources: { db: { url } } });
try {
  const users = await p.$queryRawUnsafe(
    `SELECT u.id, u.username, u.role, u."companyId", u.active, c.name AS company
     FROM users u LEFT JOIN companies c ON c.id = u."companyId"
     ORDER BY u.id`
  );
  console.log("=== users ===");
  for (const u of users as Record<string, unknown>[]) {
    console.log(`#${u.id} ${u.username} | role=${u.role} | company=${u.company ?? "-"} | active=${u.active}`);
  }

  const subs = await p.$queryRawUnsafe(
    `SELECT s.id, c.name AS company, s.status, s."startsAt", s."endsAt", s."planId"
     FROM subscriptions s JOIN companies c ON c.id = s."companyId"
     ORDER BY c.id`
  );
  console.log("\n=== subscriptions ===");
  for (const s of subs as Record<string, unknown>[]) {
    console.log(`${s.company} | status=${s.status} | starts=${s.startsAt} | ends=${s.endsAt ?? "PERMANENT"} | plan=${s.planId}`);
  }

  const companies = await p.$queryRawUnsafe(
    `SELECT id, name, "isActive" FROM companies ORDER BY id`
  );
  console.log("\n=== companies ===");
  for (const c of companies as Record<string, unknown>[]) {
    console.log(`#${c.id} ${c.name} | active=${c.isActive}`);
  }
} finally {
  await p.$disconnect();
}
