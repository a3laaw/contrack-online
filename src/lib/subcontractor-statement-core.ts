import { r3 } from "@/lib/contrack-core";

export interface SubcontractorRetentionDisplay {
  currentRetention: number;
  netPayable: number;
}

/** Display the posted retention liability and the gross statement balance less that holdback. */
export function subcontractorRetentionDisplay(
  grossRemaining: number,
  postedRetentionCredits: number,
  postedRetentionDebits: number,
): SubcontractorRetentionDisplay {
  const currentRetention = r3(postedRetentionCredits - postedRetentionDebits);
  return { currentRetention, netPayable: r3(grossRemaining - currentRetention) };
}
