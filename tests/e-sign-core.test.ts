import { describe, expect, test } from "bun:test";

import {
  SIGNATURE_DEFAULT_DAYS,
  SIGNATURE_NOTE_MAX,
  SIGNATURE_STATUSES,
  SIGNATURE_VALIDITY_CHOICES,
  SIGN_PROVIDER,
  canDecide,
  coerceValidityDays,
  deriveSignatureState,
  generateSignatureToken,
  hashSignatureToken,
  sanitizeNote,
  signatureApprovedEvent,
  signatureExpiry,
  signatureRejectedEvent,
  signatureSentEvent,
  signatureUrl,
  signViewForPublic,
  validateDecision,
  type SignatureRow,
} from "../src/lib/e-sign-core";

const row = (over: Partial<SignatureRow> = {}): SignatureRow => ({
  status: "pending",
  sentAt: "2026-11-30T08:00:00.000Z",
  expiresAt: "2026-12-14T08:00:00.000Z",
  decidedAt: null,
  ...over,
});

const NOW_BEFORE = new Date("2026-12-01T10:00:00.000Z"); // داخل الصلاحية
const NOW_AFTER = new Date("2026-12-20T10:00:00.000Z"); // بعد الانتهاء

describe("e-sign-core — الثوابت المعلنة (د6 — قائمة مغلقة صفر enums)", () => {
  test("قائمة الحالة الثلاثية مغلقة والافتراض 14 وخيارات الصلاحية 7/14/30", () => {
    expect(SIGNATURE_STATUSES).toEqual(["pending", "signed", "rejected"]);
    expect(SIGNATURE_DEFAULT_DAYS).toBe(14);
    expect(SIGNATURE_VALIDITY_CHOICES).toEqual([7, 14, 30]);
  });

  test("قرار المزود الداخلي ثابت معلن — قابل للتبديل بسطر عند قرار المالك (د6)", () => {
    expect(SIGN_PROVIDER).toBe("internal");
  });
});

describe("e-sign-core — التوليد والهاش (د1 — إعادة استعمال نمط ر5)", () => {
  test("الرمز 256-bit يختلف في كل توليد والهاش ثابت للرمز نفسه", () => {
    const a = generateSignatureToken();
    const b = generateSignatureToken();
    expect(a.token).not.toEqual(b.token);
    expect(a.tokenHash).toEqual(hashSignatureToken(a.token));
    expect(b.tokenHash).toEqual(hashSignatureToken(b.token));
    expect(a.tokenHash).not.toEqual(b.tokenHash);
  });

  test("الهاش hex بطول 64 — sha256 حصرًا", () => {
    const { token, tokenHash } = generateSignatureToken();
    expect(token.length).toBe(43);
    expect(tokenHash).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("e-sign-core — الصلاحية من لحظة الإرسال (د2)", () => {
  test("7/14/30 تحسب من لحظة الإرسال — والافتراض 14", () => {
    const from = new Date("2026-11-30T08:00:00.000Z");
    expect(signatureExpiry(7, from)).toEqual(new Date("2026-12-07T08:00:00.000Z"));
    expect(signatureExpiry(14, from)).toEqual(new Date("2026-12-14T08:00:00.000Z"));
    expect(signatureExpiry(30, from)).toEqual(new Date("2026-12-30T08:00:00.000Z"));
  });

  test("coerceValidityDays — خارج القائمة ⇒ الافتراض 14 (دفاع حارس الشكل)", () => {
    expect(coerceValidityDays(7)).toBe(7);
    expect(coerceValidityDays(14)).toBe(14);
    expect(coerceValidityDays(30)).toBe(30);
    expect(coerceValidityDays(90)).toBe(14);
    expect(coerceValidityDays("15")).toBe(14);
    expect(coerceValidityDays(undefined)).toBe(14);
    expect(coerceValidityDays(0)).toBe(14);
  });
});

describe("e-sign-core — الحالة المشتقة «الأحدث يحكم» (د3)", () => {
  test("بلا سجل ⇒ none — لا شارة صفر تشويش", () => {
    expect(deriveSignatureState(null, NOW_BEFORE)).toBe("none");
  });

  test("pending ساري ⇒ awaiting — pending منتهٍ ⇒ expired (الحكم خادمي د2)", () => {
    expect(deriveSignatureState(row(), NOW_BEFORE)).toBe("awaiting");
    expect(deriveSignatureState(row(), NOW_AFTER)).toBe("expired");
    // حد الانتهاء نفسه انقضى — الصلاحية صارمة أكبر-من
    expect(deriveSignatureState(row(), new Date("2026-12-14T08:00:00.000Z"))).toBe("expired");
  });

  test("signed/rejected نهائيان — انتهاء الصلاحية لا يعكس قرارًا مختمًا", () => {
    expect(deriveSignatureState(row({ status: "signed" }), NOW_AFTER)).toBe("signed");
    expect(deriveSignatureState(row({ status: "rejected" }), NOW_AFTER)).toBe("rejected");
  });

  test("الأحدث يحكم: عند تعدد الإرسالات الدالة تأخذ السجل الممرر حصرًا — المسار يمرر الأحدث", () => {
    const older = row({ status: "rejected", decidedAt: "2026-11-25T00:00:00.000Z" });
    const newest = row({ status: "pending" });
    expect(deriveSignatureState(older, NOW_BEFORE)).toBe("rejected");
    expect(deriveSignatureState(newest, NOW_BEFORE)).toBe("awaiting");
  });
});

describe("e-sign-core — canDecide: القرار النهائي لا قرار ثانٍ", () => {
  test("pending ساري فقط يقبل قرارًا", () => {
    expect(canDecide(row(), NOW_BEFORE)).toBe(true);
    expect(canDecide(row(), NOW_AFTER)).toBe(false);
  });

  test("القرارات المختمة لا تقبل قرارًا مهما كانت الصلاحية", () => {
    expect(canDecide(row({ status: "signed" }), NOW_BEFORE)).toBe(false);
    expect(canDecide(row({ status: "rejected" }), NOW_BEFORE)).toBe(false);
  });
});

describe("e-sign-core — sanitizeNote وvalidateDecision (د8)", () => {
  test("التريم والحد 300 — الفوقي يُقصّ بعد التريم", () => {
    expect(sanitizeNote("  سبب واضح  ")).toBe("سبب واضح");
    expect(sanitizeNote("x".repeat(310)).length).toBe(SIGNATURE_NOTE_MAX);
    expect(sanitizeNote(null)).toBe("");
    expect(sanitizeNote(123)).toBe("");
  });

  test("approve بملاحظة فارغة مسموح — reject بلا سبب مرفوض", () => {
    expect(validateDecision("approve", "")).toEqual({ ok: true, decision: "approve", note: "" });
    expect(validateDecision("reject", "")).toEqual({ ok: false, reason: "note" });
    expect(validateDecision("reject", "  ")).toEqual({ ok: false, reason: "note" });
    expect(validateDecision("reject", "خطأ بالقيمة")).toEqual({
      ok: true,
      decision: "reject",
      note: "خطأ بالقيمة",
    });
  });

  test("قرار خارج القائمة المغلقة مرفوض قرارًا", () => {
    expect(validateDecision("maybe", "سبب")).toEqual({ ok: false, reason: "decision" });
    expect(validateDecision("", "سبب")).toEqual({ ok: false, reason: "decision" });
    expect(validateDecision(null, "سبب")).toEqual({ ok: false, reason: "decision" });
    expect(validateDecision(123, "سبب")).toEqual({ ok: false, reason: "decision" });
  });
});

describe("e-sign-core — العرض العام الآمن (الحقول المعلنة حصرًا)", () => {
  const contract = {
    contractNumber: "CON-2026-071",
    contractName: "أعمال تشطيب مبنى السالمية",
    customer: { name: "شركة الخليج للمقاولات" },
    contractType: "تشطيبات",
    amount: "12500.500",
    description: "تفاصيل العقود والنطاق ".repeat(40), // > 800
    contractDate: "2026-11-20",
    startDate: "2026-11-25",
    endDate: "2027-02-25",
  };

  test("signViewForPublic يعرض الحقول المعلنة حصرًا والوصف مقتطع 800", () => {
    const view = signViewForPublic(contract);
    expect(view.contractNumber).toBe("CON-2026-071");
    expect(view.customerName).toBe("شركة الخليج للمقاولات");
    expect(view.amount).toBe("12500.500");
    expect(view.description.length).toBe(800);
    expect(view.startDate).toBe("2026-11-25");
    expect(view.endDate).toBe("2027-02-25");
  });

  test("الحقول الفارغة تمر آمنة — عميل غائب ووصف فارغ", () => {
    const view = signViewForPublic({
      contractNumber: "CON-1",
      contractName: "",
      customer: null,
      contractType: "",
      amount: null,
      description: "",
      contractDate: "",
      startDate: "",
      endDate: "",
    });
    expect(view.customerName).toBe("");
    expect(view.amount).toBe("0");
    expect(view.contractName).toBe("");
    expect(view.description).toBe("");
  });

  test("الوصف القصير يمر كما هو بعد التريم — لا قصّ غير ضروري", () => {
    const view = signViewForPublic({ ...contract, description: "  نطاق محدد  " });
    expect(view.description).toBe("نطاق محدد");
  });
});

describe("e-sign-core — أحداث ContractEvent الحرفية (د5)", () => {
  test("نصوص الإرسال والقبول والرفض بالحرف الموثق", () => {
    expect(signatureSentEvent("admin", 14)).toBe(
      "أرسل للتوقيع الإلكتروني — بواسطة admin — صلاحية 14 يومًا",
    );
    expect(signatureApprovedEvent("1.2.3.4", "")).toBe(
      "وقّع العقد إلكترونيًا (موافقة العميل) — IP: 1.2.3.4",
    );
    expect(signatureApprovedEvent("1.2.3.4", "تم بحمد الله")).toBe(
      "وقّع العقد إلكترونيًا (موافقة العميل) — IP: 1.2.3.4 — ملاحظة: تم بحمد الله",
    );
    expect(signatureRejectedEvent("5.6.7.8", "القيمة غير مطابقة")).toBe(
      "رفض العميل توقيع العقد إلكترونيًا — السبب: القيمة غير مطابقة — IP: 5.6.7.8",
    );
  });
});

describe("e-sign-core — الرابط", () => {
  test("signatureUrl بنمط البوابة حرفيًا", () => {
    expect(signatureUrl("https://contrack-online.vercel.app", "tok123")).toBe(
      "https://contrack-online.vercel.app/sign/tok123",
    );
  });
});
