# بطاقة تنظيف دَين الأنواع TypeScript — البند 1i (الجلسة 34)

> بطاقة §1 — تُكتب قبل الكود وفق بروتوكول §7. البند: صف **1i** بجدول المعلقة في DEVLOG —
> «دَين TypeScript: إما إصلاح الأنواع أو إخراج الوحدات من النطاق» — والمسار المزدوجان **مصرَّحَان بقرار المالك الموثق في الصف ذاته**،
> والأمر التنفيذي «تمام استمر» على الحصر المنتهي بالمرشحة الأولى القابلة للتنفيذ وفق الترتيب الكلي (ق2/ق3/ق4 محجوبة بقرارَي المالك §2.3، ور6 موثقة «حسب الحاجة لا الاستباق»).

## §1.1 الكشف الحاكم قبل الكود

1. **العد الفعلي اليوم: 171 خطأ tsc — لا 133 الموثقة بالجلسة 10.** المصدر: أمر اللقطة الآلية `ebc048d`
   (14-11، رسالة UUID — واحدة من 29 لقطة آلية في التاريخ) **أعاد إحياء ملفات حذفتها الجلسات 13+14 عمدًا**
   (`7d2a6ff` — «Remove Task 105 leftovers: expense-accounts tab + /api/expense-accounts routes +
   lib/expense-accounts-server (referenced deleted db.expenseAccount)») فرفعت العد 133→171 وأعادت مكونات ومسارات يتيمة.
2. **البوابة النوعية كانت مفتوحة كل هذه المدة:** lint (eslint) لا يفحص الأنواع، وبناء الإنتاج يتجاوز أخطاء الأنواع
   عمدًا منذ الجلسة 10، وbun test لا يفحص الأنواع — فتراكمت أخطاء في **شيفرة حية حديثة** (portal-server وportal-core
   من ر5-ب، وforecast-core من م1، وScheduleSection من ب3) دون أن يلتقطها أي حاجز.
3. **منهج التصنيف:** فحص حر لكل اسم ملف داخل `src/` (الاستيرادات متعددة الأسطر تفشل مع grep المحدود) + جرد استدعاءات
   الواجهة الفعلية لكل مسار + مطابقة الحقول بنموذج Prisma الحي.

## §1.2 القرار الحاكم — المسار المزدوج المصرح

| العنقود | الدليل | القرار |
|---|---|---|
| **الثلاثية المُعادة إحياءً** `api/expense-accounts/route.ts` + `[id]/route.ts` + `lib/expense-accounts-server.ts` + `settings/expense-accounts-tab.tsx` | تشير إلى `db.expenseAccount` المُسقط من المخطط (Task 105) — وحذفها الجلسات 13+14 عمدًا واختبار `phase9-settings-tabs` يؤكد النية (`expect(byValue.get("expense-accounts")).toBeUndefined()`) | **إخراج من النطاق — حذف** (استعادة النية الموثقة، لا قرار جديد) |
| `ArchiveView.tsx` + `api/archive/route.ts` | صفر مرجعيات بالفحص الحر + حقل `archived` مُسقط من Customer/Contract + علاقات `customer`/`contracts`/`addendums` بمختلف عن المخطط الحي → كان سينهار 500 لولا اليتامة | **حذف** |
| `api/reports/cash-flow/route.ts` | صفر مستدعين في الواجهة + `db.settings` نموذج مُسقط + حسابات Decimal على غير تحويل → 500 حتمي لو نودي | **حذف** |
| `api/gateway/clearing/route.ts` + `api/gateway/import/route.ts` | **GatewayView حية** لكنها تستدعي `/summary` و`/profiles` و`/ops` و`/ops/*` و`/daily-clearing` و`/bank-lines` و`/unmatched-bank` حصرًا — والحقول `state`/`feeAmount`/`feePercent`/`profileId` غير موجودة بنموذج `GatewayOp` الحي | **حذف** (مساران بديلان قديمان أُحيل محلُهما بالمحرك الحي) |
| `api/sub-payments/[id]/route.ts` + `api/other-transfers/[id]/route.ts` | صفر مستدعين + `subPaymentPlan` مُسقط (أصبح `subPaymentPlanItem`) و`feeAmount` غائب عن النموذج | **حذف** |
| **مكونات UI يتيمة** (صفر مرجعيات بالفحص الحر — أجيال معوَّضة بمكونات حية أحدث): `CustomerDialog` · `NewContractDialog` · `PaymentsTab` · `StagesTab` · `SubContractsTab` · `PaymentVoucherDialog` · `VoucherDialog` · `ContractVouchersTab` · `CustomerDetailView` · `SupervisionTab` | صفر مرجعيات؛ وثلاثة منها تستورد صادرات غير موجودة من `@/lib/format` و`contrack-types` (`voucherTypeBadgeClass` · `KUWAIT_GOVERNORATES` · `monthStartStr` · `ExpenseAccountDTO`) | **حذف** |
| `GroupsView` | **اكتُشفت أثناء التحقق الحي**: تسميتها كانت مطابقة جزئية خادعة بالفحص الحر (`ContractGroupsView` تحوي النص) — الفحص الدقيق لجملة الاستيراد أثبت **صفر مستوردات** والحي هو `ContractGroupsView` (ConTrackApp:483) | **حذف** (انضمت للكيتيم بعد التصحيح) |
| `CancelVoucherDialog` + `ReceiptVoucherDialog` | مستوردهما الوحيد `ContractVouchersTab` (يتيمة) → يتيمان بعد الحذف | **حذف** (تسلسل اليتامة) |
| **الشيفرة الحية** (28 خطأ): `ScheduleSection`(9) · `GroupsView`(2) · `ref-items/[id]`(3) · `ref-lists/[id]/items`(3) · `schedule-parse`(2) · `AppShell` · `ConsultingView` · `RefListsView` · `boq-docs-tab` · `ContractDetailView` · `forecast-core` · `portal-core` · `portal-server` · `schedule/route` | حية كلها بالفحص الحر | **إصلاح الأنواع** (تفصيل §1.3) |

**الحصيلة المحسوبة مسبقًا:** الحذف يحل 145 خطأ (بإضافة GroupsView بعد اكتشافها)، والإصلاح يحل 26 — الإجمالي 171 → **الهدف: tsc = 0**.

## §1.3 إصلاحات الأنواع الحية — ملفًا ملفًا (نوعي حصرًا ما لم يُستثنَ)

1. `schedule-activities-core.ts` — توسيع `ScheduleActivityRow` بثلاثة حقول اختيارية تعكس ما يُرسله المسار فعليًا
   منذ ب3: `isSummary?: boolean` (المسار يعيد غير الملخصة حصرًا) · `float?: number | null` · `linkedItemNo?: string`.
   النواة لا تقرأ الثلاثة (بناء الشجرة بالاسم والترتيب حصرًا) — فصفر سلوك، وتوقعات الاختبارات القائمة تُرضى كما هي.
2. `boq-types.ts` — `BoqItemDTO.deleted?: boolean` (حذف ناعم قائم بالمخطط؛ مسار `/boq` يفلتره خادميًا فالفحص العميلي دفاع حصرًا).
3. `contrack-core.ts` — `isDueNowLine(l: Pick<ComputedPlanLine, "remaining" | "state" | "daysDiff">)` — المسند يقرأ
   الثلاثة حصرًا (موثق بالجسم) و`PortalDueLineLike` يحملها فتسري عليه، و`dueNowStrict` يجتاز `ComputedPlanLine` كاملًا سلوكًا كما هو.
4. `portal-core.ts` + `portal-server.ts` — `validatePortalToken(row: Pick<PortalTokenRow, "expiresAt" | "revokedAt"> | null)`
   (الجسم يقرأ الاثنين حصرًا) و`portalLinkStatus` تمرر صفها مباشرة بلا حشو حقول زائفة. **ملاحظة موثقة:** هذا خطأ
   النوع الوحيد في شيفرة ر5-ب — سلوك التحقق الحي صحيح أصلًا (الهاش يفهرس قبل القراءة و`lastUsedAt` يكتب على `row.id`) — إصلاحه نوعي حصرًا.
5. `forecast-core.ts` — `ForecastItemInput` ينقصه `amount` الموجود بـ`BoqStateItemInput` فلا يجتاز البنيوي. الإضافة
   `amount: number` + تمريره من المسارين (forecast وdashboard) بـ`amount: Number(it.amount)` — و**الدليل على صفر سلوك**:
   `deriveBoqItemStructure` لا يقرأ `amount` إطلاقًا (يقرأ الحذف الناعم وتواريخ الملاحق حصرًا) وباقي رياضيات م1 من
   qty/unitPrice وأسطر المستخلصات — فالحقل المُضاف معطل الحساب حصرًا فيصحح النوع دون نتائج.
6. `import/schedule-parse.ts` — `ExcelJS` قيمة مستوردة ديناميكيًا لا نطاق أنواع؛ الإصلاح `import type { Buffer, CellValue } from "exceljs"`.
7. `contracts/[id]/schedule/route.ts` — `JSON.parse(...) as unknown[]` مع حارس سطر/كائن (السلوك الحي نفسه كان يتسامح مع الكائنات).
8. `ref-lists-shared.ts` — `refItemInclude` بتعليق `Prisma.RefItemInclude` بدل `as const` (الـreadonly العميق لا يجتاز
   include بـPrisma) — وثلاثة أخطاء متسلسلة في مسارين (ref-items/[id] وref-lists/[id]/items) تُحل بها لأن أنواع
   `full` المتسلسلة كانت منتجَ فشل الـinclude.
9. `nav-structure.ts` — `NavModule.icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>`
   (استدعاء createElement يمرر الاثنين — وLucideIcon يقبلها سلوكًا كما هو).
10. `ConsultingView.tsx(446)` — **عيبة حية انكشفت بالفحص النوعي**: `ProjectsSection` يستلم `SectionCommon` الذي
    يفرض `onAuthError` والاستدعاء لا يمرره (بينما كل الأقسام الأخرى تمرره) → انقطاع الـ401 بقسم المشاريع.
    الإصلاح: تمريره كالأقسام.
11. `GroupsView.tsx` — **أُلغي باندماجها في الكيتيم**: الاكتشاف الحي أثبت صفر مستوردات (مطابقة جزئية خادعة مع
    `ContractGroupsView`) — والحصيلة تحولت من إصلاحين إلى حذف. الملاحظة المنقولة للمالك §1.5: عيبة منتقي
    العقود كانت هنا والملف ميت أصلًا — والمكون الحي يستهلك `customerName` المسطحة بشكل صحيح.
12. `RefListsView.tsx(527)` — `apiPost<{ list?: RefListDTO }>(...)` بدل `apiPost` العام.
13. `boq-api.ts` — `updateDoc` يعيد تفصيل الوثيقة **مسطحًا** (مصدره `docDetail` الموثق بالمسار — PATCH يعيد
    `ok(detail)`) لا `{ doc }` — فالتصريح `request<BoqDocDetailDTO>`. وثيقة العقد تحمل `status` فصح toast
    `boq-docs-tab(415)` يصح بالنوع دون مساس.
14. `ScheduleSection.tsx` — `onAuthError: (e: unknown) => void` (كان `() => void` بينما المستدعي يمرر معالجًا بأي
    وسيط) والنادي يمرر الخطأ الفعلي `onAuthError(stateQuery.error)` — **عيبة حية**: الـ401 كان يصل المعالج بلا
    وسيط فتفشل عتبة `e instanceof ApiError && 401` ولا يعمل التحويل لصفحة الجلسة من قسم البرنامج الزمني.
    + `linkTarget` بحالة `ScheduleActivityRow | null` بعد التوسيع + `FloatBadge` يقبل `undefined`.

**الحاجز المعلن قبل الكود:** صفر تغييرات مخطط (لا جداول ولا أعمدة ولا enums) · الحذف للكيتيم بالدليل حصرًا ·
الإصلاحات نوعية حصرًا في الحي إلا العيوب الثلاثة المعلنة أعلاه (10/11/14) وهي إصلاح سلوك إلى النية الموثقة لا
تغيير سلوك قائم صحيح · الاختبارات 1297 تبقى خضراء · lint صفر · tsc صفر (وهو معيار الإغلاق نفسه).

## §1.4 التحقق الحي المخطط

1. tsc = 0 · bun test أخضر كاملًا · lint = 0 · `git diff prisma/schema.prisma` فارغ.
2. بذر محلي (`DATABASE_URL=postgresql://contrack@localhost:5433/contrack` + seed حساب المدير المحلي) ثم تحقق حي:
   - `/` تسجيل دخول وعرض — الصفحة الرئيسية.
   - عقد: تاب البرنامج الزمني (ScheduleSection بعد توسيع الأنواع) والتنبؤ بقسمه الثلاثي.
   - المجموعات: منتقي العقود يعرض خيارات بلا انهيار (إصلاح `customerName`).
   - الاستشارات: قسم المشاريع يرندر (تمرير onAuthError).
   - تدخين الرفض: `/api/expense-accounts` و`/api/archive` و`/api/gateway/clearing` الآن **404** (كانت 500 حتميًا).
3. الرفع ثم التحقق الثلاثي: GitHub متزامن · Vercel READY + تدخين الإنتاج (200 للجذر و401 محرس و404 للكيتيم) ·
   Supabase صفر تغييرات مخطط بحكم التصميم (git diff فارغ دليله).

## §1.5 ملاحظات للمالك (خارج التنفيذ)

- **أمر اللقطة الآلية أعاد ملفات محذوفة** — القرار الموثق هنا استعادة النية؛ يُقترح (بأمر المالك) قاعدة تجعل
  فحص الأنواع حاجزًا إلزاميًا (`tsc --noEmit` مع lint) حتى لا تعود الثغرة.
- **خانة البحث بمنتقي عقود المجموعات عديمة الأثر واقعيًا** (الـq لا يقرأه خادم ولا عميل) — بند صغير مستقبلي بأمر المالك.
