import { describe, expect, test } from "bun:test";
import { subcontractorRetentionDisplay } from "@/lib/subcontractor-statement-core";

const gross = { debit: 20, credit: 0, remaining: 20 };

describe("subcontractor statement retention display", () => {
  test.each([
    [0, 1, 19],
    [0.375, 0.625, 19.375],
    [1, 0, 20],
  ])("with %p KWD released only current retention and net payable change", (released, currentRetention, netPayable) => {
    const display = subcontractorRetentionDisplay(gross.remaining, 1, released);
    expect({ ...gross, ...display }).toEqual({
      debit: 20, credit: 0, remaining: 20, currentRetention, netPayable,
    });
  });

  test("subtracts retention from the remaining gross balance after payment", () => {
    expect(subcontractorRetentionDisplay(13.237, 1.037, 0.032)).toEqual({ currentRetention: 1.005, netPayable: 12.232 });
  });

  test("a subcontract with no posted holdback keeps the existing amount payable", () => {
    expect(subcontractorRetentionDisplay(20, 0, 0)).toEqual({ currentRetention: 0, netPayable: 20 });
  });
});
