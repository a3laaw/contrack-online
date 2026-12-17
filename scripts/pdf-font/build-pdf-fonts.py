"""يبني خطوط PDF الثابتة المُركَّبة لـ ConTrack من Noto Naskh Arabic (متغيّر) — أداة تطوير تُشغَّل عند الحاجة فقط.

المشكلة: الخط الأصلي يفكّك الحروف المنقّطة عبر GSUB/ccmp إلى «قاعدة بلا نقاط + علامة نقاط
بعُرض صفر وإزاحة GPOS»، فيرسمها Chromium كرسمتين منفصلتين (الثانية بإزاحة Td) فيقطع المستخرج
(pdftotext/PDFium/MuPDF) الكلمة عند كل حرف منقّط (مثل «سن د ق ب ض»). الحل: خط ثابت عند الوزن
400 و700 فيه لكل شكل من أشكال الحرف المنقّط (منفصل/بداية/وسط/نهاية) رسم مركّب واحد (قاعدة +
علامات بإزاحات HarfBuzz نفسها) + ميزة GSUB باسم ctmk تربط [قاعدة، علامة…] بالرسم المركّب.
تُفعَّل الميزة في CSS القوالب (font-feature-settings: "ctmk" 1) فتطبَّق بعد كل التشكيل الافتراضي.
الرسم المركّب يستخدم الرسوم نفسها بالإزاحات نفسها ⇒ لا تغيير في شكل الصفحة.

الاستعمال (من جذر المستودع):
  python3 scripts/pdf-font/build-pdf-fonts.py \
      src/assets/fonts/NotoNaskhArabic-Regular.ttf <outdir> --emit-ts src/lib/pdf/font-data.ts
يتطلب fontTools وuharfbuzz (للتشكيل والتحقق فقط؛ لا يلزم التطبيق وقت تشغيل PDF).
"""
import base64
import copy
import hashlib
import json
import os
import sys

import uharfbuzz as hb
from fontTools.ttLib import TTFont
from fontTools.ttLib.tables import otTables as ot
from fontTools.ttLib.tables._g_l_y_f import Glyph, GlyphComponent
from fontTools.varLib.instancer import instantiateVariableFont

FEATURE = "ctmk"
FAMILY = "ConTrack Naskh Arabic"
PS_FAMILY = "ConTrackNaskhArabic"
WEIGHTS = (400, 700)
SUBFAMILY = {400: "Regular", 700: "Bold"}
# سياقات التشكيل: سابقة (لا شيء/ألف لا يتصل بما بعده/باء متصل/لام لأشكال لأ لإ) × لاحقة (لا شيء/ألف/باء/همزات الألف)
LEFT = ["", "ا", "ب", "ل"]
RIGHT = ["", "ا", "ب", "أ", "آ", "إ"]
SUFFIXES = ["", "\u064E", "\u0651\u064E", "\u064F", "\u0651", "\u0652", "\u064D", "\u0670"]  # تشكيل حقيقي يُختبر فوق الحروف


def instance(src: str, wght: int) -> TTFont:
    """نسخة ثابتة عند وزن محدد (تُسقط المحاور gvar/fvar/HVAR…) بتسمية خاصة بالتطبيق."""
    font = instantiateVariableFont(TTFont(src), {"wght": wght}, inplace=False, updateFontNames=False)
    for tag in ("fvar", "gvar", "STAT", "HVAR", "avar", "MVAR", "cvar"):
        if tag in font:
            del font[tag]
    font["OS/2"].usWeightClass = wght
    names = {
        1: FAMILY, 4: f"{FAMILY} {SUBFAMILY[wght]}", 6: f"{PS_FAMILY}-{wght}",
        16: FAMILY, 17: SUBFAMILY[wght], 22: FAMILY,
    }
    for record in font["name"].names:
        if record.nameID in names:
            record.string = names[record.nameID].encode(record.getEncoding())
    return font


class Shaper:
    def __init__(self, path: str):
        self.path = path
        self.font = hb.Font(hb.Face(hb.Blob.from_file_path(path)))
        self.names = TTFont(path).getGlyphOrder()

    def shape(self, text: str, features=None):
        """يرجع [(اسم الرسم، تقدم سيني، إزاحة سينية، إزاحة صادية، فهرس العنقود)] بترتيب HarfBuzz البصري.
        مستوى العناقيد «حرفًا حرفًا»: كل حرف له عنقود خاص، فلا تُدمج علامات التشكيل المدخلة
        (حروف مستقلة) في عنقود قاعدتها؛ يبقى العنقود المشترك حكرًا على تفكيك الحرف الواحد."""
        buf = hb.Buffer()
        buf.add_str(text)
        buf.cluster_level = hb.BufferClusterLevel.MONOTONE_CHARACTERS
        buf.guess_segment_properties()
        # Chromium يشكّل الحروف العربية دائمًا في مسار RTL (خوارزمية bidi تضعها في مستوى R
        # ولو كان الاتجاه الأساسي لاتينيًا)، فالثابت هو إطار إزاحات RTL لكل السياقات.
        buf.direction = "RTL"
        buf.script = "Arab"
        hb.shape(self.font, buf, features or {})
        return [
            (self.names[i.codepoint], p.x_advance, p.x_offset, p.y_offset, i.cluster)
            for i, p in zip(buf.glyph_infos, buf.glyph_positions)
        ]


def is_presentation(cp: int) -> bool:
    """أشكال العرض العربية: U+FB50–FDFF (A) وU+FE70–FEFF (B)."""
    return 0xFB50 <= cp <= 0xFDFF or 0xFE70 <= cp <= 0xFEFF


def collect_clusters(shaper: Shaper, font: TTFont, max_contexts: int = 6):
    """يشكّل كل رمز في الخط في كل السياقات ويجمع {(قاعدة، (علامات…)): [الإزاحات، رمز شكل العرض، سياقات]}.
    الشرط الحاسم: القاعدة وعلاماتها من الحرف نفسه (عنقود HarfBuzz واحد على مستوى «حرفًا حرفًا»)
    والعلامة بعُرض صفري في الخط نفسه — أي أنها ناتجة عن تفكيك حرف واحد — فلا تُلمّ التشكيلات
    المدخلة حقيقيةً (لها عنقود مستقل) ولا الحروف المستقلة (مثل الألف الخنجرية) ولا رسوم الفواصل
    الخفية (ZWJ/ZWNJ) التي يصفرها HarfBuzz.
    تُسجَّل لكل مفتاح سياقاته من الحروف الحقيقية (تُستعمل لقياس مراسي التشكيل الحقيقي لاحقًا)،
    وتُسقَط المفاتيح التي لا تنشأ إلا من أشكال العرض (U+FB50–FEFF): تفكيكها يفعله ccmp الأصلي
    أصلًا، وربطُه في ctmk سيبتلع الألف الخنجرية المدخلة بعد الواو (و + ٰ) فتخرج من طبقة النص.
    في ترتيب HarfBuzz البصري للنص العربي (RTL) تسبق العلاماتُ قاعدتَها. يرجّع (الكتل، التعارضات،
    أسماء العلامات الداخلية، عدد المفاتيح المسقطة)."""
    clusters = {}
    conflicts = set()
    internal = set()
    cmap = font.getBestCmap()
    cmap_glyphs = set(cmap.values())
    hmtx = font["hmtx"]
    for cp in sorted(cmap):
        if 0xD800 <= cp <= 0xDFFF:
            continue
        c = chr(cp)
        regular = not is_presentation(cp)
        for left in LEFT:
            for right in RIGHT:
                shaped = shaper.shape(left + c + right)
                i = 0
                while i < len(shaped):
                    name, adv, _, _, cluster = shaped[i]
                    if adv == 0:
                        i += 1
                        continue
                    # السياق صادق فقط إذا خرجت القاعدة من الحرف نفسه (عنقود موضع c) —
                    # وإلا فهي من جارٍ مثل NUL (U+0000 موجود في cmap) ولا تُنسب لهذا الرمز
                    if cluster != len(left):
                        i += 1
                        continue
                    run = []
                    impure = False  # علامة قابلة للكتابة استُبعدت من هذه السلسلة
                    j = i - 1  # في العربية (RTL) تسبق العلاماتُ قاعدتَها في الترتيب البصري؛
                    # الجمع بالترتيب التنازلي من القاعدة يعطي الترتيب المنطقي نفسه (الترتيب
                    # الذي تُصدره ccmp في مخزن GSUB) وهو ما تُطابقه لاحقًا ليجاتورات ctmk
                    while j >= 0:
                        g = shaped[j]
                        if g[1] != 0 or g[4] != cluster or hmtx[g[0]][0] != 0:
                            break  # ليست علامة تابعة للقاعدة أصلًا
                        if g[0] in cmap_glyphs:
                            impure = True  # قابلة للكتابة: لا تُدمج (قاعدة صارمة)
                            break
                        run.append(g)
                        j -= 1
                    k = i + 1  # وتليها في النص اللاتيني (LTR) — ترتيب منطقي كما هو
                    while k < len(shaped):
                        g = shaped[k]
                        if g[1] != 0 or g[4] != cluster or hmtx[g[0]][0] != 0:
                            break
                        if g[0] in cmap_glyphs:
                            impure = True
                            break
                        run.append(g)
                        k += 1
                    if run:
                        key = (name, tuple(m[0] for m in run))
                        offsets = tuple((m[2], m[3]) for m in run)
                        if key in clusters and clusters[key][0] != offsets:
                            conflicts.add(key)
                        pres = cp if (is_presentation(cp) and cluster in (len(left), len(left) + len(right))) else None
                        entry = clusters.setdefault(key, [offsets, None, []])
                        if pres is not None and entry[1] is None:
                            entry[1] = pres
                        if regular and (left, right, cp, not impure) not in entry[2]:
                            n_pure = sum(1 for c in entry[2] if c[3])
                            n_impure = len(entry[2]) - n_pure
                            if (impure and n_impure < max_contexts) or (not impure and n_pure < max_contexts):
                                entry[2].append((left, right, cp, not impure))
                        if regular:
                            internal.update(m[0] for m in run)
                    i += 1
    dropped = [k for k, v in clusters.items() if not v[2]]
    for k in dropped:
        del clusters[k]
    return clusters, conflicts, internal, len(dropped)


def add_composites(font: TTFont, clusters: dict, report: dict) -> dict:
    """يضيف رسومًا مركّبة: القاعدة عند (0,0) + العلامات بإزاحاتها، وبنفس تقدم القاعدة.
    الانزياح الأيسر (lsb) يُضبط كي يبقى موضع الرسم على القلم كما كان للقاعدة: FreeType يضع
    القلم عند (xMin − lsb) من أصل التصميم، فيُحفظ هذا الفرق نفسه للرسم المركّب.
    يرجّع {مفتاح: اسم الرسم المركّب}."""
    glyf = font["glyf"]
    hmtx = font["hmtx"]
    added = {}
    for (base, run), (offsets, _, _ctx) in clusters.items():
        name = base + "+" + "+".join(run)
        g = Glyph()
        g.numberOfContours = -1
        g.components = []
        for part, (dx, dy) in [(base, (0, 0))] + list(zip(run, offsets)):
            comp = GlyphComponent()
            comp.glyphName = part
            comp.x = int(round(dx))
            comp.y = int(round(dy))
            comp.flags = 0
            g.components.append(comp)
        glyf[name] = g  # يضيف الرسم إلى ترتيب الحروف المشترك مع TTFont
        added[(base, run)] = name
    for (base, run), name in added.items():
        composite = glyf[name]
        composite.recalcBounds(glyf)
        pen_gap = hmtx[base][1] - glyf[base].xMin  # موضع القلم من صندوق القاعدة
        hmtx[name] = (hmtx[base][0], composite.xMin + pen_gap)
    report["overhang"] = sorted(n for (b, _), n in added.items() if (glyf[n].xMin, glyf[n].xMax) != (glyf[b].xMin, glyf[b].xMax))
    return added


def add_feature(font: TTFont, added: dict) -> None:
    """ميزة GSUB جديدة (ctmk): LigatureSubst تربط [قاعدة، علامات…] بالرسم المركّب في كل اللغات."""
    gsub = font["GSUB"].table
    lig = {}
    for (base, run), name in added.items():
        record = ot.Ligature()
        record.Component = list(run)
        record.LigGlyph = name
        lig.setdefault(base, []).append(record)
    for base in lig:
        # الأطول أولًا حتى تلتقط [قاعدة، علامة1، علامة2] قبل [قاعدة، علامة1]
        lig[base].sort(key=lambda r: -len(r.Component))
    sub = ot.LigatureSubst()
    sub.Format = 1
    sub.ligatures = lig
    lookup = ot.Lookup()
    lookup.LookupType = 4
    lookup.LookupFlag = 0
    lookup.SubTable = [sub]
    gsub.LookupList.Lookup.append(lookup)
    lookup_index = len(gsub.LookupList.Lookup) - 1
    record = ot.FeatureRecord()
    record.FeatureTag = FEATURE
    record.Feature = ot.Feature()
    record.Feature.FeatureParams = None
    record.Feature.LookupListIndex = [lookup_index]
    gsub.FeatureList.FeatureRecord.append(record)
    feature_index = len(gsub.FeatureList.FeatureRecord) - 1
    for script in gsub.ScriptList.ScriptRecord:
        for ls in [script.Script.DefaultLangSys] + [ls.LangSys for ls in script.Script.LangSysRecord]:
            if ls is not None:
                ls.FeatureIndex = sorted(set(ls.FeatureIndex) | {feature_index})
                ls.FeatureCount = len(ls.FeatureIndex)


def coverage_glyphs(cov) -> list:
    """قائمة أسماء تغطية (Coverage) صيغة 1؛ تُحوَّل المجموعة نفسها من نطاقات (صيغة 2) إن لزم."""
    if getattr(cov, "glyphs", None) is None:
        cov.glyphs = [n for r in cov.ranges for n in range(r.Start, r.End + 1)]
        cov.Format = 1
        del cov.ranges
    return cov.glyphs


def clone_gpos_and_gdef(font: TTFont, added: dict) -> int:
    """يجعل الرسوم المركّبة تتصرف كقواعدها في GPOS (ترابط التشكيل الحقيقي) وGDEF (الفصل)."""
    clones = 0
    base_of = {name: base for (base, _), name in added.items()}
    gpos = font["GPOS"].table
    for lk in gpos.LookupList.Lookup:
        for st in lk.SubTable:
            if lk.LookupType != 4:  # MarkBasePos: القاعدة فقط (العلامات الحقيقية لم تتغير)
                continue
            base_cov = st.__dict__.get("BaseCoverage")
            base_arr = st.__dict__.get("BaseArray")
            if base_cov is None or base_arr is None:
                continue
            names = coverage_glyphs(base_cov)
            records = base_arr.BaseRecord
            for name, base in base_of.items():
                if base in names and name not in names:
                    records.append(copy.deepcopy(records[names.index(base)]))
                    names.append(name)
                    clones += 1
            base_arr.BaseRecord = records
    gdef = font["GDEF"].table
    classdef = getattr(gdef, "GlyphClassDef", None)
    if classdef is not None:
        if getattr(classdef, "classDefs", None) is None:  # Format 2 (نطاقات) ⇒ Format 1 بالأسماء
            pairs = {}
            for r in classdef.ClassRangeRecord:
                for n in range(r.Start, r.End + 1):
                    pairs[n] = r.Class
            classdef.ClassFormat = 1
            classdef.classDefs = pairs
            del classdef.ClassRangeRecord
        for name, base in base_of.items():
            if base in classdef.classDefs:
                classdef.classDefs[name] = classdef.classDefs[base]
    return clones


def mark_pairs(font: TTFont) -> list:
    """كل ما قد يتبع رسمًا مركّبًا ويحتاج مرساة مقاسة، بجزء النص المُدخل الذي ينتجه:
    (1) العلامات القابلة للكتابة: رمز cmap برسم عُرضه صفري ما عدا NUL (تشكيل عربي، علامات
    لاتينية مركّبة U+0326…، قرآنية)؛ (2) ليجاتورات العلامات التي تنتجها GSUB عن متتاليات
    مُدخلة (شدّة+فتحة مثلًا): تُستخرج من بحوث الليجاتور التي مكوّناتها وعائدتها كلها رسوم
    علامات في GDEF، وجزء النص = عكس cmap لمكوّناتها. يرجّع [(جزء النص، اسم الرسم)]."""
    cmap = font.getBestCmap()
    hmtx = font["hmtx"]
    rev = {}
    for cp, g in cmap.items():
        rev.setdefault(g, cp)
    classdef = getattr(font["GDEF"].table, "GlyphClassDef", None)
    marks = set()
    if classdef is not None and getattr(classdef, "classDefs", None) is not None:
        marks = {g for g, c in classdef.classDefs.items() if c == 3}
    out = set()
    for cp, g in cmap.items():
        if cp and hmtx[g][0] == 0:
            out.add((chr(cp), g))
    for lk in font["GSUB"].table.LookupList.Lookup:
        if lk.LookupType != 4:
            continue
        for st in lk.SubTable:
            for base, ligs in (getattr(st, "ligatures", None) or {}).items():
                for rec in ligs:
                    if base not in marks or rec.LigGlyph not in marks:
                        continue
                    if any(c not in marks or c not in rev for c in rec.Component):
                        continue
                    frag = chr(rev[base]) + "".join(chr(rev[c]) for c in rec.Component)
                    if "\x00" not in frag:
                        out.add((frag, rec.LigGlyph))
    return sorted(out)


def measure_true_marks(shaper: Shaper, clusters: dict, pairs: list, report: dict):
    """يقيس في الخط الأصلي موضع كل علامة حقيقية فوق كل رسم مركّب: في الأصل تعلَّق العلامة عبر
    mkmk على نقاط الحرف، فتُقاس الإزاحة النهائية من التشكيل الأصلي نفسه (الموضع الذي يرسمه
    Chromium) وتُستعمل مرساةً للرسم المركّب في الخط الجديد. لكل مفتاح تُشكَّل سياقاته المسجلة
    مع العلامة مُدرجةً بعد الحرف، وتُعتمد القيمة إن كانت واحدة في كل السياقات.
    يرجّع ({مفتاح: {اسم العلامة: (س، ص)}}, التعارضات)."""
    anchors = {}
    conflicts = []
    measured = 0
    fallback = 0
    for key, (_, _, contexts) in clusters.items():
        per = {}
        # السياقات النقية أولًا (حرفٌ تفكيكه كامل بلا علامات مُستبعدة): في السياقات غير النقية
        # تعلَّق العلامة على علامة مستبعدة ما زالت في السلسلة، ويعيد mkmk ربطها لاحقًا كما في الأصل
        use = [c for c in contexts if c[3]] or contexts
        for frag, gname in pairs:
            values = {}
            for left, right, mccp, _pure in use:
                c = chr(mccp)
                shaped = shaper.shape(left + c + frag + right)
                # آخر ظهور للرسم (الأقرب للقاعدة): قواعد GSUB قد تدمج عنقود العلامة المُدخلة
                # في عنقود القاعدة، وقد يتكرر الرسم (نسخة تفكيك + نسخة مُدخلة)
                inst = [g for g in shaped if g[0] == gname and g[1] == 0]
                hit = inst[-1] if inst else None
                if hit is not None:
                    values.setdefault((hit[2], hit[3]), 0)
                    values[(hit[2], hit[3])] += 1
            if len(values) > 1:
                conflicts.append((key, gname, sorted(values)))
            if values:
                per[gname] = next(iter(values))
                measured += 1
            else:
                fallback += 1
        if per:
            anchors[key] = per
    report["anchor_measured"] = measured
    report["anchor_fallback"] = fallback
    return anchors, conflicts


def bump_gpos_lookup_refs(gpos, at: int) -> None:
    """إعادة ترقيم مراجع البحوث ≥ at في كل سجلات الميزات وفي FeatureVariations بعد إدراج بحث."""
    def bump(indices):
        return [i + 1 if i >= at else i for i in indices]
    for fr in gpos.FeatureList.FeatureRecord:
        fr.Feature.LookupListIndex = bump(list(fr.Feature.LookupListIndex))
    fv = getattr(gpos, "FeatureVariations", None)
    if fv is None:
        return
    for rec in fv.FeatureVariationRecord:
        sub = getattr(rec, "FeatureTableSubstitution", None)
        if sub is None:
            continue
        for st in sub.Substitutions:
            st.Feature.LookupListIndex = bump(list(st.Feature.LookupListIndex))


def add_gpos_markbase(font: TTFont, added: dict, anchors: dict, pairs: list, report: dict) -> bool:
    """بحث MarkBasePos جديد يعلّق العلامات الحقيقية على الرسوم المركّبة بالمراسي المقاسة.
    يُبنى باستنساخ بحث MarkBasePos قائم وتعديله في مكانه — البناء اليدوي للجداول ذات Format
    لا يُجمَّع في fontTools (يُفقد Coverage/Coverage-الفرعي) فيرفضه HarfBuzz.
    يُدرج فورًا بعد آخر بحث MarkBase قائم: فالبحوث داخل المرحلة الواحدة تعمل بترتيب فهرسها
    تصاعديًا، فيتقدم بحثنا على بحوث mkmk (فهارس أعلى) ويتمركز ترابطُها السلسلي (شدّة ثم فتحة)
    كما في الأصل، ويتأخر على بقية بحوث mark فيتمركز قياسُها بالمراسي المقاسة."""
    order = font.getGlyphOrder()
    gpos = font["GPOS"].table
    lookups = gpos.LookupList.Lookup
    tmpl = next((lk for lk in lookups if lk.LookupType == 4 and lk.SubTable
                 and lk.SubTable[0].__dict__.get("BaseArray") is not None), None)
    if tmpl is None:
        return False
    st0 = tmpl.SubTable[0]

    def fmt1(a) -> bool:
        return getattr(a, "Format", None) == 1 and getattr(a, "XDeviceTable", None) is None \
            and getattr(a, "YDeviceTable", None) is None

    proto = next((copy.deepcopy(r.MarkAnchor) for r in st0.MarkArray.MarkRecord if fmt1(r.MarkAnchor)), None)
    if proto is None:
        proto = next((copy.deepcopy(a) for rec in st0.BaseArray.BaseRecord for a in rec.BaseAnchor if fmt1(a)), None)
    if proto is None:
        return False

    def anchor(x, y):
        a = copy.deepcopy(proto)
        a.XCoordinate, a.YCoordinate = int(round(x)), int(round(y))
        return a

    ours = copy.deepcopy(tmpl)
    ours.LookupFlag = 0
    st = ours.SubTable[0]
    mark_names = sorted({g for _, g in pairs}, key=order.index)
    cov = coverage_glyphs(st.MarkCoverage)
    cov[:] = mark_names
    st.MarkArray.MarkCount = len(mark_names)
    st.MarkArray.MarkRecord = []
    for cls, _ in enumerate(mark_names):
        rec = ot.MarkRecord()
        rec.Class = cls
        rec.MarkAnchor = anchor(0, 0)
        st.MarkArray.MarkRecord.append(rec)
    bcov = coverage_glyphs(st.BaseCoverage)
    key_of = {name: key for key, name in added.items()}
    comps = sorted(added.values(), key=order.index)
    bcov[:] = comps
    st.BaseArray.BaseCount = len(comps)
    st.BaseArray.BaseRecord = []
    for name in comps:
        rec = ot.BaseRecord()
        per = anchors.get(key_of[name], {})
        rec.BaseAnchor = [anchor(*per.get(g, (0, 0))) for g in mark_names]
        st.BaseArray.BaseRecord.append(rec)
    at = 1 + max((i for i, lk in enumerate(lookups) if lk.LookupType == 4), default=-1)
    bump_gpos_lookup_refs(gpos, at)
    lookups.insert(at, ours)
    wired = 0
    for fr in gpos.FeatureList.FeatureRecord:
        if fr.FeatureTag == "mark" and at not in fr.Feature.LookupListIndex:
            fr.Feature.LookupListIndex.append(at)
            wired += 1
    report["gpos_markbase_lookup"] = at
    report["gpos_markbase_features"] = wired
    report["gpos_markbase_marks"] = len(mark_names)
    return True


def repoint_cmap(font: TTFont, added: dict, clusters: dict) -> int:
    """يوجّه أشكال العرض العربية (مثل U+FEB6) إلى الرسوم المركّبة حتى يبقى ToUnicode حروفًا حقيقية."""
    n = 0
    for table in font["cmap"].tables:
        if table.isUnicode():
            for key, name in added.items():
                code = clusters[key][1]
                if code is not None and code in table.cmap:
                    table.cmap[code] = name
                    n += 1
    return n


# جيران أوسع للتحقق (لا يُستعملون في الجمع) لقياس اكتمال التغطية خارج سياقات البناء
VERIFY_LEFT = ["", "ا", "ب", "ل", "ن", "ة", "د", " "]
VERIFY_RIGHT = ["", "ا", "ب", "أ", "آ", "إ", "ن", "ل", "د", " "]


def verify(old: Shaper, new: Shaper, added: dict, internal: set, cmap_glyphs: set, report: dict) -> list:
    """يقارن التشكيل القديم بالجديد على كل رموز الخط في سياقات أوسع من البناء: بعد دمج علامات التفكيك
    في القديم يجب أن يطابق الجديدُ القديمَ رسمًا برسم (القاعدة صارت الرسم المركّب) وموضعًا بموضع،
    مع بقاء التشكيل الحقيقي والحروف المستقلة كما هو. دمجُ التحقق يطبّق القاعدةَ نفسها التي في
    collect_clusters: العلامة القابلة للكتابة تُدمج فوق قاعدة غير قابلة للكتابة فقط."""
    problems = []
    counts = {}
    checked = 0

    def compare(text):
        nonlocal checked
        a = old.shape(text)
        b = new.shape(text, {FEATURE: 1})
        expected = []
        consumed = set()
        items = []
        for i, (name, adv, x, y, cluster) in enumerate(a):
            if adv == 0:
                continue
            # المرشحون بالترتيب المنطقي (تنازليًا بصريًا قبل القاعدة ثم ما بعدها)؛ يُطابق ctmk
            # أطول بادئة منطقية لها مفتاح في added، وما بعدها تبقى علامات مستقلة كما هي
            cand = []
            j = i - 1
            while j >= 0 and a[j][1] == 0 and a[j][0] in internal and a[j][4] == cluster \
                    and j not in consumed and a[j][0] not in cmap_glyphs:
                cand.append(j)
                j -= 1
            k = i + 1
            while k < len(a) and a[k][1] == 0 and a[k][0] in internal and a[k][4] == cluster \
                    and k not in consumed and a[k][0] not in cmap_glyphs:
                cand.append(k)
                k += 1
            run = []
            for m in range(len(cand), 0, -1):
                if (name, tuple(a[r][0] for r in cand[:m])) in added:
                    run = cand[:m]
                    break
            consumed.update(run)
            items.append((i, (added.get((name, tuple(a[r][0] for r in run)), name), adv, x, y)))
        for i, g in enumerate(a):  # علامات لم تُستهلك مع قاعدة (تشكيل حقيقي مستقل) تبقى كما هي
            if g[1] == 0 and i not in consumed:
                items.append((i, (g[0], g[1], g[2], g[3])))
        items.sort(key=lambda t: t[0])
        expected = [g for _, g in items]
        actual = [(g[0], g[1], g[2], g[3]) for g in b]
        if actual != expected:
            if any(g[0] in internal for g in b):
                kind = "leftover-marks"
            elif len(actual) != len(expected):
                kind = "length"
            else:
                kind = "same"
                for a, e in zip(actual, expected):
                    if a == e:
                        continue
                    if a[0] != e[0]:
                        kind = "glyph"
                        break
                    if a[1] != e[1]:
                        kind = "advance" if kind == "same" else kind
                    elif kind == "same":
                        kind = "offset"  # موضع علامة تشكيل حقيقية أو رسم (الترابط mkmk)
            counts[kind] = counts.get(kind, 0) + 1
            if counts[kind] <= 40:  # نماذج فقط؛ العدد الكلي في problem_counts
                problems.append((kind, text, actual, expected))
        checked += 1

    targets = sorted(cp for cp in TTFont(old.path).getBestCmap() if not 0xD800 <= cp <= 0xDFFF)
    for cp in targets:
        c = chr(cp)
        suffixes = SUFFIXES if 0x0600 <= cp <= 0xFEFF else [""]
        for left in VERIFY_LEFT:
            for right in VERIFY_RIGHT:
                for suffix in suffixes:
                    compare(left + c + suffix + right)
    report["verified_shapings"] = checked
    report["problem_counts"] = counts
    report["problem_count"] = sum(counts.values())
    return problems


def build(src: str, out: str, wght: int) -> dict:
    stage = out.replace(".ttf", ".stage.ttf")
    font = instance(src, wght)
    font.save(stage)
    report = {}
    shaper = Shaper(stage)
    clusters, conflicts, internal, pres_dropped = collect_clusters(shaper, font)
    if conflicts:
        raise SystemExit("تعارض في إزاحات العلامات: " + repr(sorted(conflicts)[:3]))
    report["internal_marks"] = len(internal)
    report["presentation_only_dropped"] = pres_dropped
    report["decomposed_letters"] = len({b for (b, run) in clusters})
    glyphs_before = len(font.getGlyphOrder())
    added = add_composites(font, clusters, report)
    add_feature(font, added)
    report["gpos_clones"] = clone_gpos_and_gdef(font, added)
    pairs = mark_pairs(font)
    report["mark_pairs"] = len(pairs)
    report["mark_glyphs"] = len({g for _, g in pairs})
    anchors, anchor_conflicts = measure_true_marks(shaper, clusters, pairs, report)
    report["anchor_conflicts"] = len(anchor_conflicts)
    if anchor_conflicts:
        report["anchor_conflict_examples"] = anchor_conflicts[:10]
        print("  تعارض مراسي التشكيل الحقيقي:", anchor_conflicts[:3])
    report["gpos_markbase"] = add_gpos_markbase(font, added, anchors, pairs, report)
    report["cmap_repointed"] = repoint_cmap(font, added, clusters)
    font.save(out)
    report["problems"] = verify(Shaper(stage), Shaper(out), added, internal, set(font.getBestCmap().values()), report)
    final = TTFont(out)
    report.update(
        weight=wght, glyphs_before=glyphs_before, glyphs_after=len(final.getGlyphOrder()),
        composites=len(added), bytes=os.path.getsize(out),
        sha256=hashlib.sha256(open(out, "rb").read()).hexdigest(),
    )
    os.remove(stage)
    return report


def emit_ts(paths: dict, ts_path: str) -> None:
    def const(name: str, path: str) -> str:
        data = base64.b64encode(open(path, "rb").read()).decode()
        lines = [data[i : i + 100] for i in range(0, len(data), 100)]
        return f'export const {name} =\n  ' + ' +\n  '.join(f'"{line}"' for line in lines) + ';\n'

    def sha(path: str) -> str:
        return hashlib.sha256(open(path, "rb").read()).hexdigest()

    head = f'''/**
 * خطوط PDF لـ ConTrack: Noto Naskh Arabic (OFL-1.1 — انظر src/assets/fonts/LICENSE-NotoNaskhArabic.txt)
 * نُسخ ثابتة عند الوزنين 400 و700 أُضيف إليها تركيب الحروف المنقّطة كرسم واحد لكل شكل (ميزة ctmk)
 * حتى تكون طبقة نص PDF قابلة للنسخ والبحث بمسافاتها الطبيعية.
 * مولَّد آليًا بـ scripts/pdf-font/build-pdf-fonts.py — لا تُعدَّل يدويًا.
 * Regular: {os.path.getsize(paths[400])} بايت، sha256 {sha(paths[400])}
 * Bold:    {os.path.getsize(paths[700])} بايت، sha256 {sha(paths[700])}
 */
'''
    tail = '''
/** تُضاف في CSS القالب حتى تُطبَّق ميزة التركيب بعد كل التشكيل الافتراضي */
export const ARABIC_TEXT_SHAPE_CSS = 'font-feature-settings: "ctmk" 1;';

/** قواعد @font-face للخط المضمّن: الوزن 400 و700 (تسميك حقيقي كما في الخط المتغيّر) */
export const ARABIC_FONT_FACE_CSS = `${ARABIC_FONT_FACE(400, ARABIC_FONT_B64)}${ARABIC_FONT_FACE(700, ARABIC_FONT_BOLD_B64)}`;

/** قواعد @font-face للوزن 400 فقط (التسميك تركه الاصطناعي كما كان) */
export const ARABIC_FONT_FACE_REGULAR_CSS = ARABIC_FONT_FACE(400, ARABIC_FONT_B64);

function ARABIC_FONT_FACE(weight: number, data: string): string {
  return `@font-face{font-family:"NotoNaskhArabic";src:url(data:font/ttf;base64,${data}) format("truetype");font-weight:${weight};font-style:normal;}`;
}
'''
    text = head + const("ARABIC_FONT_B64", paths[400]) + "\n" + const("ARABIC_FONT_BOLD_B64", paths[700]) + tail
    open(ts_path, "w", encoding="utf-8").write(text)
    print("wrote", ts_path, os.path.getsize(ts_path), "bytes")


def main(argv: list) -> None:
    if len(argv) < 3:
        raise SystemExit(__doc__)
    src, outdir = argv[1], argv[2]
    os.makedirs(outdir, exist_ok=True)
    emit = argv[argv.index("--emit-ts") + 1] if "--emit-ts" in argv else None
    report = {}
    paths = {}
    for wght in WEIGHTS:
        out = os.path.join(outdir, f"ConTrackNaskhArabic-{wght}.ttf")
        report[str(wght)] = build(src, out, wght)
        paths[wght] = out
        print(wght, json.dumps({k: v for k, v in report[str(wght)].items() if k not in ("problems", "overhang")}, ensure_ascii=False))
        print("  overhang composites", len(report[str(wght)]["overhang"]))
        for kind in report[str(wght)]["problem_counts"]:
            print(" ", kind, [p[1:3] for p in report[str(wght)]["problems"] if p[0] == kind][:6])
    if emit:
        emit_ts(paths, emit)
    json.dump(report, open(os.path.join(outdir, "build-report.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main(sys.argv)
