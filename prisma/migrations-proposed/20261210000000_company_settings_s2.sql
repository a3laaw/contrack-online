-- جولة S2 — مخزن الإعدادات الموحد: جدول company_settings (companyId+key فريد بقيد مركب)
-- وسجل التدقيق settings_audit (صف لكل كتابة قبل/بعد داخل المعاملة نفسها).
-- additive/idempotent حصرًا: CREATE TABLE IF NOT EXISTS + CREATE INDEX IF NOT EXISTS — بلا أي DROP.
-- ملاحظة: لا يُطبَّق إلا بقرار المالك ونسخة احتياطية (لا migrate deploy ولا db push ولا تنفيذ يدوي) —
-- القراءة في الكود تسقط على القيم الافتراضية المعلنة (src/lib/settings-store-core.ts) حتى يُطبَّق.

-- ==================== 1) جدول إعدادات الشركات ====================

CREATE TABLE IF NOT EXISTS "company_settings" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updated_by" TEXT NOT NULL DEFAULT '',
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "company_settings_pkey" PRIMARY KEY ("company_id", "key")
);

-- ==================== 2) سجل تدقيق الكتابة ====================

CREATE TABLE IF NOT EXISTS "settings_audit" (
    "id" SERIAL NOT NULL,
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "key" TEXT NOT NULL,
    "before" JSONB,
    "after" JSONB NOT NULL,
    "by" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "settings_audit_pkey" PRIMARY KEY ("id")
);

-- ==================== 3) الفهارس ====================

CREATE INDEX IF NOT EXISTS "settings_audit_company_id_key_idx" ON "settings_audit"("company_id", "key");
CREATE INDEX IF NOT EXISTS "settings_audit_at_idx" ON "settings_audit"("at");

-- ==================== 4) القيود المرجعية (حراسة pg_constraint) ====================

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'company_settings_company_id_fkey') THEN
        ALTER TABLE "company_settings" ADD CONSTRAINT "company_settings_company_id_fkey"
            FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'settings_audit_company_id_fkey') THEN
        ALTER TABLE "settings_audit" ADD CONSTRAINT "settings_audit_company_id_fkey"
            FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;
