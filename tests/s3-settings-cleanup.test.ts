/**
 * اختبارات الجولة S3-1 — تنظيف صفحة الإعدادات من بقايا النظام القديم (هيكل فقط —
 * بلا schema وبلا بيانات وبلا أي تغيير في سلوك وظيفي قائم).
 *
 * المهمة 1 — شريط «أقسام الإعدادات» القديم (بيانات الشركة · الطباعة والأمان ·
 * المستخدمون · الزيارات والترحيل · النسخ والبيانات · أدوات المطور) حُذف نهائيًا من
 * وحدة الإعدادات (nav-structure: top: []) — مصدر التنقل الوحيد داخل الصفحة هو
 * المجالات التسعة على نمط Odoo (settings-catalog.ts) بلا أي ازدواج.
 * والروابط العميقة القديمة (قيمة section في بنود الشل: settings-company ·
 * settings-printing · settings-security · visits-config · posting-rules · backup ·
 * devtools · settings-companies) تظل تعمل عبر LEGACY_SECTION_TO_DOMAIN وتفتح
 * مجالها الصحيح — هذا الملف يثبت ذلك حرفيًا لكل بند ودور.
 *
 * نقي بلا React ولا قاعدة بيانات.
 */

import { describe, expect, test } from "bun:test";
import { NAV_MODULES, topSectionsFor } from "@/components/contrack/nav-structure";
import {
  LEGACY_SECTION_TO_DOMAIN,
  SETTINGS_BOXES,
  resolveDomainFromLegacySection,
  searchSettingsCatalog,
  type SettingsRoles,
} from "@/components/contrack/settings/settings-catalog";

const SECRETARY: SettingsRoles = { manager: false, developer: false };
const MANAGER: SettingsRoles = { manager: true, developer: false };
const DEVELOPER: SettingsRoles = { manager: true, developer: true };

const settingsModule = NAV_MODULES.find((m) => m.id === "settings")!;

describe("S3-1 المهمة 1 — شريط أقسام الإعدادات القديم محذوف نهائيًا", () => {
  test("وحدة الإعدادات بلا أقسام شريط علوي إطلاقًا — top مصفوفة فارغة صراحةً", () => {
    expect(settingsModule.top).toEqual([]);
  });

  test("منطق الشل نفسه يفرّغ الشريط كليًا لوحدة الإعدادات مهما كانت البنود المرئية", () => {
    const allIds = new Set(settingsModule.children.map((c) => c.id));
    const nonDevIds = new Set(settingsModule.children.filter((c) => !c.developerOnly).map((c) => c.id));
    expect(topSectionsFor(settingsModule, allIds)).toEqual([]);
    expect(topSectionsFor(settingsModule, nonDevIds)).toEqual([]);
    expect(topSectionsFor(settingsModule, new Set())).toEqual([]);
  });

  test("بقية الوحدات لم تُمس سوى قسم «الإعدادات» الموثق — المحاسبة 7 أقسام (استثناء R1)", () => {
    const accounting = NAV_MODULES.find((m) => m.id === "accounting")!;
    // R1 — كانت 6: قسم «الإعدادات» الجديد (لوحة مجال المحاسبة المنتقلة وقائمة
    // «التهيئة» الفرعية) يرفع سقف أقسامها إلى 7 — الاستثناء الموثق الوحيد.
    expect(topSectionsFor(accounting, new Set(accounting.children.map((c) => c.id))).length).toBe(7);
  });
});

describe("S3-1 المهمة 1 — الروابط العميقة القديمة تفتح مجالها الصحيح", () => {
  test("بنود الشل الستة الباقية في وحدة الإعدادات تحمل أقسامًا قديمة معروفة في LEGACY_SECTION_TO_DOMAIN", () => {
    const settingsChildren = settingsModule.children.filter((c) => c.view === "settings");
    // R1: كانت 8 — بنودا «إعدادات الزيارات» و«قواعد الترحيل» انتقلا مع مجاليهما
    // إلى وحدتيهما (العملاء حيث شاشات الزيارات والمحاسبة)، والستة الباقية كلها
    // بأقسامها القديمة داخل «الإعدادات العامة».
    expect(settingsChildren.length).toBe(6);
    for (const c of settingsChildren) {
      expect(LEGACY_SECTION_TO_DOMAIN[c.section!]).toBeDefined();
    }
  });

  test("بنود الشل الباقية تفتح مجالها الصحيح للمدير — والمنقولة تُحلّ بمالكها الجديد", () => {
    // بند الشل ← قسمه القديم ← المجال الصحيح في الكتالوج
    const expectedByChildId: Record<string, string> = {
      "settings-company": "general", // بيانات الشركة
      "settings-printing": "general", // الطباعة والعرض
      "settings-security": "users", // الأمان وكلمة المرور
      backup: "data", // النسخ الاحتياطي
    };
    for (const [childId, expected] of Object.entries(expectedByChildId)) {
      const child = settingsModule.children.find((c) => c.id === childId)!;
      expect(child.section).toBeDefined();
      expect(resolveDomainFromLegacySection(child.section!, MANAGER)).toBe(expected);
    }
    // R1 — البندان المنقولان لا بندي شل لهما في وحدة الإعدادات بعد اليوم،
    // وروابطهما القديمة تظل تفتح مجاليهما الجديدين (لوحتيهما داخل وحدتيهما).
    expect(settingsModule.children.find((c) => c.id === "visits-config")).toBeUndefined();
    expect(settingsModule.children.find((c) => c.id === "posting-rules")).toBeUndefined();
    expect(resolveDomainFromLegacySection("visits", MANAGER)).toBe("operations");
    expect(resolveDomainFromLegacySection("posting-rules", MANAGER)).toBe("accounting");
  });

  test("أدوات المطور والشركات تفتح مجال المطور للمطور — والمدير محجوب منهما فيرجع لعام", () => {
    for (const childId of ["devtools", "settings-companies"]) {
      const child = settingsModule.children.find((c) => c.id === childId)!;
      expect(resolveDomainFromLegacySection(child.section!, DEVELOPER)).toBe("developer");
      expect(resolveDomainFromLegacySection(child.section!, MANAGER)).toBe("general");
    }
  });

  test("السكرتير: روابطه المفتوحة تفتح مجالاتها — والمحجوب يرجع للمجال الافتراضي (حرس الدور كما هو)", () => {
    expect(resolveDomainFromLegacySection("company", SECRETARY)).toBe("general");
    expect(resolveDomainFromLegacySection("appearance", SECRETARY)).toBe("general");
    expect(resolveDomainFromLegacySection("security", SECRETARY)).toBe("users");
    // الزيارات والترحيل والنسخ محجوبة عن السكرتير ⇒ عام — لا فتح مربع محجوب
    expect(resolveDomainFromLegacySection("visits", SECRETARY)).toBe("general");
    expect(resolveDomainFromLegacySection("posting-rules", SECRETARY)).toBe("general");
    expect(resolveDomainFromLegacySection("backup", SECRETARY)).toBe("general");
  });
});

describe("S3-1 المهمة 2 — مربع «خيارات الطباعة والعرض» الميت محذوف من الكتالوج", () => {
  test("لا مربع general.print-options في الكتالوج ولا مربع بهذا العنوان ولا كلماته الميتة", () => {
    expect(SETTINGS_BOXES.find((b) => b.key === "general.print-options")).toBeUndefined();
    expect(SETTINGS_BOXES.find((b) => b.title === "خيارات الطباعة والعرض")).toBeUndefined();
    // البحث لا يعيد المربع المحذوف لأي دور مهما كانت كلماته
    for (const roles of [SECRETARY, MANAGER, DEVELOPER]) {
      for (const q of ["الوضع السريع", "توفير الحبر", "الاقتصادي"]) {
        const keys = searchSettingsCatalog(q, roles).flatMap((g) => g.hits.map((h) => h.box.key));
        expect(keys).not.toContain("general.print-options");
      }
    }
  });

  test("مربع «هوية المطبوعات» يبقى كما هو حرفيًا — لمسه لاحقًا قرار مالك", () => {
    const box = SETTINGS_BOXES.find((b) => b.key === "general.print-identity")!;
    expect(box.domain).toBe("general");
    expect(box.section).toBe("الطباعة والعرض");
    expect(box.title).toBe("هوية المطبوعات: الهيدر والفوتر والختم");
    expect(box.roles).toBe("all");
    expect(box.legacySection).toBe("appearance");
  });
});
