"""تطبيق تحديثات قوالب PDF لاستخدام font-data الجديد: قواعد @font-face للوزنين الثابتين
مع ميزة تركيب الحروف المنقّطة ctmk. أنماط صارمة: أي نمط لا يُطابق يوقف السكربت بفشل صريح.
الاستعمال: python3 apply-templates.py"""
import re

ROOT = "/home/z/my-project/contrack-isolated/repo-r3/src/lib/pdf"

IMPORT_OLD = 'import { ARABIC_FONT_B64 } from "./font-data";'
IMPORT_BOTH = 'import { ARABIC_FONT_FACE_CSS, ARABIC_TEXT_SHAPE_CSS } from "./font-data";'
IMPORT_REG = 'import { ARABIC_FONT_FACE_REGULAR_CSS, ARABIC_TEXT_SHAPE_CSS } from "./font-data";'

FONTFACE_MULTI = re.compile(
    r'  const fontUrl = `data:font/ttf;base64,\$\{ARABIC_FONT_B64\}`;\n'
    r'(  return `\n@page \{[^}\n]*\}\n)'
    r'@font-face \{\n  font-family: "NotoNaskhArabic";\n'
    r'  src: url\("\$\{fontUrl\}"\) format\("truetype"\);\n'
    r'  font-weight: 400 700;\n  font-style: normal;\n\}\n'
)
FONTFACE_MULTI_NEW = r'\1${ARABIC_FONT_FACE_CSS}\n'
FONTFACE_MULTI_CSSNAME = "ARABIC_FONT_FACE_CSS"

BODY_MULTI = re.compile(
    r'(body \{\n  direction: rtl;\n  font-family: "NotoNaskhArabic", "Traditional Arabic", sans-serif;\n'
    r'  color: #000;\n  font-size: 10pt;)\n\}'
)
BODY_MULTI_NEW = r'\1\n  ${ARABIC_TEXT_SHAPE_CSS}\n}'

FIN_BODY_OLD = 'body { direction: rtl; font-family: "NotoNaskhArabic", "Traditional Arabic", sans-serif; color: #000; font-size: 10pt; }'
FIN_BODY_NEW = 'body { direction: rtl; font-family: "NotoNaskhArabic", "Traditional Arabic", sans-serif; color: #000; font-size: 10pt; ${ARABIC_TEXT_SHAPE_CSS} }'

PO_FACE_OLD = '@font-face { font-family: "NotoNaskhArabic"; src: url(data:font/ttf;base64,${ARABIC_FONT_B64}) format("truetype"); }'
PO_FACE_NEW = '${ARABIC_FONT_FACE_REGULAR_CSS}'
PO_BODY_OLD = 'body { direction: rtl; font-family: "NotoNaskhArabic", "Segoe UI", Tahoma, sans-serif; color: #1E293B; margin: 0; font-size: 12px; }'
PO_BODY_NEW = 'body { direction: rtl; font-family: "NotoNaskhArabic", "Segoe UI", Tahoma, sans-serif; color: #1E293B; margin: 0; font-size: 12px; ${ARABIC_TEXT_SHAPE_CSS} }'

BANK_IMPORT_ANCHOR = 'import { formatKWD as fmt3 } from "@/lib/format";'
BANK_PAGE_OLD = '@page { size: A4; margin: 12mm 10mm; }'
BANK_PAGE_NEW = '@page { size: A4; margin: 12mm 10mm; }\n' + PO_FACE_NEW + '\n'
BANK_BODY_OLD = 'body { font-family: "Cairo", "Noto Naskh Arabic", "Segoe UI", Tahoma, sans-serif; color: #1A2430; font-size: 10pt; margin: 0; }'
BANK_BODY_NEW = 'body { font-family: "NotoNaskhArabic", "Cairo", "Noto Naskh Arabic", "Segoe UI", Tahoma, sans-serif; color: #1A2430; font-size: 10pt; margin: 0; ${ARABIC_TEXT_SHAPE_CSS} }'


def apply(name, steps):
    path = f"{ROOT}/{name}.ts"
    t = open(path, encoding="utf-8").read()
    for label, old, new in steps:
        if isinstance(old, re.Pattern):
            t, n = old.subn(new, t, count=1)
            if n != 1:
                raise SystemExit(f"{name}: النمط {label} لم يُطابق")
        else:
            if old not in t:
                raise SystemExit(f"{name}: النص {label} غير موجود")
            t = t.replace(old, new, 1)
    open(path, "w", encoding="utf-8").write(t)
    print("updated", name)


for name in ("statement-html", "invoice-html", "gl-html"):
    apply(name, [
        ("import", IMPORT_OLD, IMPORT_BOTH),
        ("fontface", FONTFACE_MULTI, FONTFACE_MULTI_NEW),
        ("body", BODY_MULTI, BODY_MULTI_NEW),
    ])

apply("financial-statements-html", [
    ("import", IMPORT_OLD, IMPORT_BOTH),
    ("fontface", FONTFACE_MULTI, FONTFACE_MULTI_NEW),
    ("body", FIN_BODY_OLD, FIN_BODY_NEW),
])

apply("purchase-order-html", [
    ("import", IMPORT_OLD, IMPORT_REG),
    ("fontface", PO_FACE_OLD, PO_FACE_NEW),
    ("body", PO_BODY_OLD, PO_BODY_NEW),
])

apply("bank-recon-html", [
    ("import", BANK_IMPORT_ANCHOR, BANK_IMPORT_ANCHOR + "\n" + IMPORT_REG),
    ("fontface", BANK_PAGE_OLD, BANK_PAGE_NEW),
    ("body", BANK_BODY_OLD, BANK_BODY_NEW),
])
print("done")
