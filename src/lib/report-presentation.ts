type Cell = string | number;

/** Additive display options; legacy API heads, rows, numberCols and totals stay unchanged. */
export interface ReportPresentation {
  index?: "prepend" | "renumber-details";
  widths: number[];
  moneyCols?: number[];
  subtotalLabels?: Record<number, { column: number; text: string }>;
  totalsRow: Cell[];
  summaryRows?: Cell[][];
}

interface DisplayableReport {
  heads: string[];
  rows: Cell[][];
  numberCols: number[];
  totals?: Record<string, Cell> | Cell[];
  presentation?: ReportPresentation;
}

/** The same projection supplies the report screen, CSV and Excel. */
export function reportForPresentation<T extends DisplayableReport>(table: T) {
  const view = table.presentation;
  if (!view) return { ...table, outputWidths: undefined, outputSummaryRows: undefined, hasOutputIndex: false };
  const prepend = view.index === "prepend";
  let detail = 0;
  const rows = view.index || view.subtotalLabels ? table.rows.map((row, i) => {
    if (prepend) return [i + 1, ...row];
    const result = [...row];
    if (view.index === "renumber-details" && typeof result[0] === "number") result[0] = ++detail;
    const label = view.subtotalLabels?.[i];
    if (label) result[label.column] = label.text;
    return result;
  }) : table.rows;
  return {
    ...table,
    heads: prepend ? ["#", ...table.heads] : table.heads,
    rows,
    numberCols: view.moneyCols ?? (prepend ? table.numberCols.map((i) => i + 1) : table.numberCols),
    totals: view.totalsRow,
    outputWidths: view.widths,
    outputSummaryRows: view.summaryRows,
    hasOutputIndex: true,
  };
}
