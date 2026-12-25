import { describe, expect, it } from "vitest";
import {
  acceptanceInputSchema,
  calculateMargin,
  calculateQuote,
  customerDocument,
  DOCUMENT_TEXT,
  fingerprintText,
  formatCalendarDate,
  formatInstant,
  messageSchema,
  reminderDate,
  signatureSchema,
  type CustomerDocumentSource,
} from "../src/index.ts";
import { line, quote } from "./fixtures.ts";

describe("optional lines", () => {
  const lines = [
    line({ id: "a", unitPriceCents: 10_000, unitCostCents: 6_000 }),
    line({ id: "b", unitPriceCents: 5_000, unitCostCents: 1_000, optional: true }),
  ];
  const input = quote({ lines, discount: { kind: "rate", ratePpm: 100_000 }, taxes: [{ id: "t", name: "Tax", ratePpm: 100_000 }] });

  it("count in the discount, the taxes and the total only once chosen", () => {
    expect(calculateQuote(input)).toMatchObject({ subtotalCents: 10_000, discountCents: 1_000, totalCents: 9_900 });
    expect(calculateQuote(input, ["b"])).toMatchObject({ subtotalCents: 15_000, discountCents: 1_500, totalCents: 14_850 });
  });

  it("change the margin only once chosen", () => {
    expect(calculateMargin(input)).toMatchObject({ costCents: 6_000, marginCents: 3_000 });
    expect(calculateMargin(input, ["b"])).toMatchObject({ costCents: 7_000, marginCents: 6_500 });
  });

  it("still need a price, and cannot be the whole quote", () => {
    const unpriced = calculateQuote(quote({ lines: [line({ id: "a" }), line({ id: "b", unitPriceCents: null, optional: true })] }));
    expect(unpriced.issues.map((issue) => issue.code)).toEqual(["line_without_price"]);
    expect(calculateQuote(quote({ lines: [line({ optional: true })] })).issues).toEqual([{ code: "only_optional_lines" }]);
  });
});

describe("the fingerprint of a version", () => {
  const source: CustomerDocumentSource = {
    locale: "en", currency: "USD", companyName: "Maple Harbor", customerName: "Jordan", customerAddress: "1 Elm", number: 1, version: 1, title: "Bath",
    notes: "Notes", sentOn: "2026-05-10", validUntil: "2026-06-09", validityDays: 30,
    lines: [{ id: "a", description: "Tile", unit: "each", quantityThousandths: 1_000, unitPriceCents: 100 }],
    discount: { kind: "rate", ratePpm: 1 }, taxes: [{ id: "t", name: "Tax", ratePpm: 1 }], deposit: { kind: "fixed", amountCents: 1 },
  };
  const [first] = source.lines;
  if (first === undefined) throw new Error("The sample has a line.");

  it.each<[string, Partial<CustomerDocumentSource>]>([
    ["language", { locale: "es" }],
    ["currency", { currency: "CAD" }],
    ["company", { companyName: "Maple Harbour" }],
    ["customer", { customerName: "Jordan B" }],
    ["address", { customerAddress: "2 Elm" }],
    ["number", { number: 2 }],
    ["version", { version: 2 }],
    ["title", { title: "Bath " }],
    ["notes", { notes: "notes" }],
    ["sending date", { sentOn: "2026-05-11" }],
    ["last day", { validUntil: "2026-06-10" }],
    ["description", { lines: [{ ...first, description: "tile" }] }],
    ["unit", { lines: [{ ...first, unit: "hour" }] }],
    ["quantity", { lines: [{ ...first, quantityThousandths: 1_001 }] }],
    ["price", { lines: [{ ...first, unitPriceCents: 101 }] }],
    ["optional mark", { lines: [{ ...first, optional: true }] }],
    ["discount", { discount: { kind: "fixed", amountCents: 1 } }],
    ["tax", { taxes: [{ id: "t", name: "Tax", ratePpm: 2 }] }],
    ["deposit", { deposit: null }],
  ])("changes with the %s", (_name, change) => {
    expect(fingerprintText({ ...source, ...change }, null)).not.toBe(fingerprintText(source, null));
  });

  it("changes with the logo, and stays the same otherwise", () => {
    expect(fingerprintText(source, "logo")).not.toBe(fingerprintText(source, null));
    expect(fingerprintText({ ...source, lines: [{ ...first, optional: false }] }, null)).toBe(fingerprintText(source, null));
  });

  it("is the one it always was for quotes in US dollars", () => {
    expect(fingerprintText(source, null)).toMatch(/^\["ai-quotes\/quote\/1","en","Maple Harbor",null,"Jordan",/);
  });

  it("covers every field the customer sees", () => {
    const inEuros: CustomerDocumentSource = { ...source, currency: "EUR" };
    const { totals: _calculated, validityDays: _implied, ...seen } = customerDocument(inEuros);
    const text = fingerprintText(inEuros, null);
    for (const value of Object.values(seen).filter((each) => typeof each === "string")) expect(text).toContain(JSON.stringify(value));
  });
});

describe("dates in a document", () => {
  it("are written the same whatever the computer", () => {
    expect(formatCalendarDate("2026-03-01", "en")).toBe("Mar 1, 2026");
    expect(formatCalendarDate("2026-12-31", "es")).toBe("31 dic 2026");
  });

  it.each([
    ["2026-01-01T05:00:00Z", "Jan 1, 2026, 12:00 AM (America/New York)", "1 ene 2026, 00:00 (America/New York)"],
    ["2026-01-01T04:59:00Z", "Dec 31, 2025, 11:59 PM (America/New York)", "31 dic 2025, 23:59 (America/New York)"],
    // Noon in summer time.
    ["2026-07-01T16:00:00Z", "Jul 1, 2026, 12:00 PM (America/New York)", "1 jul 2026, 12:00 (America/New York)"],
  ])("show %s in the time of the company", (instant, en, es) => {
    expect(formatInstant(new Date(instant), "America/New_York", "en")).toBe(en);
    expect(formatInstant(new Date(instant), "America/New_York", "es")).toBe(es);
  });

  it("have a name for every month in both languages", () => {
    for (const { months } of Object.values(DOCUMENT_TEXT)) expect(new Set(months).size).toBe(12);
  });
});

describe("reminderDate", () => {
  it.each([
    ["2026-05-10", "2026-06-09", "2026-06-06"],
    ["2026-02-20", "2026-03-02", "2026-02-27"],
    ["2026-05-10", "2026-05-14", "2026-05-11"],
    ["2026-05-10", "2026-05-13", null],
    ["2026-05-10", "2026-05-11", null],
  ])("for a quote sent on %s and valid until %s is %s", (sentOn, validUntil, expected) => {
    expect(reminderDate(sentOn, validUntil)).toBe(expected);
  });
});

describe("the answer of a customer", () => {
  const ID = "00000000-0000-4000-8000-000000000001";
  const accepted = { chosenLineIds: [], totalCents: 100, signerName: "Íñigo", signature: null };

  it("needs a name, written or drawn", () => {
    expect(acceptanceInputSchema.safeParse(accepted).success).toBe(true);
    expect(acceptanceInputSchema.safeParse({ ...accepted, signerName: null, signature: [[[0, 0], [100, 50]]] }).success).toBe(true);
    for (const signerName of [null, "", "   ", "a".repeat(201)]) {
      expect(acceptanceInputSchema.safeParse({ ...accepted, signerName }).success).toBe(false);
    }
  });

  it.each([
    ["a repeated item", { chosenLineIds: [ID, ID] }],
    ["a total with decimals", { totalCents: 1.5 }],
    ["a negative total", { totalCents: -1 }],
    ["a field nobody asked for", { discountCents: 100 }],
  ])("is refused with %s", (_name, change) => {
    expect(acceptanceInputSchema.safeParse({ ...accepted, ...change }).success).toBe(false);
  });

  it.each([
    ["nothing", []],
    ["a tap", [[[5, 5], [6, 6]]]],
    ["a line of one point", [[[5, 5]]]],
    ["points outside the box", [[[0, 0], [601, 10]]]],
    ["points between pixels", [[[0, 0], [100.5, 10]]]],
    ["an endless drawing", [Array.from({ length: 4_001 }, (_, index) => [index % 600, 0])]],
  ])("does not take %s as a drawn name", (_name, drawing) => {
    expect(signatureSchema.safeParse(drawing).success).toBe(false);
  });

  it("cannot be an empty message", () => {
    expect(messageSchema.safeParse(" \n ").success).toBe(false);
    expect(messageSchema.parse(" Too expensive ")).toBe("Too expensive");
    expect(messageSchema.safeParse("a".repeat(1_001)).success).toBe(false);
  });
});
