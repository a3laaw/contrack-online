// فحص سريع لحالة الهجرة m8 على قاعدة الإنتاج — قراءة حصرًا
import { PrismaClient } from "@prisma/client";

const url = process.env.DIRECT_URL || process.env.DATABASE_URL || "";
if (!url) { console.error("NO_URL"); process.exit(1); }
console.log("target:", url.replace(/\/\/[^@]+@/, "//***@"));

const p = new PrismaClient({ datasources: { db: { url } } });
try {
  const migs = await p.$queryRawUnsafe(
    `SELECT migration_name, finished_at, applied_steps_count, logs
     FROM _prisma_migrations ORDER BY started_at`
  ).catch((e: Error) => ({ err: e.message.slice(0, 200) }));
  console.log("_prisma_migrations:", JSON.stringify(migs, null, 2));

  const col = await p.$queryRawUnsafe(
    `SELECT column_name, data_type, column_default FROM information_schema.columns
     WHERE table_schema='public' AND table_name='users' AND column_name='token_version'`
  ).catch((e: Error) => ({ err: e.message.slice(0, 200) }));
  console.log("users.token_version:", JSON.stringify(col));

  const tbl = await p.$queryRawUnsafe(
    `SELECT table_name FROM information_schema.tables
     WHERE table_schema='public' AND table_name='login_attempts'`
  ).catch((e: Error) => ({ err: e.message.slice(0, 200) }));
  console.log("login_attempts:", JSON.stringify(tbl));
} finally {
  await p.$disconnect();
}
