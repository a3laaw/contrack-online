const TREASURY_VOUCHER_TYPES = ["receipt", "payment", "custody_return", "salary_deduction"] as const;
type TreasuryVoucherType = (typeof TREASURY_VOUCHER_TYPES)[number];

/** Keep the legacy grouped filters and default scope; the UI selects exact voucher types. */
export function treasuryVoucherTypes(option?: string): TreasuryVoucherType[] {
  if (option === "income") return ["receipt"];
  if (option === "expenses") return TREASURY_VOUCHER_TYPES.filter((type) => type !== "receipt");
  const exactType = TREASURY_VOUCHER_TYPES.find((type) => type === option);
  return exactType ? [exactType] : [...TREASURY_VOUCHER_TYPES];
}
