import { describe, expect, test } from "bun:test";
import { allowsContractingOperation, type ContractingMode, type ContractingOperation } from "../src/lib/contracting-operation";

const cases: [ContractingMode, ContractingOperation, boolean][] = [
  ["active", "history", true], ["active", "operate", true], ["active", "write", true],
  ["never", "history", false], ["never", "operate", false], ["never", "write", false],
  ["archived", "history", true], ["archived", "operate", false], ["archived", "write", false],
];
describe("Contracting operation policy", () => {
  for (const [mode, operation, allowed] of cases) {
    test(`${mode}: ${operation}`, () => expect(allowsContractingOperation(mode, operation)).toBe(allowed));
  }
});
