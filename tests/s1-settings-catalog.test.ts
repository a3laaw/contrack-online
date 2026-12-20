/**
 * اختبارات الجولة S1 — الكتالوج النقي للإعدادات على نمط Odoo (S1-3).
 * يثبت حرفيًا ما طلبه المالك:
 *   1) كل مفتاح في الكتالوج فريد وكل مربع مكتمل السمات.
 *   2) كل إعداد قديم في جدول الجرد (settings-s1-map.md §1) له مربع.
 *   3) البحث: التشكيل والهمزات (أ إ آ = ا · ى = ي · ة = ه) والكلمات المفتاحية
 *      وعدم وجود نتائج — مع حدود تظليل صحيحة على المحارف الأصلية.
 *   4) الأدوار الثلاثة كما هي: السكرتير (الطباعة + كلمة المرور فقط) ·
 *      المدير (بلا الشركات والمطور) · المطور (كل شيء).
 *   5) الروابط المباشرة القديمة (section في الشل) تحوّل للمكان الجديد مع حرس الدور.
 * نقي بلا قاعدة بيانات ولا React.
 */

import { describe, expect, test } from "bun:test";
import {
  LEGACY_SECTION_TO_DOMAIN,
  SETTINGS_BOXES,
  SETTINGS_DOMAINS,
  SETTINGS_FIELD_TO_BOX,
  defaultDomain,
  matchRange,
  normalizeArabic,
  normalizeSearchText,
  resolveDomainFromLegacySection,
  roleAllows,
  searchSettingsCatalog,
  stripDefiniteArticle,
  visibleBoxes,
  visibleDomains,
  type SettingsRoles,
} from "@/components/contrack/settings/settings-catalog";

const SECRETARY: SettingsRoles = { manager: false, developer: false };
const MANAGER: SettingsRoles = { manager: true, developer: false };
const DEVELOPER: SettingsRoles = { manager: true, developer: true };

// ==================== 1) الكتالوج — مفاتيح فريدة وسمات مكتملة ====================

describe("الكتالوج — المفاتيح والسمات", () => {
  test("كل مفتاح في الكتالوج فريد", () => {
    const keys = SETTINGS_BOXES.map((b) => b.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  test("المجالات التسعة بترتيب قرار المالك — والمربعات على مجالات صالحة", () => {
    expect(SETTINGS_DOMAINS.map((d) => d.id)).toEqual([
      "general",
      "accounting",
      "contracts",
      "hr",
      "inventory",
      "operations",
      "users",
      "data",
      "developer",
    ]);
    const validIds = new Set(SETTINGS_DOMAINS.map((d) => d.id));
    for (const b of SETTINGS_BOXES) {
      expect(validIds.has(b.domain)).toBe(true);
    }
  });

  test("كل مربع مكتمل: قسم وعنوان ووصف وكلمات مفتاحية غير فارغة", () => {
    for (const b of SETTINGS_BOXES) {
      expect(b.section.trim().length).toBeGreaterThan(0);
      expect(b.title.trim().length).toBeGreaterThan(0);
      expect(b.description.trim().length).toBeGreaterThan(0);
      expect(b.keywords.length).toBeGreaterThan(0);
      expect(b.keywords.every((k) => k.trim().length > 0)).toBe(true);
      expect(["toggle", "field", "link", "group"]).toContain(b.kind);
    }
  });

  test("مربعات kind=link لها وجهة شل صالحة، وغيرها بلا وجهة", () => {
    for (const b of SETTINGS_BOXES) {
      if (b.kind === "link") {
        expect(b.linkView).toBeTruthy();
        expect(b.linkView).not.toBe("");
      } else {
        expect(b.linkView).toBeUndefined();
      }
    }
    expect(SETTINGS_BOXES.filter((b) => b.kind === "link").map((b) => b.key).sort()).toEqual([
      "data.management",
      "users.management",
    ]);
  });

  test("مجالا الموارد البشرية والمخازن والمشتريات مخفيان بخاصية hidden — لا يظهران لأي دور (R1)", () => {
    // R1 — القرار المكتبي: Odoo لا يعرض وحدة غير مفعّلة — يبقيان في الكتالوج بخاصيتهما
    const hr = SETTINGS_DOMAINS.find((d) => d.id === "hr")!;
    const inv = SETTINGS_DOMAINS.find((d) => d.id === "inventory")!;
    expect(hr.hidden).toBe(true);
    expect(inv.hidden).toBe(true);
    for (const roles of [SECRETARY, MANAGER, DEVELOPER]) {
      const groups = visibleDomains(roles);
      expect(groups.find((g) => g.domain.id === "hr")).toBeUndefined();
      expect(groups.find((g) => g.domain.id === "inventory")).toBeUndefined();
    }
  });
});

// ==================== 2) الجرد — كل إعداد قديم في الجدول له مربع ====================

describe("الجرد — لا إعداد بلا مربع (settings-s1-map.md §1)", () => {
  /** الحقول التي تُحرَّر اليوم داخل صفحة الإعدادات — مرآة CompanyIdentityCard وFinancialSettingsCard وEvmThresholdsCard وAutoBackupCard */
  const UI_EDITED_SETTINGS_FIELDS = [
    "companyName",
    "currency",
    "companyPhone",
    "companyEmail",
    "companyAddress",
    "headerTitle",
    "bankFeeEnabled",
    "bankFeeAmount",
    "bankFeeMethod",
    "subPayClientGate",
    "openingBalanceBank",
    "openingBalanceCash",
    "openingBalanceDate",
    "evmSpiMin",
    "evmCpiMin",
    "evmMaxDelayDays",
    "autoBackupEnabled",
    "autoBackupInterval",
    "expiryAlerts",
    "collectionAlertDays",
  ] as const;

  test("كل حقل يُحرَّر في صفحة الإعدادات له مربع في الكتالوج — ولا مفتاح مخترع خارجها", () => {
    expect(Object.keys(SETTINGS_FIELD_TO_BOX).sort()).toEqual([...UI_EDITED_SETTINGS_FIELDS].sort());
    const boxKeys = new Set(SETTINGS_BOXES.map((b) => b.key));
    for (const [field, boxKey] of Object.entries(SETTINGS_FIELD_TO_BOX)) {
      expect(boxKeys.has(boxKey)).toBe(true);
      const box = SETTINGS_BOXES.find((b) => b.key === boxKey)!;
      // مربعات حقول /api/settings تدخل الحفظ الدفعي حصرًا
      expect(box.saveViaSettings).toBe(true);
    }
  });

  test("الحقول الخمسة عشر الأخيرة (كروت النموذج) موزعة على مربعاتها الصحيحة حرفيًا", () => {
    for (const f of ["companyName", "currency", "companyPhone", "companyEmail", "companyAddress", "headerTitle"]) {
      expect(SETTINGS_FIELD_TO_BOX[f]).toBe("general.company-identity");
    }
    for (const f of ["bankFeeEnabled", "bankFeeAmount", "bankFeeMethod", "subPayClientGate", "openingBalanceBank", "openingBalanceCash", "openingBalanceDate"]) {
      expect(SETTINGS_FIELD_TO_BOX[f]).toBe("accounting.financial");
    }
    for (const f of ["evmSpiMin", "evmCpiMin", "evmMaxDelayDays"]) {
      expect(SETTINGS_FIELD_TO_BOX[f]).toBe("contracts.evm");
    }
    for (const f of ["autoBackupEnabled", "autoBackupInterval", "expiryAlerts", "collectionAlertDays"]) {
      expect(SETTINGS_FIELD_TO_BOX[f]).toBe("data.auto-backup");
    }
  });

  test("الإعدادات ذات المسارات الخاصة لها مربعات بمسارها الحالي نفسه (لا /api/settings)", () => {
    // أساليب الدفع والرسوم — /api/payment-methods حفظ فوري
    const pm = SETTINGS_BOXES.find((b) => b.key === "accounting.payment-methods")!;
    expect(pm.saveViaSettings).toBeUndefined();
    expect(pm.legacySection).toBe("company");
    // قواعد الترحيل — /api/posting-rules حفظ فوري
    const pr = SETTINGS_BOXES.find((b) => b.key === "accounting.posting-rules")!;
    expect(pr.saveViaSettings).toBeUndefined();
    expect(pr.legacySection).toBe("posting-rules");
    // جدول الزيارات — /api/visits/config و/api/visits/staff حفظ فوري
    const visits = SETTINGS_BOXES.find((b) => b.key === "operations.visits")!;
    expect(visits.saveViaSettings).toBeUndefined();
    expect(visits.legacySection).toBe("visits");
    // تغيير كلمة المرور — /api/auth/credentials تنفيذ فوري
    const pw = SETTINGS_BOXES.find((b) => b.key === "users.password")!;
    expect(pw.saveViaSettings).toBeUndefined();
    expect(pw.roles).toBe("all");
  });
});

// ==================== 3) البحث — تطبيع عربي وتظليل ====================

describe("التطبيع العربي والبحث", () => {
  test("normalizeArabic: التشكيل يسقط والهمزات توحد وة→ه وى→ي واللاتيني صغير", () => {
    expect(normalizeArabic("أ إ آ ٱ")).toBe("ا ا ا ا");
    expect(normalizeArabic("مستشفى")).toBe("مستشفي");
    expect(normalizeArabic("الزيارة")).toBe("الزياره");
    expect(normalizeArabic("الإعداداتُ المالية")).toBe("الاعدادات الماليه");
    expect(normalizeArabic("رســوم")).toBe("رسوم"); // تطويل
    expect(normalizeArabic("EVM Thresholds")).toBe("evm thresholds");
  });

  test("البحث يتجاهل التشكيل في العنوان — الإعدادات المالية", () => {
    const groups = searchSettingsCatalog("الإعداداتُ المالية", MANAGER);
    const keys = groups.flatMap((g) => g.hits.map((h) => h.box.key));
    expect(keys).toContain("accounting.financial");
    const hit = groups.flatMap((g) => g.hits).find((h) => h.box.key === "accounting.financial")!;
    expect(hit.titleRange).not.toBeNull();
  });

  test("البحث يوحد الهمزات — «أرصده» تجد الأرصدة الافتتاحية", () => {
    const keys = searchSettingsCatalog("أرصده", MANAGER).flatMap((g) => g.hits.map((h) => h.box.key));
    expect(keys).toContain("accounting.financial");
    // إ/أ互换 — «إعدادات» تجد كارت عتبات EVM بالكلمات المفتاحية لا شيء... والعنوان بقسم «هوية الشركة» يُعثر عليه عبر «إعدادات» الوصفية
    const keys2 = searchSettingsCatalog("إعدادات", MANAGER).flatMap((g) => g.hits.map((h) => h.box.key));
    expect(keys2).toContain("accounting.financial");
  });

  test("البحث يوحد ة/ه — «العمله» تجد العملة و«الشبكه» تجد أساليب الدفع", () => {
    const byC = searchSettingsCatalog("العمله", MANAGER).flatMap((g) => g.hits.map((h) => h.box.key));
    expect(byC).toContain("general.company-identity");
    const byN = searchSettingsCatalog("الشبكه", MANAGER).flatMap((g) => g.hits.map((h) => h.box.key));
    expect(byN).toContain("accounting.payment-methods");
    // والصيغتان معًا تصلان للمربع نفسه
    expect(searchSettingsCatalog("العملة", MANAGER).flatMap((g) => g.hits.map((h) => h.box.key)))
      .toContain("general.company-identity");
  });

  test("البحث يوحد ى/ي — «دخولى» تجد كلمة المرور بالكلمات المفتاحية", () => {
    const groups = searchSettingsCatalog("دخولى", MANAGER);
    const hit = groups.flatMap((g) => g.hits).find((h) => h.box.key === "users.password")!;
    expect(hit).toBeDefined();
    expect(hit.matchedKeywords.length).toBeGreaterThan(0);
  });

  test("البحث يطابق الكلمات المفتاحية اللاتينية بلا حساسية حالة — spi وEVM", () => {
    const keys = searchSettingsCatalog("spi", MANAGER).flatMap((g) => g.hits.map((h) => h.box.key));
    expect(keys).toContain("contracts.evm");
    const keys2 = searchSettingsCatalog("EVM", MANAGER).flatMap((g) => g.hits.map((h) => h.box.key));
    expect(keys2).toContain("contracts.evm");
  });

  test("البحث عبر كل المجالات المرئية وعدم النتائج للدخيل", () => {
    const groups = searchSettingsCatalog("النسخ الاحتياطي", MANAGER);
    expect(groups.length).toBeGreaterThanOrEqual(1);
    expect(groups[0].domain.id).toBe("data");
    // سلسلة فارغة أو فراغات ⇒ لا نتائج (يعود العرض للتصفح)
    expect(searchSettingsCatalog("", MANAGER)).toEqual([]);
    expect(searchSettingsCatalog("   ", MANAGER)).toEqual([]);
    // لا نتائج — رسالة صريحة في الواجهة
    expect(searchSettingsCatalog("zzz-لا-مثل-هذا", MANAGER)).toEqual([]);
  });

  test("البحث يحترم الأدوار — السكرتير لا يجد الشركات ولا المحاسبة", () => {
    expect(searchSettingsCatalog("الشركات", SECRETARY)).toEqual([]);
    expect(searchSettingsCatalog("قواعد الترحيل", SECRETARY)).toEqual([]);
    const keys = searchSettingsCatalog("الطباعة", SECRETARY).flatMap((g) => g.hits.map((h) => h.box.key));
    // S3-1: مربع general.print-options الميت حُذف — «الطباعة» تجد مربع هوية المطبوعات الباقي
    expect(keys).toContain("general.print-identity");
  });

  test("matchRange يعيد حدودًا على المحارف الأصلية مع التشكيل والتطويل", () => {
    // تشكيل داخل المطابقة — التظليل يشمله
    const text = "الرسومُ البنكية";
    const r = matchRange(text, "الرسوم البنكيه")!;
    expect(text.slice(r[0], r[1])).toBe(text);
    // تطويل وسط الكلمة
    const t2 = "رســوم البنك";
    const r2 = matchRange(t2, "رسوم")!;
    expect(t2.slice(r2[0], r2[1])).toBe("رســوم");
    // جزء وسطي
    const r3 = matchRange("قوالب القيد الآلي للسندات", "القيد")!;
    expect("قوالب القيد الآلي للسندات".slice(r3[0], r3[1])).toBe("القيد");
    // لا مطابقة ⇒ null
    expect(matchRange("النسخ الاحتياطي", "الشركات")).toBeNull();
    expect(matchRange("أي نص", "")).toBeNull();
  });
});

// ==================== 3-متمم) تطبيع «ال» التعريف — S1-تتمة (ملاحظة المالك 2) ====================

describe("تطبيع أداة التعريف «ال» — S1-تتمة", () => {
  test("stripDefiniteArticle: «الرصيد» = «رصيد» وكلمة «ال» وحدها تبقى", () => {
    expect(stripDefiniteArticle("الرصيد الافتتاحي")).toBe("رصيد افتتاحي");
    // الهمزات والتاء المربوطة عمل التطبيع العربي قبل الإسقاط — البحث الكامل عبر normalizeSearchText
    expect(normalizeSearchText("الأرصدة الافتتاحية")).toBe("ارصده افتتاحيه");
    expect(stripDefiniteArticle("ال")).toBe("ال"); // كلمة «ال» وحدها لا تُسقَط
    expect(stripDefiniteArticle("العمله والرصيد")).toBe("عمله والرصيد"); // «والرصيد» ليست بادئة «ال»
    // استبدال — التطبيع المطبَّق ثم الإسقاط يعيد النص نفسه
    const once = normalizeSearchText("الرصيد الافتتاحي");
    expect(normalizeSearchText(once)).toBe(once);
  });

  test("normalizeSearchText يجمع التطبيع العربي وإسقاط «ال»", () => {
    expect(normalizeSearchText("الرَّصيد الافتتاحيّ")).toBe("رصيد افتتاحي");
    expect(normalizeSearchText("الإعداداتُ المالية")).toBe("اعدادات ماليه");
  });

  test("البحث بعبارة «الرصيد الافتتاحي» يجد مربع الأرصدة الافتتاحية — لم تكن تجد شيئًا قبل S1-تتمة", () => {
    const keys = searchSettingsCatalog("الرصيد الافتتاحي", MANAGER).flatMap((g) => g.hits.map((h) => h.box.key));
    expect(keys).toContain("accounting.financial");
    // بلا أداة التعريف أيضًا — «رصيد افتتاحي» تصل للمربع نفسه
    expect(searchSettingsCatalog("رصيد افتتاحي", MANAGER).flatMap((g) => g.hits.map((h) => h.box.key)))
      .toContain("accounting.financial");
    // والعبارة القديمة السليمة تظل تعمل
    expect(searchSettingsCatalog("افتتاحي", MANAGER).flatMap((g) => g.hits.map((h) => h.box.key)))
      .toContain("accounting.financial");
    // وكلمات «رصيد البنك» و«رصيد الصندوق» المضافة تجد المربع
    expect(searchSettingsCatalog("رصيد البنك", MANAGER).flatMap((g) => g.hits.map((h) => h.box.key)))
      .toContain("accounting.financial");
  });

  test("البحث بأداة التعريف يصل للكلمات المفتاحية بلاها — «الشركات» تجد مربع الشركات للمطور", () => {
    const keys = searchSettingsCatalog("الشركات", DEVELOPER).flatMap((g) => g.hits.map((h) => h.box.key));
    expect(keys).toContain("developer.companies");
  });

  test("التظليل يمتد فوق «ال» المُسقَطة — الكلمة تُظلَّل كاملة على المحارف الأصلية", () => {
    // «افتتاحي» داخل «الرصيد الافتتاحي» يظلل «الافتتاحي» بأداة التعريف
    const text = "الرصيد الافتتاحي";
    const r = matchRange(text, "افتتاحي")!;
    expect(text.slice(r[0], r[1])).toBe("الافتتاحي");
    // «ارصده» بلا أداة التعريف تجد «الأرصدة» وتظللها كاملة
    const t2 = "الأرصدة الافتتاحية وتاريخها";
    const r2 = matchRange(t2, "ارصده")!;
    expect(t2.slice(r2[0], r2[1])).toBe("الأرصدة");
    // وسط الكلمة لا يمتد — «صيد» داخل «الرصيد» يظلل «صيد» فقط
    const t3 = "الرصيد";
    const r3 = matchRange(t3, "صيد")!;
    expect(t3.slice(r3[0], r3[1])).toBe("صيد");
    // لا مطابقة رغم إسقاط «ال» — المفرد لا يطابق الجمع نصًا كاملًا
    expect(matchRange("الأرصدة الافتتاحية", "الرصيد الافتتاحي")).toBeNull();
  });
});

// ==================== 4) الأدوار الثلاثة كما هي حرفيًا ====================

describe("الأدوار — السكرتير والمدير والمطور", () => {
  test("السكرتير يرى الطباعة والعرض وكلمة المرور فقط (S3-1: مربع خيارات الطباعة الميت حُذف)", () => {
    expect(visibleBoxes(SECRETARY).map((b) => b.key)).toEqual([
      "general.print-identity",
      "users.password",
    ]);
    // R1 — مجالات صف «الإعدادات العامة» حصرًا: المنتقلة والمخفية خارج الشريط
    const domainIds = visibleDomains(SECRETARY).map((g) => g.domain.id);
    expect(domainIds).toEqual(["general", "users"]);
    expect(defaultDomain(SECRETARY)).toBe("general");
  });

  test("المدير يرى كل شيء بلا الشركات وأدوات المطور (Task 97)", () => {
    const keys = visibleBoxes(MANAGER).map((b) => b.key);
    expect(keys).toHaveLength(12); // R4.1 adds the company timezone box.
    expect(keys).toContain("accounting.localization");
    expect(keys.every((k) => !k.startsWith("developer."))).toBe(true);
    expect(keys).toContain("general.company-identity");
    expect(keys).toContain("accounting.posting-rules");
    expect(keys).toContain("operations.visits");
    expect(keys).toContain("data.auto-backup");
    // R1 — شريط «الإعدادات العامة»: مجالاتها الثلاثة المرئية للمدير (المحاسبة
    // والعقود والعمليات داخل وحداتها والمخفيان خارج الشريطين كليهما)
    const domainIds = visibleDomains(MANAGER).map((g) => g.domain.id);
    expect(domainIds).toEqual(["general", "users", "data"]);
    expect(defaultDomain(MANAGER)).toBe("general");
  });

  test("المطور يرى كل المربعات ومجالات «الإعدادات العامة» الأربعة (R1)", () => {
    expect(visibleBoxes(DEVELOPER).map((b) => b.key)).toEqual(SETTINGS_BOXES.map((b) => b.key));
    // R1 — عام · المستخدمون · البيانات · المطور (كانت التسعة قبل توزيع الوحدات)
    expect(visibleDomains(DEVELOPER).map((g) => g.domain.id)).toEqual([
      "general",
      "users",
      "data",
      "developer",
    ]);
    expect(visibleBoxes(DEVELOPER).filter((b) => b.domain === "developer").map((b) => b.key)).toEqual([
      "developer.companies",
      "developer.tools",
    ]);
  });

  test("roleAllows — المرآة الحرفية لنطاقات الدور", () => {
    expect(roleAllows("all", SECRETARY)).toBe(true);
    expect(roleAllows("manager", SECRETARY)).toBe(false);
    expect(roleAllows("developer", SECRETARY)).toBe(false);
    expect(roleAllows("manager", MANAGER)).toBe(true);
    expect(roleAllows("developer", MANAGER)).toBe(false);
    expect(roleAllows("developer", DEVELOPER)).toBe(true);
  });
});

// ==================== 5) الروابط المباشرة القديمة — تحوّل للمكان الجديد ====================

describe("الروابط المباشرة القديمة (section في الشل)", () => {
  test("خريطة الأقسام الثمانية القديمة إلى المجالات الجديدة — حرفيًا كما في الجرد §3", () => {
    expect(LEGACY_SECTION_TO_DOMAIN).toEqual({
      company: "general",
      companies: "developer",
      appearance: "general",
      security: "users",
      visits: "operations",
      "posting-rules": "accounting",
      backup: "data",
      developer: "developer",
    });
  });

  test("كل قسم قديم يفتح المجال الصحيح للمدير", () => {
    expect(resolveDomainFromLegacySection("company", MANAGER)).toBe("general");
    expect(resolveDomainFromLegacySection("appearance", MANAGER)).toBe("general");
    expect(resolveDomainFromLegacySection("security", MANAGER)).toBe("users");
    expect(resolveDomainFromLegacySection("visits", MANAGER)).toBe("operations");
    expect(resolveDomainFromLegacySection("posting-rules", MANAGER)).toBe("accounting");
    expect(resolveDomainFromLegacySection("backup", MANAGER)).toBe("data");
    expect(resolveDomainFromLegacySection("companies", DEVELOPER)).toBe("developer");
    expect(resolveDomainFromLegacySection("developer", DEVELOPER)).toBe("developer");
  });

  test("حرس الدور: القسم القديم المحجوب للدور يرجع للمجال الافتراضي بدل فتح مربع محجوب", () => {
    // سكرتير دخل من رابط النسخ الاحتياطي أو الشركات ⇒ عام (أول مجال له مربعات)
    expect(resolveDomainFromLegacySection("backup", SECRETARY)).toBe("general");
    expect(resolveDomainFromLegacySection("companies", SECRETARY)).toBe("general");
    expect(resolveDomainFromLegacySection("company", SECRETARY)).toBe("general");
    // مدير دخل من الشركات أو أدوات المطور (محجوبة Task 97) ⇒ عام
    expect(resolveDomainFromLegacySection("companies", MANAGER)).toBe("general");
    expect(resolveDomainFromLegacySection("developer", MANAGER)).toBe("general");
    // قسم مجهول ⇒ الافتراضي
    expect(resolveDomainFromLegacySection("قسم-غير-موجود", MANAGER)).toBe("general");
    expect(resolveDomainFromLegacySection(undefined, MANAGER)).toBe("general");
  });
});
