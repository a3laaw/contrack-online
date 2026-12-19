-- CreateTable
CREATE TABLE "permission_pilot_roles" (
    "company_id" INTEGER NOT NULL,
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "name_key" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "permission_pilot_roles_pkey" PRIMARY KEY ("company_id","id")
);

-- CreateTable
CREATE TABLE "permission_pilot_versions" (
    "company_id" INTEGER NOT NULL,
    "role_id" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "grants" JSONB NOT NULL,
    "change" JSONB NOT NULL,
    "actor_id" INTEGER NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "permission_pilot_versions_pkey" PRIMARY KEY ("company_id","role_id","revision")
);

-- CreateIndex
CREATE UNIQUE INDEX "permission_pilot_roles_company_id_name_key_key" ON "permission_pilot_roles"("company_id", "name_key");

-- AddForeignKey
ALTER TABLE "permission_pilot_roles" ADD CONSTRAINT "permission_pilot_roles_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "permission_pilot_versions" ADD CONSTRAINT "permission_pilot_versions_company_id_role_id_fkey" FOREIGN KEY ("company_id", "role_id") REFERENCES "permission_pilot_roles"("company_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;
