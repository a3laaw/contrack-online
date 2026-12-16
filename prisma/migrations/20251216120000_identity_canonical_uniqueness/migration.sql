-- جولة الهوية — قرار المالك 16-12: هوية التسجيل بلا تكرار على مستوى النظام كله.
-- ملف هجرة مولّد للمراجعة فقط (prisma migrate diff + تعديل يدوي موثق) — لا يُطبَّق في هذه الجولة
-- على أي قاعدة حقيقية، ولا تعبئة رجعية: الصفوف القديمة تبقى canonical = NULL والفهرس الفريد
-- على عمود قابل للفراغ يستثني NULL تلقائيًا في Postgres فلا تُقيَّد — المنع التطبيقي يفرض التخزين الموحد للسجلات الجديدة.
--
-- تصحيح المالك (لاحق): «الطلب المعلق فقط يحجز معرّفاته» — فهارس جدول الطلبات فريدة جزئية
-- بشرط status = 'pending'، فيتحرر الحجز تلقائيًا عند الرفض (الصف يخرج من شرط الفهرس)
-- مع بقاء سجل الطلب وتاريخه وقيمه المعروضة كما هي، وبعد الاعتماد تنتقل الحماية
-- إلى فهارس الشركات والمستخدمين أدناه (مطلقة على canonical — NULL مستثنى).
-- AlterTable
ALTER TABLE "companies" ADD COLUMN     "email" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "email_canonical" TEXT,
ADD COLUMN     "phone" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "phone_canonical" TEXT;

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "username_canonical" TEXT;

-- AlterTable
ALTER TABLE "registration_requests" ADD COLUMN     "email_canonical" TEXT,
ADD COLUMN     "phone_canonical" TEXT,
ADD COLUMN     "requested_username_canonical" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "companies_email_canonical_key" ON "companies"("email_canonical");

-- CreateIndex
CREATE UNIQUE INDEX "companies_phone_canonical_key" ON "companies"("phone_canonical");

-- CreateIndex
CREATE UNIQUE INDEX "users_username_canonical_key" ON "users"("username_canonical");

-- CreateIndex — جدول الطلبات: فريدة جزئية على المعلق حصرًا (تصحيح المالك — الرفض يحرّر الحجز)
CREATE UNIQUE INDEX "registration_requests_requested_username_canonical_key" ON "registration_requests"("requested_username_canonical") WHERE status = 'pending';

-- CreateIndex
CREATE UNIQUE INDEX "registration_requests_email_canonical_key" ON "registration_requests"("email_canonical") WHERE status = 'pending';

-- CreateIndex
CREATE UNIQUE INDEX "registration_requests_phone_canonical_key" ON "registration_requests"("phone_canonical") WHERE status = 'pending';

