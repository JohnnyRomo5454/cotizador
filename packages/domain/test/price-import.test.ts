import { describe, expect, it } from "vitest";
import { MAX_IMPORT_ROWS, parsePriceText, readPriceCsv, type Currency } from "../src/index.ts";

function rows(csv: string) {
  const result = readPriceCsv(csv, "USD");
  if (!result.ok) throw new Error(`Unexpected file error: ${result.error.code}`);
  return result.rows;
}

/** Errors of the only row of a file with the usual columns. */
function errorsOf(cells: string) {
  return rows(`name,unit,price,cost\n${cells}`)[0]?.errors.map(
    (error) => `${error.column ?? "row"}:${error.code}`,
  );
}

describe("parsePriceText", () => {
  it.each([
    ["12", 1_200],
    ["12.5", 1_250],
    ["$1,234.50", 123_450],
    ["$ 1234.05", 123_405],
    ["1,234", 123_400],
    ["12,50", 1_250],
    ["1.234,50", 123_450],
    ["1.234.567,89", 123_456_789],
    ["0", 0],
    ["90071992547409.91", Number.MAX_SAFE_INTEGER],
  ])("reads %s", (text, cents) => {
    expect(parsePriceText(text, "USD")).toBe(cents);
  });

  it.each<[string, Currency]>([
    ["US$ 1,234.50", "USD"], ["1234.50 usd", "USD"], ["$1,234.50", "CAD"], ["CA$1,234.50", "CAD"], ["1,234.50 $", "CAD"],
    ["€1.234,50", "EUR"], ["1.234,50 €", "EUR"], ["EUR 1234.50", "EUR"], ["£1,234.50", "GBP"], ["MXN 1,234.50", "MXN"],
    ["RD$1,234.50", "DOP"], ["Q1,234.50", "GTQ"], ["S/ 1,234.50", "PEN"], ["S/. 1,234.50", "PEN"],
  ])("reads %s in %s", (text, currency) => {
    expect(parsePriceText(text, currency)).toBe(123_450);
  });

  it.each<[string, Currency]>([["$5", "EUR"], ["€5", "GBP"], ["CA$5", "USD"], ["US$5", "CAD"], ["MXN 5", "COP"], ["$ $5", "USD"], ["$.50", "USD"], ["S/.50", "PEN"], ["€", "EUR"]])(
    "does not take %s for an amount in %s",
    (text, currency) => {
      expect(parsePriceText(text, currency)).toBeNull();
    },
  );

  it.each([
    "", "abc", "N/A", "-5", "(5)", "1.234", "9.999", "1,23,456", "12,345,6", "1 200", "1e3",
    "12.", ".5", "$", "€5", "٣", "Infinity", "90071992547409.92",
  ])("refuses %j instead of guessing", (text) => {
    expect(parsePriceText(text, "USD")).toBeNull();
  });
});

describe("readPriceCsv", () => {
  it("reads English and Spanish headers, accents and units", () => {
    expect(rows("Name,Unit,Price\nDrywall,sq ft,2.75")[0]?.item).toEqual({
      name: "Drywall",
      description: "",
      category: "",
      unit: "sq_ft",
      unitPriceCents: 275,
      unitCostCents: null,
    });
    const spanish = "\uFEFFNOMBRE;Categoría;Unidad;Precio unitario;Costo\r\nInstalación de baño;Plomería;Pie²;1.250,50;900\r\n";
    expect(rows(spanish)[0]?.item).toEqual({
      name: "Instalación de baño",
      description: "",
      category: "Plomería",
      unit: "sq_ft",
      unitPriceCents: 125_050,
      unitCostCents: 90_000,
    });
  });

  it("reads the usual Spanish shorthands for a single item", () => {
    for (const unit of ["c/u", "und.", "PZ"]) {
      expect(rows(`partida;unidad;precio\nPuerta;${unit};10,00`)[0]?.item?.unit).toBe("each");
    }
  });

  it("reads quoted cells with commas, quotes and line breaks, and keeps line numbers", () => {
    const csv = 'name,description,unit,price\n"Door, 36"" wide","One\nTwo",each,"$1,200.00"\n\nTrim,,lf,4';
    expect(rows(csv).map((row) => [row.line, row.item?.name, row.item?.unitPriceCents])).toEqual([
      [2, 'Door, 36" wide', 120_000],
      [5, "Trim", 400],
    ]);
  });

  it.each([
    ["", { code: "empty_file" }],
    ["name,unit,price\n", { code: "empty_file" }],
    ["name,cost\nA,1", { code: "missing_columns", columns: ["unit", "price"] }],
    ["name,unit,price,precio\nA,ea,1,2", { code: "repeated_column", columns: ["price"] }],
    ['name,unit,price\nA,ea,1\n"B,ea,2', { code: "unclosed_quote", line: 3 }],
    [
      `name,unit,price\n${"A,ea,1\n".repeat(MAX_IMPORT_ROWS + 1)}`,
      { code: "too_many_rows", limit: MAX_IMPORT_ROWS },
    ],
  ])("explains a file it cannot use (case %#)", (csv, error) => {
    expect(readPriceCsv(csv, "USD")).toEqual({ ok: false, error });
  });

  it.each([
    ["A,ea,abc,", ["price:invalid_price"]],
    ["A,ea,,", ["price:required"]],
    ["A,ea,-5,", ["price:invalid_price"]],
    ["A,ea,1,x", ["cost:invalid_price"]],
    [",ea,1,", ["name:required"]],
    ["A,,1,", ["unit:required"]],
    ["A,bucket,1,", ["unit:unknown_unit"]],
    ["=1+1,ea,1,", ["name:formula"]],
    ['"=HYPERLINK(""http://evil.test"")",ea,1,', ["name:formula"]],
    ["@SUM(A1),ea,1,", ["name:formula"]],
    ["A,ea,=B2*2,", ["price:formula"]],
    ["Ba\uFFFDo,ea,1,", ["name:unreadable_text"]],
    [`${"x".repeat(201)},ea,1,`, ["name:too_long"]],
    ["A,ea,1,200,50", ["row:too_many_cells"]],
    [",bucket,abc,", ["name:required", "unit:unknown_unit", "price:invalid_price"]],
  ])("explains the row %j", (cells, expected) => {
    expect(errorsOf(cells)).toEqual(expected);
  });

  it("reports a repeated item once per repetition, ignoring case and spaces", () => {
    const result = rows("name,unit,price\nBaño  nuevo,ea,1\nBAÑO NUEVO,ea,2\nBaño nuevo,hr,3\nBano nuevo,ea,4");
    expect(result.map((row) => row.errors.map((error) => error.code))).toEqual([
      [],
      ["repeated_in_file"],
      [],
      [],
    ]);
  });

  it("lists the columns it ignores", () => {
    expect(readPriceCsv("name,unit,price,Supplier\nA,ea,1,Acme", "USD")).toMatchObject({
      ok: true,
      ignoredColumns: ["Supplier"],
    });
  });
});
