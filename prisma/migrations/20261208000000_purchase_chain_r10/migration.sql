-- جولة 11 — R11-1: migration رسمي لسلسلة المشتريات (جولة 10 R10-1..R10-4)
-- الجداول الأربعة: purchase_requests / purchase_request_items / purchase_rfqs / purchase_rfq_quotes
-- + عمودا الربط العكسي request_id و rfq_id على purchase_orders مع فهارسهما
-- مصدر الأعمدة والأنواع والفهارس والقيود: prisma migrate diff --from-empty
--   --to-schema-datamodel prisma/schema.prisma --script (نسخة Prisma المعتمدة في الريبو)
-- ثم عُدّل ليكون idempotent (آمن على قاعدة تطّقت فيها الجداول يدويًا سابقًا):
--   CREATE TABLE IF NOT EXISTS · ADD COLUMN IF NOT EXISTS · CREATE [UNIQUE] INDEX IF NOT EXISTS
--   والـFK داخل DO $$ ... IF NOT EXISTS (pg_constraint) ... $$.
-- ملاحظة: لا يُطبَّق إلا بقرار المالك (migrate deploy) — لا db push ولا تنفيذ يدوي.

-- ==================== 1) الجداول الأربعة ====================

-- جولة 10 R10-1 — طلبات الشراء
CREATE TABLE IF NOT EXISTS "purchase_requests" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "request_number" TEXT NOT NULL,
    "request_date" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'مسودة',
    "requester_name" TEXT NOT NULL DEFAULT '',
    "contract_id" INTEGER,
    "notes" TEXT NOT NULL DEFAULT '',
    "reject_reason" TEXT NOT NULL DEFAULT '',
    "cancel_reason" TEXT NOT NULL DEFAULT '',
    "submitted_at" TIMESTAMP(3),
    "decided_at" TIMESTAMP(3),
    "decided_by" INTEGER,
    "created_by" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "purchase_requests_pkey" PRIMARY KEY ("id")
);

-- جولة 10 R10-1 — أسطر طلبات الشراء (صنف مخزني إلزامي بكمية موجبة)
CREATE TABLE IF NOT EXISTS "purchase_request_items" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "request_id" INTEGER NOT NULL,
    "item_id" INTEGER NOT NULL,
    "qty" DECIMAL(18,3) NOT NULL,
    "need_date" TEXT NOT NULL DEFAULT '',
    "notes" TEXT NOT NULL DEFAULT '',
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "purchase_request_items_pkey" PRIMARY KEY ("id")
);

-- جولة 10 R10-2 — طلبات عروض الأسعار
CREATE TABLE IF NOT EXISTS "purchase_rfqs" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "rfq_number" TEXT NOT NULL,
    "request_id" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'مفتوح',
    "issued_date" TEXT NOT NULL,
    "notes" TEXT NOT NULL DEFAULT '',
    "cancelled_reason" TEXT NOT NULL DEFAULT '',
    "awarded_at" TIMESTAMP(3),
    "created_by" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "purchase_rfqs_pkey" PRIMARY KEY ("id")
);

-- جولة 10 R10-2/R10-4 — أسطر عروض الموردين (سعر الوحدة null = بلا تسعير + أعمدة الترسية)
CREATE TABLE IF NOT EXISTS "purchase_rfq_quotes" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "rfq_id" INTEGER NOT NULL,
    "supplier_id" INTEGER NOT NULL,
    "item_id" INTEGER NOT NULL,
    "qty" DECIMAL(18,3) NOT NULL,
    "unit_price" DECIMAL(18,3),
    "supply_days" INTEGER,
    "note" TEXT NOT NULL DEFAULT '',
    "awarded" BOOLEAN NOT NULL DEFAULT false,
    "award_reason" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "purchase_rfq_quotes_pkey" PRIMARY KEY ("id")
);

-- ==================== 2) عمودا الربط العكسي على purchase_orders (R10-4) ====================

ALTER TABLE "purchase_orders" ADD COLUMN IF NOT EXISTS "request_id" INTEGER;
ALTER TABLE "purchase_orders" ADD COLUMN IF NOT EXISTS "rfq_id" INTEGER;

-- ==================== 3) الفهارس والفهارس الفريدة ====================

-- purchase_requests
CREATE INDEX IF NOT EXISTS "purchase_requests_company_id_status_idx" ON "purchase_requests"("company_id", "status");
CREATE INDEX IF NOT EXISTS "purchase_requests_contract_id_idx" ON "purchase_requests"("contract_id");
CREATE UNIQUE INDEX IF NOT EXISTS "purchase_requests_company_id_request_number_key" ON "purchase_requests"("company_id", "request_number");

-- purchase_request_items
CREATE INDEX IF NOT EXISTS "purchase_request_items_request_id_idx" ON "purchase_request_items"("request_id");
CREATE INDEX IF NOT EXISTS "purchase_request_items_item_id_idx" ON "purchase_request_items"("item_id");

-- purchase_rfqs
CREATE INDEX IF NOT EXISTS "purchase_rfqs_request_id_idx" ON "purchase_rfqs"("request_id");
CREATE INDEX IF NOT EXISTS "purchase_rfqs_company_id_status_idx" ON "purchase_rfqs"("company_id", "status");
CREATE UNIQUE INDEX IF NOT EXISTS "purchase_rfqs_company_id_rfq_number_key" ON "purchase_rfqs"("company_id", "rfq_number");

-- purchase_rfq_quotes
CREATE INDEX IF NOT EXISTS "purchase_rfq_quotes_rfq_id_idx" ON "purchase_rfq_quotes"("rfq_id");
CREATE INDEX IF NOT EXISTS "purchase_rfq_quotes_supplier_id_idx" ON "purchase_rfq_quotes"("supplier_id");
CREATE INDEX IF NOT EXISTS "purchase_rfq_quotes_item_id_idx" ON "purchase_rfq_quotes"("item_id");
CREATE UNIQUE INDEX IF NOT EXISTS "purchase_rfq_quotes_rfq_id_supplier_id_item_id_key" ON "purchase_rfq_quotes"("rfq_id", "supplier_id", "item_id");

-- purchase_orders — فهارس عمودي الربط العكسي
CREATE INDEX IF NOT EXISTS "purchase_orders_request_id_idx" ON "purchase_orders"("request_id");
CREATE INDEX IF NOT EXISTS "purchase_orders_rfq_id_idx" ON "purchase_orders"("rfq_id");

-- ==================== 4) المفاتيح الأجنبية (idempotent عبر pg_constraint) ====================

-- purchase_requests.contract_id → contracts (SetNull — معرفي للعرض حصرًا)
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'purchase_requests_contract_id_fkey') THEN
        ALTER TABLE "purchase_requests" ADD CONSTRAINT "purchase_requests_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "contracts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
END $$;

-- purchase_request_items.request_id → purchase_requests (Cascade)
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'purchase_request_items_request_id_fkey') THEN
        ALTER TABLE "purchase_request_items" ADD CONSTRAINT "purchase_request_items_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "purchase_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

-- purchase_request_items.item_id → stock_items (Restrict)
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'purchase_request_items_item_id_fkey') THEN
        ALTER TABLE "purchase_request_items" ADD CONSTRAINT "purchase_request_items_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "stock_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
    END IF;
END $$;

-- purchase_rfqs.request_id → purchase_requests (Restrict)
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'purchase_rfqs_request_id_fkey') THEN
        ALTER TABLE "purchase_rfqs" ADD CONSTRAINT "purchase_rfqs_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "purchase_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
    END IF;
END $$;

-- purchase_rfq_quotes.rfq_id → purchase_rfqs (Cascade)
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'purchase_rfq_quotes_rfq_id_fkey') THEN
        ALTER TABLE "purchase_rfq_quotes" ADD CONSTRAINT "purchase_rfq_quotes_rfq_id_fkey" FOREIGN KEY ("rfq_id") REFERENCES "purchase_rfqs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

-- purchase_rfq_quotes.supplier_id → suppliers (Restrict)
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'purchase_rfq_quotes_supplier_id_fkey') THEN
        ALTER TABLE "purchase_rfq_quotes" ADD CONSTRAINT "purchase_rfq_quotes_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
    END IF;
END $$;

-- purchase_rfq_quotes.item_id → stock_items (Restrict)
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'purchase_rfq_quotes_item_id_fkey') THEN
        ALTER TABLE "purchase_rfq_quotes" ADD CONSTRAINT "purchase_rfq_quotes_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "stock_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
    END IF;
END $$;

-- purchase_orders.request_id → purchase_requests (SetNull — الربط العكسي)
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'purchase_orders_request_id_fkey') THEN
        ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "purchase_requests"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
END $$;

-- purchase_orders.rfq_id → purchase_rfqs (SetNull — الربط العكسي)
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'purchase_orders_rfq_id_fkey') THEN
        ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_rfq_id_fkey" FOREIGN KEY ("rfq_id") REFERENCES "purchase_rfqs"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
END $$;
