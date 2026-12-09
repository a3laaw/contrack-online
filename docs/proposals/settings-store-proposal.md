# مقترح: مخزن الإعدادات الموحّد لكل شركة (company_settings) — الجولة S2 (ملف فقط — لم يُطبَّق)

> **الحالة**: مقترح للمناقشة والاعتماد — **لا يوجد كود لهذه الجولة ولا أي تطبيق**.
> كُتب في نهاية الجولة S1 كما طلبه المالك («في آخر الجولة اكتب docs/proposals/settings-store-proposal.md
> كملف فقط … لا تطبقه»).
> **السياق**: S1 حافظ على كل الإعدادات بمساراتها الحالية (/api/settings وغيرها) —
> الجرد الحرفي في docs/proposals/settings-s1-map.md. هذا المقترح هو الخطوة التالية (S2):
> مخزن مفتاح/قيمة لكل شركة تحتضن المربعات الجديدة (الضرائب كإعداد لكل شركة يمكن إيقافه —
> الكويت بلا VAT — وليست مفروضة في الكود) دون هدم المسارات القائمة.

## 1) الجدول المقترح — `company_settings`

```sql
CREATE TABLE IF NOT EXISTS company_settings (
  id          BIGSERIAL PRIMARY KEY,          -- مفتاح تقني للسجل
  company_id  INTEGER NOT NULL REFERENCES company(id),  -- عزل صارم لكل شركة
  key         TEXT    NOT NULL,               -- مفتاح الإعداد (مرآة مفتاح مربع الكتالوج، مثل taxes.enabled)
  value       JSONB   NOT NULL,               -- القيمة JSON (منطقية/نصية/رقمية/قوائم)
  updated_by  TEXT    NOT NULL,               -- اسم مستخدم آخر من عدّل (سجل تدقيق مقروء)
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT company_settings_unique_key UNIQUE (company_id, key)
);
CREATE INDEX IF NOT EXISTS idx_company_settings_company ON company_settings (company_id);
```

- **القيد الفريد** `(company_id, key)`: قيمة واحدة حالية لكل مفتاح لكل شركة —
  التنفيذ في Prisma بمفتاح مركب أو unique مشترك مع الحارس `pg_constraint`
  (نمط مايجريشنات المشروع: additive/idempotent بلا DROP — ملفية فقط لا تُطبَّق
  إلا بموافقة المالك وبنسخة احتياطية).
- **الاسم**: `company_settings` — يفرق عن جدول `settings` الحالي (صف واحد لكل
  شركة بأعمدة صريحة يبقى كما هو) وعن `audit_log` الحالي.

## 2) سجل التدقيق — جدول مرافق `company_settings_audit`

```sql
CREATE TABLE IF NOT EXISTS company_settings_audit (
  id          BIGSERIAL PRIMARY KEY,
  company_id  INTEGER NOT NULL,
  key         TEXT    NOT NULL,
  old_value   JSONB,
  new_value   JSONB,
  changed_by  TEXT    NOT NULL,
  changed_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  reason      TEXT                          -- سبب اختياري يمرّره مربع الإعداد
);
CREATE INDEX IF NOT EXISTS idx_company_settings_audit_company_key
  ON company_settings_audit (company_id, key, changed_at DESC);
```

- كل كتابة على `company_settings` تُدرج صفًا هنا **داخل نفس المعاملة** (transaction)
  لا بعدَها — فلا كتابة بلا أثر.
- القراءة التاريخية: سلسلة القيم القديمة/الجديدة لكل مفتاح — يظهر في الواجهة
  لاحقًا (S3+) بنفس نمط سجل التدقيق الحالي.

## 3) كيف يتحقق من القيم (التحقق قبل الكتابة)

1. **مصدر التحقق هو الكتالوج**: كل مفتاح يُكتب في `company_settings` لا بد أن يعلن
   عن نفسه في `settings-catalog.ts` (أو كتالوج S2) بمخطط قيمة معلن:
   `{ kind: "toggle" | "field" | "select", valueType: "boolean" | "number" | "string" | "string[]", min?, max?, options? }`.
   المفتاح غير المعلن في الكتالوج **يرفض من الخادم بـ 400** — لا قيمة يتيمة بلا مربع.
2. **التحقق حقليًا في الخادم** (نمط `/api/settings` الحالي):
   - `boolean` ⇒ Boolean صريح — لا تحويل نصي صامت.
   - `number` ⇒ حصر بالنطاق المعلن (min/max) وإسقاط خارج النطاق للحد
     (المرآة الحرفية لسلوك عتبات EVM وcollectionAlertDays اليوم).
   - `select` ⇒ القيمة لا بد أن تكون ضمن `options` المعلنة.
   - `string[]` ⇒ كل عنصر نص غير فارغ وبطول معقول.
3. **قواعد ثابتة للمشروع** تُحترم هنا أيضًا: لا schema تغيّر بلا مايجريشن ملفية
   additive/idempotent، ولا كتابة على قاعدة حية بلا موافقة المالك ونسخة احتياطية،
   وكل تغيير يمر بحارس company (كل استعلام مقيّد بـ companyId).

## 4) كيف يتعايش مع `/api/settings` الحالي (بلا هدم ولا هجرة قسرية)

| الجانب | القرار المقترح |
|---|---|
| جدول `settings` الحالي | **يبقى كما هو حرفيًا** — أعمدته هي مصدر الحقول العشرين المحرَّرة اليوم (الجرد §1) ومسار `/api/settings` لا يتغير شكله |
| أولوية القراءة | «الإعداد المخزن أين؟»: كل مربع جديد يقرأ من `company_settings`، وكل مربع قائم يقرأ من `settings` — لا مربع يقرأ من مكانين |
| سقوط آمن (fallback) | مفتاح غائب في `company_settings` ⇒ القيمة الافتراضية من الكتالوج — لا row مطلوب عند التهيئة (سلوك «إعداد لكل شركة يمكن إيقافه» مثلًا: غياب المفتاح = مُوقف) |
| الكتابة | مسار API جديد `GET/PUT /api/company-settings` (لا يلمس `/api/settings`) بحارس `adminGuard` مع عمود النظام، والكتابة عبر transaction (upsert + صف تدقيق) |
| الحفظ الدفعي | نفس مبدأ S1: شريط الحفظ يجمع الحقول المتغيرة فقط ويُرسلها دفعة واحدة `{ key: value }` — الخادم يتحقق من كل مفتاح ويكتب صف تدقيق لكل مفتاح تغيّر |
| الهجرة (اختياري لاحقًا) | لا هجرة في S2. إن قرر المالك لاحقًا نقل حقل من `settings` إلى `company_settings` فهو قرار منفرد: نسخة قراءة مزدوجة زمنية قصيرة ثم قطع — بلا تغيير قيم مخزنة |
| الضرائب | إعداد لكل شركة في هذا المخزن (مفتاح مثل `taxes.enabled` بقيمة منطقية) — **ليست مفروضة في الكود** والكويت بلا VAT: غياب المفتاح = بلا ضرائب، وتشغيلها لا يفتح بابًا في الشاشات إلا بالدور والإعداد معًا |

## 5) ما لا يفعله هذا المقترح

- لا يطبَّق في هذه الجولة — لا كود ولا مايجريشن ولا كتابة بيانات.
- لا يغير أي مسار قائم ولا شكل أي payload قائم.
- لا يضيف مفاتيح تشغيل وظيفية جديدة — المفاتيح الأولى تُعرَّف في جولة S2
  بموافقة المالك حسب أولوياته (الضرائب الإعدادية · العملات · غيرها من الجرد
  المعتمد contrack-settings-odoo-inventory-design).
