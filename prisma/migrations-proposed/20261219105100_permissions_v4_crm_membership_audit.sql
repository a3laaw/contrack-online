-- CreateTable
CREATE TABLE "permission_crm_pilot_membership_audit" (
    "company_id" INTEGER NOT NULL,
    "id" UUID NOT NULL,
    "target_id" INTEGER NOT NULL,
    "target_name" TEXT NOT NULL,
    "actor_id" INTEGER NOT NULL,
    "actor_name" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "previous" TEXT NOT NULL,
    "next" TEXT NOT NULL,
    "role_id" UUID NOT NULL,
    "role_revision" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "permission_crm_pilot_membership_audit_pkey" PRIMARY KEY ("company_id","id")
);

-- CreateIndex
CREATE INDEX "permission_crm_pilot_membership_audit_company_id_created_at_idx" ON "permission_crm_pilot_membership_audit"("company_id", "created_at");

-- CreateIndex
CREATE INDEX "permission_crm_pilot_membership_audit_company_id_target_id__idx" ON "permission_crm_pilot_membership_audit"("company_id", "target_id", "created_at");

-- AddForeignKey
ALTER TABLE "permission_crm_pilot_membership_audit" ADD CONSTRAINT "permission_crm_pilot_membership_audit_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
