-- جولة 12 — 12-1: دورة حياة الشيك — جدول cheques (صف لكل سند قبض/صرف بطريقة «شيك»).
-- additive/idempotent حصرًا: CREATE TABLE IF NOT EXISTS + CREATE [UNIQUE] INDEX IF NOT EXISTS
-- والـFK داخل DO $$ ... IF NOT EXISTS (pg_constraint) ... $$ — بلا أي DROP.
-- ملاحظة: لا يُطبَّق إلا بقرار المالك (migrate deploy) — لا db push ولا تنفيذ يدوي.

-- ==================== 1) جدول الشيكات ====================

CREATE TABLE IF NOT EXISTS "cheques" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "voucher_id" INTEGER NOT NULL,
    "direction" TEXT NOT NULL,
    "cheque_number" TEXT NOT NULL DEFAULT '',
    "bank_name" TEXT NOT NULL DEFAULT '',
    "due_date" TEXT NOT NULL,
    "amount" DECIMAL(18,3) NOT NULL,
    "status" TEXT NOT NULL,
    "status_changed_at" TEXT NOT NULL DEFAULT '',
    "deposit_account_id" INTEGER,
    "collected_at" TEXT NOT NULL DEFAULT '',
    "returned_at" TEXT NOT NULL DEFAULT '',
    "return_fee" DECIMAL(18,3),
    "notes" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cheques_pkey" PRIMARY KEY ("id")
);

-- ==================== 2) الفهارس ====================

CREATE UNIQUE INDEX IF NOT EXISTS "cheques_voucher_id_key" ON "cheques"("voucher_id");
CREATE INDEX IF NOT EXISTS "cheques_company_id_status_idx" ON "cheques"("company_id", "status");
CREATE INDEX IF NOT EXISTS "cheques_company_id_direction_idx" ON "cheques"("company_id", "direction");
CREATE INDEX IF NOT EXISTS "cheques_due_date_idx" ON "cheques"("due_date");

-- ==================== 3) القيود المرجعية (حراسة pg_constraint) ====================

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cheques_voucher_id_fkey') THEN
        ALTER TABLE "cheques" ADD CONSTRAINT "cheques_voucher_id_fkey"
            FOREIGN KEY ("voucher_id") REFERENCES "vouchers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cheques_deposit_account_id_fkey') THEN
        ALTER TABLE "cheques" ADD CONSTRAINT "cheques_deposit_account_id_fkey"
            FOREIGN KEY ("deposit_account_id") REFERENCES "accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
END $$;
