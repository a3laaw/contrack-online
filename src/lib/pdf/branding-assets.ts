/**
 * فحص أصول هوية الفاتورة الاختيارية (لوجو/هيدر/فوتر) — جولة R3A.
 *
 * الحدود المعتمدة للمعاينة:
 *  - PNG وJPEG ثابتان فقط (توقيعات بايتات فعلية، لا امتدادات): يرفض SVG وHTML
 *    وGIF وWEBP وأي نوع آخر حتى لو سمي .png/.jpg.
 *  - حد حجم وأبعاد لكل فتحة (معروض في واجهة المعاينة المحلية).
 *  - تحقق من المحتوى الفعلي بفك الترميز عبر sharp ثم إعادة ترميز تفسد أي
 *    بيانات مرافقة (EXIF وكتل غريبة) — المكتبة الموجودة في تبعيات المشروع.
 *  - عزل الهوية: أصل معلن تحت شركة غير شركة المعاينة يُرفض صراحة ولا يُخفى
 *    ببديل نصي أو صورة غيره.
 *
 * النتيجة Result بلا رميات (throws) لتُستخدم في الخادم المحلي والاختبارات معًا.
 * هذه الوحدة وحدة فحص للتجربة المحلية وليست إثباتًا لعزل الإنتاج.
 */

import sharp from "sharp";
import type { InvoiceBrandingAsset } from "./invoice-html-branded";

/** فتحات أصول الهوية الاختيارية الثلاث */
export type BrandingSlot = "logo" | "header" | "footer";

/** الحدود المعتمدة — تُعرض كما هي في واجهة المعاينة المحلية */
export const R3A_BRANDING_LIMITS = {
  maxBytes: 2 * 1024 * 1024, // 2 ميجابايت
  slots: {
    logo: { minWidth: 32, minHeight: 32, maxWidth: 1200, maxHeight: 1200 },
    header: { minWidth: 200, minHeight: 40, maxWidth: 2400, maxHeight: 600 },
    footer: { minWidth: 200, minHeight: 20, maxWidth: 2400, maxHeight: 400 },
  },
} as const;

export type BrandingImageErrorCode =
  | "EMPTY"
  | "FOREIGN_COMPANY"
  | "TOO_LARGE_BYTES"
  | "BAD_SIGNATURE"
  | "TRUNCATED"
  | "DECODE_FAILED"
  | "FORMAT_MISMATCH"
  | "DIMENSIONS_OUT_OF_RANGE";

export type BrandingImageRejection = {
  ok: false;
  code: BrandingImageErrorCode;
  message: string;
};

export type BrandingImageAccept = {
  ok: true;
  asset: InvoiceBrandingAsset & {
    /** حجم البايتات بعد إعادة الترميز */
    byteLength: number;
    /** true دائمًا هنا: كل مقبول يعاد ترميزه عبر sharp قبل التسليم */
    reencoded: boolean;
    declaredCompanyId: string;
  };
};

export interface ValidateBrandingImageInput {
  bytes: Buffer | null | undefined;
  fileName?: string;
  slot: BrandingSlot;
  /** هوية الشركة المعلنة للأصل (من واجهة الرفع في التجربة المحلية) */
  declaredCompanyId: string;
  /** هوية شركة المعاينة — أصل من خارجها يُرفض */
  expectedCompanyId: string;
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG_SIGNATURE = Buffer.from([0xff, 0xd8, 0xff]);
const PNG_IEND = Buffer.from("IEND");
const JPEG_EOI = Buffer.from([0xff, 0xd9]);

function sniffImageMime(bytes: Buffer): "image/png" | "image/jpeg" | null {
  if (bytes.length >= PNG_SIGNATURE.length && bytes.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) {
    // نهاية IEND موجودة؟ (قطع ملف PNG ناقص يُرفض)
    if (!bytes.subarray(bytes.length - 12).includes(PNG_IEND)) return null;
    return "image/png";
  }
  if (bytes.length >= JPEG_SIGNATURE.length && bytes.subarray(0, JPEG_SIGNATURE.length).equals(JPEG_SIGNATURE)) {
    // نهاية EOI (FFD9) موجودة ضمن آخر بايتات الملف؟ (JPEG مقتطع يُرفض)
    if (!bytes.subarray(bytes.length - 8).includes(JPEG_EOI)) return null;
    return "image/jpeg";
  }
  return null;
}

function reject(code: BrandingImageErrorCode, message: string): BrandingImageRejection {
  return { ok: false, code, message };
}

/**
 * فحص أصل هوية واحد: هوية الشركة أولًا ثم الحجم ثم التوقيعات ثم فك الترميز
 * الفعلي والأبعاد ثم إعادة الترميز عبر sharp وإرجاع data URL مغلق.
 */
export async function validateBrandingImage(
  input: ValidateBrandingImageInput
): Promise<BrandingImageRejection | BrandingImageAccept> {
  const { bytes, slot, declaredCompanyId, expectedCompanyId } = input;
  const fileName = input.fileName || "asset";

  if (!bytes || bytes.length === 0) {
    return reject("EMPTY", `«${fileName}»: الملف فارغ`);
  }

  // عزل الهوية أولًا: أصل من شركة مختلفة يُرفض ولا يُخفى ببديل
  if (declaredCompanyId !== expectedCompanyId) {
    return reject(
      "FOREIGN_COMPANY",
      `«${fileName}»: أصل معلن تحت هوية «${declaredCompanyId}» وهي ليست هوية شركة المعاينة «${expectedCompanyId}» — رفض صريح ولا يُستبدل ببديل`
    );
  }

  if (bytes.length > R3A_BRANDING_LIMITS.maxBytes) {
    return reject(
      "TOO_LARGE_BYTES",
      `«${fileName}»: الحجم ${bytes.length} بايت يتجاوز الحد ${R3A_BRANDING_LIMITS.maxBytes} بايت`
    );
  }

  const mime = sniffImageMime(bytes);
  if (!mime) {
    return reject(
      "BAD_SIGNATURE",
      `«${fileName}»: ليست PNG أو JPEG ثابتة بتوقيع سليم (يرفض SVG وHTML وGIF وWEBP والملفات المقتطعة)`
    );
  }

  // فك الترميز الفعلي — يتجاهل التوقيع الزائف ويفحص المحتوى الحقيقي
  let meta: sharp.Metadata;
  try {
    meta = await sharp(bytes).metadata();
  } catch {
    return reject("DECODE_FAILED", `«${fileName}»: تعذر فك ترميز محتوى الصورة`);
  }

  const expectedFormat = mime === "image/png" ? "png" : "jpeg";
  if (meta.format !== expectedFormat) {
    return reject(
      "FORMAT_MISMATCH",
      `«${fileName}»: توقيع ${mime} بينما المحتوى المفكوك ${String(meta.format)} — عدم تطابق يُرفض`
    );
  }

  const dims = R3A_BRANDING_LIMITS.slots[slot];
  const w = meta.width || 0;
  const h = meta.height || 0;
  if (w < dims.minWidth || w > dims.maxWidth || h < dims.minHeight || h > dims.maxHeight) {
    return reject(
      "DIMENSIONS_OUT_OF_RANGE",
      `«${fileName}»: الأبعاد ${w}×${h} خارج حدود فتحة ${slot} (${dims.minWidth}..${dims.maxWidth} عرضًا و${dims.minHeight}..${dims.maxHeight} ارتفاعًا)`
    );
  }

  // إعادة الترميز عبر sharp تفسد EXIF والكتل المرافقة وتثبت قابلية الفك
  const reencoded =
    mime === "image/png"
      ? await sharp(bytes).rotate().png({ compressionLevel: 9 }).toBuffer()
      : await sharp(bytes).rotate().jpeg({ quality: 92 }).toBuffer();

  const asset: BrandingImageAccept["asset"] = {
    dataUrl: `data:${mime};base64,${reencoded.toString("base64")}`,
    mime,
    width: w,
    height: h,
    byteLength: reencoded.length,
    reencoded: true,
    declaredCompanyId,
  };
  return { ok: true, asset };
}
