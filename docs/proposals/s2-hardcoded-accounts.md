# جرد الأكواد الثابتة للحسابات — الجولة S2 (S2-0 — قراءة فقط، بلا أي كود)

> الغرض: كل مكان في الكود يعتمد على **كود حساب** أو **اسم حساب** ثابت، مصنفًا بالدور،
> مع قرار الاستبدال في S2-2 (`resolveDefaultAccount(role)`) أو السبب الصريح لعدم الاستبدال.
> أُنجز قبل كتابة أي كود في الجولة (شرط المالك). السطر هنا = سطر بصلة الكود الحالي.
> الأدوار الثمانية المطلوب استبدالها = مفاتيح S2-2 حرفيًا: `accounts.receivable ·
> accounts.customerAdvances · accounts.cash · accounts.bank · accounts.chequesReceivable ·
> accounts.chequesPayable · accounts.bankFees · accounts.retainedEarnings`.

## §1 الأدوار الثمانية — مواضع الاستبدال في S2-2

| # | الدور (المفتاح) | الكود الافتراضي | الملف : السطر | الاستخدام الحالي | الاستبدال في S2-2 |
|---|---|---|---|---|---|
| 1 | ذمم العملاء `accounts.receivable` | 1121 | `src/lib/subsidiary-server.ts:79` | `findFirst({ code: AR_PARENT_CODE })` — إيجاد الأب عند ضمان فرعي العقد (1121xxxx) | البحث بالكود يأتي من `resolveDefaultAccount("receivable")` والسقوط للثابت `AR_PARENT_CODE` |
| 2 | ذمم العملاء | 1121 | `src/lib/report-server.ts:265` | `startsWith: "1121"` — تجميع ذمم العقد بكشف الحساب | `startsWith(كود المفتاح المُقرأ)` — السقوط 1121 |
| 3 | ذمم العملاء | 1121 | `src/lib/subsidiary-core.ts:14` | ثابت `AR_PARENT_CODE` — اشتقاق كود الفرعي الحتمي (بنيوي) | الثابت يظل القيمة الافتراضية؛ الاستهلاك الخادمي (§1-#1) يقرأ الإعداد — الاشتقاق النقي بلا DB لا يُمس |
| 4 | دفعات مقدمة من العملاء `accounts.customerAdvances` | 2140 | `src/lib/invoice-server.ts:323` | `findFirst({ code: "2140", isActive: true })` — طرف استرداد الدفعة في قيد المستخلص | `resolveDefaultAccount("customerAdvances")` — سقوط 2140 |
| 5 | دفعات مقدمة من العملاء | 2140 | `src/lib/invoice-server.ts:453` | نفس البحث — حساب سقف استرداد الدفعة المجمّع (`computeAdvanceRecoveryForContract`) | كما هو أعلاه |
| 6 | دفعات مقدمة من العملاء | 2140 | `src/lib/report-server.ts:273` | `startsWith: "2140"` — تجميع الدفعات المقدمة بكشف الحساب | `startsWith(كود المفتاح المُقرأ)` |
| 7 | الصندوق `accounts.cash` | 1111 | `src/lib/journal-server.ts:393-402` | `ensureStandardAccountForName`: أي اسم يحوي «صندوق/نقد» ⇒ كود 1111 ثم `ensureAccountByCode` | الكود المُحسوم من `resolveDefaultAccount("cash")` بسقوط 1111 — الخريطة النصية تبقى بوابة الأسماء لا بالأكواد |
| 8 | البنك `accounts.bank` | 1112 | `src/lib/journal-server.ts:393-402` | نفس الدالّة: «بنك» ⇒ 1112 | `resolveDefaultAccount("bank")` بسقوط 1112 |
| 9 | أوراق القبض `accounts.chequesReceivable` | 1130 | `src/lib/cheque-server.ts:260` | `ensureAccountByCode(tx, CHEQUE_RECEIVABLE_CODE …)` — دائن قيد سند القبض بشيك (جولة 12) | الكود من `resolveDefaultAccount("chequesReceivable")` — الثابت يظل سقوطًا |
| 10 | أوراق الدفع `accounts.chequesPayable` | 2130 | `src/lib/cheque-server.ts:264` | `ensureAccountByCode(tx, CHEQUE_PAYABLE_CODE …)` — مدين قيد سند الصرف بشيك | `resolveDefaultAccount("chequesPayable")` بسقوط الثابت |
| 11 | أوراق القبض/الدفع | 1130/2130 | `src/lib/cheque-constants.ts:121,124` | `CHEQUE_RECEIVABLE_CODE`/`CHEQUE_PAYABLE_CODE` — ثوابت نقية تستهلكها cheque-server فقط | الثوابت تبقى القيم الافتراضية المعلمة للسقوط |
| 12 | رسوم وعمولات بنكية `accounts.bankFees` | 5260 | `src/lib/cheque-server.ts:340` | `ensureAccountByCode(tx, CHEQUE_BANK_COMMISSION_CODE …)` — مدين رسوم ارتجاع الشيك | `resolveDefaultAccount("bankFees")` بسقوط 5260 |
| 13 | رسوم وعمولات بنكية | 5260 | `src/lib/voucher-server.ts:601` | `ensureBankCommissionAccount`: `findFirst({ code: "5260", type: "expense" })` ثم بالاسم ثم **إنشاء** 5260 | القراءة أولًا من `resolveDefaultAccount("bankFees")`؛ ضمان الوجود (إنشاء الحساب النظامي) يظل على الكود الافتراضي إن لم يوجد حساب المفتاح أصلًا |
| 14 | رسوم وعمولات بنكية | 5260 بالاسم | `src/lib/voucher-server.ts:1326` و`:1665` | `postNamedEntry({ debit: { name: "عمولات بنكية" } …})` — مدين الرسوم **بالاسم** عبر الحاسم النصي (LEGACY_ACCOUNT_MAP) | الإرسال بـ`accountId` محسوم من `resolveDefaultAccount("bankFees")` — لا اعتماد على الحاسم النصي |
| 15 | الأرباح المحتجزة `accounts.retainedEarnings` | 3300 | `src/lib/fiscal-close-server.ts:34` | `resolveRetainedEarnings`: بالكود 3300 ثم XBRL `ifrs-full:RetainedEarnings` ثم خطأ صريح | القراءة أولًا من `resolveDefaultAccount("retainedEarnings")` ثم سلسلة السقوط القائمة كما هي (كود → XBRL → خطأ) |

**أدوار النقد/البنك الإضافية التي تُقرأ بالاسم لا بالكود (توثيق — تظل بالاسم):**

| الموضع | الاستخدام | القرار |
|---|---|---|
| `src/lib/voucher-server.ts:102-115` (`methodIncludes`/`openingForAccount`) | تصنيف طرف السند نقدًا/بنكًا **بالاسم** لفتح الرصيد الافتتاحي | يظل بالاسم — حساب الأرصدة الافتتاحية إعداد قائم (`openingBalanceBank/Cash`) لا يُمس في S2 |
| `src/components/contrack/VoucherPage.tsx:90` | `ACCOUNT_OPTIONS = ["صندوق", "بنك"]` — حقل السند النصي | يظل بالاسم — يُحسم خادميًا عبر §1-#7/#8 |
| `src/app/api/cheques/route.ts:17-18` → `listChequeBankAccounts` (`cheque-server.ts:475-482`) | قائمة الإيداع/التحصيل تعرض **كل** أصول الأوراق النشطة | **S2-3 يحلها**: المؤهل بدور الحساب (نقد/بنك من المفتاحين + أشجارهما) لا بالاسم ولا «كل الأصول» |

## §2 مواضع لا تُستبدل — والسبب الصريح

| الموضع | الدور | السبب |
|---|---|---|
| `src/lib/accounting-core.ts` (شجرة البذرة كاملة 1000→5999) | تعريف الدليل ذاته | الاستبدال دائري: المفتاح يختار حسابًا من الدليل، والبذرة هي التي تُنشئ الحسابات. بذرة المالك الكويتية ثابتة (Task 102) |
| `src/lib/accounting-journal.ts:181-219` `LEGACY_ACCOUNT_MAP` | كل الأدوار (خريطة أسماء قيود قديمة) | تخص **بيانات موروثة** تُحسم لأول مرة لا حركة جديدة؛ تغييرها بالإعدادات يفسد ترحيل القيود القديمة. الأكواد المُحسومة للنقد/البنك عبرها تمر بدلالة §1-#7/#8 في `ensureAccountByCode` نفسها |
| `src/app/api/accounts/route.ts:97-101` `FUNCTION_HINTS` | تنبيه إنشاء حسابات يدوية | تحذير UX معلومي («وظيفة لها حساب قياسي») — بلا ترحيل؛ استبداله بالإعدادات يربط تحذير الإنشاء بمفتاح قابل للتغيير فيضيع معنى الدرس (TEST 1100/1121/1122) |
| `src/lib/posting-rules-core.ts:156,167` (`defaultDebitCode: "5260"/"1121"`) | قوالب بذر قواعد الترحيل | قوالب **بذر** صفوف `posting_rules` عند أول استعمال لكل شركة — البيانات المبذورة تُعدّل لاحقًا من شاشة القواعد نفسها؛ جعلها ديناميكية يجعل البذر يتبع إعدادًا قد يتغير بعد البذر فتتلخبط المقارنة «المعدّل ≠ المدمج» |
| `src/lib/subsidiary-core.ts:17` `WIP_CONTROL_CODE = "1125"` + `subsidiary-server.ts:36` (`1120` الأب) | أعمال تحت التنفيذ | خارج الأدوار الثمانية المطلوبة — WIP تحكم بنيوي بذرة ثابتة (docs/subsidiary-wip-design.md) |
| `src/lib/tax-core.ts:38-48` `TAX_ACCOUNT_PINS` (5400/2170 زكاة · 5300/2180 أجانب) | ضريبة (مخصصات قائمة) | الزكاة وضريبة الأجانب مخصصان **قائميان** بمخطط خاص — لا علاقة لهما بمفتاح `taxes.enabled` الجديد (S2-6/S4 الضرائب على الفواتير) — ولا محرك ضرائب في هذه الجولة |
| `src/lib/hr-server.ts:19,69-71,126,191` + `hr-provision-core.ts` (2160/2161/2210/2211/5210/5211) | رواتب ومخصصات HR | خارج الأدوار الثمانية — جولة HR |
| `src/lib/warehouses-constants.ts:53-54` (1160 مخزون · 5115 فروق الجرد) | فروق (المخازن) | خارج الأدوار الثمانية — دور «فروق» هنا خاص بالجرد المخزني (جولة المخازن) |
| `src/lib/sales-constants.ts:15` (5116) + `sales-server.ts:67` (5110) | تكلفة المبيعات | خارج الأدوار الثمانية — جولة المبيعات |
| `src/lib/custody-server.ts:735-755` + `journal-server.ts:285-305` (1140/114001) | عُهد وسلف الموظفين | خارج الأدوار الثمانية («سلف» المطلوبة = دفعات مقدمة من العملاء 2140 — §1-#4/#5/#6) |
| `src/lib/accounting-merge-core.ts:54,86-87` (1140/5300) | دمج الشجرات القديمة | منطق ترحيل بيانات موروثة (Task 105) — لا حركة جديدة |
| `src/lib/voucher-server.ts:605` (5300) | أ-parent لإنشاء 5260 | جزء من ضمان حساب الرسوم النظامي (§1-#13) — يُستخدم فقط عند الإنشاء الأول |

## §3 قاعدة الاستبدال المعتمدة في S2-2 (ملخص قرار)

1. **دالة واحدة** `resolveDefaultAccount(role)` تقرأ مفتاح `accounts.*` من مخزن S2-1
   وتسقط على الكود الثابت الحالي إن لم يوجد إعداد — **بلا إعداد = نفس الكود القديم حرفيًا** (اختبار لكل دور).
2. الحسم الخادمي بالأسماء (`resolveNamedSide`/`ensureStandardAccountForName`/قوائم السند النصية)
   يظل كما هو — المفاتيح تُدخل حيث يُبحث **بالكود** أو حيث يُبنى طرف قيد برمجيًا (§1).
3. لا أثر رجعي على قيود قائمة، ولا إعادة تصنيف — التغيير يخص الترحيلات الجديدة بعد الحفظ فقط.
4. ما لم يُستبدل (§2) موثق أعلاه بسببه — ولا يُستبدل في هذه الجولة بلا قرار مالك صريح.
