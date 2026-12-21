/**
 * اختبارات الجولة R1 — إعادة بناء هيكل الإعدادات على نمط Odoo طبق الأصل
 * (هيكل فقط — بلا حفظ ولا schema ولا مس ولا أي تغيير سلوك وظيفي).
 *
 * المهمة 1 — التوزيع per-app settings: كل مجال إعدادات له وحدة مالكة، ولوحته
 * تُعرض كقسم «الإعدادات» داخل شريط وحدته؛ «الإعدادات العامة» (وحدة settings)
 * تحتفظ بمجالاتها الأربعة؛ والمخفيان بخاصية hidden لا يظهران لأي دور.
 * المهمة 1ب — البحث الموحد: صندوق البحث في رأس صف «الإعدادات العامة» نطاقه كل
 * مربعات الكتالوج بما فيها المنتقلة، والنتيجة تحدد الوحدة المالكة والانتقال
 * إليها يفتح المربع نفسه (سلوك Odoo الحرفي — لوحات الإعدادات فقط).
 * المهمة 2 — قائمة «التهيئة» داخل المحاسبة: روابط الشاشات القائمة بالترتيب
 * (CoA → Journals → Taxes → Fiscal Positions) وplaceholders موسومة جولة التوطين.
 * نقي بلا React rendering ولا قاعدة بيانات.
 */

import { describe, expect, test } from "bun:test";
import {
  NAV_MODULES,
  findNavChild,
  topSectionItemGroups,
  topSectionsFor,
} from "@/components/contrack/nav-structure";
import {
  LEGACY_SECTION_TO_DOMAIN,
  SETTINGS_BOXES,
  SETTINGS_DOMAINS,
  domainOwnerModule,
  moduleSettingsPanel,
  resolveDomainFromLegacySection,
  searchSettingsCatalog,
  searchableDomains,
  visibleBoxes,
  visibleDomains,
  type SettingsRoles,
} from "@/components/contrack/settings/settings-catalog";

const SECRETARY: SettingsRoles = { manager: false, developer: false };
const MANAGER: SettingsRoles = { manager: true, developer: false };
const DEVELOPER: SettingsRoles = { manager: true, developer: true };

const ALL_VISIBLE = new Set(NAV_MODULES.flatMap((m) => m.children.map((c) => c.id)));

function moduleById(id: string) {
  const m = NAV_MODULES.find((x) => x.id === id);
  if (!m) throw new Error(`وحدة غير موجودة: ${id}`);
  return m;
}

/** بند قسم «الإعدادات» داخل وحدة — view=settings بقيمة معرف المجال */
function moduleSettingsChild(moduleId: string, domainId: string) {
  const m = moduleById(moduleId);
  const child = m.children.find((c) => c.view === "settings" && c.section === domainId);
  expect(child).toBeDefined();
  return child!;
}

// ==================== المهمة 1 — المجالات الثلاثة المنتقلة في وحداتها ====================

describe("R1 المهمة 1 — المجالات المنتقلة تظهر في وحداتها كقسم «الإعدادات»", () => {
  test("كل مجال منقول له بند قسم إعدادات داخل وحدته المالكة الصحيحة — لا غير", () => {
    // المحاسبة ⇒ وحدة المحاسبة · العقود والمقاولات ⇒ وحدة العقود وعروض الأسعار (qc)
    // العمليات ⇒ وحدة العملاء حيث شاشات الزيارات
    const owners: Array<[string, string]> = [
      ["accounting", "accounting"],
      ["contracts", "qc"],
      ["operations", "clients"],
    ];
    for (const [domainId, moduleId] of owners) {
      expect(domainOwnerModule(domainId as never)).toBe(moduleId);
      const child = moduleSettingsChild(moduleId, domainId);
      expect(child.adminOnly).toBe(true); // إعدادات إدارية — السكرتير بلا باب
      // والبند مغطى بقسم شريط علوي واحد بالضبط داخل وحدته (الصريح أو الافتراضي — qc بلا top)
      const m = moduleById(moduleId);
      const sections = m.top ?? m.children.map((c) => ({ id: `t-${c.id}`, children: [c.id] }));
      const covered = sections.filter((s) => s.children.includes(child.id));
      expect(covered.length).toBe(1);
    }
    // والمجالات العامة بلا وحدة مالكة — لا بند إعدادات وحدات لهما
    for (const domainId of ["general", "users", "data", "developer"]) {
      expect(domainOwnerModule(domainId as never)).toBeNull();
    }
  });

  test("أقسام الشريط: المحاسبة 7 (الاستثناء الموثق) وqc 5 والعملاء 6 عند السقف", () => {
    expect(topSectionsFor(moduleById("accounting"), ALL_VISIBLE).length).toBe(7);
    expect(topSectionsFor(moduleById("qc"), ALL_VISIBLE).length).toBe(5);
    expect(topSectionsFor(moduleById("clients"), ALL_VISIBLE).length).toBe(6);
    const accSettings = topSectionsFor(moduleById("accounting"), ALL_VISIBLE).find((s) => s.section.id === "t-acc-settings")!;
    expect(accSettings.section.label).toBe("الإعدادات");
    const clientsSettings = topSectionsFor(moduleById("clients"), ALL_VISIBLE).find((s) => s.section.id === "t-clients-settings")!;
    expect(clientsSettings.section.label).toBe("الإعدادات");
    const qcSettings = topSectionsFor(moduleById("qc"), ALL_VISIBLE).at(-1)!;
    expect(qcSettings.children.map((c) => c.id)).toEqual(["qc-settings"]);
  });

  test("لوحة مجال وحدة للمدير بمربعاتها الكاملة بترتيب الكتالوج — والسكرتير محجوب", () => {
    expect(moduleSettingsPanel("accounting", MANAGER)!.boxes.map((b) => b.key)).toEqual([
      "accounting.localization",
      "accounting.financial",
      "accounting.payment-methods",
      "accounting.posting-rules",
    ]);
    expect(moduleSettingsPanel("contracts", MANAGER)!.boxes.map((b) => b.key)).toEqual(["contracts.evm"]);
    expect(moduleSettingsPanel("operations", MANAGER)!.boxes.map((b) => b.key)).toEqual(["operations.visits"]);
    // حرس الدور كما هو: مجال بلا مربعات مرئية للدور ⇒ لا لوحة (والرابط القديم يرجع لعام)
    for (const domainId of ["accounting", "contracts", "operations"]) {
      expect(moduleSettingsPanel(domainId as never, SECRETARY)).toBeNull();
      expect(resolveDomainFromLegacySection(domainId, SECRETARY)).toBe("general");
    }
    // ووحدة qc قسم إعداداتها adminOnly فلا يظهر للسكرتير أصلًا
    const qcVisible = moduleById("qc").children.filter(
      (c) => !c.adminOnly // الوحدة كلها screen_customers عدا الإعدادات
    );
    expect(qcVisible.map((c) => c.id)).not.toContain("qc-settings");
  });

  test("معرف المجال الصريح (قسم الوحدة) يُقبل في الروابط المباشرة — والمجهول يرجع لعام", () => {
    expect(resolveDomainFromLegacySection("accounting", MANAGER)).toBe("accounting");
    expect(resolveDomainFromLegacySection("contracts", MANAGER)).toBe("contracts");
    expect(resolveDomainFromLegacySection("operations", MANAGER)).toBe("operations");
    expect(resolveDomainFromLegacySection("قسم-مجهول", MANAGER)).toBe("general");
  });
});

// ==================== المهمة 1 — «الإعدادات العامة» تحتفظ بالأربعة ====================

describe("R1 المهمة 1 — «الإعدادات العامة» تحتفظ بمجالاتها الأربعة", () => {
  test("وحدة الإعدادات العامة: اسمها وبنود view=settings الستة كلها بمجالاتها", () => {
    const settings = moduleById("settings");
    expect(settings.label).toBe("الإعدادات العامة");
    const settingsChildren = settings.children.filter((c) => c.view === "settings");
    expect(settingsChildren.map((c) => c.id)).toEqual([
      "settings-company",
      "settings-companies",
      "settings-printing",
      "settings-security",
      "backup",
      "devtools",
    ]);
    // ووحدة الإعدادات بلا شريط علوي إطلاقًا (S3-1) — تنقلها الداخلي كتالوج الصفحة
    expect(settings.top).toEqual([]);
  });

  test("شريط الصفحة الجانبي أربعة مجالات للمطور وثلاثة للمدير واثنان للسكرتير", () => {
    expect(visibleDomains(DEVELOPER).map((g) => g.domain.id)).toEqual([
      "general",
      "users",
      "data",
      "developer",
    ]);
    expect(visibleDomains(MANAGER).map((g) => g.domain.id)).toEqual(["general", "users", "data"]);
    expect(visibleDomains(SECRETARY).map((g) => g.domain.id)).toEqual(["general", "users"]);
    // لا مجال منتقل في الشريط الجانبي — لوحاتها داخل وحداتها
    for (const roles of [SECRETARY, MANAGER, DEVELOPER]) {
      const ids = visibleDomains(roles).map((g) => g.domain.id);
      expect(ids).not.toContain("accounting");
      expect(ids).not.toContain("contracts");
      expect(ids).not.toContain("operations");
    }
  });
});

// ==================== المهمة 1 — المخفيان غير ظاهرين لأي دور ====================

describe("R1 المهمة 1 — مجالا الموارد البشرية والمخازن والمشتريات مخفيان تمامًا", () => {
  test("بخاصية hidden في الكتالوج — ولا يظهران في أي شريط أو بحث لأي دور", () => {
    expect(SETTINGS_DOMAINS.find((d) => d.id === "hr")!.hidden).toBe(true);
    expect(SETTINGS_DOMAINS.find((d) => d.id === "inventory")!.hidden).toBe(true);
    for (const roles of [SECRETARY, MANAGER, DEVELOPER]) {
      const ids = visibleDomains(roles).map((g) => g.domain.id);
      expect(ids).not.toContain("hr");
      expect(ids).not.toContain("inventory");
      const searchIds = searchableDomains(roles).map((g) => g.domain.id);
      expect(searchIds).not.toContain("hr");
      expect(searchIds).not.toContain("inventory");
      // ولا مربع بالأصل — فالبحث بكلماتهما لا يعيد شيئًا
      expect(searchSettingsCatalog("الحضور والإجازات", roles)).toEqual([]);
      expect(searchSettingsCatalog("المخازن والشراء", roles)).toEqual([]);
    }
    // مربعات الكتالوج كلها على مجالات غير مخفية
    const hidden = new Set(SETTINGS_DOMAINS.filter((d) => d.hidden).map((d) => d.id));
    for (const b of SETTINGS_BOXES) expect(hidden.has(b.domain)).toBe(false);
  });
});

// ==================== المهمة 1 — الروابط العميقة الثمانية تحط في مكانها الجديد ====================

describe("R1 المهمة 1 — الروابط العميقة الثمانية تحط في مكانها الجديد بمالكه", () => {
  test("الأقسام الثمانية القديمة تتحول لمجالها ومالكه الجديد — المنتقلان داخل وحدتيهما", () => {
    // (القسم القديم، المجال، الوحدة المالكة الجديدة — null = صف الإعدادات العامة)
    const expected: Array<[string, string, string | null]> = [
      ["company", "general", null],
      ["appearance", "general", null],
      ["security", "users", null],
      ["backup", "data", null],
      ["companies", "developer", null],
      ["developer", "developer", null],
      ["visits", "operations", "clients"], // لوحة العمليات داخل وحدة العملاء
      ["posting-rules", "accounting", "accounting"], // لوحة المحاسبة داخل وحدة المحاسبة
    ];
    expect(Object.entries(LEGACY_SECTION_TO_DOMAIN).length).toBe(8);
    for (const [section, domain, owner] of expected) {
      expect(LEGACY_SECTION_TO_DOMAIN[section]).toBe(domain);
      const roles = domain === "developer" ? DEVELOPER : MANAGER;
      expect(resolveDomainFromLegacySection(section, roles)).toBe(domain);
      // المكان الجديد: لوحة المجال موجودة للدور وبمالكه الموثق
      const group = [...visibleDomains(roles), ...(owner ? [moduleSettingsPanel(domain as never, roles)!] : [])]
        .find((g) => g.domain.id === domain);
      expect(group).toBeDefined();
      expect(group!.boxes.length).toBeGreaterThan(0);
      expect(domainOwnerModule(domain as never)).toBe(owner);
    }
  });

  test("حرس الدور للمحجوب من الثمانية يرجع للمجال الافتراضي — كالقديم حرفيًا", () => {
    expect(resolveDomainFromLegacySection("visits", SECRETARY)).toBe("general");
    expect(resolveDomainFromLegacySection("posting-rules", SECRETARY)).toBe("general");
    expect(resolveDomainFromLegacySection("backup", SECRETARY)).toBe("general");
    expect(resolveDomainFromLegacySection("companies", MANAGER)).toBe("general");
    expect(resolveDomainFromLegacySection("developer", MANAGER)).toBe("general");
  });

  test("بند القسم داخل الوحدة يحمل معرف مجاله فيفتح الرابط القديم لوحة الوحدة نفسها", () => {
    // قسم الشل القديم posting-rules ⇒ accounting ⇒ بند acc-settings بقسم accounting
    const domain = LEGACY_SECTION_TO_DOMAIN["posting-rules"];
    const child = moduleSettingsChild("accounting", domain);
    expect(child.section).toBe("accounting");
    // وvisits ⇒ operations ⇒ بند operations-settings في وحدة العملاء
    const domain2 = LEGACY_SECTION_TO_DOMAIN["visits"];
    const child2 = moduleSettingsChild("clients", domain2);
    expect(child2.section).toBe("operations");
    expect(child2).toBeDefined();
    expect(findNavChild(child.id)?.module.id).toBe("accounting");
    expect(findNavChild(child2.id)?.module.id).toBe("clients");
  });
});

// ==================== المهمة 2 — قائمة «التهيئة» داخل المحاسبة ====================

describe("R1 المهمة 2 — قائمة «التهيئة» (Configuration) داخل وحدة المحاسبة", () => {
  test("روابط التهيئة داخل منسدل «الإعدادات» بترتيب هيكل Odoo — الأربعة الأولى CoA ← Journals ← Taxes ← Fiscal Positions", () => {
    const accounting = moduleById("accounting");
    const section = accounting.top!.find((s) => s.id === "t-acc-settings")!;
    // بنود القسم بالترتيب: لوحة الإعدادات أولًا ثم مجموعة التهيئة
    expect(section.children).toEqual([
      "acc-settings",
      "cfg-chart-of-accounts",
      "cfg-journals",
      "cfg-taxes",
      "cfg-fiscal-positions",
      "cfg-sequences",
      "annual-obligations",
    ]);
    const cfgIds = ["cfg-chart-of-accounts", "cfg-journals", "cfg-taxes", "cfg-fiscal-positions", "cfg-sequences", "annual-obligations"];
    const cfg = cfgIds.map((id) => accounting.children.find((c) => c.id === id)!);
    expect(cfg.map((c) => c.label)).toEqual([
      "دليل الحسابات", // CoA
      "القيود اليومية", // Journals
      "الضرائب", // Taxes
      "الأوضاع الضريبية", // Fiscal Positions
      "تسلسل الأرقام", // Sequences — الخامس من تعداد المهمة
      "الالتزامات السنوية",
    ]);
    // الروابط الأربعة الأولى (هيكل Odoo) بالترتيب الصحيح
    expect(cfg.slice(0, 4).map((c) => c.label)).toEqual([
      "دليل الحسابات",
      "القيود اليومية",
      "الضرائب",
      "الأوضاع الضريبية",
    ]);
    // روابط شاشات قائمة فعلًا — نفس الوجهة والباب لا شاشات جديدة
    expect(cfg[0].view).toBe("chart-of-accounts");
    expect(cfg[0].perm).toBe("screen_chart_of_accounts");
    expect(cfg[1].view).toBe("journal-entries");
    expect(cfg[1].perm).toBe("screen_journal_entries");
    // تبقى الضرائب والأوضاع الضريبية مؤجلة؛ تسلسل الأرقام للمدير.
    for (const c of cfg.slice(2, 4)) {
      expect(c.placeholder).toBe("تُفعّل في جولة التوطين");
      expect(c.adminOnly).toBe(true);
    }
    for (const c of cfg.slice(0, 2)) expect(c.placeholder).toBeUndefined();
    expect(cfg[4]).toMatchObject({ view: "numbering-sequences", adminOnly: true });
    expect(cfg[5]).toMatchObject({ view: "annual-obligations", adminOnly: true });
    expect(cfg[4].placeholder).toBeUndefined();
  });

  test("مجموعة التهيئة مفصولة بفاصل داخل القائمة — والقسم أحادي البند رابط مباشر في وحدتين", () => {
    const accounting = moduleById("accounting");
    const section = accounting.top!.find((s) => s.id === "t-acc-settings")!;
    const kids = section.children.map((id) => accounting.children.find((c) => c.id === id)!);
    const groups = topSectionItemGroups(kids);
    // مجموعتان: لوحة الإعدادات ثم روابط التهيئة وplaceholdersها
    expect(groups.length).toBe(2);
    expect(groups[0].map((c) => c.id)).toEqual(["acc-settings"]);
    expect(groups[1].map((c) => c.id)).toEqual([
      "cfg-chart-of-accounts",
      "cfg-journals",
      "cfg-taxes",
      "cfg-fiscal-positions",
      "cfg-sequences",
      "annual-obligations",
    ]);
  });
});

// ==================== المهمة 1ب — البحث الموحد ====================

describe("R1 المهمة 1ب — البحث الموحد يجد المنتقلة ويحدد وحدتها المالكة", () => {
  test("«قواعد الترحيل» من صف الإعدادات العامة تجد مربعها بمجال المحاسبة وبمالكه — وتحط على قسمه داخل وحدته", () => {
    const groups = searchSettingsCatalog("قواعد الترحيل", MANAGER);
    const hit = groups.flatMap((g) => g.hits).find((h) => h.box.key === "accounting.posting-rules");
    expect(hit).toBeDefined();
    // المجال في النتيجة هو مجال المحاسبة المنتقل ووحدته المالكة وحدة المحاسبة
    const group = groups.find((g) => g.hits.includes(hit!))!;
    expect(group.domain.id).toBe("accounting");
    expect(group.domain.ownerModule).toBe("accounting");
    // والانتقال يفتح قسم الإعدادات داخل الوحدة المالكة: بند acc-settings بقسم accounting
    const child = moduleSettingsChild("accounting", "accounting");
    expect(resolveDomainFromLegacySection(child.section!, MANAGER)).toBe("accounting");
    expect(findNavChild(child.id)?.module.id).toBe("accounting");
  });

  test("البحث الموحد يشمل كل المنتقلة للمدير ويحترم الأدوار — والمخفيان والسكرتير المحجوب بلا نتائج", () => {
    const ids = searchableDomains(MANAGER).map((g) => g.domain.id);
    expect(ids).toEqual(["general", "accounting", "contracts", "operations", "users", "data"]);
    // عتبات EVM المنتقلة لوحدة العقود تُعثر عليها بالبحث
    const evm = searchSettingsCatalog("EVM", MANAGER).flatMap((g) => g.hits.map((h) => h.box.key));
    expect(evm).toContain("contracts.evm");
    // والسكرتير لا يجد شيئًا من المنتقلة — كما كان لا يجد المحاسبة قبل R1
    expect(searchSettingsCatalog("قواعد الترحيل", SECRETARY)).toEqual([]);
    expect(searchSettingsCatalog("EVM", SECRETARY)).toEqual([]);
    for (const role of [MANAGER, DEVELOPER]) {
      const timezone = searchSettingsCatalog("المنطقة الزمنية", role).find((g) => g.domain.id === "accounting");
      expect(timezone?.domain.ownerModule).toBe("accounting");
      expect(timezone?.hits.map((hit) => hit.box.key)).toContain("accounting.localization");
    }
    expect(searchSettingsCatalog("المنطقة الزمنية", SECRETARY)).toEqual([]);
    // ولا البحث يعيد مربعات المجالين المخفيين لأي دور
    for (const roles of [SECRETARY, MANAGER, DEVELOPER]) {
      expect(searchSettingsCatalog("الحضور والإجازات", roles)).toEqual([]);
      expect(searchSettingsCatalog("المخازن والشراء", roles)).toEqual([]);
    }
  });

  test("مربعات الكتالوج الأربعة عشر كلها داخل نطاق البحث الموحد للأدوار المرئية لها", () => {
    // المدير يرى 12 مربعًا (بلا المطورية) وكلها في searchableDomains
    expect(visibleBoxes(MANAGER).length).toBe(12);
    expect(searchableDomains(MANAGER).flatMap((g) => g.boxes.map((b) => b.key)).sort())
      .toEqual(visibleBoxes(MANAGER).map((b) => b.key).sort());
    // والمطور يرى الأربعة عشر كلها — لوحات الإعدادات فقط (لا سجلات دليل/يوميات)
    expect(visibleBoxes(DEVELOPER).length).toBe(14);
    expect(searchableDomains(DEVELOPER).flatMap((g) => g.boxes.map((b) => b.key)).sort())
      .toEqual(SETTINGS_BOXES.map((b) => b.key).sort());
  });
});
