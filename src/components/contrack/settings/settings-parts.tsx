"use client";

/**
 * مكوّنات هيكل الإعدادات على نمط Odoo — الجولة S1:
 *   خانة البحث في الأعلى · الشريط الجانبي (يمين RTL) بالمجالات · شريط حفظ/تجاهل
 *   ثابت أسفل الصفحة · إطار مربع الإعداد (عنوان + وصف سطر + رابط «ضبط» حيث ينطبق)
 *   · نتائج البحث بالتظليل على المحارف الأصلية.
 * كل البيانات تأتي من الكتالوج النقي (settings-catalog.ts) — هذه الملفات عرض فقط.
 */

import * as React from "react";
import { Loader2, RotateCcw, Save, Search, X } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import {
  type SettingsBoxDef,
  type SettingsSearchGroup,
  matchRange,
  type VisibleDomainGroup,
} from "./settings-catalog";
import { navModuleLabel } from "../nav-structure";

// ==================== تظليل المطابقة على المحارف الأصلية ====================

/** يُظهر النص الأصلي مع ظلّة على حدود المطابقة (matchRange) — بلا انزياح تشكيل */
export function HighlightedText({ text, query, className }: { text: string; query: string; className?: string }) {
  const range = matchRange(text, query);
  if (!range) return <span className={className}>{text}</span>;
  return (
    <span className={className}>
      {text.slice(0, range[0])}
      <mark className="rounded-sm bg-amber-100 px-0.5 text-inherit dark:bg-amber-900/40">{text.slice(range[0], range[1])}</mark>
      {text.slice(range[1])}
    </span>
  );
}

// ==================== خانة البحث في الأعلى ====================

export function SettingsSearchBar({
  query,
  onQueryChange,
  resultCount,
}: {
  query: string;
  onQueryChange: (q: string) => void;
  resultCount: number;
}) {
  const searching = query.trim().length > 0;
  return (
    <div className="relative max-w-xl">
      <Search className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
      <Input
        className={cn(
          "h-10 pr-9 [&::-webkit-search-cancel-button]:hidden",
          // حشوة يسار أكبر أثناء البحث — نص الإدخال لا يمرّ تحت شارة النتائج وزر المسح (S1-تتمة 3)
          searching ? "pl-28" : "pl-3"
        )}
        type="search"
        role="searchbox"
        aria-label="البحث في الإعدادات"
        placeholder="ابحث في الإعدادات — العنوان والوصف والكلمات المفتاحية"
        value={query}
        onChange={(e) => onQueryChange(e.target.value)}
      />
      {searching && (
        // الشارة وزر المسح داخل حبّة واحدة بخلفية صلبة — لا تداخلا بينهما ولا مع نص الإدخال (S1-تتمة 3)
        // وزر المسح الأصلي لنوع search مُخفى أعلاه كي لا يتكرر مع زر المسح هذا
        <div className="absolute left-1.5 top-1/2 flex -translate-y-1/2 items-center gap-0.5 rounded-full border bg-background px-1 py-0.5 shadow-sm">
          <span className="whitespace-nowrap text-xs text-muted-foreground tabular-nums" aria-live="polite">
            {resultCount > 0 ? `${resultCount} نتيجة` : "لا نتائج"}
          </span>
          <Button
            variant="ghost"
            size="icon"
            className="size-6"
            aria-label="مسح البحث"
            onClick={() => onQueryChange("")}
          >
            <X className="size-3.5" />
          </Button>
        </div>
      )}
    </div>
  );
}

// ==================== الشريط الجانبي (يمين RTL) ====================

export function SettingsSidebar({
  groups,
  activeId,
  onSelect,
  /** عدّاد نتائج البحث لكل مجال — يُمرَّر في وضع البحث فقط */
  resultCounts,
}: {
  groups: VisibleDomainGroup[];
  activeId: string | null;
  onSelect: (id: string) => void;
  resultCounts?: Map<string, number>;
}) {
  return (
    <nav
      aria-label="مجالات الإعدادات"
      // S1-تتمة (ملاحظة المالك 1): الشريط الجانبي يظل ظاهرًا أثناء التمرير —
      // لاصق أسفل الشريط العلوي الثابت (48px) بشريحة lg فقط؛ الموبايل شرائح أفقية كما هي
      className="shrink-0 lg:sticky lg:top-14 lg:self-start"
    >
      <ul className="flex gap-1.5 overflow-x-auto pb-1 lg:w-56 lg:flex-col lg:gap-1 lg:overflow-visible lg:pb-0">
        {groups.map((g) => {
          const active = g.domain.id === activeId;
          const hits = resultCounts?.get(g.domain.id);
          return (
            <li key={g.domain.id} className="whitespace-nowrap lg:whitespace-normal">
              <button
                type="button"
                onClick={() => onSelect(g.domain.id)}
                aria-current={active ? "true" : undefined}
                className={cn(
                  "flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm transition-colors",
                  active ? "bg-primary-ink/10 font-bold text-primary-ink" : "text-muted-foreground hover:bg-muted hover:text-foreground"
                )}
              >
                <span className="truncate">{g.domain.label}</span>
                {g.empty ? (
                  <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">قريبًا</span>
                ) : hits !== undefined ? (
                  <span className="shrink-0 rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] text-amber-900 dark:bg-amber-900/40 dark:text-amber-200">
                    {hits}
                  </span>
                ) : (
                  <span className="ms-auto hidden text-[10px] text-muted-foreground lg:inline">{g.boxes.length}</span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

// ==================== مربع الإعداد ====================

/**
 * إطار مربع الإعداد — العنوان والوصف سطرًا ورابط «ضبط» حيث ينطبق (kind=link):
 * زر فتح وجهة الشل على جانب المربع. محتوى kind=group يُمرَّر كأبناء.
 * R1 — الرابط العميق الداخلي من البحث الموحد: onOpenBox يجعل المربع نفسه
 * قابلًا للنقر (نتائج البحث حصرًا) فينقل للمربع داخل لوحته، وfocused يظلّل
 * المربع المفتوح بعد الانتقال، ومعرّفه الثابت settings-box-<key> مرساة التمرير.
 */
export function SettingsBoxShell({
  box,
  children,
  onOpenLink,
  onOpenBox,
  focused,
}: {
  box: SettingsBoxDef;
  children?: React.ReactNode;
  onOpenLink?: (view: string, section?: string) => void;
  /** نقر المربع نفسه — من نتائج البحث الموحد فقط (R1) */
  onOpenBox?: () => void;
  /** تظليل المربع المفتوح لحظة الرابط العميق الداخلي (R1) */
  focused?: boolean;
}) {
  const isLink = box.kind === "link" && !!box.linkView;
  return (
    <section
      id={`settings-box-${box.key}`}
      aria-labelledby={`box-${box.key}`}
      role={onOpenBox ? "button" : undefined}
      tabIndex={onOpenBox ? 0 : undefined}
      onClick={onOpenBox}
      onKeyDown={
        onOpenBox
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onOpenBox();
              }
            }
          : undefined
      }
      className={cn(
        "rounded-xl border bg-card",
        onOpenBox && "cursor-pointer transition-shadow hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40",
        focused && "ring-2 ring-primary/50"
      )}
    >
      <div className="flex items-start justify-between gap-3 p-4 pb-2">
        <div className="min-w-0">
          <h3 id={`box-${box.key}`} className="text-sm font-bold">{box.title}</h3>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{box.description}</p>
        </div>
        {isLink && (
          <Button
            variant="outline"
            size="sm"
            className="h-8 shrink-0 gap-1.5"
            onClick={(e) => {
              // «ضبط» يفتح الوجهة مباشرة دون النقر-الانتقال للمربع نفسه
              e.stopPropagation();
              onOpenLink?.(box.linkView!, box.linkSection);
            }}
          >
            ضبط
          </Button>
        )}
      </div>
      {children ? <div className="px-4 pb-4">{children}</div> : null}
    </section>
  );
}

// ==================== نتائج البحث ====================

/**
 * نتائج البحث الموحد (R1): كل نتيجة تعرض مجالها ووحدته المالكة (شارة
 * «الوحدة: …» للمجالات المنتقلة) والنقر على المربع نفسه ينقل للمربع داخل
 * لوحته — رابط عميق داخلي عبر onOpenBox.
 */
export function SettingsSearchResults({
  groups,
  query,
  onOpenLink,
  onOpenBox,
  focusedBox,
}: {
  groups: SettingsSearchGroup[];
  query: string;
  onOpenLink?: (view: string, section?: string) => void;
  /** نقر نتيجة — الانتقال للمربع داخل لوحة مجاله (عامة أو وحدة منتقلة) */
  onOpenBox?: (box: SettingsBoxDef) => void;
  /** مفتاح المربع المظلَّل بعد الانتقال (R1) */
  focusedBox?: string | null;
}) {
  if (groups.length === 0) {
    return (
      <div className="rounded-xl border border-dashed p-8 text-center">
        <p className="text-sm font-medium">لا نتائج مطابقة</p>
        <p className="mt-1 text-xs text-muted-foreground">
          جرّب كلمة أخرى — يطابق البحث العنوان والوصف والكلمات المفتاحية متجاهلًا التشكيل والهمزات.
        </p>
      </div>
    );
  }
  return (
    <div className="space-y-5">
      {groups.map((g) => (
        <div key={g.domain.id} className="space-y-2.5">
          <h2 className="flex flex-wrap items-center gap-2 text-sm font-bold text-primary-ink">
            {g.domain.label}
            <span className="rounded-md bg-muted px-1.5 py-0.5 text-[10px] font-normal text-muted-foreground">{g.hits.length} مربع</span>
            {g.domain.ownerModule && (
              <span className="rounded-md border bg-background px-1.5 py-0.5 text-[10px] font-normal text-muted-foreground">
                الوحدة: {navModuleLabel(g.domain.ownerModule)}
              </span>
            )}
          </h2>
          <div className="space-y-3">
            {g.hits.map((hit) => (
              <SettingsBoxShell
                key={hit.box.key}
                box={hit.box}
                onOpenLink={onOpenLink}
                onOpenBox={onOpenBox ? () => onOpenBox(hit.box) : undefined}
                focused={focusedBox === hit.box.key}
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  {hit.matchedKeywords.map((k) => (
                    <Badge key={k} variant="outline" className="bg-amber-50 text-[11px] dark:bg-amber-950/40">
                      <HighlightedText text={k} query={query} />
                    </Badge>
                  ))}
                </div>
              </SettingsBoxShell>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

// ==================== شريط الحفظ/تجاهل الثابت ====================

/**
 * شريط حفظ/تجاهل ثابت أسفل الصفحة — الجولة R2 توحّده لكل لوحات الإعدادات:
 * عدّاد التغييرات مجموع عبر اللوحات (save-hub.ts)، و«حفظ» يوزّع على نقطة نهاية
 * كل لوحة كما هي (ينفذه الصفحة)، وتعطيل الحفظ بلا تغيير أو بلا ما يُرسل صالحًا،
 * وتنبيه الخروج بتغيير غير محفوظ يُدار من الصفحة (beforeunload + حارس التنقل
 * في الشل) — هنا العرض وحده.
 */
export function SettingsSaveBar({
  dirty,
  changedCount,
  onSave,
  onDiscard,
  pending,
  savable = true,
}: {
  dirty: boolean;
  changedCount: number;
  onSave: () => void;
  onDiscard: () => void;
  pending: boolean;
  /** يوجد ما يُرسل فعلًا (R2) — التغييرات غير الصالحة تُعرض بعدّادها ولا تُرسل */
  savable?: boolean;
}) {
  return (
    <div
      role="status"
      aria-label="شريط حفظ الإعدادات"
      className="sticky bottom-0 z-20 -mx-1 mt-2 flex flex-wrap items-center justify-between gap-2 rounded-t-xl border-t bg-background/95 px-4 py-3 backdrop-blur supports-backdrop-filter:bg-background/80"
    >
      <p className="text-sm" aria-live="polite">
        {dirty ? (
          <>
            <span className="font-bold text-status-warn">تغييرات غير محفوظة</span>
            <span className="text-muted-foreground"> — {changedCount} حقل بانتظار الحفظ دفعة واحدة</span>
            {!savable && (
              <span className="text-muted-foreground"> — لا ما يُحفظ الآن، صحّح القيم غير الصالحة في لوحتها</span>
            )}
          </>
        ) : (
          <span className="text-muted-foreground">لا تغييرات — الحفظ معطّل حتى تعدّل إعدادًا</span>
        )}
      </p>
      <div className="flex items-center gap-2">
        <Button variant="outline" size="sm" className="h-9 gap-1.5" onClick={onDiscard} disabled={!dirty || pending}>
          <RotateCcw className="size-4" />
          تجاهل
        </Button>
        <Button size="sm" className="h-9 gap-1.5" onClick={onSave} disabled={!savable || pending}>
          {pending ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
          حفظ الإعدادات
        </Button>
      </div>
    </div>
  );
}
