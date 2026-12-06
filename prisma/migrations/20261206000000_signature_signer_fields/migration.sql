-- (م4-ج — الجولة الثانية) هوية الموقّع في سجل التوقيع الإلكتروني:
-- الاسم إلزامي + التوقيع المرسوم لوحةً (dataURL PNG) + بصمة المتصفح.
-- أعمدة إضافية غير هادمة — آمنة للإنتاج عبر migrate deploy.
ALTER TABLE "contract_signatures" ADD COLUMN "signer_name" TEXT NOT NULL DEFAULT '';
ALTER TABLE "contract_signatures" ADD COLUMN "signature_image" TEXT;
ALTER TABLE "contract_signatures" ADD COLUMN "signer_ua" TEXT NOT NULL DEFAULT '';
