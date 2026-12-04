-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "companies" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "short_name" TEXT NOT NULL DEFAULT '',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "notes" TEXT NOT NULL DEFAULT '',
    "foreign_owned" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "companies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "users" (
    "id" SERIAL NOT NULL,
    "company_id" INTEGER,
    "username" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "salt" TEXT NOT NULL,
    "token_version" INTEGER NOT NULL DEFAULT 0,
    "role" TEXT NOT NULL DEFAULT 'secretary',
    "full_name" TEXT NOT NULL DEFAULT '',
    "job_title" TEXT NOT NULL DEFAULT '',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transaction_participants" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "transaction_type" TEXT NOT NULL,
    "transaction_id" INTEGER NOT NULL,
    "user_id" INTEGER NOT NULL,

    CONSTRAINT "transaction_participants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" SERIAL NOT NULL,
    "user_id" INTEGER NOT NULL,
    "transaction_type" TEXT NOT NULL,
    "transaction_id" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "is_read" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stage_moves" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "transaction_type" TEXT NOT NULL,
    "transaction_id" INTEGER NOT NULL,
    "stage_id" INTEGER,
    "moved_by_id" INTEGER,
    "moved_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "action" TEXT NOT NULL DEFAULT 'move',
    "note" TEXT NOT NULL DEFAULT '',
    "start_date" TEXT NOT NULL DEFAULT '',
    "end_date" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "stage_moves_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_permissions" (
    "user_id" INTEGER NOT NULL,
    "perm_key" TEXT NOT NULL,
    "allowed" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "user_permissions_pkey" PRIMARY KEY ("user_id","perm_key")
);

-- CreateTable
CREATE TABLE "feature_flags" (
    "key" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "feature_flags_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "number_sequences" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "name" TEXT NOT NULL,
    "last_no" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "number_sequences_pkey" PRIMARY KEY ("company_id","name")
);

-- CreateTable
CREATE TABLE "audit_log" (
    "id" SERIAL NOT NULL,
    "ts" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "username" TEXT NOT NULL DEFAULT '',
    "action" TEXT NOT NULL,
    "entity_type" TEXT NOT NULL DEFAULT '',
    "entity_id" INTEGER NOT NULL DEFAULT 0,
    "entity_name" TEXT NOT NULL DEFAULT '',
    "old_status" TEXT NOT NULL DEFAULT '',
    "new_status" TEXT NOT NULL DEFAULT '',
    "reason" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "audit_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "login_attempts" (
    "id" SERIAL NOT NULL,
    "attempt_key" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "first_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "locked_until" TIMESTAMP(3),
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "login_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purge_audit" (
    "id" SERIAL NOT NULL,
    "purged_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "purged_by" TEXT NOT NULL DEFAULT '',
    "entity" TEXT NOT NULL,
    "entity_id" INTEGER NOT NULL DEFAULT 0,
    "label" TEXT NOT NULL DEFAULT '',
    "reason" TEXT NOT NULL DEFAULT '',
    "snapshot" TEXT NOT NULL DEFAULT '[]',

    CONSTRAINT "purge_audit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customers" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "customer_code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL DEFAULT '',
    "email" TEXT NOT NULL DEFAULT '',
    "governorate" TEXT NOT NULL DEFAULT '',
    "area" TEXT NOT NULL DEFAULT '',
    "block" TEXT NOT NULL DEFAULT '',
    "plot" TEXT NOT NULL DEFAULT '',
    "address" TEXT NOT NULL DEFAULT '',
    "notes" TEXT NOT NULL DEFAULT '',
    "folder_path" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contracts" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "contract_number" TEXT NOT NULL,
    "contract_name" TEXT NOT NULL DEFAULT '',
    "customer_id" INTEGER NOT NULL,
    "contract_date" TEXT NOT NULL DEFAULT '',
    "description" TEXT NOT NULL DEFAULT '',
    "amount" DECIMAL(65,30) NOT NULL,
    "notes" TEXT NOT NULL DEFAULT '',
    "contract_type" TEXT NOT NULL DEFAULT 'غير محدد',
    "manual_path" BOOLEAN NOT NULL DEFAULT false,
    "sign_date" TEXT NOT NULL DEFAULT '',
    "start_date" TEXT NOT NULL DEFAULT '',
    "end_date" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'نشط',
    "currency" TEXT NOT NULL DEFAULT 'د.ك',
    "status_reason" TEXT NOT NULL DEFAULT '',
    "cancelled_at" TEXT NOT NULL DEFAULT '',
    "cancel_close_amount" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "qty" DECIMAL(65,30) NOT NULL DEFAULT 1,
    "unit_price" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "sup_start_date" TEXT NOT NULL DEFAULT '',
    "sup_months" INTEGER NOT NULL DEFAULT 0,
    "sup_monthly" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "sup_discount" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "sup_waived_months" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "sup_waive_reason" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "advance_amount" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "advance_recovery_pct" DECIMAL(5,2) NOT NULL DEFAULT 0,

    CONSTRAINT "contracts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contract_stages" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "contract_id" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "level" INTEGER NOT NULL DEFAULT 1,
    "parent_name" TEXT NOT NULL DEFAULT '',
    "expected_days" INTEGER NOT NULL DEFAULT 0,
    "pay_pct" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "pay_kind" TEXT NOT NULL DEFAULT '',
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "start_date" TEXT NOT NULL DEFAULT '',
    "end_date" TEXT NOT NULL DEFAULT '',
    "is_skipped" BOOLEAN NOT NULL DEFAULT false,
    "closed_by" TEXT NOT NULL DEFAULT '',
    "is_supervision" BOOLEAN NOT NULL DEFAULT false,
    "sup_start" TEXT NOT NULL DEFAULT '',
    "sup_end" TEXT NOT NULL DEFAULT '',
    "sup_actual_end" TEXT NOT NULL DEFAULT '',
    "sup_monthly" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "sup_waived_months" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "sup_waive_reason" TEXT NOT NULL DEFAULT '',
    "deleted_addendum_id" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "contract_stages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "boq_item_stages" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "boq_item_id" INTEGER NOT NULL,
    "stage_id" INTEGER NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "boq_item_stages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "boq_items" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "contract_id" INTEGER NOT NULL,
    "stage_id" INTEGER,
    "description" TEXT NOT NULL,
    "qty" DECIMAL(65,30) NOT NULL DEFAULT 1,
    "unit" TEXT NOT NULL DEFAULT '',
    "unit_price" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "item_no" TEXT NOT NULL DEFAULT '',
    "division_code" TEXT NOT NULL DEFAULT '',
    "division_name" TEXT NOT NULL DEFAULT '',
    "planned_qty" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "planned_start" TEXT NOT NULL DEFAULT '',
    "planned_finish" TEXT NOT NULL DEFAULT '',
    "amount" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "deleted" BOOLEAN NOT NULL DEFAULT false,
    "deleted_addendum_id" INTEGER NOT NULL DEFAULT 0,
    "source_quotation_item_id" INTEGER,
    "source_doc_item_id" INTEGER,
    "source_doc_id" INTEGER,

    CONSTRAINT "boq_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "boq_docs" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "project_name" TEXT NOT NULL DEFAULT '',
    "client_name" TEXT NOT NULL DEFAULT '',
    "consultant_name" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'draft',
    "notes" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "boq_docs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "boq_doc_items" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "doc_id" INTEGER NOT NULL,
    "item_no" TEXT NOT NULL DEFAULT '',
    "division_code" TEXT NOT NULL DEFAULT '',
    "division_name" TEXT NOT NULL DEFAULT '',
    "description" TEXT NOT NULL,
    "qty" DECIMAL(65,30) NOT NULL DEFAULT 1,
    "unit" TEXT NOT NULL DEFAULT '',
    "unit_price" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "amount" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "boq_doc_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_plan" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "contract_id" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "due_date" TEXT NOT NULL,
    "amount" DECIMAL(65,30) NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "stage_id" INTEGER,
    "notes" TEXT NOT NULL DEFAULT '',
    "triggered_at" TEXT NOT NULL DEFAULT '',
    "is_down_payment" BOOLEAN NOT NULL DEFAULT false,
    "trigger_kind" TEXT NOT NULL DEFAULT '',
    "manual_amount" BOOLEAN NOT NULL DEFAULT false,
    "deleted_addendum_id" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_plan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vouchers" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "voucher_number" TEXT NOT NULL,
    "vtype" TEXT NOT NULL,
    "vdate" TEXT NOT NULL,
    "party" TEXT NOT NULL DEFAULT '',
    "party_type" TEXT NOT NULL DEFAULT '',
    "party_id" INTEGER,
    "method" TEXT NOT NULL DEFAULT '',
    "account" TEXT NOT NULL DEFAULT '',
    "account_id" INTEGER,
    "account_snapshot" TEXT,
    "expense_group_ref" TEXT NOT NULL DEFAULT '',
    "expense_group_line" INTEGER,
    "custody_account_id" INTEGER,
    "advance_employee_id" INTEGER,
    "amount" DECIMAL(65,30) NOT NULL,
    "advance_amount" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "description" TEXT NOT NULL DEFAULT '',
    "project_id" INTEGER,
    "expense_customer_id" INTEGER,
    "contract_id" INTEGER,
    "boq_item_id" INTEGER,
    "sub_contract_id" INTEGER,
    "cost_center" TEXT NOT NULL DEFAULT '',
    "attachment" TEXT NOT NULL DEFAULT '',
    "notes" TEXT NOT NULL DEFAULT '',
    "parent_voucher_id" INTEGER,
    "cheque_due_date" TEXT NOT NULL DEFAULT '',
    "allocation" TEXT NOT NULL DEFAULT '',
    "receipt_group_ref" TEXT NOT NULL DEFAULT '',
    "receipt_group_line" INTEGER,
    "cancelled" BOOLEAN NOT NULL DEFAULT false,
    "cancel_reason" TEXT NOT NULL DEFAULT '',
    "cancelled_at" TEXT NOT NULL DEFAULT '',
    "supplier_id" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "vouchers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "projects" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "customer_id" INTEGER,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "location" TEXT NOT NULL DEFAULT '',
    "start_date" TEXT NOT NULL DEFAULT '',
    "end_date" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'جديد',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "projects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quotations" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "customer_id" INTEGER NOT NULL,
    "project_id" INTEGER,
    "quotation_number" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "total_amount" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'جديد',
    "valid_until" TEXT NOT NULL DEFAULT '',
    "notes" TEXT NOT NULL DEFAULT '',
    "created_by" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "quotations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quotation_items" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "quotation_id" INTEGER NOT NULL,
    "description" TEXT NOT NULL,
    "unit" TEXT NOT NULL DEFAULT '',
    "quantity" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "unit_price" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "total_price" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "quotation_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "opportunities" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "opportunity_number" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "customer_id" INTEGER,
    "stage" TEXT NOT NULL DEFAULT 'جديدة',
    "expected_amount" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "expected_close_date" TEXT NOT NULL DEFAULT '',
    "source" TEXT NOT NULL DEFAULT '',
    "quotation_id" INTEGER,
    "lost_reason" TEXT NOT NULL DEFAULT '',
    "notes" TEXT NOT NULL DEFAULT '',
    "created_by" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "opportunities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_portal_tokens" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "customer_id" INTEGER NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "revoked_at" TIMESTAMP(3),
    "last_used_at" TIMESTAMP(3),
    "last_used_ip" TEXT NOT NULL DEFAULT '',
    "created_by" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_portal_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contract_signatures" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "contract_id" INTEGER NOT NULL,
    "token_hash" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "sent_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "decided_at" TIMESTAMP(3),
    "decided_ip" TEXT NOT NULL DEFAULT '',
    "decided_note" TEXT NOT NULL DEFAULT '',
    "sent_by" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contract_signatures_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "suppliers" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "supplier_code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL DEFAULT '',
    "email" TEXT NOT NULL DEFAULT '',
    "address" TEXT NOT NULL DEFAULT '',
    "cr_number" TEXT NOT NULL DEFAULT '',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "notes" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "suppliers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_orders" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "po_number" TEXT NOT NULL,
    "supplier_id" INTEGER NOT NULL,
    "order_date" TEXT NOT NULL,
    "expected_date" TEXT NOT NULL DEFAULT '',
    "contract_id" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'مسودة',
    "total_amount" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "received_amount" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "notes" TEXT NOT NULL DEFAULT '',
    "created_by" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "purchase_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_order_items" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "po_id" INTEGER NOT NULL,
    "item_id" INTEGER NOT NULL,
    "qty" DECIMAL(18,3) NOT NULL,
    "received_qty" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "unit_price" DECIMAL(18,3) NOT NULL,
    "amount" DECIMAL(18,3) NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "purchase_order_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "voucher_payment_links" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "voucher_id" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "line_id" INTEGER NOT NULL,
    "amount" DECIMAL(65,30) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "voucher_payment_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "addendums" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "addendum_number" TEXT NOT NULL,
    "contract_id" INTEGER NOT NULL,
    "addendum_type" TEXT NOT NULL DEFAULT 'أمر تغييري',
    "adate" TEXT NOT NULL DEFAULT '',
    "reason" TEXT NOT NULL DEFAULT '',
    "description" TEXT NOT NULL DEFAULT '',
    "amount_add" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "amount_deduct" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "start_date" TEXT NOT NULL DEFAULT '',
    "end_date" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'مسودة',
    "approved_date" TEXT NOT NULL DEFAULT '',
    "side" TEXT NOT NULL DEFAULT 'client',
    "sub_contract_id" INTEGER,
    "items_count" INTEGER NOT NULL DEFAULT 0,
    "applied_at" TEXT NOT NULL DEFAULT '',
    "cancel_reason" TEXT NOT NULL DEFAULT '',
    "cancelled_at" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "addendums_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "addendum_items" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "addendum_id" INTEGER NOT NULL,
    "side" TEXT NOT NULL DEFAULT 'client',
    "action" TEXT NOT NULL DEFAULT 'add',
    "parent_part_id" INTEGER NOT NULL DEFAULT 0,
    "created_item_id" INTEGER NOT NULL DEFAULT 0,
    "restore_deleted_by" INTEGER NOT NULL DEFAULT 0,
    "applied" BOOLEAN NOT NULL DEFAULT false,
    "boq_item_id" INTEGER,
    "sub_contract_id" INTEGER,
    "description" TEXT NOT NULL DEFAULT '',
    "qty" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "unit" TEXT NOT NULL DEFAULT '',
    "unit_price" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "amount" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "ref_kind" TEXT NOT NULL DEFAULT '',
    "ref_id" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "addendum_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "claims" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "claim_number" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "contract_id" INTEGER NOT NULL,
    "sub_contract_id" INTEGER,
    "cust_line_id" INTEGER,
    "sub_line_id" INTEGER,
    "title" TEXT NOT NULL,
    "amount" DECIMAL(65,30) NOT NULL,
    "due_date" TEXT NOT NULL DEFAULT '',
    "voucher_ref" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'registered',
    "postponed_until" TEXT NOT NULL DEFAULT '',
    "notes" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "claims_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subcontractors" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "sub_code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL DEFAULT '',
    "email" TEXT NOT NULL DEFAULT '',
    "activity" TEXT NOT NULL DEFAULT '',
    "notes" TEXT NOT NULL DEFAULT '',
    "show_all_contracts" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "subcontractors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sub_contracts" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "subcontractor_id" INTEGER NOT NULL,
    "contract_id" INTEGER NOT NULL,
    "amount" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "start_date" TEXT NOT NULL DEFAULT '',
    "end_date" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'نشط',
    "description" TEXT NOT NULL DEFAULT '',
    "cancel_reason" TEXT NOT NULL DEFAULT '',
    "cancelled_at" TEXT NOT NULL DEFAULT '',
    "cancel_close_amount" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "advance_amount" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "advance_recovery_pct" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sub_contracts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sub_contract_items" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "sub_contract_id" INTEGER NOT NULL,
    "boq_item_id" INTEGER,
    "qty" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "unit_price" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "amount" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "source_kind" TEXT NOT NULL DEFAULT '',
    "source_id" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "sub_contract_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sub_payment_plan" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "sub_contract_id" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "due_date" TEXT NOT NULL,
    "amount" DECIMAL(65,30) NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "stage_id" INTEGER,
    "notes" TEXT NOT NULL DEFAULT '',
    "triggered_at" TEXT NOT NULL DEFAULT '',
    "is_down_payment" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sub_payment_plan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sub_certificates" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "sub_contract_id" INTEGER NOT NULL,
    "cert_no" INTEGER NOT NULL,
    "cert_number" TEXT NOT NULL,
    "cert_date" TEXT NOT NULL,
    "period_from" TEXT NOT NULL DEFAULT '',
    "period_to" TEXT NOT NULL DEFAULT '',
    "gross_amount" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "retention_rate" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "retention_amount" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "advance_recovery" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "other_deductions" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "other_deduction_note" TEXT NOT NULL DEFAULT '',
    "net_amount" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "cumulative_amount" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'مسودة',
    "submit_by" TEXT NOT NULL DEFAULT '',
    "submit_at" TEXT NOT NULL DEFAULT '',
    "approve_by" TEXT NOT NULL DEFAULT '',
    "approve_at" TEXT NOT NULL DEFAULT '',
    "paid_voucher_id" INTEGER,
    "cancel_reason" TEXT NOT NULL DEFAULT '',
    "notes" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sub_certificates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sub_certificate_lines" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "certificate_id" INTEGER NOT NULL,
    "sub_item_id" INTEGER,
    "description" TEXT NOT NULL,
    "qty" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "unit_price" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "amount" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "cumulative_qty" DECIMAL(18,3) NOT NULL DEFAULT 0,

    CONSTRAINT "sub_certificate_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sub_payment_sources" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "sub_line_id" INTEGER NOT NULL,
    "cust_line_id" INTEGER NOT NULL,

    CONSTRAINT "sub_payment_sources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contract_types" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT '',
    "default_amount" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "notes" TEXT NOT NULL DEFAULT '',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "manual_track" BOOLEAN NOT NULL DEFAULT false,
    "unit_label" TEXT NOT NULL DEFAULT '',
    "unit_price" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "pricing_mode" TEXT NOT NULL DEFAULT 'lump',
    "is_supervision" BOOLEAN NOT NULL DEFAULT false,
    "is_maintenance" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "contract_types_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "type_payment_tpl" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "contract_type_id" INTEGER NOT NULL,
    "pay_no" INTEGER NOT NULL,
    "title" TEXT NOT NULL DEFAULT '',
    "pct" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "amount_fixed" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "trigger_stage_id" INTEGER,
    "days_offset" INTEGER NOT NULL DEFAULT 0,
    "link_keyword" TEXT NOT NULL DEFAULT '',
    "trigger_kind" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "type_payment_tpl_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doc_templates" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "kind" TEXT NOT NULL,
    "contract_type_id" INTEGER,
    "name" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'مسودة',
    "content_json" TEXT NOT NULL DEFAULT '',
    "created_by" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "doc_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "type_payment_stages" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "payment_id" INTEGER NOT NULL,
    "stage_id" INTEGER NOT NULL,

    CONSTRAINT "type_payment_stages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "type_bundle_components" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "parent_type_id" INTEGER NOT NULL,
    "component_type_id" INTEGER NOT NULL,
    "qty" DECIMAL(65,30) NOT NULL DEFAULT 1,

    CONSTRAINT "type_bundle_components_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contract_components" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "contract_id" INTEGER NOT NULL,
    "comp_key" TEXT NOT NULL,
    "label" TEXT NOT NULL DEFAULT '',
    "kind" TEXT NOT NULL DEFAULT 'qty',
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "qty" DECIMAL(18,3) NOT NULL DEFAULT 1,
    "months" INTEGER NOT NULL DEFAULT 0,
    "monthly" DECIMAL(18,3) NOT NULL DEFAULT 0,

    CONSTRAINT "contract_components_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "entity_backups" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "entity_type" TEXT NOT NULL,
    "entity_id" INTEGER NOT NULL,
    "backup_data" TEXT NOT NULL,
    "created_by" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "entity_backups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workflow_stages" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "transaction_type" TEXT NOT NULL,
    "stage_name" TEXT NOT NULL,
    "stage_order" INTEGER NOT NULL DEFAULT 0,
    "color" TEXT NOT NULL DEFAULT '#3B82F6',
    "parent_id" INTEGER,
    "expected_days" INTEGER NOT NULL DEFAULT 0,
    "is_pre_contract" BOOLEAN NOT NULL DEFAULT false,
    "contract_type" TEXT NOT NULL DEFAULT '',
    "payment_pct" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "pay_kind" TEXT NOT NULL DEFAULT '',
    "is_supervision" BOOLEAN NOT NULL DEFAULT false,
    "sup_monthly" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "component_key" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "workflow_stages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contract_scope" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "contract_id" INTEGER NOT NULL,
    "template_stage_id" INTEGER NOT NULL,

    CONSTRAINT "contract_scope_pkey" PRIMARY KEY ("contract_id","template_stage_id")
);

-- CreateTable
CREATE TABLE "ref_lists" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "system" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "ref_lists_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ref_items" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "list_id" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL DEFAULT '',
    "value" DECIMAL(18,4),
    "notes" TEXT NOT NULL DEFAULT '',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "parent_id" INTEGER,

    CONSTRAINT "ref_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ref_item_stages" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "item_id" INTEGER NOT NULL,
    "stage_id" INTEGER NOT NULL,

    CONSTRAINT "ref_item_stages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ref_item_payments" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "item_id" INTEGER NOT NULL,
    "payment_id" INTEGER NOT NULL,

    CONSTRAINT "ref_item_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "settings" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "company_name" TEXT NOT NULL DEFAULT '',
    "company_address" TEXT NOT NULL DEFAULT '',
    "company_phone" TEXT NOT NULL DEFAULT '',
    "company_email" TEXT NOT NULL DEFAULT '',
    "header_title" TEXT NOT NULL DEFAULT 'نظام إدارة العقود والمحاسبة',
    "currency" TEXT NOT NULL DEFAULT 'د.ك',
    "company_license" TEXT NOT NULL DEFAULT '',
    "hr_work_start" TEXT NOT NULL DEFAULT '08:00',
    "hr_work_end" TEXT NOT NULL DEFAULT '17:00',
    "hr_grace_minutes" INTEGER NOT NULL DEFAULT 15,
    "entry_approval_mode" BOOLEAN NOT NULL DEFAULT false,
    "bank_fee_amount" DECIMAL(65,30) NOT NULL DEFAULT 0.150,
    "bank_fee_method" TEXT NOT NULL DEFAULT 'تحويل بنكي',
    "bank_fee_enabled" BOOLEAN NOT NULL DEFAULT true,
    "cashflow_enabled" BOOLEAN NOT NULL DEFAULT true,
    "opening_balance_bank" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "opening_balance_cash" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "opening_balance_date" TEXT NOT NULL DEFAULT '',
    "cash_start_date" TEXT NOT NULL DEFAULT '',
    "sub_pay_client_gate" BOOLEAN NOT NULL DEFAULT true,
    "collection_alert_days" INTEGER NOT NULL DEFAULT 30,
    "expiry_alerts" TEXT NOT NULL DEFAULT '90,60,30,7',
    "desc_prefix_receipt" TEXT NOT NULL DEFAULT '',
    "desc_prefix_supervision" TEXT NOT NULL DEFAULT '',
    "desc_prefix_transfer" TEXT NOT NULL DEFAULT '',
    "desc_prefix_custody" TEXT NOT NULL DEFAULT '',
    "desc_prefix_stage_note" TEXT NOT NULL DEFAULT '',
    "auto_backup_enabled" BOOLEAN NOT NULL DEFAULT true,
    "auto_backup_interval" INTEGER NOT NULL DEFAULT 24,
    "ui_theme" TEXT NOT NULL DEFAULT 'light',
    "ui_prefs" TEXT,
    "evm_spi_min" DECIMAL(65,30) NOT NULL DEFAULT 0.950,
    "evm_cpi_min" DECIMAL(65,30) NOT NULL DEFAULT 0.950,
    "evm_max_delay_days" INTEGER NOT NULL DEFAULT 7,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "settings_pkey" PRIMARY KEY ("company_id")
);

-- CreateTable
CREATE TABLE "payment_methods" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "fee_type" TEXT NOT NULL DEFAULT 'amount',
    "fee_value" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "payment_methods_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "accounts" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "nature" TEXT NOT NULL DEFAULT 'debit',
    "parent_id" INTEGER,
    "is_leaf" BOOLEAN NOT NULL DEFAULT true,
    "allow_posting" BOOLEAN NOT NULL DEFAULT true,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "is_system" BOOLEAN NOT NULL DEFAULT false,
    "account_role" TEXT NOT NULL DEFAULT 'standard',
    "include_in_profitability" BOOLEAN NOT NULL DEFAULT true,
    "opening_balance" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "notes" TEXT NOT NULL DEFAULT '',
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "xbrl_element" TEXT NOT NULL DEFAULT '',
    "cash_flow_kind" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bank_maps" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "bank_key" TEXT NOT NULL,
    "account_id" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bank_maps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bank_recons" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "account_id" INTEGER NOT NULL,
    "as_of" TEXT NOT NULL,
    "statement_balance" DECIMAL(18,3) NOT NULL,
    "book_balance" DECIMAL(18,3) NOT NULL,
    "bank_only_count" INTEGER NOT NULL DEFAULT 0,
    "bank_only_total" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "gl_only_count" INTEGER NOT NULL DEFAULT 0,
    "gl_only_total" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "unexplained" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "snapshot" JSONB NOT NULL DEFAULT '{}',
    "closed_by" TEXT NOT NULL DEFAULT '',
    "closed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bank_recons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fiscal_years" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "year" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fiscal_years_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fiscal_periods" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "fiscal_year_id" INTEGER NOT NULL,
    "period_date" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fiscal_periods_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fiscal_closings" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "year" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'closed',
    "closing_entry_id" INTEGER,
    "total_revenue" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "total_expense" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "net_result" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "lines_count" INTEGER NOT NULL DEFAULT 0,
    "opening_snapshot" JSONB,
    "notes" TEXT NOT NULL DEFAULT '',
    "closed_by" TEXT NOT NULL,
    "closed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reverted_at" TIMESTAMP(3),
    "revert_reason" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fiscal_closings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tax_declarations" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "year" INTEGER NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'zakat',
    "status" TEXT NOT NULL DEFAULT 'draft',
    "net_profit" DECIMAL(18,3) NOT NULL,
    "adjustments" JSONB,
    "base" DECIMAL(18,3) NOT NULL,
    "rate" DECIMAL(7,4) NOT NULL,
    "amount" DECIMAL(18,3) NOT NULL,
    "entry_id" INTEGER,
    "notes" TEXT NOT NULL DEFAULT '',
    "approved_by" TEXT NOT NULL DEFAULT '',
    "approved_at" TIMESTAMP(3),
    "cancelled_at" TIMESTAMP(3),
    "cancel_reason" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tax_declarations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "posting_rules" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "rule_key" TEXT NOT NULL,
    "label" TEXT NOT NULL DEFAULT '',
    "debit_code" TEXT NOT NULL DEFAULT '',
    "credit_code" TEXT NOT NULL DEFAULT '',
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "is_system" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "posting_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "journal_entries" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "entry_no" INTEGER NOT NULL DEFAULT 0,
    "entry_date" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'posted',
    "source_type" TEXT NOT NULL DEFAULT 'manual',
    "source_id" INTEGER,
    "reversal_of_id" INTEGER,
    "posted_at" TIMESTAMP(3),
    "posted_by" TEXT NOT NULL DEFAULT '',
    "created_by" TEXT NOT NULL DEFAULT '',
    "cancel_reason" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "journal_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "journal_lines" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "entry_id" INTEGER NOT NULL,
    "account_id" INTEGER NOT NULL,
    "debit" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "credit" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "description" TEXT NOT NULL DEFAULT '',
    "customer_id" INTEGER,
    "contract_id" INTEGER,
    "sub_contract_id" INTEGER,
    "boq_item_id" INTEGER,
    "project_id" INTEGER,
    "employee_id" INTEGER,
    "cost_center" TEXT NOT NULL DEFAULT '',
    "sort" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "journal_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contract_groups" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "group_number" TEXT NOT NULL,
    "customer_id" INTEGER NOT NULL,
    "group_name" TEXT NOT NULL,
    "notes" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'نشط',
    "created_by" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contract_groups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contract_group_items" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "group_id" INTEGER NOT NULL,
    "contract_id" INTEGER NOT NULL,

    CONSTRAINT "contract_group_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoices" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "invoice_no" INTEGER NOT NULL DEFAULT 0,
    "invoice_number" TEXT NOT NULL,
    "customer_id" INTEGER NOT NULL,
    "contract_id" INTEGER,
    "invoice_date" TEXT NOT NULL,
    "due_date" TEXT NOT NULL DEFAULT '',
    "description" TEXT NOT NULL DEFAULT '',
    "subtotal" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "discount_total" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "total" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "paid_amount" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'unpaid',
    "void_reason" TEXT NOT NULL DEFAULT '',
    "state" TEXT NOT NULL DEFAULT 'معتمد',
    "submit_by" TEXT NOT NULL DEFAULT '',
    "submit_at" TEXT NOT NULL DEFAULT '',
    "approve_by" TEXT NOT NULL DEFAULT '',
    "approve_at" TEXT NOT NULL DEFAULT '',
    "legacy" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT NOT NULL DEFAULT '',
    "entry_id" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "payment_id" INTEGER,
    "retention_rate" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "retention_amount" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "retention_released" BOOLEAN NOT NULL DEFAULT false,
    "retention_released_at" TEXT NOT NULL DEFAULT '',
    "retention_release_entry_id" INTEGER,
    "advance_recovered" DECIMAL(18,3) NOT NULL DEFAULT 0,

    CONSTRAINT "invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoice_items" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "invoice_id" INTEGER NOT NULL,
    "description" TEXT NOT NULL,
    "quantity" DECIMAL(18,3) NOT NULL DEFAULT 1,
    "unit_price" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "discount_pct" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "line_total" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "item_id" INTEGER,
    "boq_item_id" INTEGER,
    "cumulative_qty" DECIMAL(18,3) NOT NULL DEFAULT 0,

    CONSTRAINT "invoice_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoice_payment_links" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "invoice_id" INTEGER NOT NULL,
    "voucher_id" INTEGER NOT NULL,
    "amount" DECIMAL(18,3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "invoice_payment_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employees" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL DEFAULT '',
    "notes" TEXT NOT NULL DEFAULT '',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "job_number" TEXT NOT NULL DEFAULT '',
    "employee_type" TEXT NOT NULL DEFAULT 'internal',
    "department" TEXT NOT NULL DEFAULT '',
    "job_title" TEXT NOT NULL DEFAULT '',
    "civil_id" TEXT NOT NULL DEFAULT '',
    "nationality" TEXT NOT NULL DEFAULT '',
    "hire_date" TEXT NOT NULL DEFAULT '',
    "salary" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "payment_basis" TEXT NOT NULL DEFAULT 'monthly',
    "daily_rate" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "monthly_cost_rate" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "payment_method_id" INTEGER,

    CONSTRAINT "employees_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tasks" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "title" TEXT NOT NULL,
    "details" TEXT NOT NULL DEFAULT '',
    "due_at" TEXT NOT NULL,
    "remind_minutes" INTEGER NOT NULL DEFAULT 30,
    "source" TEXT NOT NULL DEFAULT 'يدوية',
    "task_type" TEXT NOT NULL DEFAULT 'تذكير',
    "status" TEXT NOT NULL DEFAULT 'مفتوحة',
    "notified_before" BOOLEAN NOT NULL DEFAULT false,
    "notified_after" BOOLEAN NOT NULL DEFAULT false,
    "done_at" TEXT NOT NULL DEFAULT '',
    "customer_id" INTEGER,
    "contract_id" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "visit_staff" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL DEFAULT '',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sort" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "visit_staff_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "visits" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "visit_date" TEXT NOT NULL,
    "hour_slot" TEXT NOT NULL,
    "staff_id" INTEGER NOT NULL,
    "customer_id" INTEGER,
    "contract_id" INTEGER,
    "note" TEXT NOT NULL DEFAULT '',
    "task_id" INTEGER,
    "created_by" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "visits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_comments" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "customer_id" INTEGER NOT NULL,
    "contract_id" INTEGER,
    "body" TEXT NOT NULL,
    "created_by" TEXT NOT NULL DEFAULT '',
    "author" TEXT NOT NULL DEFAULT '',
    "pinned" BOOLEAN NOT NULL DEFAULT false,
    "edited_at" TEXT NOT NULL DEFAULT '',
    "editor" TEXT NOT NULL DEFAULT '',
    "kind" TEXT NOT NULL DEFAULT 'عام',
    "priority" TEXT NOT NULL DEFAULT 'عادي',
    "status" TEXT NOT NULL DEFAULT 'مفتوح',
    "tags" TEXT NOT NULL DEFAULT '',
    "followup_date" TEXT NOT NULL DEFAULT '',
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,
    "deleted_at" TEXT NOT NULL DEFAULT '',
    "delete_reason" TEXT NOT NULL DEFAULT '',
    "source" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_comments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contract_attachments" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "contract_id" INTEGER NOT NULL,
    "file_name" TEXT NOT NULL,
    "stored_path" TEXT NOT NULL,
    "added_at" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "contract_attachments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "schedule_imports" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "contract_id" INTEGER NOT NULL,
    "file_name" TEXT NOT NULL,
    "revision" TEXT NOT NULL DEFAULT '',
    "data_date" TEXT NOT NULL DEFAULT '',
    "project_start" TEXT NOT NULL DEFAULT '',
    "project_finish" TEXT NOT NULL DEFAULT '',
    "activity_count" INTEGER NOT NULL DEFAULT 0,
    "work_count" INTEGER NOT NULL DEFAULT 0,
    "warnings" TEXT NOT NULL DEFAULT '',
    "imported_by" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "schedule_imports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "schedule_activities" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "import_id" INTEGER NOT NULL,
    "contract_id" INTEGER NOT NULL,
    "activity_code" TEXT NOT NULL DEFAULT '',
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'work',
    "family" TEXT NOT NULL DEFAULT '',
    "duration_days" INTEGER NOT NULL DEFAULT 0,
    "early_start" TEXT NOT NULL DEFAULT '',
    "early_finish" TEXT NOT NULL DEFAULT '',
    "late_start" TEXT NOT NULL DEFAULT '',
    "late_finish" TEXT NOT NULL DEFAULT '',
    "is_summary" BOOLEAN NOT NULL DEFAULT false,
    "group_name" TEXT NOT NULL DEFAULT '',
    "division_code" TEXT NOT NULL DEFAULT '',
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "boq_item_id" INTEGER,

    CONSTRAINT "schedule_activities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "field_executions" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "contract_id" INTEGER NOT NULL,
    "boq_item_id" INTEGER NOT NULL,
    "execution_date" TEXT NOT NULL,
    "qty" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "documented" BOOLEAN NOT NULL DEFAULT false,
    "gps_lat" TEXT NOT NULL DEFAULT '',
    "gps_lng" TEXT NOT NULL DEFAULT '',
    "attachment_id" INTEGER,
    "visit_id" INTEGER,
    "note" TEXT NOT NULL DEFAULT '',
    "created_by" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "field_executions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gateway_profiles" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "bank_account" TEXT NOT NULL DEFAULT '',
    "methods" TEXT NOT NULL DEFAULT 'KNET',
    "lag_days" INTEGER NOT NULL DEFAULT 1,
    "fee_fixed" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "tolerance" DECIMAL(65,30) NOT NULL DEFAULT 0.005,
    "late_days" INTEGER NOT NULL DEFAULT 3,
    "is_active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "gateway_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gateway_ops" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "gateway" TEXT NOT NULL DEFAULT '',
    "op_date" TEXT NOT NULL DEFAULT '',
    "phone" TEXT NOT NULL DEFAULT '',
    "amount" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "ref" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT '',
    "receipt_no" TEXT NOT NULL DEFAULT '',
    "customer" TEXT NOT NULL DEFAULT '',
    "batch" TEXT NOT NULL DEFAULT '',
    "paid_transfer_id" INTEGER,
    "classified_manual" BOOLEAN NOT NULL DEFAULT false,
    "distributed" BOOLEAN NOT NULL DEFAULT false,
    "distributed_at" TEXT NOT NULL DEFAULT '',
    "gw_paid" INTEGER,
    "gw_paid_date" TEXT NOT NULL DEFAULT '',
    "gw_token" TEXT NOT NULL DEFAULT '',
    "effective_date" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "gateway_ops_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bank_lines" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "bank_account" TEXT NOT NULL DEFAULT '',
    "cdate" TEXT NOT NULL,
    "amount" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "descr" TEXT NOT NULL DEFAULT '',
    "batch" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bank_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "other_company_transfers" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "tdate" TEXT NOT NULL,
    "amount" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "ref" TEXT NOT NULL DEFAULT '',
    "notes" TEXT NOT NULL DEFAULT '',
    "method" TEXT NOT NULL DEFAULT '',
    "voucher_id" INTEGER NOT NULL DEFAULT 0,
    "voucher_number" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "other_company_transfers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transfer_op_allocs" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "transfer_id" INTEGER NOT NULL DEFAULT 0,
    "op_id" INTEGER NOT NULL DEFAULT 0,
    "amount" DECIMAL(65,30) NOT NULL DEFAULT 0,

    CONSTRAINT "transfer_op_allocs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "other_company_opening" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" INTEGER NOT NULL DEFAULT 1,
    "amount" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "note" TEXT NOT NULL DEFAULT '',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "other_company_opening_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gateway_fee_vouchers" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "op_id" INTEGER NOT NULL,
    "voucher_id" INTEGER NOT NULL,
    "transfer_id" INTEGER NOT NULL DEFAULT 0,
    "fee" DECIMAL(65,30) NOT NULL,

    CONSTRAINT "gateway_fee_vouchers_pkey" PRIMARY KEY ("op_id")
);

-- CreateTable
CREATE TABLE "match_aliases" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "file_phone" TEXT NOT NULL DEFAULT '',
    "file_name" TEXT NOT NULL DEFAULT '',
    "customer_id" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "match_aliases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contract_events" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "contract_id" INTEGER NOT NULL,
    "event_time" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "event_type" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "username" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "contract_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "form_categories" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "sort" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "form_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "form_templates" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "base_name" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "description" TEXT NOT NULL DEFAULT '',
    "category_id" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'مسودة',
    "pdf_path" TEXT NOT NULL DEFAULT '',
    "pages_count" INTEGER NOT NULL DEFAULT 1,
    "print_identity" TEXT NOT NULL DEFAULT 'none',
    "source_type" TEXT NOT NULL DEFAULT 'word',
    "word_path" TEXT NOT NULL DEFAULT '',
    "created_by" TEXT NOT NULL DEFAULT '',
    "updated_by" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "form_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "form_fields" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "template_id" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "field_type" TEXT NOT NULL DEFAULT 'text',
    "page" INTEGER NOT NULL DEFAULT 1,
    "x" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "y" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "w" DOUBLE PRECISION NOT NULL DEFAULT 120,
    "h" DOUBLE PRECISION NOT NULL DEFAULT 18,
    "source_type" TEXT NOT NULL DEFAULT 'manual',
    "source_entity" TEXT NOT NULL DEFAULT '',
    "source_key" TEXT NOT NULL DEFAULT '',
    "context" TEXT NOT NULL DEFAULT '',
    "default_value" TEXT NOT NULL DEFAULT '',
    "options" TEXT NOT NULL DEFAULT '',
    "required" BOOLEAN NOT NULL DEFAULT false,
    "align" TEXT NOT NULL DEFAULT 'right',
    "sort" INTEGER NOT NULL DEFAULT 0,
    "continues_field_id" INTEGER,
    "placeholder" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "form_fields_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "form_documents" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "template_id" INTEGER NOT NULL,
    "template_version" INTEGER NOT NULL DEFAULT 1,
    "title" TEXT NOT NULL DEFAULT '',
    "doc_number" TEXT NOT NULL DEFAULT '',
    "values_json" TEXT NOT NULL DEFAULT '{}',
    "pdf_path" TEXT NOT NULL DEFAULT '',
    "word_path" TEXT NOT NULL DEFAULT '',
    "customer_id" INTEGER,
    "contract_id" INTEGER,
    "created_by" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "form_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stage_notes" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "txType" TEXT NOT NULL DEFAULT 'contract',
    "txId" INTEGER NOT NULL,
    "contract_id" INTEGER,
    "stage_name" TEXT NOT NULL DEFAULT '',
    "note" TEXT NOT NULL,
    "author" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stage_notes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dismissed_alerts" (
    "user_id" INTEGER NOT NULL,
    "alert_key" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "dismissed_alerts_pkey" PRIMARY KEY ("user_id","alert_key")
);

-- CreateTable
CREATE TABLE "tx_messages" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "contract_id" INTEGER NOT NULL,
    "username" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tx_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "plans" (
    "id" SERIAL NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "duration_days" INTEGER NOT NULL DEFAULT 365,
    "max_users" INTEGER NOT NULL DEFAULT 3,
    "max_divisions" INTEGER NOT NULL DEFAULT 1,
    "price_monthly" DECIMAL(10,3) NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscriptions" (
    "id" SERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "plan_id" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'trial',
    "starts_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ends_at" TIMESTAMP(3),
    "notes" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "registration_requests" (
    "id" SERIAL NOT NULL,
    "company_name" TEXT NOT NULL,
    "short_name" TEXT NOT NULL DEFAULT '',
    "contact_name" TEXT NOT NULL,
    "phone" TEXT NOT NULL DEFAULT '',
    "email" TEXT NOT NULL DEFAULT '',
    "activity" TEXT NOT NULL DEFAULT '',
    "activity_type" TEXT NOT NULL DEFAULT '',
    "requested_username" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "salt" TEXT NOT NULL,
    "admin_full_name" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'pending',
    "rejection_reason" TEXT NOT NULL DEFAULT '',
    "created_company_id" INTEGER,
    "processed_by" TEXT NOT NULL DEFAULT '',
    "processed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "modules" TEXT NOT NULL DEFAULT '[]',

    CONSTRAINT "registration_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "company_modules" (
    "id" SERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "code" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "enabled_by" TEXT NOT NULL DEFAULT '',
    "notes" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "company_modules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "divisions" (
    "id" SERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "code" TEXT NOT NULL DEFAULT '',
    "name" TEXT NOT NULL,
    "module_code" TEXT NOT NULL DEFAULT '',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "divisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "engineers" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "job_title" TEXT NOT NULL DEFAULT '',
    "specialty" TEXT NOT NULL DEFAULT '',
    "civil_id" TEXT NOT NULL DEFAULT '',
    "nationality" TEXT NOT NULL DEFAULT '',
    "phone" TEXT NOT NULL DEFAULT '',
    "email" TEXT NOT NULL DEFAULT '',
    "license_no" TEXT NOT NULL DEFAULT '',
    "license_expiry" TEXT NOT NULL DEFAULT '',
    "hire_date" TEXT NOT NULL DEFAULT '',
    "base_salary" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'نشط',
    "notes" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "engineers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "engineer_assignments" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "engineer_id" INTEGER NOT NULL,
    "consulting_project_id" INTEGER NOT NULL,
    "role" TEXT NOT NULL DEFAULT '',
    "allocation_pct" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "start_date" TEXT NOT NULL DEFAULT '',
    "end_date" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'سارية',
    "notes" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "engineer_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "engineer_timesheets" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "engineer_id" INTEGER NOT NULL,
    "consulting_project_id" INTEGER,
    "work_date" TEXT NOT NULL,
    "hours" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "activity" TEXT NOT NULL DEFAULT '',
    "notes" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "engineer_timesheets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "engineer_leaves" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "engineer_id" INTEGER NOT NULL,
    "leave_type" TEXT NOT NULL,
    "start_date" TEXT NOT NULL,
    "end_date" TEXT NOT NULL,
    "days" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'معلقة',
    "reason" TEXT NOT NULL DEFAULT '',
    "decision_by" TEXT NOT NULL DEFAULT '',
    "decision_at" TEXT NOT NULL DEFAULT '',
    "decision_note" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "engineer_leaves_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "engineer_appointments" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "engineer_id" INTEGER NOT NULL,
    "appointment_date" TEXT NOT NULL,
    "hour_slot" TEXT NOT NULL,
    "customer_id" INTEGER,
    "note" TEXT NOT NULL DEFAULT '',
    "created_by" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "engineer_appointments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "consulting_revisions" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "consulting_project_id" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "rev_no" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'بانتظار مراجعة',
    "engineer_id" INTEGER,
    "submitted_at" TEXT NOT NULL DEFAULT '',
    "decided_at" TEXT NOT NULL DEFAULT '',
    "decided_by" TEXT NOT NULL DEFAULT '',
    "decision_note" TEXT NOT NULL DEFAULT '',
    "notes" TEXT NOT NULL DEFAULT '',
    "created_by" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "consulting_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "consulting_projects" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "project_number" TEXT NOT NULL,
    "customer_id" INTEGER,
    "name" TEXT NOT NULL,
    "service_type" TEXT NOT NULL DEFAULT '',
    "fee" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'قيد التنفيذ',
    "start_date" TEXT NOT NULL DEFAULT '',
    "end_date" TEXT NOT NULL DEFAULT '',
    "notes" TEXT NOT NULL DEFAULT '',
    "created_by" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "consulting_projects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_attendance" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "employee_id" INTEGER NOT NULL,
    "work_date" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'present',
    "check_in" TEXT NOT NULL DEFAULT '',
    "check_out" TEXT NOT NULL DEFAULT '',
    "late_minutes" INTEGER NOT NULL DEFAULT 0,
    "early_leave_minutes" INTEGER NOT NULL DEFAULT 0,
    "source" TEXT NOT NULL DEFAULT 'manual',
    "note" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "employee_attendance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_leaves" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "employee_id" INTEGER NOT NULL,
    "leave_type" TEXT NOT NULL,
    "start_date" TEXT NOT NULL,
    "end_date" TEXT NOT NULL,
    "days" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'معلقة',
    "sick_tier" INTEGER,
    "decision_by" TEXT NOT NULL DEFAULT '',
    "decision_at" TEXT NOT NULL DEFAULT '',
    "decision_note" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "employee_leaves_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_permissions" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "employee_id" INTEGER NOT NULL,
    "perm_date" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "minutes" INTEGER NOT NULL DEFAULT 0,
    "reason" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'معلقة',
    "decision_by" TEXT NOT NULL DEFAULT '',
    "decision_at" TEXT NOT NULL DEFAULT '',
    "decision_note" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "employee_permissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_batches" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "batch_no" INTEGER NOT NULL DEFAULT 0,
    "month" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "gross_total" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "deduction_total" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "advance_total" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "net_total" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "journal_entry_id" INTEGER,
    "provision_entry_id" INTEGER,
    "payment_voucher_id" INTEGER,
    "generated_by" TEXT NOT NULL DEFAULT '',
    "generated_at" TIMESTAMP(3),
    "approved_by" TEXT NOT NULL DEFAULT '',
    "approved_at" TIMESTAMP(3),
    "paid_at" TIMESTAMP(3),
    "cancelled_at" TIMESTAMP(3),
    "cancel_reason" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payroll_batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_records" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "batch_id" INTEGER NOT NULL,
    "employee_id" INTEGER NOT NULL,
    "snap_name" TEXT NOT NULL,
    "snap_job_title" TEXT NOT NULL DEFAULT '',
    "snap_payment_basis" TEXT NOT NULL DEFAULT 'monthly',
    "presentDays" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "absenceDays" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "snap_sick_days" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "snap_late_minutes" INTEGER NOT NULL DEFAULT 0,
    "base_amount" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "absence_deduction" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "sick_deduction" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "late_deduction" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "advance_deduction" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "net_amount" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "deduction_voucher_id" INTEGER,

    CONSTRAINT "payroll_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_terminations" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "employee_id" INTEGER NOT NULL,
    "end_date" TEXT NOT NULL,
    "scenario" TEXT NOT NULL,
    "service_years" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "wage_at_end" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "eos_amount" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "leave_encashment" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "total" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'محسوبة',
    "entry_id" INTEGER,
    "decided_by" TEXT NOT NULL DEFAULT '',
    "decided_at" TEXT NOT NULL DEFAULT '',
    "notes" TEXT NOT NULL DEFAULT '',
    "cancel_reason" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "employee_terminations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_audit_logs" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "employee_id" INTEGER NOT NULL,
    "field" TEXT NOT NULL,
    "field_label" TEXT NOT NULL,
    "old_value" TEXT NOT NULL DEFAULT '',
    "new_value" TEXT NOT NULL DEFAULT '',
    "edited_by" TEXT NOT NULL,
    "edited_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "employee_audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "work_teams" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "notes" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "work_teams_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "work_team_members" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "team_id" INTEGER NOT NULL,
    "employee_id" INTEGER NOT NULL,

    CONSTRAINT "work_team_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_assignments" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "employee_id" INTEGER NOT NULL,
    "contract_id" INTEGER NOT NULL,
    "role" TEXT NOT NULL DEFAULT '',
    "allocation_pct" DECIMAL(65,30) NOT NULL DEFAULT 100,
    "start_date" TEXT NOT NULL DEFAULT '',
    "end_date" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'سارية',
    "notes" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "employee_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "labor_allocations" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "batch_id" INTEGER NOT NULL,
    "employee_id" INTEGER NOT NULL,
    "contract_id" INTEGER NOT NULL,
    "share_percent" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "snap_monthly_rate" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "amount" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "note" TEXT NOT NULL DEFAULT '',
    "created_by" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "labor_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "warehouses" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "location" TEXT NOT NULL DEFAULT '',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "notes" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "warehouses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_items" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "unit" TEXT NOT NULL DEFAULT '',
    "category" TEXT NOT NULL DEFAULT '',
    "min_qty" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "notes" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_docs" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "doc_number" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "entry_source" TEXT NOT NULL DEFAULT '',
    "vdate" TEXT NOT NULL,
    "warehouse_id" INTEGER NOT NULL,
    "target_warehouse_id" INTEGER,
    "contract_id" INTEGER,
    "party" TEXT NOT NULL DEFAULT '',
    "pay_account_id" INTEGER,
    "pay_account_name" TEXT NOT NULL DEFAULT '',
    "journal_entry_id" INTEGER,
    "sale_invoice_id" INTEGER,
    "purchase_order_id" INTEGER,
    "total_amount" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'posted',
    "cancel_reason" TEXT NOT NULL DEFAULT '',
    "cancelled_at" TIMESTAMP(3),
    "notes" TEXT NOT NULL DEFAULT '',
    "created_by" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_docs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_doc_lines" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "doc_id" INTEGER NOT NULL,
    "item_id" INTEGER NOT NULL,
    "boq_item_id" INTEGER,
    "qty" DECIMAL(18,3) NOT NULL,
    "counted_qty" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "snap_unit_cost" DECIMAL(18,3) NOT NULL,
    "amount" DECIMAL(18,3) NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_doc_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "maintenance_plans" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "contract_id" INTEGER NOT NULL,
    "name" TEXT NOT NULL DEFAULT '',
    "interval_months" INTEGER NOT NULL,
    "occurrences_count" INTEGER NOT NULL,
    "start_date" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "notes" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "maintenance_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "maintenance_occurrences" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "plan_id" INTEGER NOT NULL,
    "due_date" TEXT NOT NULL,
    "skipped" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "maintenance_occurrences_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "work_orders" (
    "company_id" INTEGER NOT NULL DEFAULT 1,
    "id" SERIAL NOT NULL,
    "doc_number" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "contract_id" INTEGER NOT NULL,
    "occurrence_id" INTEGER,
    "technician_id" INTEGER,
    "scheduled_date" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'مفتوحة',
    "completed_at" TEXT NOT NULL DEFAULT '',
    "completed_note" TEXT NOT NULL DEFAULT '',
    "cancel_reason" TEXT NOT NULL DEFAULT '',
    "cancelled_at" TEXT NOT NULL DEFAULT '',
    "invoice_id" INTEGER,
    "materials_doc_id" INTEGER,
    "notes" TEXT NOT NULL DEFAULT '',
    "created_by" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "work_orders_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_username_key" ON "users"("username");

-- CreateIndex
CREATE UNIQUE INDEX "transaction_participants_transaction_type_transaction_id_us_key" ON "transaction_participants"("transaction_type", "transaction_id", "user_id");

-- CreateIndex
CREATE INDEX "notifications_user_id_is_read_idx" ON "notifications"("user_id", "is_read");

-- CreateIndex
CREATE INDEX "stage_moves_transaction_type_transaction_id_idx" ON "stage_moves"("transaction_type", "transaction_id");

-- CreateIndex
CREATE UNIQUE INDEX "login_attempts_attempt_key_key" ON "login_attempts"("attempt_key");

-- CreateIndex
CREATE UNIQUE INDEX "customers_company_id_customer_code_key" ON "customers"("company_id", "customer_code");

-- CreateIndex
CREATE INDEX "contracts_customer_id_status_idx" ON "contracts"("customer_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "contracts_company_id_contract_number_key" ON "contracts"("company_id", "contract_number");

-- CreateIndex
CREATE INDEX "contract_stages_contract_id_idx" ON "contract_stages"("contract_id");

-- CreateIndex
CREATE INDEX "boq_item_stages_stage_id_idx" ON "boq_item_stages"("stage_id");

-- CreateIndex
CREATE UNIQUE INDEX "boq_item_stages_boq_item_id_stage_id_key" ON "boq_item_stages"("boq_item_id", "stage_id");

-- CreateIndex
CREATE INDEX "boq_items_contract_id_idx" ON "boq_items"("contract_id");

-- CreateIndex
CREATE INDEX "boq_docs_company_id_idx" ON "boq_docs"("company_id");

-- CreateIndex
CREATE INDEX "boq_doc_items_doc_id_idx" ON "boq_doc_items"("doc_id");

-- CreateIndex
CREATE INDEX "payment_plan_contract_id_due_date_sort_order_idx" ON "payment_plan"("contract_id", "due_date", "sort_order");

-- CreateIndex
CREATE INDEX "vouchers_vtype_cancelled_vdate_idx" ON "vouchers"("vtype", "cancelled", "vdate");

-- CreateIndex
CREATE INDEX "vouchers_contract_id_idx" ON "vouchers"("contract_id");

-- CreateIndex
CREATE INDEX "vouchers_party_type_party_id_vtype_cancelled_idx" ON "vouchers"("party_type", "party_id", "vtype", "cancelled");

-- CreateIndex
CREATE INDEX "vouchers_custody_account_id_expense_group_ref_idx" ON "vouchers"("custody_account_id", "expense_group_ref");

-- CreateIndex
CREATE INDEX "vouchers_advance_employee_id_idx" ON "vouchers"("advance_employee_id");

-- CreateIndex
CREATE UNIQUE INDEX "vouchers_company_id_voucher_number_key" ON "vouchers"("company_id", "voucher_number");

-- CreateIndex
CREATE INDEX "projects_customer_id_idx" ON "projects"("customer_id");

-- CreateIndex
CREATE INDEX "quotations_customer_id_idx" ON "quotations"("customer_id");

-- CreateIndex
CREATE INDEX "quotations_status_idx" ON "quotations"("status");

-- CreateIndex
CREATE UNIQUE INDEX "quotations_company_id_quotation_number_key" ON "quotations"("company_id", "quotation_number");

-- CreateIndex
CREATE INDEX "quotation_items_quotation_id_idx" ON "quotation_items"("quotation_id");

-- CreateIndex
CREATE INDEX "opportunities_company_id_stage_idx" ON "opportunities"("company_id", "stage");

-- CreateIndex
CREATE INDEX "opportunities_customer_id_idx" ON "opportunities"("customer_id");

-- CreateIndex
CREATE UNIQUE INDEX "opportunities_company_id_opportunity_number_key" ON "opportunities"("company_id", "opportunity_number");

-- CreateIndex
CREATE UNIQUE INDEX "customer_portal_tokens_token_hash_key" ON "customer_portal_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "customer_portal_tokens_customer_id_idx" ON "customer_portal_tokens"("customer_id");

-- CreateIndex
CREATE UNIQUE INDEX "contract_signatures_token_hash_key" ON "contract_signatures"("token_hash");

-- CreateIndex
CREATE INDEX "contract_signatures_contract_id_idx" ON "contract_signatures"("contract_id");

-- CreateIndex
CREATE UNIQUE INDEX "suppliers_company_id_supplier_code_key" ON "suppliers"("company_id", "supplier_code");

-- CreateIndex
CREATE UNIQUE INDEX "suppliers_company_id_name_key" ON "suppliers"("company_id", "name");

-- CreateIndex
CREATE INDEX "purchase_orders_supplier_id_idx" ON "purchase_orders"("supplier_id");

-- CreateIndex
CREATE INDEX "purchase_orders_company_id_status_idx" ON "purchase_orders"("company_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_orders_company_id_po_number_key" ON "purchase_orders"("company_id", "po_number");

-- CreateIndex
CREATE INDEX "purchase_order_items_po_id_idx" ON "purchase_order_items"("po_id");

-- CreateIndex
CREATE INDEX "purchase_order_items_item_id_idx" ON "purchase_order_items"("item_id");

-- CreateIndex
CREATE INDEX "voucher_payment_links_line_id_idx" ON "voucher_payment_links"("line_id");

-- CreateIndex
CREATE UNIQUE INDEX "voucher_payment_links_voucher_id_line_id_key" ON "voucher_payment_links"("voucher_id", "line_id");

-- CreateIndex
CREATE INDEX "addendums_contract_id_status_idx" ON "addendums"("contract_id", "status");

-- CreateIndex
CREATE INDEX "addendum_items_addendum_id_idx" ON "addendum_items"("addendum_id");

-- CreateIndex
CREATE INDEX "claims_contract_id_idx" ON "claims"("contract_id");

-- CreateIndex
CREATE INDEX "claims_direction_status_idx" ON "claims"("direction", "status");

-- CreateIndex
CREATE UNIQUE INDEX "claims_company_id_claim_number_key" ON "claims"("company_id", "claim_number");

-- CreateIndex
CREATE UNIQUE INDEX "subcontractors_company_id_sub_code_key" ON "subcontractors"("company_id", "sub_code");

-- CreateIndex
CREATE INDEX "sub_contracts_contract_id_idx" ON "sub_contracts"("contract_id");

-- CreateIndex
CREATE INDEX "sub_contract_items_sub_contract_id_idx" ON "sub_contract_items"("sub_contract_id");

-- CreateIndex
CREATE INDEX "sub_payment_plan_sub_contract_id_idx" ON "sub_payment_plan"("sub_contract_id");

-- CreateIndex
CREATE INDEX "sub_certificates_company_id_status_idx" ON "sub_certificates"("company_id", "status");

-- CreateIndex
CREATE INDEX "sub_certificates_sub_contract_id_status_idx" ON "sub_certificates"("sub_contract_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "sub_certificates_sub_contract_id_cert_no_key" ON "sub_certificates"("sub_contract_id", "cert_no");

-- CreateIndex
CREATE INDEX "sub_certificate_lines_certificate_id_idx" ON "sub_certificate_lines"("certificate_id");

-- CreateIndex
CREATE INDEX "sub_certificate_lines_sub_item_id_idx" ON "sub_certificate_lines"("sub_item_id");

-- CreateIndex
CREATE UNIQUE INDEX "sub_payment_sources_sub_line_id_cust_line_id_key" ON "sub_payment_sources"("sub_line_id", "cust_line_id");

-- CreateIndex
CREATE UNIQUE INDEX "contract_types_company_id_name_key" ON "contract_types"("company_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "type_payment_tpl_contract_type_id_pay_no_key" ON "type_payment_tpl"("contract_type_id", "pay_no");

-- CreateIndex
CREATE INDEX "doc_templates_company_id_idx" ON "doc_templates"("company_id");

-- CreateIndex
CREATE INDEX "doc_templates_kind_idx" ON "doc_templates"("kind");

-- CreateIndex
CREATE INDEX "doc_templates_contract_type_id_idx" ON "doc_templates"("contract_type_id");

-- CreateIndex
CREATE UNIQUE INDEX "type_payment_stages_stage_id_key" ON "type_payment_stages"("stage_id");

-- CreateIndex
CREATE INDEX "type_bundle_components_parent_type_id_idx" ON "type_bundle_components"("parent_type_id");

-- CreateIndex
CREATE UNIQUE INDEX "contract_components_contract_id_comp_key_key" ON "contract_components"("contract_id", "comp_key");

-- CreateIndex
CREATE INDEX "entity_backups_entity_type_entity_id_idx" ON "entity_backups"("entity_type", "entity_id");

-- CreateIndex
CREATE UNIQUE INDEX "workflow_stages_company_id_transaction_type_contract_type_s_key" ON "workflow_stages"("company_id", "transaction_type", "contract_type", "stage_name");

-- CreateIndex
CREATE UNIQUE INDEX "ref_lists_company_id_key_key" ON "ref_lists"("company_id", "key");

-- CreateIndex
CREATE INDEX "ref_items_parent_id_idx" ON "ref_items"("parent_id");

-- CreateIndex
CREATE UNIQUE INDEX "ref_items_list_id_name_key" ON "ref_items"("list_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "ref_item_stages_item_id_stage_id_key" ON "ref_item_stages"("item_id", "stage_id");

-- CreateIndex
CREATE UNIQUE INDEX "ref_item_payments_item_id_payment_id_key" ON "ref_item_payments"("item_id", "payment_id");

-- CreateIndex
CREATE UNIQUE INDEX "payment_methods_company_id_name_key" ON "payment_methods"("company_id", "name");

-- CreateIndex
CREATE INDEX "accounts_company_id_type_idx" ON "accounts"("company_id", "type");

-- CreateIndex
CREATE UNIQUE INDEX "accounts_company_id_code_key" ON "accounts"("company_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "bank_maps_company_id_bank_key_key" ON "bank_maps"("company_id", "bank_key");

-- CreateIndex
CREATE UNIQUE INDEX "bank_recons_company_id_account_id_as_of_key" ON "bank_recons"("company_id", "account_id", "as_of");

-- CreateIndex
CREATE UNIQUE INDEX "fiscal_years_company_id_year_key" ON "fiscal_years"("company_id", "year");

-- CreateIndex
CREATE INDEX "fiscal_periods_company_id_period_date_idx" ON "fiscal_periods"("company_id", "period_date");

-- CreateIndex
CREATE UNIQUE INDEX "fiscal_periods_fiscal_year_id_period_date_key" ON "fiscal_periods"("fiscal_year_id", "period_date");

-- CreateIndex
CREATE UNIQUE INDEX "fiscal_closings_closing_entry_id_key" ON "fiscal_closings"("closing_entry_id");

-- CreateIndex
CREATE INDEX "fiscal_closings_company_id_status_idx" ON "fiscal_closings"("company_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "fiscal_closings_company_id_year_key" ON "fiscal_closings"("company_id", "year");

-- CreateIndex
CREATE INDEX "tax_declarations_company_id_year_idx" ON "tax_declarations"("company_id", "year");

-- CreateIndex
CREATE INDEX "tax_declarations_company_id_status_idx" ON "tax_declarations"("company_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "posting_rules_company_id_rule_key_key" ON "posting_rules"("company_id", "rule_key");

-- CreateIndex
CREATE INDEX "journal_entries_entry_date_idx" ON "journal_entries"("entry_date");

-- CreateIndex
CREATE INDEX "journal_entries_status_idx" ON "journal_entries"("status");

-- CreateIndex
CREATE INDEX "journal_entries_source_type_source_id_idx" ON "journal_entries"("source_type", "source_id");

-- CreateIndex
CREATE UNIQUE INDEX "journal_entries_company_id_entry_no_key" ON "journal_entries"("company_id", "entry_no");

-- CreateIndex
CREATE INDEX "journal_lines_entry_id_idx" ON "journal_lines"("entry_id");

-- CreateIndex
CREATE INDEX "journal_lines_account_id_idx" ON "journal_lines"("account_id");

-- CreateIndex
CREATE INDEX "journal_lines_contract_id_idx" ON "journal_lines"("contract_id");

-- CreateIndex
CREATE UNIQUE INDEX "contract_groups_company_id_group_number_key" ON "contract_groups"("company_id", "group_number");

-- CreateIndex
CREATE UNIQUE INDEX "contract_group_items_group_id_contract_id_key" ON "contract_group_items"("group_id", "contract_id");

-- CreateIndex
CREATE INDEX "invoices_customer_id_idx" ON "invoices"("customer_id");

-- CreateIndex
CREATE INDEX "invoices_contract_id_idx" ON "invoices"("contract_id");

-- CreateIndex
CREATE INDEX "invoices_status_idx" ON "invoices"("status");

-- CreateIndex
CREATE INDEX "invoices_state_idx" ON "invoices"("state");

-- CreateIndex
CREATE INDEX "invoices_payment_id_idx" ON "invoices"("payment_id");

-- CreateIndex
CREATE UNIQUE INDEX "invoices_company_id_invoice_no_key" ON "invoices"("company_id", "invoice_no");

-- CreateIndex
CREATE UNIQUE INDEX "invoices_company_id_invoice_number_key" ON "invoices"("company_id", "invoice_number");

-- CreateIndex
CREATE INDEX "invoice_items_invoice_id_idx" ON "invoice_items"("invoice_id");

-- CreateIndex
CREATE INDEX "invoice_items_item_id_idx" ON "invoice_items"("item_id");

-- CreateIndex
CREATE INDEX "invoice_items_boq_item_id_idx" ON "invoice_items"("boq_item_id");

-- CreateIndex
CREATE INDEX "invoice_payment_links_invoice_id_idx" ON "invoice_payment_links"("invoice_id");

-- CreateIndex
CREATE UNIQUE INDEX "invoice_payment_links_voucher_id_invoice_id_key" ON "invoice_payment_links"("voucher_id", "invoice_id");

-- CreateIndex
CREATE INDEX "employees_company_id_active_idx" ON "employees"("company_id", "active");

-- CreateIndex
CREATE UNIQUE INDEX "employees_company_id_name_key" ON "employees"("company_id", "name");

-- CreateIndex
CREATE INDEX "tasks_status_due_at_idx" ON "tasks"("status", "due_at");

-- CreateIndex
CREATE INDEX "visits_contract_id_visit_date_idx" ON "visits"("contract_id", "visit_date");

-- CreateIndex
CREATE UNIQUE INDEX "visits_visit_date_hour_slot_staff_id_key" ON "visits"("visit_date", "hour_slot", "staff_id");

-- CreateIndex
CREATE INDEX "customer_comments_customer_id_is_deleted_pinned_idx" ON "customer_comments"("customer_id", "is_deleted", "pinned");

-- CreateIndex
CREATE INDEX "schedule_imports_contract_id_idx" ON "schedule_imports"("contract_id");

-- CreateIndex
CREATE INDEX "schedule_activities_import_id_idx" ON "schedule_activities"("import_id");

-- CreateIndex
CREATE INDEX "schedule_activities_contract_id_division_code_idx" ON "schedule_activities"("contract_id", "division_code");

-- CreateIndex
CREATE INDEX "schedule_activities_boq_item_id_idx" ON "schedule_activities"("boq_item_id");

-- CreateIndex
CREATE INDEX "field_executions_contract_id_idx" ON "field_executions"("contract_id");

-- CreateIndex
CREATE INDEX "field_executions_boq_item_id_execution_date_idx" ON "field_executions"("boq_item_id", "execution_date");

-- CreateIndex
CREATE INDEX "field_executions_visit_id_idx" ON "field_executions"("visit_id");

-- CreateIndex
CREATE UNIQUE INDEX "gateway_profiles_company_id_name_key" ON "gateway_profiles"("company_id", "name");

-- CreateIndex
CREATE INDEX "gateway_ops_gateway_distributed_status_idx" ON "gateway_ops"("gateway", "distributed", "status");

-- CreateIndex
CREATE UNIQUE INDEX "gateway_ops_company_id_gateway_op_date_phone_amount_ref_key" ON "gateway_ops"("company_id", "gateway", "op_date", "phone", "amount", "ref");

-- CreateIndex
CREATE UNIQUE INDEX "bank_lines_company_id_bank_account_cdate_amount_descr_key" ON "bank_lines"("company_id", "bank_account", "cdate", "amount", "descr");

-- CreateIndex
CREATE INDEX "transfer_op_allocs_op_id_idx" ON "transfer_op_allocs"("op_id");

-- CreateIndex
CREATE INDEX "transfer_op_allocs_transfer_id_idx" ON "transfer_op_allocs"("transfer_id");

-- CreateIndex
CREATE UNIQUE INDEX "match_aliases_company_id_file_phone_file_name_key" ON "match_aliases"("company_id", "file_phone", "file_name");

-- CreateIndex
CREATE INDEX "contract_events_contract_id_idx" ON "contract_events"("contract_id");

-- CreateIndex
CREATE UNIQUE INDEX "form_categories_company_id_name_key" ON "form_categories"("company_id", "name");

-- CreateIndex
CREATE INDEX "form_fields_template_id_idx" ON "form_fields"("template_id");

-- CreateIndex
CREATE INDEX "stage_notes_txType_txId_idx" ON "stage_notes"("txType", "txId");

-- CreateIndex
CREATE INDEX "tx_messages_contract_id_idx" ON "tx_messages"("contract_id");

-- CreateIndex
CREATE UNIQUE INDEX "plans_code_key" ON "plans"("code");

-- CreateIndex
CREATE UNIQUE INDEX "subscriptions_company_id_key" ON "subscriptions"("company_id");

-- CreateIndex
CREATE INDEX "subscriptions_status_idx" ON "subscriptions"("status");

-- CreateIndex
CREATE INDEX "registration_requests_status_created_at_idx" ON "registration_requests"("status", "created_at");

-- CreateIndex
CREATE INDEX "company_modules_code_idx" ON "company_modules"("code");

-- CreateIndex
CREATE UNIQUE INDEX "company_modules_company_id_code_key" ON "company_modules"("company_id", "code");

-- CreateIndex
CREATE INDEX "divisions_company_id_idx" ON "divisions"("company_id");

-- CreateIndex
CREATE UNIQUE INDEX "divisions_company_id_code_key" ON "divisions"("company_id", "code");

-- CreateIndex
CREATE INDEX "engineers_status_idx" ON "engineers"("status");

-- CreateIndex
CREATE INDEX "engineer_assignments_engineer_id_idx" ON "engineer_assignments"("engineer_id");

-- CreateIndex
CREATE INDEX "engineer_assignments_consulting_project_id_idx" ON "engineer_assignments"("consulting_project_id");

-- CreateIndex
CREATE INDEX "engineer_timesheets_engineer_id_work_date_idx" ON "engineer_timesheets"("engineer_id", "work_date");

-- CreateIndex
CREATE INDEX "engineer_timesheets_consulting_project_id_idx" ON "engineer_timesheets"("consulting_project_id");

-- CreateIndex
CREATE INDEX "engineer_leaves_engineer_id_status_idx" ON "engineer_leaves"("engineer_id", "status");

-- CreateIndex
CREATE INDEX "engineer_appointments_engineer_id_appointment_date_idx" ON "engineer_appointments"("engineer_id", "appointment_date");

-- CreateIndex
CREATE UNIQUE INDEX "engineer_appointments_appointment_date_hour_slot_engineer_i_key" ON "engineer_appointments"("appointment_date", "hour_slot", "engineer_id");

-- CreateIndex
CREATE INDEX "consulting_revisions_consulting_project_id_idx" ON "consulting_revisions"("consulting_project_id");

-- CreateIndex
CREATE INDEX "consulting_revisions_status_idx" ON "consulting_revisions"("status");

-- CreateIndex
CREATE INDEX "consulting_projects_status_idx" ON "consulting_projects"("status");

-- CreateIndex
CREATE INDEX "consulting_projects_customer_id_idx" ON "consulting_projects"("customer_id");

-- CreateIndex
CREATE UNIQUE INDEX "consulting_projects_company_id_project_number_key" ON "consulting_projects"("company_id", "project_number");

-- CreateIndex
CREATE INDEX "employee_attendance_work_date_idx" ON "employee_attendance"("work_date");

-- CreateIndex
CREATE UNIQUE INDEX "employee_attendance_company_id_employee_id_work_date_key" ON "employee_attendance"("company_id", "employee_id", "work_date");

-- CreateIndex
CREATE INDEX "employee_leaves_employee_id_status_idx" ON "employee_leaves"("employee_id", "status");

-- CreateIndex
CREATE INDEX "employee_leaves_status_start_date_idx" ON "employee_leaves"("status", "start_date");

-- CreateIndex
CREATE INDEX "employee_permissions_employee_id_status_idx" ON "employee_permissions"("employee_id", "status");

-- CreateIndex
CREATE INDEX "employee_permissions_perm_date_status_idx" ON "employee_permissions"("perm_date", "status");

-- CreateIndex
CREATE INDEX "payroll_batches_month_status_idx" ON "payroll_batches"("month", "status");

-- CreateIndex
CREATE INDEX "payroll_records_batch_id_idx" ON "payroll_records"("batch_id");

-- CreateIndex
CREATE INDEX "payroll_records_employee_id_idx" ON "payroll_records"("employee_id");

-- CreateIndex
CREATE INDEX "employee_terminations_employee_id_idx" ON "employee_terminations"("employee_id");

-- CreateIndex
CREATE INDEX "employee_terminations_status_idx" ON "employee_terminations"("status");

-- CreateIndex
CREATE INDEX "employee_audit_logs_employee_id_edited_at_idx" ON "employee_audit_logs"("employee_id", "edited_at");

-- CreateIndex
CREATE UNIQUE INDEX "work_teams_company_id_name_key" ON "work_teams"("company_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "work_team_members_team_id_employee_id_key" ON "work_team_members"("team_id", "employee_id");

-- CreateIndex
CREATE INDEX "employee_assignments_employee_id_status_idx" ON "employee_assignments"("employee_id", "status");

-- CreateIndex
CREATE INDEX "employee_assignments_contract_id_idx" ON "employee_assignments"("contract_id");

-- CreateIndex
CREATE INDEX "labor_allocations_contract_id_idx" ON "labor_allocations"("contract_id");

-- CreateIndex
CREATE INDEX "labor_allocations_batch_id_idx" ON "labor_allocations"("batch_id");

-- CreateIndex
CREATE UNIQUE INDEX "labor_allocations_batch_id_employee_id_contract_id_key" ON "labor_allocations"("batch_id", "employee_id", "contract_id");

-- CreateIndex
CREATE UNIQUE INDEX "warehouses_company_id_name_key" ON "warehouses"("company_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "stock_items_company_id_name_key" ON "stock_items"("company_id", "name");

-- CreateIndex
CREATE INDEX "stock_docs_company_id_kind_idx" ON "stock_docs"("company_id", "kind");

-- CreateIndex
CREATE INDEX "stock_docs_warehouse_id_idx" ON "stock_docs"("warehouse_id");

-- CreateIndex
CREATE INDEX "stock_docs_contract_id_idx" ON "stock_docs"("contract_id");

-- CreateIndex
CREATE INDEX "stock_docs_vdate_idx" ON "stock_docs"("vdate");

-- CreateIndex
CREATE UNIQUE INDEX "stock_docs_company_id_doc_number_key" ON "stock_docs"("company_id", "doc_number");

-- CreateIndex
CREATE INDEX "stock_doc_lines_doc_id_idx" ON "stock_doc_lines"("doc_id");

-- CreateIndex
CREATE INDEX "stock_doc_lines_item_id_idx" ON "stock_doc_lines"("item_id");

-- CreateIndex
CREATE INDEX "stock_doc_lines_boq_item_id_idx" ON "stock_doc_lines"("boq_item_id");

-- CreateIndex
CREATE INDEX "maintenance_plans_contract_id_idx" ON "maintenance_plans"("contract_id");

-- CreateIndex
CREATE INDEX "maintenance_occurrences_plan_id_idx" ON "maintenance_occurrences"("plan_id");

-- CreateIndex
CREATE UNIQUE INDEX "maintenance_occurrences_plan_id_due_date_key" ON "maintenance_occurrences"("plan_id", "due_date");

-- CreateIndex
CREATE UNIQUE INDEX "work_orders_occurrence_id_key" ON "work_orders"("occurrence_id");

-- CreateIndex
CREATE INDEX "work_orders_contract_id_idx" ON "work_orders"("contract_id");

-- CreateIndex
CREATE INDEX "work_orders_status_idx" ON "work_orders"("status");

-- CreateIndex
CREATE INDEX "work_orders_scheduled_date_idx" ON "work_orders"("scheduled_date");

-- CreateIndex
CREATE UNIQUE INDEX "work_orders_company_id_doc_number_key" ON "work_orders"("company_id", "doc_number");

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transaction_participants" ADD CONSTRAINT "transaction_participants_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stage_moves" ADD CONSTRAINT "stage_moves_moved_by_id_fkey" FOREIGN KEY ("moved_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_permissions" ADD CONSTRAINT "user_permissions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contracts" ADD CONSTRAINT "contracts_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_stages" ADD CONSTRAINT "contract_stages_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "boq_item_stages" ADD CONSTRAINT "boq_item_stages_boq_item_id_fkey" FOREIGN KEY ("boq_item_id") REFERENCES "boq_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "boq_item_stages" ADD CONSTRAINT "boq_item_stages_stage_id_fkey" FOREIGN KEY ("stage_id") REFERENCES "contract_stages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "boq_items" ADD CONSTRAINT "boq_items_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "boq_items" ADD CONSTRAINT "boq_items_stage_id_fkey" FOREIGN KEY ("stage_id") REFERENCES "contract_stages"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "boq_items" ADD CONSTRAINT "boq_items_source_quotation_item_id_fkey" FOREIGN KEY ("source_quotation_item_id") REFERENCES "quotation_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "boq_doc_items" ADD CONSTRAINT "boq_doc_items_doc_id_fkey" FOREIGN KEY ("doc_id") REFERENCES "boq_docs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_plan" ADD CONSTRAINT "payment_plan_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_plan" ADD CONSTRAINT "payment_plan_stage_id_fkey" FOREIGN KEY ("stage_id") REFERENCES "contract_stages"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vouchers" ADD CONSTRAINT "vouchers_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vouchers" ADD CONSTRAINT "vouchers_custody_account_id_fkey" FOREIGN KEY ("custody_account_id") REFERENCES "accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vouchers" ADD CONSTRAINT "vouchers_advance_employee_id_fkey" FOREIGN KEY ("advance_employee_id") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vouchers" ADD CONSTRAINT "vouchers_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vouchers" ADD CONSTRAINT "vouchers_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "contracts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vouchers" ADD CONSTRAINT "vouchers_boq_item_id_fkey" FOREIGN KEY ("boq_item_id") REFERENCES "boq_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vouchers" ADD CONSTRAINT "vouchers_sub_contract_id_fkey" FOREIGN KEY ("sub_contract_id") REFERENCES "sub_contracts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vouchers" ADD CONSTRAINT "vouchers_parent_voucher_id_fkey" FOREIGN KEY ("parent_voucher_id") REFERENCES "vouchers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vouchers" ADD CONSTRAINT "vouchers_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projects" ADD CONSTRAINT "projects_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quotations" ADD CONSTRAINT "quotations_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quotations" ADD CONSTRAINT "quotations_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quotations" ADD CONSTRAINT "quotations_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quotation_items" ADD CONSTRAINT "quotation_items_quotation_id_fkey" FOREIGN KEY ("quotation_id") REFERENCES "quotations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opportunities" ADD CONSTRAINT "opportunities_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opportunities" ADD CONSTRAINT "opportunities_quotation_id_fkey" FOREIGN KEY ("quotation_id") REFERENCES "quotations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_portal_tokens" ADD CONSTRAINT "customer_portal_tokens_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_signatures" ADD CONSTRAINT "contract_signatures_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "contracts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_order_items" ADD CONSTRAINT "purchase_order_items_po_id_fkey" FOREIGN KEY ("po_id") REFERENCES "purchase_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_order_items" ADD CONSTRAINT "purchase_order_items_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "stock_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "voucher_payment_links" ADD CONSTRAINT "voucher_payment_links_voucher_id_fkey" FOREIGN KEY ("voucher_id") REFERENCES "vouchers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "addendums" ADD CONSTRAINT "addendums_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "contracts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "addendums" ADD CONSTRAINT "addendums_sub_contract_id_fkey" FOREIGN KEY ("sub_contract_id") REFERENCES "sub_contracts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "addendum_items" ADD CONSTRAINT "addendum_items_addendum_id_fkey" FOREIGN KEY ("addendum_id") REFERENCES "addendums"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "addendum_items" ADD CONSTRAINT "addendum_items_boq_item_id_fkey" FOREIGN KEY ("boq_item_id") REFERENCES "boq_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "addendum_items" ADD CONSTRAINT "addendum_items_sub_contract_id_fkey" FOREIGN KEY ("sub_contract_id") REFERENCES "sub_contracts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "claims" ADD CONSTRAINT "claims_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "contracts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "claims" ADD CONSTRAINT "claims_sub_contract_id_fkey" FOREIGN KEY ("sub_contract_id") REFERENCES "sub_contracts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "claims" ADD CONSTRAINT "claims_cust_line_id_fkey" FOREIGN KEY ("cust_line_id") REFERENCES "payment_plan"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "claims" ADD CONSTRAINT "claims_sub_line_id_fkey" FOREIGN KEY ("sub_line_id") REFERENCES "sub_payment_plan"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sub_contracts" ADD CONSTRAINT "sub_contracts_subcontractor_id_fkey" FOREIGN KEY ("subcontractor_id") REFERENCES "subcontractors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sub_contracts" ADD CONSTRAINT "sub_contracts_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "contracts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sub_contract_items" ADD CONSTRAINT "sub_contract_items_sub_contract_id_fkey" FOREIGN KEY ("sub_contract_id") REFERENCES "sub_contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sub_contract_items" ADD CONSTRAINT "sub_contract_items_boq_item_id_fkey" FOREIGN KEY ("boq_item_id") REFERENCES "boq_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sub_payment_plan" ADD CONSTRAINT "sub_payment_plan_sub_contract_id_fkey" FOREIGN KEY ("sub_contract_id") REFERENCES "sub_contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sub_payment_plan" ADD CONSTRAINT "sub_payment_plan_stage_id_fkey" FOREIGN KEY ("stage_id") REFERENCES "contract_stages"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sub_certificates" ADD CONSTRAINT "sub_certificates_sub_contract_id_fkey" FOREIGN KEY ("sub_contract_id") REFERENCES "sub_contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sub_certificates" ADD CONSTRAINT "sub_certificates_paid_voucher_id_fkey" FOREIGN KEY ("paid_voucher_id") REFERENCES "vouchers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sub_certificate_lines" ADD CONSTRAINT "sub_certificate_lines_certificate_id_fkey" FOREIGN KEY ("certificate_id") REFERENCES "sub_certificates"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sub_certificate_lines" ADD CONSTRAINT "sub_certificate_lines_sub_item_id_fkey" FOREIGN KEY ("sub_item_id") REFERENCES "sub_contract_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sub_payment_sources" ADD CONSTRAINT "sub_payment_sources_sub_line_id_fkey" FOREIGN KEY ("sub_line_id") REFERENCES "sub_payment_plan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sub_payment_sources" ADD CONSTRAINT "sub_payment_sources_cust_line_id_fkey" FOREIGN KEY ("cust_line_id") REFERENCES "payment_plan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "type_payment_tpl" ADD CONSTRAINT "type_payment_tpl_contract_type_id_fkey" FOREIGN KEY ("contract_type_id") REFERENCES "contract_types"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "type_payment_tpl" ADD CONSTRAINT "type_payment_tpl_trigger_stage_id_fkey" FOREIGN KEY ("trigger_stage_id") REFERENCES "workflow_stages"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doc_templates" ADD CONSTRAINT "doc_templates_contract_type_id_fkey" FOREIGN KEY ("contract_type_id") REFERENCES "contract_types"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "type_payment_stages" ADD CONSTRAINT "type_payment_stages_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "type_payment_tpl"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "type_payment_stages" ADD CONSTRAINT "type_payment_stages_stage_id_fkey" FOREIGN KEY ("stage_id") REFERENCES "workflow_stages"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "type_bundle_components" ADD CONSTRAINT "type_bundle_components_parent_type_id_fkey" FOREIGN KEY ("parent_type_id") REFERENCES "contract_types"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "type_bundle_components" ADD CONSTRAINT "type_bundle_components_component_type_id_fkey" FOREIGN KEY ("component_type_id") REFERENCES "contract_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_components" ADD CONSTRAINT "contract_components_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workflow_stages" ADD CONSTRAINT "workflow_stages_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "workflow_stages"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_scope" ADD CONSTRAINT "contract_scope_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_scope" ADD CONSTRAINT "contract_scope_template_stage_id_fkey" FOREIGN KEY ("template_stage_id") REFERENCES "workflow_stages"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ref_items" ADD CONSTRAINT "ref_items_list_id_fkey" FOREIGN KEY ("list_id") REFERENCES "ref_lists"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ref_items" ADD CONSTRAINT "ref_items_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "ref_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ref_item_stages" ADD CONSTRAINT "ref_item_stages_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "ref_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ref_item_stages" ADD CONSTRAINT "ref_item_stages_stage_id_fkey" FOREIGN KEY ("stage_id") REFERENCES "workflow_stages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ref_item_payments" ADD CONSTRAINT "ref_item_payments_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "ref_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ref_item_payments" ADD CONSTRAINT "ref_item_payments_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payment_plan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_maps" ADD CONSTRAINT "bank_maps_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_recons" ADD CONSTRAINT "bank_recons_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fiscal_periods" ADD CONSTRAINT "fiscal_periods_fiscal_year_id_fkey" FOREIGN KEY ("fiscal_year_id") REFERENCES "fiscal_years"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fiscal_closings" ADD CONSTRAINT "fiscal_closings_closing_entry_id_fkey" FOREIGN KEY ("closing_entry_id") REFERENCES "journal_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tax_declarations" ADD CONSTRAINT "tax_declarations_entry_id_fkey" FOREIGN KEY ("entry_id") REFERENCES "journal_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_reversal_of_id_fkey" FOREIGN KEY ("reversal_of_id") REFERENCES "journal_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_lines" ADD CONSTRAINT "journal_lines_entry_id_fkey" FOREIGN KEY ("entry_id") REFERENCES "journal_entries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_lines" ADD CONSTRAINT "journal_lines_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_groups" ADD CONSTRAINT "contract_groups_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_group_items" ADD CONSTRAINT "contract_group_items_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "contract_groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_group_items" ADD CONSTRAINT "contract_group_items_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "contracts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_entry_id_fkey" FOREIGN KEY ("entry_id") REFERENCES "journal_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payment_plan"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_retention_release_entry_id_fkey" FOREIGN KEY ("retention_release_entry_id") REFERENCES "journal_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_items" ADD CONSTRAINT "invoice_items_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_items" ADD CONSTRAINT "invoice_items_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "stock_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_items" ADD CONSTRAINT "invoice_items_boq_item_id_fkey" FOREIGN KEY ("boq_item_id") REFERENCES "boq_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_payment_links" ADD CONSTRAINT "invoice_payment_links_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_payment_links" ADD CONSTRAINT "invoice_payment_links_voucher_id_fkey" FOREIGN KEY ("voucher_id") REFERENCES "vouchers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_payment_method_id_fkey" FOREIGN KEY ("payment_method_id") REFERENCES "payment_methods"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "contracts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visits" ADD CONSTRAINT "visits_staff_id_fkey" FOREIGN KEY ("staff_id") REFERENCES "visit_staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visits" ADD CONSTRAINT "visits_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visits" ADD CONSTRAINT "visits_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "contracts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visits" ADD CONSTRAINT "visits_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_comments" ADD CONSTRAINT "customer_comments_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_comments" ADD CONSTRAINT "customer_comments_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "contracts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_attachments" ADD CONSTRAINT "contract_attachments_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "schedule_imports" ADD CONSTRAINT "schedule_imports_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "schedule_activities" ADD CONSTRAINT "schedule_activities_import_id_fkey" FOREIGN KEY ("import_id") REFERENCES "schedule_imports"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "schedule_activities" ADD CONSTRAINT "schedule_activities_boq_item_id_fkey" FOREIGN KEY ("boq_item_id") REFERENCES "boq_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "field_executions" ADD CONSTRAINT "field_executions_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "field_executions" ADD CONSTRAINT "field_executions_boq_item_id_fkey" FOREIGN KEY ("boq_item_id") REFERENCES "boq_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "field_executions" ADD CONSTRAINT "field_executions_attachment_id_fkey" FOREIGN KEY ("attachment_id") REFERENCES "contract_attachments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "field_executions" ADD CONSTRAINT "field_executions_visit_id_fkey" FOREIGN KEY ("visit_id") REFERENCES "visits"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gateway_ops" ADD CONSTRAINT "gateway_ops_paid_transfer_id_fkey" FOREIGN KEY ("paid_transfer_id") REFERENCES "other_company_transfers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transfer_op_allocs" ADD CONSTRAINT "transfer_op_allocs_transfer_id_fkey" FOREIGN KEY ("transfer_id") REFERENCES "other_company_transfers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transfer_op_allocs" ADD CONSTRAINT "transfer_op_allocs_op_id_fkey" FOREIGN KEY ("op_id") REFERENCES "gateway_ops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gateway_fee_vouchers" ADD CONSTRAINT "gateway_fee_vouchers_op_id_fkey" FOREIGN KEY ("op_id") REFERENCES "gateway_ops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gateway_fee_vouchers" ADD CONSTRAINT "gateway_fee_vouchers_voucher_id_fkey" FOREIGN KEY ("voucher_id") REFERENCES "vouchers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_events" ADD CONSTRAINT "contract_events_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "form_templates" ADD CONSTRAINT "form_templates_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "form_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "form_fields" ADD CONSTRAINT "form_fields_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "form_templates"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "form_fields" ADD CONSTRAINT "form_fields_continues_field_id_fkey" FOREIGN KEY ("continues_field_id") REFERENCES "form_fields"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "form_documents" ADD CONSTRAINT "form_documents_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "form_templates"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stage_notes" ADD CONSTRAINT "stage_notes_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dismissed_alerts" ADD CONSTRAINT "dismissed_alerts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tx_messages" ADD CONSTRAINT "tx_messages_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_modules" ADD CONSTRAINT "company_modules_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "divisions" ADD CONSTRAINT "divisions_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "engineer_assignments" ADD CONSTRAINT "engineer_assignments_engineer_id_fkey" FOREIGN KEY ("engineer_id") REFERENCES "engineers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "engineer_assignments" ADD CONSTRAINT "engineer_assignments_consulting_project_id_fkey" FOREIGN KEY ("consulting_project_id") REFERENCES "consulting_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "engineer_timesheets" ADD CONSTRAINT "engineer_timesheets_engineer_id_fkey" FOREIGN KEY ("engineer_id") REFERENCES "engineers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "engineer_timesheets" ADD CONSTRAINT "engineer_timesheets_consulting_project_id_fkey" FOREIGN KEY ("consulting_project_id") REFERENCES "consulting_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "engineer_leaves" ADD CONSTRAINT "engineer_leaves_engineer_id_fkey" FOREIGN KEY ("engineer_id") REFERENCES "engineers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "engineer_appointments" ADD CONSTRAINT "engineer_appointments_engineer_id_fkey" FOREIGN KEY ("engineer_id") REFERENCES "engineers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "engineer_appointments" ADD CONSTRAINT "engineer_appointments_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consulting_revisions" ADD CONSTRAINT "consulting_revisions_consulting_project_id_fkey" FOREIGN KEY ("consulting_project_id") REFERENCES "consulting_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consulting_revisions" ADD CONSTRAINT "consulting_revisions_engineer_id_fkey" FOREIGN KEY ("engineer_id") REFERENCES "engineers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consulting_projects" ADD CONSTRAINT "consulting_projects_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_attendance" ADD CONSTRAINT "employee_attendance_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_leaves" ADD CONSTRAINT "employee_leaves_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_permissions" ADD CONSTRAINT "employee_permissions_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_batches" ADD CONSTRAINT "payroll_batches_journal_entry_id_fkey" FOREIGN KEY ("journal_entry_id") REFERENCES "journal_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_batches" ADD CONSTRAINT "payroll_batches_provision_entry_id_fkey" FOREIGN KEY ("provision_entry_id") REFERENCES "journal_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_batches" ADD CONSTRAINT "payroll_batches_payment_voucher_id_fkey" FOREIGN KEY ("payment_voucher_id") REFERENCES "vouchers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_records" ADD CONSTRAINT "payroll_records_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "payroll_batches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_records" ADD CONSTRAINT "payroll_records_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_terminations" ADD CONSTRAINT "employee_terminations_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_audit_logs" ADD CONSTRAINT "employee_audit_logs_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_team_members" ADD CONSTRAINT "work_team_members_team_id_fkey" FOREIGN KEY ("team_id") REFERENCES "work_teams"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_team_members" ADD CONSTRAINT "work_team_members_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_assignments" ADD CONSTRAINT "employee_assignments_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_assignments" ADD CONSTRAINT "employee_assignments_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "labor_allocations" ADD CONSTRAINT "labor_allocations_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "payroll_batches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "labor_allocations" ADD CONSTRAINT "labor_allocations_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "labor_allocations" ADD CONSTRAINT "labor_allocations_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_docs" ADD CONSTRAINT "stock_docs_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_docs" ADD CONSTRAINT "stock_docs_target_warehouse_id_fkey" FOREIGN KEY ("target_warehouse_id") REFERENCES "warehouses"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_docs" ADD CONSTRAINT "stock_docs_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "contracts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_docs" ADD CONSTRAINT "stock_docs_pay_account_id_fkey" FOREIGN KEY ("pay_account_id") REFERENCES "accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_docs" ADD CONSTRAINT "stock_docs_journal_entry_id_fkey" FOREIGN KEY ("journal_entry_id") REFERENCES "journal_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_docs" ADD CONSTRAINT "stock_docs_sale_invoice_id_fkey" FOREIGN KEY ("sale_invoice_id") REFERENCES "invoices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_docs" ADD CONSTRAINT "stock_docs_purchase_order_id_fkey" FOREIGN KEY ("purchase_order_id") REFERENCES "purchase_orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_doc_lines" ADD CONSTRAINT "stock_doc_lines_doc_id_fkey" FOREIGN KEY ("doc_id") REFERENCES "stock_docs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_doc_lines" ADD CONSTRAINT "stock_doc_lines_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "stock_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_doc_lines" ADD CONSTRAINT "stock_doc_lines_boq_item_id_fkey" FOREIGN KEY ("boq_item_id") REFERENCES "boq_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_plans" ADD CONSTRAINT "maintenance_plans_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_occurrences" ADD CONSTRAINT "maintenance_occurrences_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "maintenance_plans"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_orders" ADD CONSTRAINT "work_orders_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "contracts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_orders" ADD CONSTRAINT "work_orders_occurrence_id_fkey" FOREIGN KEY ("occurrence_id") REFERENCES "maintenance_occurrences"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_orders" ADD CONSTRAINT "work_orders_technician_id_fkey" FOREIGN KEY ("technician_id") REFERENCES "visit_staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_orders" ADD CONSTRAINT "work_orders_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_orders" ADD CONSTRAINT "work_orders_materials_doc_id_fkey" FOREIGN KEY ("materials_doc_id") REFERENCES "stock_docs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

