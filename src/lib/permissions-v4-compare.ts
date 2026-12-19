import { BUNDLE_MODULES, legacyModuleFor, selectableLevels, type BundleModule, type BundleSelections, type LegacyGrant, type ModuleState } from "./permissions-v4-bundles";
import { bundleGrants, PLANNER_LIMITATIONS, V4_CATALOG } from "./permissions-v4-catalog";
import type { Grant, Operation, Scope } from "./permissions-v4-policy";

type Mapping = { entity: string; operation: Operation; key: string; reach: string; currentScope: Scope; mixed?: true; archiveHistory?: true };
type UnresolvedSurface = { label: string; detail: string };
const surfaceGaps: Partial<Record<BundleModule, readonly UnresolvedSurface[]>> = {
  accounting: [
    { label: "السندات والتسويات المرتبطة", detail: "عرض السند لا يمنح تعديله أو إلغاءه. الوصف والمبلغ والروابط والقيود الناتجة تحتاج مراجعة منفصلة." },
    { label: "الفواتير والمخرجات المرتبطة", detail: "اعزل فاتورة الخدمة عن تعديل مستند المقاولات. ملف الفاتورة وكشف العميل يتطلبان مراجعة الطباعة وحقول الاتصال والمبالغ." },
    { label: "الأستاذ والقوائم والتصدير", detail: "افصل العرض والملف المطبوع والتصدير. راجع المجاميع والفلاتر والبيانات المرتبطة بالعقود والعملاء وغيرها." },
    { label: "المسودة والترحيل والعكس", detail: "إنشاء مسودة يختلف عن الترحيل المباشر واعتماد المسودة أو عكس القيد. لا يُستنتج حق الترحيل من حق عرض الشاشة." },
    { label: "كشف البنك والتسوية", detail: "قراءة كشف البنك غير الاستيراد أو الربط أو الترحيل أو الإقفال. افصل حقول الحساب والحركة البنكية عن أشكال العرض والطباعة." },
    { label: "الفترات المحاسبية", detail: "العرض القديم قد ينشئ الفترات الناقصة. راجع القراءة الخالصة مستقلة عن فتح الفترة والإقفال الشهري والسنوي." },
  ],
  contracting: [
    { label: "الأرشيف لا يفتح التشغيل", detail: "السجل التاريخي قد يبقى متاحاً بعد الإيقاف؛ الإنشاء والتعديل والتشغيل مثل التوقعات لا تتبع حق عرض الأرشيف." },
    { label: "المبالغ والمخرجات المرتبطة", detail: "التكاليف والربحية والمطالبات وروابط العميل تحتاج مراجعة مستقلة. لا يثبت حق الشاشة حق عرض الحقل أو السجل المرتبط." },
    { label: "التصدير والطباعة", detail: "فتح الأرشيف لا يثبت صلاحية التصدير أو الطباعة. يجب فحص الملف أو الرابط مباشرة، بما فيه تقارير الباطن." },
    { label: "إعادة التفعيل والتسوية", detail: "لا تعود الكتابة السابقة لمجرد إعادة التفعيل. جيل المراجعة غير مثبت هنا، والتسوية المحاسبية تبقى ببوابتها من دون تعديل مستند الأرشيف." },
  ],
  hr: [
    { label: "الهوية والأجر ووسيلة الدفع", detail: "رقم الهوية والهاتف والأجر اليومي والشهري والتكلفة بيانات منفصلة عن حق عرض الموظف. اسم وسيلة الدفع ليس إذناً لعرض بيانات حساب بنكي." },
    { label: "تقرير الموظف والطباعة", detail: "التقرير يجمع الحضور والإجازات والسلف والمسير والتسويات. سجل التعديل يعرض القيم القديمة والجديدة؛ يلزم فحصه وفحص الطباعة على حدة." },
    { label: "ملف الموظف من شاشة السلف", detail: "مسار الخزينة مستقل عن بوابة الموارد البشرية ويقرأ نموذج الموظف المشترك. اعزل حقول الموارد البشرية من دون تعطيل السلف المسموح بها." },
    { label: "الحضور والإجازات", detail: "استيراد الحضور وتعديل السجل وقرار الإجازة عمليات مختلفة. ملاحظات قرار الإجازة ومجاميع الرصيد لا تُمنح من اسم مجموعة واحدة." },
    { label: "المسير والتسوية المحاسبية", detail: "ملخص المسير قد يتضمن الصافي. توليد المسير واعتماده ودفعه وإلغاؤه وتسوية نهاية الخدمة تحتاج ضوابط منفصلة عند تغيير القيود والسندات." },
  ],
  consulting: [
    { label: "إسناد المهندس ونطاق حساب المستخدم", detail: "ملف المهندس غير حساب الدخول. معرّف مهندس أو مشروع في الفلتر لا يثبت نطاق المستخدم. لا يُوسّع الإسناد إلى وصول على مستوى الشركة." },
    { label: "أتعاب المشاريع وسجل الفريق", detail: "أتعاب المشروع ورواتب الفريق وأرقام الهوية والاتصال والتراخيص حقوق منفصلة عن عرض المشروع أو جدول الساعات." },
    { label: "الساعات والرادار والملخص", detail: "راجع المجاميع حسب المهندس والمشروع، ومواعيد الرادار والعملاء والإجازات. احسب المجاميع من السجلات المسموحة فقط." },
    { label: "القرارات والمخرجات", detail: "تعديل البيانات لا يمنح قرار الإجازة أو اعتماد مراجعة المخطط. لم تُثبت صلاحية مستقلة لتصدير الملفات أو طباعتها." },
  ],
  sales: [
    { label: "مصدر عرض السعر", detail: "العروض مشتركة مع شاشات العميل والفرص. قراءة العرض وتعديله وتحويله أو طباعته تحتاج ضوابط مستقلة عن شاشة المبيعات." },
    { label: "تكلفة نقطة البيع والسجل اليومي", detail: "الكتالوج يعرض الرصيد والتكلفة المرجحة. سجل الفواتير اليومي ليس نطاقاً موثقاً للكاشير أو المستودع." },
    { label: "إتمام البيع وتحويل العرض", detail: "البيع قد ينشئ فاتورة وسنداً وإذن صرف. تحويل العرض عملية مستقلة تحتاج منع الأثر المكرر، ولا يتبع حق التعديل." },
    { label: "ملف الفاتورة وتهيئة البيانات", detail: "طباعة العرض وملف الفاتورة مساران مختلفان. تهيئة العميل النقدي والحسابات تحتاج فصلاً عن معاملة البيع." },
  ],
  warehouses: [
    { label: "رصيد المستودع والتكلفة", detail: "تكلفة الحركة وقيمة الرصيد والمجاميع حقوق منفصلة. فلتر المستودع في الطلب لا يحدد المستودعات المسموحة للمستخدم." },
    { label: "التحويل بين المستودعات", detail: "قد يعرض الإذن مستودع المصدر والوجهة. يلزم التحقق من النطاق لكل طرف ومن البيانات المسموح إظهارها." },
    { label: "العقد والكميات المرتبطة", detail: "تقرير الانحراف يجمع بنود العقد وتكلفته مع الصرف والمردود. افصل حق المخازن عن حق قراءة العقد أو الأرشيف." },
    { label: "ترحيل الإذن والإلغاء", detail: "إنشاء الإذن الحالي يرحّل حركة المخزون وقد ينشئ قيداً. التحويل والجرد والإلغاء والعكس ليست حق تعديل عاديّاً." },
  ],
  purchase: [
    { label: "ملف المورد ومستحقاته", detail: "الهاتف والسجل التجاري ومجاميع الأوامر والسندات ليست حقلاً واحداً. رصيد المورد من شاشة الخزينة مسار مستقل. لم تُثبت مراجعة الحقول وجود حساب بنكي للمورد في هذه المسارات." },
    { label: "الطلبات والمفاضلة والترسية", detail: "التقديم والاعتماد والتسعير والترسية والإلغاء ليست تعديل مسودة. الترسية تولّد أوامر شراء، وأسعار عروض الموردين تحتاج حقاً مستقلاً." },
    { label: "الأسعار والمجاميع وملف الأمر", detail: "راجع تاريخ الأسعار ومجاميع الشراء وأسعار البنود وبيانات المورد والروابط في ملف PDF، مستقلة عن حق عرض القائمة." },
    { label: "الاستلام وعكسه", detail: "الاستلام ينشئ إذن مخزون وقيداً مالياً. عكس الاستلام يختلف عن إلغاء أمر الشراء، ولا يتبع صلاحية التعديل." },
  ],
  maintenance: [
    { label: "بيانات الفني والعميل", detail: "فريق الزيارات ليس حسابات دخول. لم يُثبت نطاق الفني أو صلاحية عرض هاتفه أو بيانات العميل المرتبطة." },
    { label: "المبالغ والروابط والملخص", detail: "قيمة العقد والفواتير والمواد والمجاميع والإحالات تحتاج ضوابط مستقلة. عرض أمر العمل لا يمنح عرض هذه البيانات." },
    { label: "إصدار الفاتورة وصرف المواد", detail: "هذه الأفعال تغيّر بيانات المحاسبة أو المخازن. لا يمنحها دور الصيانة تلقائياً." },
    { label: "العقود المشتركة والأرشيف", detail: "عقود الصيانة المميزة لها مسار قائم مستقل. وجود رقم عقد لا يمنح حق تشغيل وثيقة مقاولات مؤرشفة." },
  ],
};
// Only verified gates are an equivalence candidate. A mapped entry represents the
// listed endpoints' operation/row gate, not every output, aggregate or import route.
const reviewed: readonly Mapping[] = [
  { entity: "customers", operation: "read", key: "screen_customers", reach: "GET /api/customers (قائمة العملاء؛ لا تشمل كشف الحساب أو طباعته)", currentScope: "company" },
  { entity: "serviceInvoices", operation: "read", key: "screen_invoices", reach: "GET /api/invoices, /api/invoices/[id] (مسار مشترك؛ روابط المقاولات وملف الطباعة غير محسومة)", currentScope: "company", mixed: true },
  { entity: "vouchers", operation: "read", key: "screen_vouchers", reach: "GET /api/vouchers, /api/vouchers/[id] (القائمة والتفصيل؛ الروابط والمبالغ غير محسومة)", currentScope: "company", mixed: true },
  { entity: "vouchers", operation: "create", key: "action_add_voucher", reach: "POST /api/vouchers (إنشاء؛ القيود والروابط والسند المجمّع مستقلة)", currentScope: "company", mixed: true },
  { entity: "vouchers", operation: "cancel", key: "action_cancel_voucher", reach: "DELETE /api/vouchers/[id] (إلغاء موثق؛ المسارات الأخرى منفصلة)", currentScope: "company", mixed: true },
  { entity: "journal", operation: "read", key: "screen_journal_entries", reach: "GET /api/journal-entries, /api/journal-entries/[id] (القيد وأطرافه؛ المبالغ والروابط غير محسومة)", currentScope: "company", mixed: true },
  { entity: "journal", operation: "create", key: "screen_journal_entries", reach: "POST /api/journal-entries (بوابة أولية؛ قد ينشئ مسودة أو يرحّل، حسب ضوابط العملية)", currentScope: "company", mixed: true },
  { entity: "financialStatements", operation: "read", key: "screen_financial_statements", reach: "GET /api/reports/financial-statements (عرض القوائم فقط؛ الأستاذ والطباعة والتصدير مستقلة)", currentScope: "company", mixed: true },
  { entity: "bankRecon", operation: "read", key: "screen_bank_recon", reach: "GET /api/reports/bank-reconciliation (التسوية؛ الكشف وحقول البنك والملف غير محسومة)", currentScope: "company", mixed: true },
  { entity: "financialPeriods", operation: "read", key: "screen_fiscal_close", reach: "GET /api/fiscal-periods (قد ينشئ فترات؛ ليس قارئاً خالصاً)", currentScope: "company", mixed: true },
  { entity: "contracts", operation: "read", key: "screen_contracts", reach: "GET /api/contracts/[id] (تفصيل تاريخي؛ المبالغ والإحالات غير محسومة)", currentScope: "company", mixed: true, archiveHistory: true },
  { entity: "contracts", operation: "update", key: "action_edit_contract", reach: "PATCH /api/contracts/[id] (تعديل تشغيلي؛ لا يعمل في الأرشيف)", currentScope: "company", mixed: true },
  { entity: "contracts", operation: "export", key: "screen_contracts", reach: "GET /api/contracts/[id]/pay-export (تصدير الدفعات القديم؛ يلزمه حق مستقل في v4)", currentScope: "company", mixed: true, archiveHistory: true },
  { entity: "claims", operation: "read", key: "screen_contracts", reach: "GET /api/claims, /api/claims/[id] (سجل المطالبات؛ المجاميع غير محسومة)", currentScope: "company", mixed: true, archiveHistory: true },
  { entity: "boq", operation: "read", key: "screen_contracts", reach: "GET /api/contracts/[id]/boq (سجل الكميات؛ التكلفة غير محسومة)", currentScope: "company", mixed: true, archiveHistory: true },
  { entity: "employees", operation: "read", key: "screen_hr", reach: "GET /api/hr/team (الملف؛ الأجر والهوية والسلف غير محسومة)", currentScope: "company", mixed: true },
  { entity: "employees", operation: "create", key: "screen_hr", reach: "POST /api/hr/team (إضافة؛ حقول الهوية والأجر غير محسومة)", currentScope: "company", mixed: true },
  { entity: "employees", operation: "update", key: "screen_hr", reach: "PATCH /api/hr/team/[id] (تعديل؛ الحقول الحساسة والتدقيق غير محسومين)", currentScope: "company", mixed: true },
  { entity: "attendance", operation: "read", key: "screen_hr", reach: "GET /api/hr/attendance (السجلات؛ لا يشمل الطباعة أو تقرير الدوام)", currentScope: "company", mixed: true },
  { entity: "attendance", operation: "create", key: "screen_hr", reach: "POST /api/hr/attendance (إدخال يومي؛ لا يشمل استيراد الملف)", currentScope: "company", mixed: true },
  { entity: "attendance", operation: "update", key: "screen_hr", reach: "PATCH /api/hr/attendance/[id] (تعديل سجل؛ لا يشمل استيراد الملف)", currentScope: "company", mixed: true },
  { entity: "leaves", operation: "read", key: "screen_hr", reach: "GET /api/hr/leaves (القائمة والأرصدة وملاحظات القرار؛ المخرجات غير محسومة)", currentScope: "company", mixed: true },
  { entity: "leaves", operation: "create", key: "screen_hr", reach: "POST /api/hr/leaves (إدخال طلب؛ لا يعني الاعتماد)", currentScope: "company", mixed: true },
  { entity: "leaves", operation: "update", key: "screen_hr", reach: "PATCH /api/hr/leaves/[id] (تعديل الطلب؛ لا يشمل القرارات الأخرى)", currentScope: "company", mixed: true },
  { entity: "leaves", operation: "approve", key: "screen_hr", reach: "PATCH /api/hr/leaves/[id] (اعتماد فعلي؛ الحق المقترح مستقل)", currentScope: "company", mixed: true },
  { entity: "payroll", operation: "read", key: "screen_hr", reach: "GET /api/hr/payroll, /api/hr/payroll/[id] (القائمة واللقطات؛ المبالغ والروابط غير محسومة)", currentScope: "company", mixed: true },
  { entity: "payroll", operation: "create", key: "screen_hr", reach: "POST /api/hr/payroll (توليد المسير؛ لا يشمل الاعتماد أو السداد)", currentScope: "company", mixed: true },
  { entity: "consultProjects", operation: "read", key: "screen_consulting", reach: "GET /api/consulting/projects (الأتعاب والعميل والمجاميع مستقلة)", currentScope: "company", mixed: true },
  { entity: "consultProjects", operation: "create", key: "screen_consulting", reach: "POST /api/consulting/projects (مشروع استشاري؛ الأتعاب والعميل مستقلان)", currentScope: "company", mixed: true },
  { entity: "consultProjects", operation: "update", key: "screen_consulting", reach: "PATCH /api/consulting/projects/[id] (تعديل المشروع؛ لا يشمل الحذف)", currentScope: "company", mixed: true },
  { entity: "consultAssignments", operation: "read", key: "screen_consulting", reach: "GET /api/consulting/assignments (إسناد المشروع؛ ليس نطاق حساب الدخول)", currentScope: "company", mixed: true },
  { entity: "consultAssignments", operation: "create", key: "screen_consulting", reach: "POST /api/consulting/assignments (إسناد مهندس لمشروع استشاري)", currentScope: "company", mixed: true },
  { entity: "consultAssignments", operation: "update", key: "screen_consulting", reach: "PATCH /api/consulting/assignments/[id] (تعديل؛ لا يشمل حذف الإسناد)", currentScope: "company", mixed: true },
  { entity: "consultHours", operation: "read", key: "screen_consulting", reach: "GET /api/consulting/timesheets (سجلات ومجاميع المهندسين والمشاريع)", currentScope: "company", mixed: true },
  { entity: "consultHours", operation: "create", key: "screen_consulting", reach: "POST /api/consulting/timesheets (تسجيل ساعات عمل)", currentScope: "company", mixed: true },
  { entity: "consultHours", operation: "update", key: "screen_consulting", reach: "PATCH /api/consulting/timesheets/[id] (تعديل؛ لا يشمل الحذف)", currentScope: "company", mixed: true },
  { entity: "pos", operation: "read", key: "screen_sales", reach: "GET /api/sales/pos (الكتالوج والسجل اليومي؛ التكلفة ونطاق الكاشير غير محسومين)", currentScope: "company", mixed: true },
  { entity: "pos", operation: "create", key: "screen_sales", reach: "POST /api/sales/pos (إتمام البيع؛ الأذون والسندات والتهيئة مستقلة)", currentScope: "company", mixed: true },
  { entity: "stockItems", operation: "read", key: "screen_warehouses", reach: "GET /api/warehouses/items (دليل الأصناف؛ الأرصدة والحركات والتكلفة مستقلة)", currentScope: "company", mixed: true },
  { entity: "stockItems", operation: "create", key: "screen_warehouses", reach: "POST /api/warehouses/items (إنشاء تعريف صنف)", currentScope: "company", mixed: true },
  { entity: "stockItems", operation: "update", key: "screen_warehouses", reach: "PATCH /api/warehouses/items/[id] (تعديل الصنف؛ الحذف مستقل)", currentScope: "company", mixed: true },
  { entity: "stockDocs", operation: "read", key: "screen_warehouses", reach: "GET /api/warehouses/docs, .../[id] (الأذون؛ التكلفة والطرفان والقيود غير محسومة)", currentScope: "company", mixed: true },
  { entity: "stockDocs", operation: "create", key: "screen_warehouses", reach: "POST /api/warehouses/docs (ترحيل إذن؛ ليس حفظ مسودة فقط)", currentScope: "company", mixed: true },
  { entity: "warehouseSetup", operation: "read", key: "screen_warehouses", reach: "GET /api/warehouses/warehouses (دليل المستودعات؛ ليس ربط المستخدم بالمستودع)", currentScope: "company", mixed: true },
  { entity: "warehouseSetup", operation: "create", key: "screen_warehouses", reach: "POST /api/warehouses/warehouses (إنشاء مستودع)", currentScope: "company", mixed: true },
  { entity: "warehouseSetup", operation: "update", key: "screen_warehouses", reach: "PATCH /api/warehouses/warehouses/[id] (تعديل التعريف؛ الحذف مستقل)", currentScope: "company", mixed: true },
  { entity: "suppliers", operation: "read", key: "screen_purchase", reach: "GET /api/purchase/suppliers, .../[id] (ملف المورد؛ السندات والمجاميع مستقلة)", currentScope: "company", mixed: true },
  { entity: "suppliers", operation: "create", key: "screen_purchase", reach: "POST /api/purchase/suppliers (إضافة؛ حقول المورد مستقلة)", currentScope: "company", mixed: true },
  { entity: "suppliers", operation: "update", key: "screen_purchase", reach: "PATCH /api/purchase/suppliers/[id] (تعديل؛ لا يشمل حذف المورد)", currentScope: "company", mixed: true },
  { entity: "purchaseRequests", operation: "read", key: "screen_purchase", reach: "GET /api/purchase/requests, .../[id] (الطلبات؛ أسعار المفاضلة منفصلة)", currentScope: "company", mixed: true },
  { entity: "purchaseRequests", operation: "create", key: "screen_purchase", reach: "POST /api/purchase/requests (إنشاء مسودة، لا يشمل طلب العروض)", currentScope: "company", mixed: true },
  { entity: "purchaseRequests", operation: "update", key: "screen_purchase", reach: "PATCH /api/purchase/requests/[id] (تعديل المسودة؛ قرارات الطلب مستقلة)", currentScope: "company", mixed: true },
  { entity: "purchaseRequests", operation: "approve", key: "screen_purchase", reach: "PATCH /api/purchase/requests/[id] (اعتماد الطلب؛ لا يشمل الترسية)", currentScope: "company", mixed: true },
  { entity: "purchaseOrders", operation: "read", key: "screen_purchase", reach: "GET /api/purchase/orders, .../[id] (الأوامر؛ الأسعار وإحالات المخزون والملف مستقلة)", currentScope: "company", mixed: true },
  { entity: "purchaseOrders", operation: "create", key: "screen_purchase", reach: "POST /api/purchase/orders (إنشاء؛ لا يشمل الترسية أو الاستلام)", currentScope: "company", mixed: true },
  { entity: "purchaseOrders", operation: "update", key: "screen_purchase", reach: "PATCH /api/purchase/orders/[id] (تعديل؛ لا يشمل الاستلام أو عكسه)", currentScope: "company", mixed: true },
  { entity: "purchaseOrders", operation: "cancel", key: "screen_purchase", reach: "POST /api/purchase/orders/[id]/cancel (إلغاء الأمر، لا يشمل عكس الاستلام)", currentScope: "company", mixed: true },
  { entity: "workOrders", operation: "read", key: "screen_maintenance", reach: "GET /api/maintenance/orders, /api/maintenance/orders/[id] (القائمة والتفصيل؛ المخرجات المختلطة غير محسومة)", currentScope: "company", mixed: true },
  { entity: "workOrders", operation: "create", key: "screen_maintenance", reach: "POST /api/maintenance/orders (إنشاء تحت شروط المستند)", currentScope: "company" },
  { entity: "workOrders", operation: "update", key: "screen_maintenance", reach: "PATCH /api/maintenance/orders/[id] (أمر مفتوح فقط؛ لا يشمل تغيير الحالة)", currentScope: "company" },
  { entity: "maintenanceContracts", operation: "read", key: "screen_maintenance", reach: "GET /api/maintenance/contracts (القائمة؛ بذر النوع والمبالغ غير محسومين)", currentScope: "company", mixed: true },
  { entity: "preventivePlans", operation: "read", key: "screen_maintenance", reach: "GET /api/maintenance/plans (الجدول والأحداث؛ الروابط غير محسومة)", currentScope: "company", mixed: true },
  { entity: "preventivePlans", operation: "create", key: "screen_maintenance", reach: "POST /api/maintenance/plans (الخطة وتوليد أحداثها)", currentScope: "company", mixed: true },
  { entity: "preventivePlans", operation: "update", key: "screen_maintenance", reach: "PATCH /api/maintenance/plans/[id] (تعديل الخطة؛ لا يشمل تخطي الأحداث)", currentScope: "company", mixed: true },
  { entity: "opportunities", operation: "read", key: "screen_opportunities", reach: "GET /api/opportunities (القائمة)", currentScope: "company" },
  { entity: "opportunities", operation: "create", key: "screen_opportunities", reach: "POST /api/opportunities (إنشاء)", currentScope: "company" },
  { entity: "opportunities", operation: "update", key: "screen_opportunities", reach: "PATCH /api/opportunities/[id] (ضمن شروط المراحل)", currentScope: "company" },
];

export type DeltaOutcome = "same" | "expanded" | "reduced" | "unresolved";
export type RightsDelta = { entity: string; operation: Operation; before: Scope[]; after: Scope[]; outcome: DeltaOutcome; key?: string; source?: LegacyGrant["source"]; explicitDeny?: boolean; beforeBlock?: "module" | "legacy-deny"; grantGenerations?: { scope: Scope; field?: string; generation: number | null }[]; detail: string };
const overlaps = (left: readonly Scope[], right: readonly Scope[]) => left.every(scope => right.includes(scope) || right.includes("company"));
function classify(before: Scope[], after: Scope[], unresolved: boolean): DeltaOutcome {
  if (unresolved) return "unresolved";
  const coveredBefore = overlaps(before, after), coveredAfter = overlaps(after, before);
  return coveredBefore && coveredAfter ? "same" : coveredAfter ? "reduced" : coveredBefore ? "expanded" : "unresolved";
}

export function computePermissionsComparison(input: {
  active: boolean; role: string; states: Record<BundleModule, ModuleState>; legacy: readonly LegacyGrant[]; draft: BundleSelections;
  moduleVersions: Partial<Record<BundleModule, string>>;
}) {
  const byKey = new Map(input.legacy.map(grant => [grant.key, grant]));
  const modules = BUNDLE_MODULES.flatMap(code => {
    const level = input.draft[code];
    const state = input.states[code];
    if (level === undefined) return [];
    const valid = selectableLevels(state).includes(level);
    const candidate = valid ? bundleGrants(code, level) : [];
    const legacyContext = input.legacy.filter(item => legacyModuleFor(item.key) === code && (item.allowed || item.explicit !== null));
    const mapping = reviewed.filter(item => V4_CATALOG[item.entity].module === code);
    const relevant = new Map<string, { entity: string; operation: Operation }>();
    const pair = (entity: string, operation: Operation) => `${entity}:${operation}`;
    for (const item of [...mapping, ...candidate]) relevant.set(pair(item.entity, item.operation), item);
    const proposed = (grant: Grant) => input.active && valid && state !== "inactive"
      && (state !== "archive" || ["read", "print", "export"].includes(grant.operation));
    const delta: RightsDelta[] = [...relevant].map(([id, item]) => {
      const match = mapping.find(entry => pair(entry.entity, entry.operation) === id);
      const current = match ? byKey.get(match.key) : undefined;
      const legacyStateAllows = state === "active" || state === "core" || (state === "archive" && match?.archiveHistory === true);
      const before: Scope[] = input.active && current?.allowed && legacyStateAllows && match ? [match.currentScope] : [];
      const requested = candidate.filter(grant => pair(grant.entity, grant.operation) === id);
      const needsGeneration = code === "contracting" && !["read", "print", "export"].includes(item.operation);
      // Module activation dates aren't evidence of a reviewed write generation.
      const after = needsGeneration ? [] : requested.filter(proposed).map(grant => grant.scope);
      const grantGenerations = needsGeneration ? requested.map(grant => ({ scope: grant.scope, field: grant.field, generation: grant.archiveReview ?? null })) : undefined;
      const scopePending = valid && level !== "none" && Boolean(PLANNER_LIMITATIONS[code]);
      const unresolved = !valid || !match || !current || match.mixed === true || state === "archive" || scopePending || grantGenerations?.some(grant => grant.generation == null) === true;
      const outcome = classify(before, after, unresolved);
      const beforeBlock: RightsDelta["beforeBlock"] = current?.explicit === false && !current.allowed ? "legacy-deny" : match && !legacyStateAllows ? "module" : undefined;
      return { entity: item.entity, operation: item.operation, before, after, outcome, key: match?.key, source: current?.source,
        explicitDeny: current?.explicit === false, beforeBlock, grantGenerations, detail: match?.reach ?? "لا توجد مطابقة موثقة لمسار الخادم", };
    });
    const explicitlyDenied = legacyContext.filter(item => item.explicit === false);
    const unverified = legacyContext.filter(item => !mapping.some(entry => entry.key === item.key) || item.explicit === false);
    return [{ code, level, state, valid, moduleVersion: input.moduleVersions[code] ?? null, delta, explicitlyDenied, unverified,
      unresolvedSurfaces: surfaceGaps[code] ?? [], note: PLANNER_LIMITATIONS[code] ?? null }];
  });
  const sharedLegacy = input.legacy.filter(item => !legacyModuleFor(item.key) && (item.allowed || item.explicit !== null));
  return { modules, sharedLegacy, activation: "blocked" as const, active: input.active, scope: "verified route subset only" as const };
}
