# PROD-MIGRATION-M8 — تسلسل تطبيق مخطط الأمان m8-ب/ج على إنتاج Supabase

> الجلسة 42 — وثيقة المالك. **لا سر واحد في هذه الوثيقة** — كل الروابط تُقرأ من متغيرات الطرفية عند المالك حصرًا.
> الفرع الجاهز بالكود: `m8-security-prepare` (مرفوع على GitHub، **لا يُدمج في main قبل الخطوة 4**).

## الخلفية المثبتة من الريبو

- الكوميت a8e26b1 (الإصلاح الثماني) تضمّن إصلاحات أمان (م8-ب/ج) تقرأ عمود `users.token_version` وجدول `login_attempts` غير المطبقَين حينها في قاعدة الإنتاج ⇒ انكسار الدخول (500) ⇒ تراجع فوري (a4c5291) ثم هوتفيكس (0bc8509) أعاد كل شيء ما عدا: مخطط `token_version/login_attempts`، صيغة التوكن الجديدة (exp وtokenVersion)، وcredentials/switch بالنسخة.
- حاليًا: حد محاولات الدخول في ذاكرة الخادم (يضيع بإعادة التشغيل ولا يُشترك بين نسخ Vercel)، و`AUTH_SECRET` يعتمد على سر احتياطي ثابت في `src/lib/session-token.ts`.
- ملفات المخطط جاهزة ومُلتزمة في main: `prisma/migrations/0_init/migration.sql` (baseline لما هو موجود فعلًا في الإنتاج) و`prisma/migrations/20261201000000_m8_token_version_login_attempts/migration.sql` (يضيف `users.token_version INTEGER NOT NULL DEFAULT 0` وجدول `login_attempts` بفهرس فريد على `attempt_key`).
- **vercel.json بلا db push — لا تُعدَّل.** التطبيق بيد المالك من جهازه.

## الخطوات — بالترتيب، ولا يُدمج كود م8-ب/ج قبل انتهاء الخطوة 3

### 1) نسخة احتياطية
من لوحة Supabase: نسخة احتياطية/نقطة استعادة لقاعدة الإنتاج، وتأكد أنها اكتملت.

### 2) من جهاز المالك (وليس من Vercel) — بمتغيرين في الطرفية فقط
`DATABASE_URL` (رابط الـpooler) و`DIRECT_URL` (الرابط المباشر — **لا** رابط الـpooler).
لا تُحفظ في ملف مُلتزَم به ولا تُرسل لأحد. ثم للاطلاع فقط:

```bash
npx prisma migrate status
```

### 3) تسجيل baseline ثم تطبيق migration الأمان
الجداول موجودة فعلًا في الإنتاج ⇒ يُسجَّل baseline كمطبَّق **دون تشغيله**:

```bash
npx prisma migrate resolve --applied 0_init
npx prisma migrate deploy
```

التحقق بعد التطبيق:
- `npx prisma migrate status` يقول: `Database schema is up to date`.
- في لوحة Supabase: عمود `token_version` في `users`، والجدول `login_attempts` ظهرا.

> **تحذير:** ممنوع `prisma migrate reset` وممنوع `db push --accept-data-loss` — تمسح البيانات.

### 4) بعد نجاح الخطوة 3 فقط — دمج كود م8-ب/ج
الفرع `m8-security-prepare` يحوي حصرًا (من a8e26b1): `src/lib/session-token.ts` و`src/lib/login-rate-limit.ts` و`src/app/api/auth/login/route.ts` و`src/app/api/auth/credentials/route.ts` و`src/app/api/companies/switch/route.ts` و`src/lib/auth.ts` و`prisma/schema.prisma`.
- اختبر على فرع/معاينة (Preview) أولًا: دخول صحيح (200)، دخول خاطئ (401)، وانتهاء الجلسة بعد تغيير كلمة المرور.
- ثم ادمج للإنتاج.

### 5) AUTH_SECRET
ضع قيمة عشوائية طويلة (32 حرفًا فأكثر) في متغيرات Vercel للإنتاج والمعاينة — **يولّدها المالك ويضعها في Vercel مباشرة؛ لا تُكتب في شات ولا ملف.**
- الكود الجديد يمنع الإقلاع في الإنتاج إن غاب.
- تنبيه: تغيير السر يُخرج كل المستخدمين المسجلين دخولًا مرة واحدة — متوقع.

### 6) بعد النشر — لا حسابات افتراضية
- لا تترك `admin/admin` أو `secretary/123456` في أي بيئة منشورة — تحقق من جدول `users` وغيّر أي كلمة مرور بهذه الأسماء.
- أول مدير عند الحاجة: `scripts/create-first-admin.ts` من متغيرات بيئة فقط.

## شرط القبول النهائي (حي على الإنتاج)
1. الدخول 200 بالصحيح و401 بالخاطئ.
2. الجلسة القديمة مرفوضة بعد تغيير كلمة المرور.
3. 6 محاولات خاطئة تُقفل المفتاح ويبقى مقفولًا بعد إعادة تشغيل الخادم (لأن الجدول في القاعدة).
4. الإقلاع في الإنتاج بلا `AUTH_SECRET` يفشل برسالة واضحة.

## قائمة تحقق سريعة
- [ ] نسخة احتياطية Supabase اكتملت
- [ ] `migrate status` قبل (للاطلاع)
- [ ] `migrate resolve --applied 0_init`
- [ ] `migrate deploy` — ثم `status` = up to date
- [ ] `token_version` + `login_attempts` ظهرا في Supabase
- [ ] فرع `m8-security-prepare` على معاينة: 200/401/إبطال الجلسة بعد تغيير كلمة المرور
- [ ] دمج للإنتاج
- [ ] `AUTH_SECRET` في Vercel (إنتاج + معاينة)
- [ ] لا حسابات افتراضية في `users`
- [ ] شروط القبول الأربعة حيًا
