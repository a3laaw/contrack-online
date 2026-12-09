# جرد 12D — toFixed وNumber(x||0) — جرد مكتوب فقط بلا أي استبدال

- الجولة: 12D-3 (ConTrack) — البصلة: rg على commit `39bd170` (بعد 12D-1 و12D-2).
- قاعدة الجولة: **ممنوع أي استبدال هنا** — هذا الملف توثيق وتصنيف وحسب.

## لماذا الجرد فقط (سبب المنع)

1. **toFixed(3)** ترجع نصًا بدون فواصل آلاف وبتقريب `Math.round` (سلوك الـdouble نصف-للأعلى) المختلف عن تقريب `Intl` المستخدم في `formatKWD` — استبدالها يغيّر العرض فوق 1000 (فواصل آلاف) وقد يغيّر آخر خانة لبعض القيم الحدية → تغيير عرض ممنوع ضمن جولة تنظيف سلوك.
2. **Number(x||0)** تختلف عن **Number(x)||0** على النص وNaN: الأولى تعيد NaN للنص غير الرقمي (النص غير الفارغ truthy فيمرّ إلى `Number` فيخرج NaN)، والثانية تعوض 0 (`NaN||0=0`). كما أن `Number(x)||0` تحول `-0` إلى `0`. أي توحيد بغلاف واحد يغيّر نتائج NaN/-0 فلا يُجرى قبل تدقيق كل موضع موضعًا موضعًا.

## جدول (أ) — toFixed: كل موضع (45 سطرًا تحوي 52 حدوثًا: `toFixed(3)`×42 و`toFixed(1)`×6 و`toFixed(6)`×2 و`toFixed(0)`×2)

التصنيفات: **خارجي** = المخرج يدخل ملف خارجي (XBRL/CSV/تقارير موسومة) ويجب أن يبقى بلا فواصل آلاف وبالتقريب الحالي حرفيًا. **مفتاح** = مفتاح مطابقة/تطبيع مقارنة. **مخزنة** = قيمة تُكتب في حقل نصي مخزّن بالقاعدة. **HTML-PDF** = نصوص قوائم/ملاحظات تُطبع. **عرض** = رسائل وواجهة (عملة أو غير عملة).

| # | الموضع | الحدوث | الاستخدام | يدخل ملفًا خارجيًا؟ | قابل للتوحيد لاحقًا؟ |
|---|--------|--------|-----------|---------------------|----------------------|
| 1 | src/lib/xbrl-core.ts:86 | toFixed(3) | lexical XBRL للعنصر الموسوم (`Math.abs(a).toFixed(3)`) | نعم — XBRL | **لا أبدًا** — القيم الموسومة تُقرأ آليًا بواسطة جهة خارجية (وزارة التجارة) وأي فاصل/تقريب Intl يفسدها |
| 2 | src/lib/xbrl-core.ts:122 | toFixed(3) | صف iXBRL HTML للميزانية | نعم — iXBRL | **لا أبدًا** — نفس سبب #1 |
| 3 | src/lib/xbrl-core.ts:124 | toFixed(3) | صف iXBRL للسطر غير الموسوم | نعم — iXBRL | **لا أبدًا** |
| 4 | src/lib/xbrl-core.ts:145 | toFixed(3) | صف نتيجة السنة الجارية في الميزانية الموسومة | نعم — iXBRL | **لا أبدًا** |
| 5 | src/lib/xbrl-core.ts:181 | toFixed(3) | صف التدفقات النقدية الموسومة | نعم — iXBRL | **لا أبدًا** |
| 6 | src/components/contrack/FiscalPeriodsView.tsx:271 | toFixed(3)×2 | تصدير CSV لميزان المراجعة (بنود) | نعم — CSV | **لا أبدًا** — CSV للتحميل المحاسبي، الأرقام بلا فواصل حرفيًا |
| 7 | src/components/contrack/FiscalPeriodsView.tsx:273 | toFixed(3)×2 | سطر إجماليات نفس CSV | نعم — CSV | **لا أبدًا** |
| 8 | src/lib/stage-panel.ts:22 | toFixed(3) | `String(Number(n.toFixed(3)))` — تطبيع نصي كانوني (مقارنة/مفاتيح مراحل) | لا | **لا** — شكل كانوني للمقارنة لا للعرض؛ تغييره يكسر المطابقة مع القيم المحفوظة بنفس الشكل |
| 9 | src/lib/gateway-server.ts:1169 | toFixed(3) | مفتاح مطابقة كشف البنك `${date}\|${amount.toFixed(3)}` | لا | **لا** — مفتاح مطابقة؛ توحيده يكسر الربط مع المفاتيح المبنية سابقًا |
| 10 | src/lib/gateway-server.ts:1176 | toFixed(3) | `!linked.has(...)` مفتاح الفلتر المقابل | لا | **لا** — نفس سبب #9 |
| 11 | src/app/api/purchase/rfqs/[id]/award/route.ts:164 | toFixed(3) | `reason:` نص الترسية المكتوب في سجل/حدث مخزّن | لا | **لا** — قيمة مخزنة نصية؛ قاعدة المالك: لا تغيير قيم مخزنة (الكتابات الجديدة ستتغير لو استبدلنا) |
| 12 | src/lib/financial-statements-core.ts:446 | toFixed(3) | ملاحظة ميزان المراجعة داخل القوائم | لا (تدخل HTML-PDF للطباعة) | **لا حاليًا** — نص عربي مركّب بأرقام ثلاثية بلا فواصل؛ formatKWD يضيف فواصل فوق 1000 ويغيّر التقريب — قرار عرض صريح مطلوب |
| 13 | src/lib/financial-statements-core.ts:447 | toFixed(3) | ملاحظة المركز المالي | لا (HTML-PDF) | **لا حاليًا** — نفس #12 |
| 14 | src/lib/financial-statements-core.ts:448 | toFixed(3) | ملاحظة التدفقات | لا (HTML-PDF) | **لا حاليًا** — نفس #12 |
| 15 | src/lib/financial-statements-core.ts:512 | toFixed(3) | حالة السطر في جدول القوائم | لا (HTML-PDF) | **لا حاليًا** — نفس #12 |
| 16 | src/lib/financial-statements-core.ts:560 | toFixed(3) | مطابقة التغير الفعلي في النقد | لا (HTML-PDF) | **لا حاليًا** — نفس #12 |
| 17 | src/lib/financial-statements-core.ts:561 | toFixed(3) | انحراف عن التغير الفعلي | لا (HTML-PDF) | **لا حاليًا** — نفس #12 |
| 18 | src/lib/accounting-reports-core.ts:263 | toFixed(3) | سطر إجماليات دفتر الأستاذ (`افتتاحي:`) للطباعة | لا (HTML-PDF) | **لا حاليًا** — نفس #12 |
| 19 | src/lib/accounting-reports-core.ts:287 | toFixed(3) | ملاحظة توازن دفتر الأستاذ | لا (HTML-PDF) | **لا حاليًا** — نفس #12 |
| 20 | src/lib/purchase-rfq-core.ts:397 | toFixed(3) | المتوسط المرجح في رسالة تنبيه السعر | لا | **لا حاليًا** — عرض عملة؛ نفس سبب #12 (تغيير عرض فوق 1000) |
| 21 | src/lib/purchase-rfq-core.ts:398 | toFixed(3) | آخر سعر في نفس الرسالة | لا | **لا حاليًا** — نفس #20 |
| 22 | src/lib/purchase-rfq-core.ts:399 | toFixed(1) | نسبة % فوق المتوسط في الرسالة | لا | **لا** — غير عملة (نسبة) وformatKWD لا ينطبق |
| 23 | src/lib/gateway-server.ts:1790 | toFixed(3) | مبلغ التخصيص في رسالة/نص معروض | لا | **لا حاليًا** — عرض عملة؛ نفس #12 |
| 24 | src/lib/accounting-journal.ts:115 | toFixed(3)×2 | رسالة خطأ قيد غير متوازن (مدين/دائن) | لا | **لا حاليًا** — عرض عملة في رسالة؛ نفس #12 |
| 25 | src/app/api/journal-entries/route.ts:213 | toFixed(3) | toast نشر القيد | لا | **لا حاليًا** — عرض عملة؛ نفس #12 |
| 26 | src/app/api/custody/route.ts:331 | toFixed(3)×2 | رسالة خطأ تجاوز التصفية | لا | **لا حاليًا** — عرض عملة؛ نفس #12 |
| 27 | src/app/api/custody/route.ts:398 | toFixed(3)×2 | رسالة خطأ تجاوز الإرجاع | لا | **لا حاليًا** — عرض عملة؛ نفس #12 |
| 28 | src/components/contrack/PurchaseRequestsView.tsx:1133 | toFixed(3) | مبلغ خلية عرض العروض | لا | **لا حاليًا** — عرض عملة؛ نفس #12 |
| 29 | src/components/contrack/PurchaseRequestsView.tsx:1136 | toFixed(3) | سعر الوحدة في العرض | لا | **لا حاليًا** — عرض عملة؛ نفس #12 |
| 30 | src/components/contrack/PurchaseRequestsView.tsx:1160 | toFixed(3) | إجمالي بنود العرض | لا | **لا حاليًا** — عرض عملة؛ نفس #12 |
| 31 | src/components/contrack/PurchaseRequestsView.tsx:1165 | toFixed(3) | الفرق عن الأقل | لا | **لا حاليًا** — عرض عملة؛ نفس #12 |
| 32 | src/components/contrack/PurchaseRequestsView.tsx:1355 | toFixed(3) | سعر عرض المورد | لا | **لا حاليًا** — عرض عملة؛ نفس #12 |
| 33 | src/components/contrack/PurchaseRequestsView.tsx:1395 | toFixed(3) | إجمالي مجموعة المورد | لا | **لا حاليًا** — عرض عملة؛ نفس #12 |
| 34 | src/components/contrack/PurchaseRequestsView.tsx:1419 | toFixed(3) | إجمالي أمر الشراء | لا | **لا حاليًا** — عرض عملة؛ نفس #12 |
| 35 | src/components/contrack/LedgerView.tsx:578 | toFixed(3)×2 | فارق توازن دفتر الأستاذ (فرعا التوازن) | لا | **لا حاليًا** — عرض عملة؛ نفس #12 |
| 36 | src/components/contrack/LedgerView.tsx:679 | toFixed(3) | فارق في شريط الحالة | لا | **لا حاليًا** — عرض عملة؛ نفس #12 |
| 37 | src/components/contrack/BankReconView.tsx:773 | toFixed(3) | مبلغ حركة بنكية في القائمة | لا | **لا حاليًا** — عرض عملة؛ نفس #12 |
| 38 | src/components/contrack/ContractsView.tsx:259 | toFixed(0) | نسبة % مئوية | لا | **لا** — غير عملة |
| 39 | src/components/contrack/ContractGroupsView.tsx:280 | toFixed(1) | هامش % | لا | **لا** — غير عملة |
| 40 | src/components/contrack/ContractGroupsView.tsx:631 | toFixed(1) | هامش % في بطاقة الإجماليات | لا | **لا** — غير عملة |
| 41 | src/components/contrack/CustomerFilePage.tsx:88 | toFixed(1) | حجم ملف MB | لا | **لا** — غير عملة (حجم) |
| 42 | src/components/contrack/settings/developer/cleanup-section.tsx:539 | toFixed(1) | حجم KB | لا | **لا** — غير عملة (حجم) |
| 43 | src/components/contrack/settings/developer/import-wizard.tsx:310 | toFixed(0) | حجم KB | لا | **لا** — غير عملة (حجم) |
| 44 | src/components/contrack/DataManagementView.tsx:984 | toFixed(1) | حجم KB | لا | **لا** — غير عملة (حجم) |
| 45 | src/components/contrack/ContractDetailView.tsx:4005 | toFixed(6)×2 | إحداثيات GPS (lat/lng) في النموذج | لا | **لا** — ليست عملة ودقتها 6 خانات مقصودة |

**خلاصة (أ)**: خارجي 7 مواضع · مفتاح مقارنة 3 · قيمة مخزنة نصية 1 · HTML-PDF 8 · عرض 26 (منها عملة 16 وغير عملة 10) — **صفر موضع قابل للتوحيد الآمن اليوم**: القابل نظريًا فقط هو عرض العملة الثلاثية (16 موضعًا) لكنه يتطلب قرار عرض صريحًا من المالك (فواصل آلاف + تقريب Intl) وليس تنظيفًا سلوكيًا.

## جدول (ب) — Number(x||0) وNumber(x)||0 وparseFloat — ملخص بالمجلدات (بلا سرد الأسطر)

الأرقام من rg على `39bd170` (ملف قد يحوي النمطين معًا فيتكرر في سطري الإحصاء):

| المجلد | Number(x||0) | Number(x)||0 | parseFloat | ملاحظة المدخل (نص/null ممكن من API؟) |
|--------|--------------|---------------|------------|----------------------------------------|
| src/lib | 24 ملفًا / 128 موضعًا | 30 ملفًا / 89 موضعًا | 6 (forms-core 5 + dashboard-core 1) | مزيج: الأغلب أعمدة DB رقمية، لكن gateway-server وحده 49 موضعًا يقرأ صفوف JSON خارجية (r/v/op/allocs.amount) وfield unknown من الـgateway — **تقدير: ~40–50 موضعًا مدخله قد يكون نصًا/null** |
| src/lib/pdf | **0** | 1 موضع (ملف واحد) | 0 | مجلد الـPDF نظيف عمليًا من Number(x||0) وtoFixed وparseFloat (فحص كامل للمجلد) |
| components/contrack | 24 ملفًا / 141 موضعًا | 22 ملفًا / 87 موضعًا | 0 | نمط `Number(form.x||0)` من حقول إدخال نصية (AddendumsTab:313-314، ContractEditPage:162-163، ContractDetailView:4032، SubContractNewPage:102...) — **تقدير: ~70–90 موضعًا نص إدخال/صف API** |
| src/app/api | 41 ملفًا / 84 موضعًا | 48 ملفًا / 96 موضعًا | 0 | النمط الغالب `Number(body.x||0)` حيث body من JSON دائمًا نص محتمل (contract-groups:46، forms/templates generate:70-72، gateway/profiles:44...) — **تقدير: ~60–70 موضعًا** |

**إجمالي Number(x||0)**: 89 ملفًا / 353 موضعًا. **Number(x)||0**: 273 حدوثًا (263 سطرًا). التقديرات أعلاه مبنية على أنماط الأسماء (body/form/صفوف unknown) لا تدقيق سطرًا بسطر.

## اقتراح (بلا تنفيذ) — دالة واحدة toNum(x)

```ts
/** المقترح — سلوك محدد صريح (قرار المالك مطلوب قبل أي تبنٍّ):
 *  1) typeof x === "number" → يعود كما هو (بما فيها NaN و-0 كما هي — لا تعويض)
 *  2) null / undefined / نص فارغ بعد trim → 0
 *  3) غير ذلك → Number(String(x).trim()) وإن NaN → 0
 *  أي عمليًا سلوك Number(x)||0 للنصوص وnull، مع إبقاء الأرقام كما هي.
 */
```

- **تنبيه الفرق الجوهري**: تبنّي toNum في مواضع `Number(x||0)` الحالية يغيّر سلوك NaN (النص غير الرقمي: كان NaN ينتشر، سيصير 0) — وهذا تغيير سلوك محسوب يتطلب قرار المالك وتدقيق كل موضع (لا يُنفَّذ ضمن جولات التنظيف الصفرية).
- تبنّيه في مواضع `Number(x)||0` لا يغيّر NaN (كلاهما يعوض 0) لكنه يغيّر حالة `-0` (كانت تصير 0 عبر `||0`، ستبقى -0 مع القاعدة 1) — موثقة للمالك.
- الحالة الحدودية الإضافية: `" 12 "` مع فراغات — `Number(x||0)` الحالية تقبلها (12)، وtoNum المقترح يقبلها بعد trim (12) — متطابق؛ و`""` الطرفان 0 — متطابق.

### 10 مواضع نموذجية تكفي لاختبار toNum عند التبنّي لاحقًا

1. src/app/api/contract-groups/route.ts:46 — `Number(body.customerId || 0)` — نص من JSON
2. src/app/api/forms/templates/[id]/generate/route.ts:70 — `Number(body.customerId || 0) || null` — غلاف مركّب بـnull
3. src/app/api/gateway/profiles/route.ts:44 — `Number(body.feeFixed || 0) || 0` — غلاف مزدوج
4. src/lib/gateway-server.ts:186 — `r3(Number(p.feeFixed || 0))` — صف خارجي من gateway
5. src/lib/gateway-server.ts:661 — `reduce(... + Number(x.amount || 0))` — مجموع صفوف JSON
6. src/app/api/other-company/daily-settlement/route.ts:16 — `round3(cumDue + Number(d.net || 0))` — Record<string,unknown>
7. src/components/contrack/AddendumsTab.tsx:313 — `Number(form.amountAdd || 0)` — نص حقل إدخال
8. src/components/contrack/ContractEditPage.tsx:163 — `Number(form.supMonthly || 0)` — نص حقل إدخال
9. src/lib/forecast-core.ts:249 — `Math.max(0, Number(it.qty) || 0)` — النمط الآخر Number(x)||0 للمقارنة
10. src/lib/forms/forms-core.ts:409 — `parseFloat(String(value ?? "0"))` — نمط parseFloat الحالي للمقارنة

## ما لم أفحصه صراحة

1. لم أفتح أو أقرأ أسطر المواضع سطرًا بسطر خارج أسطر الـgrep نفسها (التصنيف في جدول أ مبني على نص السطر المطابق وسياقه المباشر الظاهر في نتائج rg، ولا يُعد تدقيقًا كاملًا لكل استدعاء).
2. لم أفحص ملفات src/lib/pdf سوى grep الأنماط الثلاثة (النتيجة: نظيفة) — لم أتحقق من مصادر قيمها الرقمية.
3. تقديرات «المدخل قد يكون نص/null» في جدول (ب) تقديرات أنماط لا عدّ يدوي لكل موضع.
4. لم أفحص أي موضع خارج src (مثل سكربتات أو ملفات الإعدادات) — النطاق src حصرًا.
5. لم أتحقق من سلوك `Number(x||0)` داخل ملفات الأنماط المختلطة (ملف يحوي النمطين معًا) على مستوى كل استدعاء — لا يلزم لهذه الجولة (لا تنفيذ).
