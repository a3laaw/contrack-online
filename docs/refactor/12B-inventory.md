# جولة 12B — الجرد المكتوب (12B-1)

- التاريخ: 2026-12-09 · البصلة: `a8623fc` (main) · المنهج: `rg 'ملغ[ىي]'` و`rg` لأنماط التعريفات على `src` كاملًا + قراءة السياق لكل موضع — **من الملفات الفعلية لا الذاكرة**.
- قاعدة التصنيف (أ): «مطابق» = المدخل `number` حصرًا وبلا مصدر نص (فروق الغلاف لا تظهر) — الفرق النظري الوحيد المدوَّن: `NaN` ⇒ «NaN» بدل «0.000» ومستحيل بمصادر الاستدعاء.
- قاعدة التصنيف (ب): النوع ∈ {كتابة مخزنة، مقارنة بصيغة واحدة، مصفوفة قراءة بصيغة واحدة، مصفوفة قراءة بالصيغتين، عرض (نص/تعليق/شارة)}؛ «باغ مقارنة» = مقارنة بصيغة غير الصيغة التي تكتبها وحدة الموضع نفسها.
- ما لم يُفحص: ملفات خارج `src` (tests/docs)؛ لا مقارنات خارجها في هذا النطاق.
- **تحديث 12C-3 (2026-12-09، البصلة 1166e4a):** تحقق بـ`rg` جديد من الصفوف الثمانية المطابقة — كلها منفّذة في 12B-4 ولا تعريف محلي متبقٍ لأي منها. الصفوف المختلفة عمدًا (13) فُحصت عيّنة شاملة وما زالت كما هي بلا لمس. قاعدة فروق الغلاف (12C): `Number(n)||0` مقابل `Number(n||0)` أو `n.toLocaleString` بلا لف تُعدّ مطابقة فقط لو المدخل `number` بلا مصدر نص — **تطبيقها في 12C-2 على مواضع r3 المضمنة المستبدلة**: evm-core 310/311 (مدخل `number|null` مُحرس بـ`!== null`)، opportunities-core 54 (مُراكم رقمي)، custody-server 723 (مُراكم من `Number(v.amount)`)، hr-server 237 (مُراكم من `Number()` وبطاقة format لأن r3 المحلية المستوردة هناك نسخة EPSILON)، WarehousesView 78 (بَرامتر مُعلن `n: number`) — كلها بلا أي مصدر نص. لم تُضف استبدالات جديدة تغيّر سلوك NaN/null.

═══════════════════════════════════════════
## (أ) التعريفات المحلية لدوال التنسيق خارج src/lib/format.ts (26 موقعًا حقيقيًا + 7 إيجابيات زائفة)
═══════════════════════════════════════════

| # | الملف:السطر | الجسم الحرفي (مختصر) | التصنيف | يُستبدل في 12B-4؟ |
|---|---|---|---|---|
| 1 | src/lib/voucher-describe.ts:22 | `fmt3 = (n) => n.toLocaleString("en-US",{min:3,max:3})` | مطابق لدالة **formatKWD** — مدخل number حصرًا (استدعاءات 80/209/227 بأرقام حسابية) | نعم — **منفّذ (12B-4)** |
| 2 | src/lib/contract-create.ts:21 | نفس الجسم | مطابق لـ**formatKWD** — مدخل number (amountGuardStrictMessage `amount:number`) | نعم — **منفّذ (12B-4)** |
| 3 | src/lib/report-server.ts:55 | `fmt3(n){return Number(n\|\|0).toLocaleString("en-US",{3,3})}` | مطابق **حرفيًا** لجسم formatKWD نفسه (Number(n\|\|0)) — مُصدَّرة ولا مستورِد خارجي (فحص grep) | نعم (حذف + إعادة تصدير الاسم) — **منفّذ (12B-4)** |
| 4 | src/lib/import/normalize.ts:131 | `export fmt3(n){n.toLocaleString("en-US",{3,3})}` | مطابق لـ**formatKWD** — غير مستدعاة داخل الملف، تُستهلك من parse-core/execute بأرقام | نعم (إعادة تصدير) — **منفّذ (12B-4)** |
| 5 | src/lib/import/boq-parse.ts:592 | `fmtNum(n){round3(n).toLocaleString("en-US",{max:3})}` | مختلف عمدًا — بلا minimumFractionDigits («1,234.5» لا «1,234.500») سياق الاستيراد | لا |
| 6 | src/lib/doc-template-server.ts:125 | `fmtNumber(n){Intl en-US {max:3}}` | مختلف عمدًا — قوالب المستندات، بلا minimum | لا |
| 7 | src/lib/doc-template-server.ts:129 | `fmtDate(d: Date\|string\|null)` → `""` مع تحويل Date | مختلف عمدًا — مدخل Date ونتيجة فارغة لا «—» | لا |
| 8 | src/components/contrack/DevConsoleView.tsx:195 | `fmtDate(v){toLocaleDateString("ar")}` و«—» | مختلف عمدًا — عرض عربي كامل للتاريخ | لا |
| 9 | src/components/contrack/WarehousesView.tsx:77 | `export fmtQty(n){Math.round(n*1000)/1000 → fmtNum(...)}` | مختلف عمدًا — بفواصل آلاف (عكس fmtQty في format.ts: String بلا فواصل) | لا |
| 10 | src/components/contrack/hr/LaborSection.tsx:39 | `fmtNum(n){Intl ar-KW {max:0}.format(Math.round(n\|\|0))}` | مختلف عمدًا — أعداد صحيحة بلا كسور | لا |
| 11 | src/components/contrack/hr/LaborSection.tsx:42 | `fmtMoney(n){Intl ar-KW {3,3}.format(n\|\|0)}` | مختلف عمدًا — ar-KW بأرقام عربية-هندية + n\|\|0 | لا |
| 12 | src/components/contrack/SubDeleteDialog.tsx:103 | `fmt3(x: number\|string\|null\|undefined){Number(x\|\|0).toLocaleString("en-US",{3,3})}` | مطابق **حرفيًا** لجسم formatKWD وبتوقيع مدخلاته نفسه | نعم — **منفّذ (12B-4)** |
| 13 | src/components/contrack/GapsDialog.tsx:58 | `money = (x)=> x.toLocaleString("en-US",{3,3})` | مطابق لـ**formatKWD** — مدخل number من صفوف API (amount/planTotal/itemsTotal أرقام غير فارغة عند الاستدعاء) | نعم — **منفّذ (12B-4)** |
| 14 | src/components/portal/PortalPageView.tsx:48 | `fmt3(n){new Intl.NumberFormat("en-US",{3,3}).format(n)}` | مطابق لـ**formatKWD** — نفس مسار Intl الذي تستدعيه toLocaleString؛ المدخل number وأغلب المواضع عبر `num()` | نعم — **منفّذ (12B-4)** |
| 15 | src/components/contrack/ContractNewPage.tsx:111 | `fmtK = (n)=> n.toLocaleString("en-US",{3,3})` | مطابق لـ**formatKWD** — نفس جسم fmt3 المباشر، مدخل number | نعم (باسم fmtK محفوظ) — **منفّذ (12B-4)** |
| 16 | src/components/contrack/CustodyReports.tsx:56 | `money = (v)=> Math.abs(Number(v)\|\|0)<0.0005 ? "" : fmt3(v)` | مختلف عمدًا — إفراغ الصفر (**مثال المالك الموثق في 12A**) | لا |
| 17 | src/components/contrack/ContractDetailView.tsx:1741 | `money = (n)=> moneyWithCurrency(n, cur)` | مربوط بالفعل بدالة format.ts (توحيد 12A-1-و) — ليس تعريفًا مكررًا | لا (مكتمل) |
| 18 | src/components/contrack/ContractDetailView.tsx:4487 | نفسه | كما فوق | لا (مكتمل) |
| 19 | src/app/api/contracts/[id]/pay-export/route.ts:46 | نفسه | كما فوق | لا (مكتمل) |
| 20 | src/lib/pdf/statement-html.ts:25 | `export fmt3(n){return formatKWD(n)}` | مكتمل توحيده (12A-1-ز — تفويض) | لا (مكتمل) |
| 21 | src/lib/pdf/invoice-html.ts:20 | نفسه | مكتمل توحيده (12A-1-ز) | لا (مكتمل) |
| 22 | src/lib/pdf/invoice-html.ts:108 | `money(v){ v ? fmt3(v) : "—" }` | مختلف عمدًا — شرطة للصفر في HTML | لا |
| 23 | src/lib/pdf/bank-recon-html.ts:120 | `money(v, cls="money"){<td class>}` | مختلف عمدًا — غلاف HTML بخانة جدول وصنف سالب | لا |
| 24 | src/lib/pdf/financial-statements-html.ts:154 | `money(v, cls){<td> v ? fmt3 : "—"}` | مختلف عمدًا — غلاف HTML | لا |
| 25 | src/components/contrack/DailyCostSection.tsx:62 | `money(n): React.ReactNode` — span بلون السالب حول **formatKWD** | مختلف عمدًا — غلاف JSX | لا (يستدعي formatKWD أصلًا) |
| 26 | src/lib/bank-recon-server.ts:394 | `const fmt = (n)=> r3(n)` | مختلف — تُرجع **number** (تقريب لا تنسيق نص) | لا |

إيجابيات زائفة مستبعدة (ليست دوال تنسيق): `evm-core.ts:444` و`EvmDashboardSection.tsx:105` — «money» اسم حقل/متغير؛ `schedule-parse.ts:395 fmtExcelDate` و`cleanup-section.tsx:76 fmtTs` و`TasksView.tsx:76 fmtDueAt` و`NotificationBell.tsx:40 fmtWhen` و`SignPageView.tsx:49 fmtAmount` — نطاقات زمنية/إدخال مختلفة عمدًا.

**خلاصة (أ):** المطابق الذي سيُستبدل = 8 تعريفات في 8 ملفات (#1,2,3,4,12,13,14,15). المختلف عمدًا = 13 (#5–11، 16، 22–26). المكتمل من 12A = 5 (#17–21). المشبوه = صفر (لا اختلاف سلوكي غير مقصود رُصد؛ فروق NaN المدوّنة أعلاه نظرية وبلا مصدر استدعاء).

**المتبقي بعد 12C-3 (تحقق 2026-12-09 على البصلة 1166e4a):** المطابق غير المنفّذ = **صفر** (الثمانية كلها منفّذة في 12B-4 ووُثّقت أعلاه، وفي 12C-2 وُحّدت مواضع التقريب r3 المتطابقة خارج هذا الجدول). المختلف عمدًا المتبقي = **13** (#5–11، 16، 22–26 — فُحصت وما زالت كما هي). المشبوه المتبقي = **صفر**.

═══════════════════════════════════════════
## (ب) مواضع «ملغى/ملغي» في src — قيم حالة ومقارنات ومصفوفات وعرض
═══════════════════════════════════════════

### وحدة العقود — تكتب «ملغى» (المصدر: api/contracts/[id]/route.ts:126 `data.status` مع حرس canTransition + CONTRACT_STATUSES:13)

| الموضع (ملف:سطر) | النوع | الصيغة المقروءة | ملاحظة |
|---|---|---|---|
| lib/format.ts:35 | عرض | — | خريطة شارات |
| lib/lifecycle-transitions.ts:12–16,19 | كتابة (أهداف انتقال) | ملغى | مصفوفة انتقالات موحدة |
| lib/lifecycle-transitions.ts:43 | عرض | — | رسالة انتقال |
| lib/contracts-gaps-server.ts:30 | مصفوفة قراءة بالصيغتين | ملغى+ملغي | **12B-3** |
| lib/report-server.ts:37 | مصفوفة قراءة بالصيغتين | ملغى+ملغي | STATUS_CANCELLED مُصدَّرة — **12B-3** |
| lib/report-server.ts:40,419 | عرض (تعليق) | — | STATUS_HIDE_STATEMENT=[ملغى،ملغي]+[مسودة] مشتقة من 37 |
| lib/report-server.ts:1017 | مصفوفة قراءة بصيغة واحدة (not) | ملغى | شرط contract داخل سندات — متسقة مع الكتابة |
| lib/followup-alerts.ts:11,18,23,28 | مصفوفة قراءة بالصيغتين | ملغى+ملغي | AR_CANCELLED — **12B-3**؛ 16/21/26 تعليقات عرض |
| lib/followup-sections.ts:30,51,113 | عرض (تعليق) | — | مرآة نصية |
| lib/portal-constants.ts:41,44 | مصفوفة قراءة بالصيغتين | ملغى+ملغي (+مسودة) | **12B-3** — ترتيب العناصر محفوظ |
| lib/portal-core.ts:207 | عرض (تعليق) | — | — |
| lib/report-server.ts:557 | عرض (تعليق) | — | — |
| lib/daily-report-server.ts:17، lib/contrack-core.ts:312، lib/accounting-reports-core.ts:7 | عرض (تعليق) | — | — |
| lib/voucher-server.ts:691 | مصفوفة قراءة بصيغة واحدة | ملغى (+مسودة) | notIn عقود |
| lib/voucher-server.ts:911,973 | مقارنة بصيغة واحدة | ملغى | متسقة مع الكتابة |
| lib/import/db-context.ts:24، lib/import/execute.ts:129 | مصفوفة قراءة بصيغة واحدة (not) | ملغى | — |
| lib/import/legacy-core.ts:151,260 | مقارنة بصيغة واحدة | ملغى | قراءة مدخل نصي لأوراق الاستيراد |
| lib/import/parse-core.ts:136 | عرض (تعليق) | — | — |
| lib/maintenance-server.ts:796 | مقارنة بصيغة واحدة | ملغى | متسقة |
| lib/contract-groups-core.ts:11 | مقارنة (ثابت GROUP_CANCELLED) | ملغى | ثابت الوحدة |
| lib/contract-groups-core.ts:50,67 | عرض | — | رسالة منع |
| api/contracts/[id]/route.ts:13 | كتابة (مصفوفة مدخل) | ملغى | CONTRACT_STATUSES |
| api/contracts/[id]/route.ts:82,121 | عرض | — | — |
| api/contracts/[id]/route.ts:126,216 | **كتابة مخزنة** | — يكتب «ملغى» | مرجع الوحدة |
| api/contracts/[id]/overview/route.ts:146 | مقارنة بصيغة واحدة | ملغى | متسقة |
| api/contracts/[id]/stages/[stageId]/route.ts:14,48,139 | مصفوفة قراءة بصيغة واحدة + عرض | ملغى | FROZEN_STATUSES |
| api/contracts/[id]/daily-cost/route.ts:17,50 | عرض (تعليق) | — | — |
| api/contracts/[id]/boq/route.ts:62 | عرض (تعليق) | — | — |
| api/contracts/progress-board/route.ts:20 | مصفوفة قراءة بصيغة واحدة | ملغى (+مسودة،مغلق) | — |
| api/dashboard/route.ts:72، api/projects/hub/route.ts:21، api/reports/profitability:30، api/reports/dues:22 | مصفوفة قراءة بصيغة واحدة | ملغى (+مسودة) | — |
| api/customers/route.ts:16، api/reports/customers-full:27 | مصفوفة قراءة بصيغة واحدة (not) | ملغى | — |
| api/customer-file/[id]/route.ts:113,146,152 | مقارنة بصيغة واحدة | ملغى | متسقة |
| api/customer-file/[id]/print/route.ts:94,102 | مقارنة بصيغة واحدة | ملغى | متسقة |
| api/statement/customer/[id]/route.ts:28 و…/pdf:37 | عرض (رسالة) | — | — |
| api/warehouses/docs/route.ts:157,158 | مقارنة بصيغة واحدة | ملغى | متسقة |
| api/contract-groups/route.ts:53 | عرض (تعليق) | — | — |
| components/contrack/CustomerFilePage.tsx:1191,1197 | مقارنة بصيغة واحدة | ملغى | متسقة؛ 1193 تعليق، 1370 عرض شارة |
| components/contrack/VoucherPage.tsx:486,495، ClaimNewPage.tsx:231,256 | مقارنة بصيغة واحدة | ملغى | متسقة |
| components/contrack/ContractDetailView.tsx:359,378,1248,1254,1264 | كتابة (هدف حوار الحالة) + عرض | ملغى | متسقة مع كتابة العقد؛ 343/2017/2152 تعليقات، 2175/1921 مقارنات واحدة متسقة، 2463 عرض |
| components/contrack/InvoiceNewPage.tsx:132، ContractGroupsView.tsx:374، CommentEditPage.tsx:88، TaskEditPage.tsx:94، ContractProgressView.tsx:570 | مقارنة بصيغة واحدة | ملغى | متسقة؛ ContractGroupsView 420/464 عرض |
| components/contrack/contrack-types.ts:85,99,103 | مصفوفات عرض/مدخل | ملغى | حالات العقد + السبب الإلزامي |
| components/contrack/warehouses/DocsSection.tsx:371، BalancesSection.tsx:382 | مقارنة بصيغة واحدة | ملغى | متسقة |
| components/contrack/hr/LaborSection.tsx:150,844 | مقارنة بصيغة واحدة | ملغى | متسقة |
| components/contrack/CustodyView.tsx:88 | مقارنة بصيغة واحدة | ملغى | Set دفاعي |

### وحدة عقود الباطن — تكتب «ملغى» (المصدر: SUBCONTRACT_STATUS_CANCELLED = «ملغى»، مسار sub-contracts/[id]/route.ts — ثابت 12A)

| الموضع | النوع | الصيغة المقروءة | ملاحظة |
|---|---|---|---|
| lib/subcontract-constants.ts:15 | ثابت الكتابة | — يكتب «ملغى» | مرجع الوحدة |
| lib/subcontract-constants.ts:22 | مصفوفة قراءة بالصيغتين | ملغى+ملغي | SUBCONTRACT_CANCELLED_DB_STATUSES — دفاعية موثقة |
| lib/subcontract-constants.ts:29–30 | مقارنة بالصيغتين | ملغى+ملغي | isCancelledStatus — قراءة فقط |
| api/sub-contracts/[id]/route.ts:178 | كتابة (مدخل) | — | يستخدم الثابت |
| api/sub-contracts/[id]/plan/route.ts:41، …/plan/distribute:25 | مقارنة بصيغة واحدة | ملغى | متسقة |
| api/sub-certificates/route.ts:131 | مقارنة بصيغة واحدة | ملغى | متسقة |
| api/subcontractors/route.ts:27؛ api/subcontractors/[id]/route.ts:73,74,128؛ …/[id]/ledger:136 | مقارنة/فلتر بصيغة واحدة | ملغى | متسقة — الاحتياط التاريخي بالصيغتين مؤجل (انظر القائمة) |
| api/contracts/[id]/overview/route.ts:57 | مصفوفة قراءة بالصيغتين | ملغى+ملغي | **12B-3** |
| api/reports/profitability/route.ts:75 | مصفوفة قراءة بالصيغتين | ملغى+ملغي | مصفوفة حرفية إضافية — **مؤجلة خارج نطاق 12B-3 الستة** |
| api/reports/dues-board/route.ts:30,69 | مصفوفة قراءة بالصيغتين | ملغى+ملغي | مصفوفة حرفية إضافية — **مؤجلة** |
| api/reports/dues-board/route.ts:25 | مصفوفة قراءة بالصيغتين | ملغى+ملغي (عقود +مغلق) | مصفوفة حرفية إضافية — **مؤجلة** |
| api/reports/customer-statement/route.ts:170 | مصفوفة قراءة بالصيغتين | ملغى+ملغي (+مسودة) | مصفوفة حرفية إضافية — **مؤجلة**؛ السطر 8 تعليق |
| api/contracts/[id]/boq/route.ts:66 | مصفوفة قراءة بصيغة واحدة (not) | ملغى | متسقة |
| lib/report-server.ts:545,1008,1463 | مصفوفة قراءة بصيغة واحدة (not) | ملغى | متسقة مع الكتابة — الاحتياط التاريخي مؤجل |
| lib/voucher-server.ts:495,1072 | مصفوفة قراءة بصيغة واحدة (not) | ملغى | متسقة — الاحتياط التاريخي مؤجل |
| lib/contract-groups-server.ts:63 | مصفوفة قراءة بصيغة واحدة (not) | ملغى | متسقة |
| api/payment-link/route.ts:80 | مقارنة بصيغة واحدة | ملغى | متسقة |
| components/contrack/SubcontractorLedger.tsx:75,84 | مقارنة بصيغة واحدة | ملغى | متسقة |

### وحدة شهادات الباطن — تكتب «ملغي» (المصدر: SUBCERT_CANCELLED = «ملغي»، phase-a-core.ts:176)

| الموضع | النوع | الصيغة المقروءة | ملاحظة |
|---|---|---|---|
| lib/phase-a-core.ts:176 | ثابت الكتابة | — يكتب «ملغي» | مرجع الوحدة |
| lib/forecast-core.ts:492,523 | عرض (تعليق) | ملغي | — |
| lib/sub-certificate-server.ts:213 | عرض (تعليق) | — | المقارنات الفعلية في الملف استُبدلت بـSUBCERT_CANCELLED في 12A-2-د-2 (الاسم لا يحمل «ملغ» فلا يظهر بالـgrep) |
| components/contrack/SubCertificatesCard.tsx:6,467 | عرض | — | 467 نص «غير الملغي» — نص عرض لا مقارنة |
| components/contrack/PhaseAPayCard.tsx:36 | عرض (خريطة شارات) | ملغي | مفتاح خريطة |

### وحدة الاستشارات — تكتب «ملغي» (المصدر: consulting-constants.ts:80)

| الموضع | النوع | الصيغة المقروءة | ملاحظة |
|---|---|---|---|
| lib/consulting-constants.ts:80 | كتابة (مصفوفة حالات الوحدة) | — | **وحدة مستقلة — لا توحيد** (قرار 12B) |
| components/contrack/ConsultingView.tsx:249 | عرض (خريطة) | ملغي | — |
| components/contrack/ConsultingView.tsx:980 | مقارنة بالصيغة الوحيدة | ملغي | متسقة مع الكتابة |
| components/contrack/ConsultingView.tsx:1007 | مقارنة بصيغة واحدة | ملغي | متسقة |

### وحدة الملحقات — تكتب «ملغى» (المصدر: addendum-server.ts:509 `data.status:"ملغى"`)

| الموضع | النوع | الصيغة المقروءة | ملاحظة |
|---|---|---|---|
| lib/addendum-types.ts:12,13 | كتابة (نوع) | ملغى | — |
| lib/addendum-server.ts:24 | كتابة (مصفوفة حالات) | ملغى | — |
| lib/addendum-server.ts:134,404 | مقارنة بصيغة واحدة | ملغى | متسقة |
| lib/addendum-server.ts:509,521 | **كتابة مخزنة** | — يكتب «ملغى» | مرجع الوحدة |
| api/addendums/[id]/route.ts:118,196؛ …/parts:23,214 | مقارنة/كتابة سجل بصيغة واحدة | ملغى | متسقة |
| components/contrack/AddendumsTab.tsx:229,601,863,864,1022 | مقارنة بصيغة واحدة | ملغى | متسقة؛ 399/1091 عرض |
| components/contrack/contrack-types.ts:1993 | عرض/مدخل | ملغى | ADDENDUM_STATUSES مكررة — خارج نطاق 12B (تسمية لا قيمة) |

### وحدة التعليقات — تكتب «ملغى» (المصدر: api/comments/[id]/route.ts:137 `status:"ملغى"`)

| الموضع | النوع | الصيغة المقروءة | ملاحظة |
|---|---|---|---|
| lib/comments-server.ts:6 | كتابة (مصفوفة حالات) | ملغى | — |
| api/comments/[id]/route.ts:112 | عرض (تعليق) | — | — |
| api/comments/[id]/route.ts:137 | **كتابة مخزنة** | — يكتب «ملغى» | مرجع الوحدة |
| components/contrack/CommentsView.tsx:263 | مقارنة بصيغة واحدة | ملغى | متسقة |
| components/contrack/contrack-types.ts:2688,2700 | عرض/مدخل | ملغى | — |

### وحدة المشتريات PO/PR/RFQ — تكتب «ملغى» (المصادر: api/purchase/orders/[id]/cancel:37، api/purchase/requests/[id]:78، api/purchase/rfqs/[id]:95)

| الموضع | النوع | الصيغة المقروءة | ملاحظة |
|---|---|---|---|
| lib/purchase-constants.ts:7,15,16,17,19 | كتابة (مصفوفات/أهداف PO) | ملغى | ثوابت الوحدة |
| lib/purchase-constants.ts:33,38,39,40,44,45,46,49 | كتابة (مصفوفات/أهداف PR) | ملغى | — |
| lib/purchase-constants.ts:96,101,102,106,107,109 | كتابة (مصفوفات/أهداف RFQ) | ملغى | — |
| lib/purchase-constants.ts:85,146,155,187,200 | عرض (شارات) | ملغى | — |
| lib/purchase-rfq-core.ts:302,308,309 | مقارنة/عرض بصيغة واحدة | ملغى | حارس الترسية — متسقة |
| lib/purchase-core.ts:92,93 | كتابة (حارس انتقال) | ملغى | متسقة؛ 146 عرض |
| lib/purchase-reverse-server.ts:53,67 | مقارنة بصيغة واحدة | ملغى | متسقة؛ 77,124 عرض |
| api/purchase/orders/route.ts:104؛ …/[id]/route.ts:11,70,106 | مقارنة عقد/كتابة مدخل | ملغى | متسقة |
| api/purchase/orders/[id]/cancel/route.ts:11,37 | **كتابة مخزنة** | — يكتب «ملغى» | مرجع PO |
| api/purchase/orders/[id]/receive/route.ts:24,51؛ …/receipts/[docId]/reverse:13 | عرض | ملغى | — |
| api/purchase/price-history/route.ts:8,23 | مصفوفة قراءة بصيغة واحدة (not) | ملغى | متسقة |
| api/purchase/requests/route.ts:91,96؛ …/[id]/route.ts:140 | مقارنة حالة العقد (وحدة العقود) | ملغى | متسقة |
| api/purchase/requests/[id]/route.ts:78 | **كتابة مخزنة PR** | — يكتب «ملغى» | مرجع PR |
| api/purchase/rfqs/[id]/route.ts:87,88,95 | كتابة/مقارنة | ملغى | مرجع RFQ — يكتب «ملغى» |
| api/purchase/suppliers/route.ts:15,53 | قراءة بصيغة واحدة | ملغى | متسقة |
| components/contrack/PurchaseView.tsx:561,564 | مقارنة بصيغة واحدة | ملغى | متسقة؛ 1278 عرض |
| components/contrack/PurchaseRequestsView.tsx:6 | عرض (تعليق) | — | — |
| components/contrack/PurchaseRequestsView.tsx:577,1209,1320 | مقارنة/عرض بصيغة واحدة | ملغى | متسقة |

### وحدة السندات — بلا حالة نصية (علم `cancelled: boolean`؛ المصدر: api/vouchers/[id]/cancel)

| الموضع | النوع | ملاحظة |
|---|---|---|
| lib/voucher-server.ts:1386,1653,1696,1817 | مقارنة علم | ✓ متسقة؛ 485/1132/797 تعليقات |
| api/vouchers/[id]/cancel/route.ts:20؛ api/payment-link/route.ts:159 | مقارنة علم | ✓ |
| components/contrack/VouchersView.tsx:381,384,430,573 | عرض شارة «ملغى» | — |
| components/contrack/InvoicesView.tsx:801؛ AdvancesView.tsx:1045؛ HRView.tsx:2619 | عرض | — |
| components/contrack/PurchaseView.tsx:1277,1278 | مقارنة علم + عرض | — |
| lib/custody-reports.ts:225، lib/custody-reports-core.ts:11، lib/sub-delete-server.ts:384 | عرض/مقارنة علم | متسقة |

### وحدات بحالة إنجليزية `cancelled` (مستقلة — لا توحيد مع العربي)

| الوحدة | المواضع | ملاحظة |
|---|---|---|
| القيود المحاسبية | lib/journal-server.ts:606 (مقارنة ✓)؛ VouchersView:665 وJournalEntriesView:149 (عرض) | قيمة مخزنة إنجليزية |
| أذون المخازن | lib/warehouses-constants.ts:50 (تسمية عرض)؛ lib/purchase-reverse-server.ts:77,124–125؛ api/warehouses/docs/[id]/cancel:29؛ lib/maintenance-server.ts:720 (مقارنات ✓)؛ DocsSection:204,293,743,788,831 (عرض) | قيمة مخزنة إنجليزية |
| مسيرات HR | lib/hr-constants.ts:234 (تسمية عرض)؛ api/hr/payroll/[id]/cancel:34 وpay:32 (مقارنات ✓) | قيمة مخزنة إنجليزية |
| الاشتراكات SaaS | lib/saas-core.ts:23 (تسمية)؛ lib/saas-guard.ts:7,31 (رسائل عرض)؛ api/dev/subscriptions:66,84,102,103 (مقارنات/كتابة ✓) | قيمة مخزنة إنجليزية |
| الإقرارات الضريبية | lib/tax-core.ts:33 (تسمية عرض)؛ lib/tax-server.ts:27,111,266 (تعليقات/توثيق)؛ ZakatXbrlView:375,396,563 (عرض) | قيمة مخزنة إنجليزية |
| أوامر التشغيل الصيانة | lib/maintenance-core.ts:55,170 (تعليقات/علم materialsDocCancelled) | علم boolean |

### خلاصة (ب) ونتائجها

- مواضع مقارنة/مصفوفات بالصيغتين (قراءة دفاعية): contracts-gaps:30، report-server:37، followup-alerts:11، portal-constants:44، overview:57 — **كلها ضمن 12B-3** + إضافية مؤجلة (dues-board ×3، profitability:75، customer-statement:170).
- مقارنات JS بالصيغتين خارج المصفوفات: **صفر**. مواضع «باغ مقارنة صامت» (مقارنة بصيغة غير مكتوبة الوحدة): **صفر رُصد** في هذا الفحص الكامل — كل مقارنة أحادية تستخدم صيغة الوحدة نفسها («ملغى» للعقود/الباطن/الملحقات/التعليقات/المشتريات، «ملغي» للشهادات والاستشارات، cancelled للأربع وحدات الإنجليزية).
- فجوة دفاعية مؤجلة (لا باغ وفق التعريف لأن المقارنة بصيغة الكتابة نفسها): فلاتر `not:"ملغى"` على عقود الباطن في report-server:545/1008/1463، voucher-server:495/1072، contract-groups-server:63، subcontractors/*، payment-link:80 — لو وُجد صف باطن مخزّن تاريخيًا بـ«ملغي» فسيُحتسب ساريًا فيها. أي تحويلها للصيغتين يغيّر المخرجات على بيانات تاريخية محتملة ⇒ ممنوع بدون إثبات — **توصية للمالك**.
- وحدات لا توحيد لها (قرار 12B): consulting-constants:80 وConsultingView وphase-a-core:176 (SUBCERT_CANCELLED) وcontract-groups-core:11 (GROUP_CANCELLED ثابت وحدته) — كل وحدة بقيمها كما هي.

قائمة «لم أغيّرها» السلوكية المكتملة توثَّق في رد الجولة؛ هذا الملف مرجع الجرد وحده.
