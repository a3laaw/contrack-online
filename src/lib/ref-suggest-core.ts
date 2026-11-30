/**
 * نواة اقتراح القوائم المرجعية فوق حقول النص الحر (البند 1k — docs/ref-suggest-design.md §1.3):
 * الحقول القائمة (Customer.governorate/area · Employee.department/jobTitle) تبقى نص حر قائم على
 * المخطط، والقوائم المرجعية (الجلسة 11) تُغذي الاقتراح حصراً — نقية بلا I/O ولا React،
 * تستهلكها حوارات العميل والموظف فوق GET /api/ref-lists القائم (G9 — مشتق لا مخزن).
 */

/** بند قائمة مرجعية بالحد الأدنى للتحليل — الغياب في active = مفعّل */
export interface RefSuggestItem {
  id: number;
  name: string;
  parentId: number | null;
  /** غير المفعّل يُستبعد من المخرجات مع بقاء موضع الشجرة حاكماً لأبنائه */
  active?: boolean;
}

/** صف قائمة مرجعية بالحد الأدنى — من استجابة GET /api/ref-lists */
export interface RefSuggestListRow {
  key: string;
  items: RefSuggestItem[];
}

/** سقف عمق السير لأعلى — دفاعي ضد الدوران (الخادم يحظر الدوران أصلاً) */
const MAX_DEPTH = 32;

/**
 * تطبيع نص عربي/لاتيني للمطابقة — نفس قواعد normalizeArabic الموثقة في المشروع
 * (للبحث والاقتراح حصراً — لا يغيّر النص المعروض ولا المخزن):
 * التشكيل والألف الخنجرية والتطويل، أإآٱ→ا، ة→ه، ى→ي، ؤ→و، ئ→ي، انهيار الفراغات.
 */
export function normAr(input: string): string {
  return input
    .toLowerCase()
    .replace(/[\u064B-\u0652\u0670\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/\s+/g, " ")
    .trim();
}

/** ترشيح الاقتراحات — كل كلمات الاستعلام يجب أن تظهر بالتطبيع، والترتيب محفوظ؛ فارغ ⇒ الكل */
export function filterSuggestions(names: string[], query: string): string[] {
  const q = normAr(query);
  if (!q) return [...names];
  const tokens = q.split(" ").filter(Boolean);
  if (tokens.length === 0) return [...names];
  return names.filter((n) => {
    const hay = normAr(n);
    return tokens.every((t) => hay.includes(t));
  });
}

/** تقسيم شجرة المناطق — الجذر «محافظة» والأبناء «مدينة/منطقة» (المستويان 2+3) */
export interface AreaPartition {
  /** الجذور الحقيقية المفعّلة بترتيب القائمة (بلا أب حصراً — اليتيم لا يتحول محافظة زائفة) */
  governorates: RefSuggestItem[];
  /** غير الجذور المفعّلة حسب جذرها — أعمق مستويين (مدينة + منطقة) */
  byGovernorate: Map<number, RefSuggestItem[]>;
  /** كل غير الجذور المفعّلة بترتيب القائمة — احتياط غياب محافظة مطابقة */
  allDescendants: RefSuggestItem[];
}

/** الجذر الحقيقي — بلا أب (الأب المفقود لا يتحول محافظة زائفة: يظهر باحتياط المناطق لا بالجذور) */
function isTrueRoot(it: RefSuggestItem): boolean {
  return it.parentId === null || it.parentId === undefined;
}

/**
 * معرف الجذر الحقيقي أعلى السلسلة — أو null إن لم يوجد جذر حقيقي
 * (أب مفقود أو دوران): اليتيم بلا بنك أصلًا لأنه لن يُطابق كمحافظة أبداً.
 */
function trueRootIdOf(it: RefSuggestItem, byId: Map<number, RefSuggestItem>): number | null {
  let cur = it;
  for (let d = 0; d < MAX_DEPTH; d++) {
    const pid = cur.parentId;
    if (pid === null || pid === undefined) return cur.id; // أعلى السلسلة — جذراً حقيقياً
    const parent = byId.get(pid);
    if (!parent) return null; // أب مفقود — لا جذر حقيقي فوقه
    cur = parent;
  }
  return null; // دوران دفاعي — لا جذر قابل للحل
}

/**
 * تقسيم قائمة المناطق الشجرية — المفعّل حصراً بالمخرجات، وموضع الشجرة محسوب على
 * الكل (فابن أب غير مفعّل يظل اقتراحاً صالحاً تحت جذر حي ولا يتحول جذراً زائفاً).
 * الاكتشاف الحي الموثق قبل الرفع: الأب المفقود لا يُعامل جذراً — ابنه يظهر باحتياط
 * المناطق فلا محافظة زائفة بالاقتراحات (بيانات حية لا تعرف اليتيم أصلًا — Restrict).
 */
export function partitionAreas(items: RefSuggestItem[]): AreaPartition {
  const byId = new Map<number, RefSuggestItem>(items.map((it) => [it.id, it] as const));
  const governorates: RefSuggestItem[] = [];
  for (const it of items) {
    if (isTrueRoot(it) && it.active !== false) governorates.push(it);
  }
  const byGovernorate = new Map<number, RefSuggestItem[]>();
  const allDescendants: RefSuggestItem[] = [];
  for (const it of items) {
    if (it.active === false) continue;
    if (isTrueRoot(it)) continue;
    allDescendants.push(it);
    const rid = trueRootIdOf(it, byId);
    if (rid === null) continue; // دوران دفاعي
    const bucket = byGovernorate.get(rid);
    if (bucket) bucket.push(it);
    else byGovernorate.set(rid, [it]);
  }
  return { governorates, byGovernorate, allDescendants };
}

/** مخرَج حوار العميل — أسماء المحافظات + اقتراحات المنطقة حسب المحافظة المكتوبة */
export interface AreaSuggestions {
  governorates: string[];
  areas: string[];
}

/**
 * اقتراحا المحافظة والمنطقة من شجرة المناطق:
 * محافظة فارغة أو غير مطابقة (بالتنفيذ) ⇒ المنطقة من كل غير الجذور (احتياط القيم الحية القائمة)،
 * ومطابقة ⇒ أبناؤها حصراً (مدينة+منطقة) بترتيب القائمة.
 */
export function areaSuggestions(items: RefSuggestItem[], governorate: string): AreaSuggestions {
  const part = partitionAreas(items);
  const govNames = part.governorates.map((g) => g.name);
  const gov = governorate.trim();
  let areas: string[] = part.allDescendants.map((a) => a.name);
  if (gov) {
    const nGov = normAr(gov);
    const matched = part.governorates.find((g) => normAr(g.name) === nGov);
    if (matched) areas = (part.byGovernorate.get(matched.id) ?? []).map((a) => a.name);
  }
  return { governorates: govNames, areas };
}

/** اسم الجذر لقيمة المنطقة — السير لأعلى (مطابقة حرفية أولًا ثم بالتطبيع)؛ null عند الغياب */
export function rootNameFor(name: string, items: RefSuggestItem[]): string | null {
  const byId = new Map<number, RefSuggestItem>(items.map((it) => [it.id, it] as const));
  const target = normAr(name.trim());
  if (!target) return null;
  let matched = items.find((it) => it.name === name.trim()) ?? null;
  if (!matched) matched = items.find((it) => normAr(it.name) === target) ?? null;
  if (!matched) return null;
  let cur: RefSuggestItem = matched;
  for (let d = 0; d < MAX_DEPTH; d++) {
    const pid = cur.parentId;
    if (pid === null || pid === undefined) return cur.name;
    const parent = byId.get(pid);
    if (!parent) return cur.name; // أب مفقود — البند نفسه جذراً دفاعياً
    cur = parent;
  }
  return null; // دوران دفاعي
}

/** أسماء البنود المفعّلة لقائمة بمفتاحها بترتيبها — مفتاح غائب أو قائمة فارغة ⇒ [] */
export function activeNamesByListKey(lists: RefSuggestListRow[], key: string): string[] {
  const list = lists.find((l) => l.key === key);
  if (!list) return [];
  return list.items.filter((it) => it.active !== false).map((it) => it.name);
}
