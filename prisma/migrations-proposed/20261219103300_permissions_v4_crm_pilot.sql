-- CreateTable
CREATE TABLE "permission_crm_pilot_accounts" (
    "company_id" INTEGER NOT NULL,
    "user_id" INTEGER NOT NULL,
    "role_id" UUID NOT NULL,
    "revision" INTEGER NOT NULL,

    CONSTRAINT "permission_crm_pilot_accounts_pkey" PRIMARY KEY ("company_id","user_id")
);

-- CreateIndex
CREATE INDEX "permission_crm_pilot_accounts_company_id_role_id_revision_idx" ON "permission_crm_pilot_accounts"("company_id", "role_id", "revision");

-- AddForeignKey
ALTER TABLE "permission_crm_pilot_accounts" ADD CONSTRAINT "permission_crm_pilot_accounts_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "permission_crm_pilot_accounts" ADD CONSTRAINT "permission_crm_pilot_accounts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "permission_crm_pilot_accounts" ADD CONSTRAINT "permission_crm_pilot_accounts_company_id_role_id_fkey" FOREIGN KEY ("company_id", "role_id") REFERENCES "permission_pilot_roles"("company_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "permission_crm_pilot_accounts" ADD CONSTRAINT "permission_crm_pilot_version_fk" FOREIGN KEY ("company_id", "role_id", "revision") REFERENCES "permission_pilot_versions"("company_id", "role_id", "revision") ON DELETE CASCADE ON UPDATE CASCADE;
