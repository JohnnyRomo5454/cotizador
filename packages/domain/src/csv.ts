export interface CsvRecord {
  /** Line of the file where the record starts, counting from 1. */
  readonly line: number;
  readonly cells: readonly string[];
}

export type CsvResult =
  | { readonly ok: true; readonly records: readonly CsvRecord[] }
  /** A quoted cell that opens on `line` never closes. */
  | { readonly ok: false; readonly line: number };

/** Excel uses `;` where the comma is the decimal mark, and a paste from a sheet uses tabs. */
function detectDelimiter(text: string): string {
  const header = text.split(/\r?\n|\r/).find((line) => line.trim() !== "") ?? "";
  const count = (candidate: string) => header.split(candidate).length;
  return [",", ";", "\t"].reduce((best, next) => (count(next) > count(best) ? next : best));
}

/** Reads CSV with quoted cells, doubled quotes and line breaks inside quotes. Skips blank lines. */
export function parseCsv(source: string): CsvResult {
  const text = source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const delimiter = detectDelimiter(text);
  const records: CsvRecord[] = [];
  let cells: string[] = [];
  let cell = "";
  let line = 1;
  let recordLine = 1;
  let quoteLine: number | null = null;

  const endRecord = () => {
    cells.push(cell);
    if (cells.some((value) => value.trim() !== "")) records.push({ line: recordLine, cells });
    cells = [];
    cell = "";
  };

  for (let index = 0; index < text.length; index += 1) {
    const char = text.charAt(index);
    if (char === "\n") line += 1;
    if (quoteLine !== null) {
      if (char !== '"') cell += char;
      else if (text.charAt(index + 1) === '"') {
        cell += '"';
        index += 1;
      } else quoteLine = null;
    } else if (char === '"' && cell.trim() === "") {
      cell = "";
      quoteLine = line;
    } else if (char === delimiter) {
      cells.push(cell);
      cell = "";
    } else if (char === "\n") {
      endRecord();
      recordLine = line;
    } else cell += char;
  }
  if (quoteLine !== null) return { ok: false, line: quoteLine };
  endRecord();
  return { ok: true, records };
}
