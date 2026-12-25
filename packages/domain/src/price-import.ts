import { parseCsv } from "./csv.ts";
import { priceItemInputSchema, priceItemKey, type PriceItemInput } from "./price-item.ts";
import type { Currency } from "./currency.ts";
import { parsePriceText } from "./price-text.ts";
import type { Unit } from "./quote-input.ts";
import { searchKey } from "./text.ts";

export const MAX_IMPORT_ROWS = 2_000;

const COLUMN_NAMES = {
  name: ["name", "item", "nombre", "partida", "concepto"],
  description: ["description", "descripcion", "details", "detalle"],
  category: ["category", "categoria"],
  unit: ["unit", "unidad"],
  price: ["price", "unit price", "precio", "precio unitario"],
  cost: ["cost", "unit cost", "costo", "coste", "costo unitario"],
} as const;
export type ImportColumn = keyof typeof COLUMN_NAMES;
const COLUMNS = Object.keys(COLUMN_NAMES) as ImportColumn[];
const REQUIRED_COLUMNS: readonly ImportColumn[] = ["name", "unit", "price"];

const UNIT_NAMES: Readonly<Record<Unit, readonly string[]>> = {
  hour: ["hour", "hours", "hr", "hrs", "h", "hora", "horas"],
  each: ["each", "ea", "unit", "item", "piece", "pc", "unidad", "und", "c/u", "pieza", "pza", "pz", "u"],
  sq_ft: ["sq_ft", "sq ft", "sqft", "sf", "ft2", "square foot", "square feet", "pie2", "pies2", "pie cuadrado", "pies cuadrados"],
  sq_m: ["sq_m", "sq m", "sqm", "m2", "square meter", "square meters", "metro cuadrado", "metros cuadrados"],
  linear_ft: ["linear_ft", "linear ft", "lin ft", "lf", "linear foot", "linear feet", "pie lineal", "pies lineales"],
  lump_sum: ["lump_sum", "lump sum", "ls", "job", "fixed", "global", "suma global"],
};
const UNIT_BY_NAME = new Map(
  (Object.entries(UNIT_NAMES) as [Unit, readonly string[]][]).flatMap(([unit, names]) =>
    names.map((name) => [name, unit] as const),
  ),
);

export type ImportFileError =
  | { readonly code: "empty_file" }
  | { readonly code: "unclosed_quote"; readonly line: number }
  | { readonly code: "missing_columns"; readonly columns: readonly ImportColumn[] }
  | { readonly code: "repeated_column"; readonly columns: readonly ImportColumn[] }
  | { readonly code: "too_many_rows"; readonly limit: number };

export interface ImportCellError {
  readonly code:
    | "required"
    | "invalid_price"
    | "unknown_unit"
    /** The cell starts like a spreadsheet formula. */
    | "formula"
    /** The file was not saved as UTF-8, or has characters that cannot be stored. */
    | "unreadable_text"
    | "too_long"
    /** Usually a price such as 1,200 that needs quotes. */
    | "too_many_cells"
    | "repeated_in_file";
  readonly column: ImportColumn | null;
}

export type ImportRow =
  | { readonly line: number; readonly name: string; readonly item: PriceItemInput; readonly errors: readonly [] }
  | {
      readonly line: number;
      readonly name: string;
      readonly item: null;
      readonly errors: readonly ImportCellError[];
    };

export type PriceImport =
  | { readonly ok: false; readonly error: ImportFileError }
  | {
      readonly ok: true;
      readonly rows: readonly ImportRow[];
      /** Columns the file has. An update must not erase what the others would hold. */
      readonly columns: readonly ImportColumn[];
      /** Headers that were not recognized and whose cells are ignored. */
      readonly ignoredColumns: readonly string[];
    };

function readHeader(cells: readonly string[]) {
  const positions = new Map<ImportColumn, number>();
  const repeated: ImportColumn[] = [];
  const ignored: string[] = [];
  cells.forEach((cell, position) => {
    const key = searchKey(cell);
    const column = COLUMNS.find((name) => (COLUMN_NAMES[name] as readonly string[]).includes(key));
    if (column === undefined) {
      if (key !== "") ignored.push(cell.trim());
    } else if (positions.has(column)) repeated.push(column);
    else positions.set(column, position);
  });
  return { positions, repeated, ignored };
}

function readRow(
  cells: readonly string[],
  positions: ReadonlyMap<ImportColumn, number>,
  currency: Currency,
): PriceItemInput | ImportCellError[] {
  const errors: ImportCellError[] = [];
  const cell = (column: ImportColumn) => (cells[positions.get(column) ?? -1] ?? "").trim();
  const readPrice = (column: "price" | "cost") => {
    const text = cell(column);
    if (text === "") {
      if (column === "price") errors.push({ code: "required", column });
      return null;
    }
    const cents = parsePriceText(text, currency);
    if (cents === null) {
      errors.push({ code: text.startsWith("=") ? "formula" : "invalid_price", column });
    }
    return cents;
  };

  for (const column of ["name", "description", "category"] as const) {
    if (/^[=+\-@]/.test(cell(column))) errors.push({ code: "formula", column });
    else if (cell(column).includes("\uFFFD")) errors.push({ code: "unreadable_text", column });
  }
  if (cell("name") === "") errors.push({ code: "required", column: "name" });

  // "ft²" and "ft2" read the same after compatibility normalization.
  const unitText = searchKey(cell("unit")).replace(/\.$/, "");
  const unit = UNIT_BY_NAME.get(unitText);
  if (unitText === "") errors.push({ code: "required", column: "unit" });
  else if (unit === undefined) errors.push({ code: "unknown_unit", column: "unit" });

  const unitPriceCents = readPrice("price");
  const unitCostCents = readPrice("cost");
  if (errors.length > 0) return errors;

  const parsed = priceItemInputSchema.safeParse({
    name: cell("name"),
    description: cell("description"),
    category: cell("category"),
    unit,
    unitPriceCents,
    unitCostCents,
  });
  if (parsed.success) return parsed.data;
  return parsed.error.issues.map((issue) => ({
    code: issue.code === "too_big" ? "too_long" : "unreadable_text",
    column: COLUMNS.find((column) => column === issue.path[0]) ?? null,
  }));
}

/** Reads a price list from CSV and explains every row it cannot use. Changes nothing. */
export function readPriceCsv(source: string, currency: Currency): PriceImport {
  const csv = parseCsv(source);
  if (!csv.ok) return { ok: false, error: { code: "unclosed_quote", line: csv.line } };
  const [header, ...records] = csv.records;
  if (header === undefined || records.length === 0) {
    return { ok: false, error: { code: "empty_file" } };
  }
  const { positions, repeated, ignored } = readHeader(header.cells);
  const missing = REQUIRED_COLUMNS.filter((column) => !positions.has(column));
  if (missing.length > 0) {
    return { ok: false, error: { code: "missing_columns", columns: missing } };
  }
  if (repeated.length > 0) {
    return { ok: false, error: { code: "repeated_column", columns: repeated } };
  }
  if (records.length > MAX_IMPORT_ROWS) {
    return { ok: false, error: { code: "too_many_rows", limit: MAX_IMPORT_ROWS } };
  }

  const seen = new Set<string>();
  const rows = records.map(({ line, cells }): ImportRow => {
    const name = (cells[positions.get("name") ?? -1] ?? "").trim().slice(0, 200);
    const failed = (errors: readonly ImportCellError[]) => ({ line, name, item: null, errors });
    if (cells.slice(header.cells.length).some((cell) => cell.trim() !== "")) {
      return failed([{ code: "too_many_cells", column: null }]);
    }
    const result = readRow(cells, positions, currency);
    if (Array.isArray(result)) return failed(result);
    const key = priceItemKey(result);
    if (seen.has(key)) return failed([{ code: "repeated_in_file", column: "name" }]);
    seen.add(key);
    return { line, name, item: result, errors: [] };
  });
  return { ok: true, rows, columns: [...positions.keys()], ignoredColumns: ignored };
}
