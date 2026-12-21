export const ANNUAL_OBLIGATIONS_KEY = "annual-obligations.applicability.v1";
export const OBLIGATIONS = [
  { id: "zakat", label: "الزكاة" },
  { id: "kfas", label: "مساهمة مؤسسة الكويت للتقدم العلمي (KFAS)" },
  { id: "nlst", label: "ضريبة دعم العمالة الوطنية (NLST)" },
] as const;
export const REVIEW_STATES = [
  { value: "not_reviewed", label: "لم يُراجَع بعد" },
  { value: "applicable", label: "ينطبق على الشركة" },
  { value: "not_applicable", label: "لا ينطبق على الشركة" },
] as const;
export const MAX_REVIEW_NOTE = 400;
export type ObligationId = (typeof OBLIGATIONS)[number]["id"];
export type ReviewState = (typeof REVIEW_STATES)[number]["value"];
export type ObligationReviews = Record<ObligationId, { state: ReviewState; note: string }>;
export type ObligationSnapshot = { version: number; reviews: ObligationReviews };
export type ObligationResponse = { companyId: number; available: boolean; snapshot: ObligationSnapshot | null };

export function blankObligationReviews(): ObligationReviews {
  return { zakat: { state: "not_reviewed", note: "" }, kfas: { state: "not_reviewed", note: "" }, nlst: { state: "not_reviewed", note: "" } };
}

function exactObject(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}

function parseReviews(value: unknown): ObligationReviews | null {
  if (!exactObject(value, OBLIGATIONS.map(({ id }) => id))) return null;
  const result = blankObligationReviews();
  for (const { id } of OBLIGATIONS) {
    const item = value[id];
    if (!exactObject(item, ["state", "note"])) return null;
    const state = REVIEW_STATES.find((choice) => choice.value === item.state)?.value;
    if (!state || typeof item.note !== "string" || item.note.length > MAX_REVIEW_NOTE || item.note.includes("\u0000")) return null;
    result[id] = { state, note: item.note.trim() };
  }
  return result;
}

type SaveInput = { expectedVersion: number; reviews: ObligationReviews };
export function parseObligationSave(value: unknown): SaveInput | null {
  if (!exactObject(value, ["expectedVersion", "reviews"]) || typeof value.expectedVersion !== "number"
    || !Number.isSafeInteger(value.expectedVersion) || value.expectedVersion < 0 || value.expectedVersion >= Number.MAX_SAFE_INTEGER) return null;
  const reviews = parseReviews(value.reviews);
  return reviews ? { expectedVersion: value.expectedVersion, reviews } : null;
}

export function parseSavedObligations(value: unknown): ObligationSnapshot | null {
  if (!exactObject(value, ["version", "reviews"]) || typeof value.version !== "number"
    || !Number.isSafeInteger(value.version) || value.version < 1) return null;
  const reviews = parseReviews(value.reviews);
  return reviews ? { version: value.version, reviews } : null;
}

export function sameObligationReviews(a: ObligationReviews, b: ObligationReviews): boolean {
  return OBLIGATIONS.every(({ id }) => a[id].state === b[id].state && a[id].note === b[id].note);
}
