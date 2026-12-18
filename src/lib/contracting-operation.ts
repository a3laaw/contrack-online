export type ContractingOperation = "history" | "operate" | "write";
export type ContractingMode = "active" | "never" | "archived";

/** An archive permits reads, never a new Contracting operation or direct correction. */
export function allowsContractingOperation(mode: ContractingMode, operation: ContractingOperation): boolean {
  return mode === "active" || (mode === "archived" && operation === "history");
}
