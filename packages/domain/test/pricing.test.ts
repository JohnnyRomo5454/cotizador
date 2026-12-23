import { describe, expect, it } from "vitest";
import { AmountTooLargeError, calculateQuote, unitSchema, type QuoteInput } from "../src/index.ts";
import { line, quote } from "./fixtures.ts";

describe("calculateQuote", () => {
  it("adds lines, discount, taxes and deposit in order", () => {
    const totals = calculateQuote(
      quote({
        lines: [
          line({ id: "a", quantityThousandths: 12_500, unitPriceCents: 6_500, unit: "hour" }),
          line({ id: "b", quantityThousandths: 340_000, unitPriceCents: 275 }),
          line({ id: "c", unitPriceCents: 25_000, unit: "lump_sum" }),
        ],
        discount: { kind: "rate", ratePpm: 100_000 },
        taxes: [{ id: "sales", name: "Sales tax", ratePpm: 88_750 }],
        deposit: { kind: "rate", ratePpm: 300_000 },
      }),
    );
    expect(totals).toEqual({
      lines: [
        { id: "a", totalCents: 81_250 },
        { id: "b", totalCents: 93_500 },
        { id: "c", totalCents: 25_000 },
      ],
      subtotalCents: 199_750,
      discountCents: 19_975,
      netCents: 179_775,
      taxes: [{ id: "sales", name: "Sales tax", ratePpm: 88_750, amountCents: 15_955 }],
      totalCents: 195_730,
      suggestedDepositCents: 58_719,
      issues: [],
    });
  });

  it.each(unitSchema.options)("prices the unit %s", (unit) => {
    const totals = calculateQuote(
      quote({ lines: [line({ unit, quantityThousandths: 2_500, unitPriceCents: 199 })] }),
    );
    expect(totals.subtotalCents).toBe(498); // 497.5 rounds up
  });

  it("rounds each line before adding", () => {
    const half = { quantityThousandths: 500, unitPriceCents: 1 };
    const totals = calculateQuote(
      quote({ lines: [line({ id: "a", ...half }), line({ id: "b", ...half })] }),
    );
    expect(totals.subtotalCents).toBe(2);
  });

  it("calculates every tax on the same amount and rounds each one", () => {
    const totals = calculateQuote(
      quote({
        lines: [line({ unitPriceCents: 1_010 })],
        taxes: [
          { id: "gst", name: "GST", ratePpm: 50_000 },
          { id: "qst", name: "QST", ratePpm: 99_750 },
          { id: "none", name: "Exempt", ratePpm: 0 },
        ],
      }),
    );
    // 50.5 rounds up, 100.7475 rounds up.
    expect(totals.taxes.map((tax) => tax.amountCents)).toEqual([51, 101, 0]);
    expect(totals.totalCents).toBe(1_162);
  });

  it("keeps a line without price out of the total and reports it", () => {
    const totals = calculateQuote(
      quote({ lines: [line({ id: "a" }), line({ id: "b", unitPriceCents: null })] }),
    );
    expect(totals.lines).toEqual([
      { id: "a", totalCents: 10_000 },
      { id: "b", totalCents: null },
    ]);
    expect(totals.totalCents).toBe(10_000);
    expect(totals.issues).toEqual([{ code: "line_without_price", lineId: "b" }]);
  });

  it("reports a proposed quantity until someone confirms it", () => {
    const totals = calculateQuote(
      quote({ lines: [line({ id: "a", quantityCheck: "missing" }), line({ id: "b", quantityCheck: null })] }),
    );
    expect(totals.issues).toEqual([{ code: "quantity_to_confirm", lineId: "a" }]);
  });

  it("treats zero as a real price and a real quantity", () => {
    const totals = calculateQuote(
      quote({
        lines: [line({ id: "a", unitPriceCents: 0 }), line({ id: "b", quantityThousandths: 0 })],
        taxes: [{ id: "t", name: "Tax", ratePpm: 88_750 }],
      }),
    );
    expect(totals.totalCents).toBe(0);
    expect(totals.issues).toEqual([]);
  });

  it("reports an empty quote", () => {
    expect(calculateQuote(quote({ lines: [] })).issues).toEqual([{ code: "no_lines" }]);
  });

  it("never lets a discount push the total below zero, and reports it", () => {
    const totals = calculateQuote(quote({ discount: { kind: "fixed", amountCents: 10_001 } }));
    expect(totals).toMatchObject({ discountCents: 10_000, netCents: 0, totalCents: 0 });
    expect(totals.issues).toEqual([{ code: "discount_exceeds_subtotal" }]);
  });

  it.each([
    { kind: "fixed", amountCents: 10_000 },
    { kind: "rate", ratePpm: 1_000_000 },
  ] as const)("accepts a discount equal to the subtotal: $kind", (discount) => {
    const totals = calculateQuote(quote({ discount }));
    expect(totals.totalCents).toBe(0);
    expect(totals.issues).toEqual([]);
  });

  it("limits a fixed deposit to the total", () => {
    const deposit = { kind: "fixed", amountCents: 50_000 } as const;
    expect(calculateQuote(quote({ deposit })).suggestedDepositCents).toBe(10_000);
  });

  it("stays exact with very large quantities", () => {
    const totals = calculateQuote(
      quote({ lines: [line({ quantityThousandths: 2_000_000_500, unitPriceCents: 4_000_000_001 })] }),
    );
    expect(totals.totalCents).toBe(8_000_002_002_000_001);
  });

  it("refuses a result it cannot store exactly", () => {
    const huge = { quantityThousandths: 1_000, unitPriceCents: Number.MAX_SAFE_INTEGER };
    expect(calculateQuote(quote({ lines: [line(huge)] })).totalCents).toBe(Number.MAX_SAFE_INTEGER);
    expect(() =>
      calculateQuote(quote({ lines: [line({ id: "a", ...huge }), line({ id: "b" })] })),
    ).toThrow(AmountTooLargeError);
  });

  it.each<[string, QuoteInput]>([
    ["negative quantity", quote({ lines: [line({ quantityThousandths: -1 })] })],
    ["negative price", quote({ lines: [line({ unitPriceCents: -1 })] })],
    ["negative cost", quote({ lines: [line({ unitCostCents: -1 })] })],
    ["negative discount", quote({ discount: { kind: "fixed", amountCents: -1 } })],
    ["negative tax", quote({ taxes: [{ id: "t", name: "Tax", ratePpm: -1 }] })],
    ["negative deposit", quote({ deposit: { kind: "rate", ratePpm: -1 } })],
    ["discount over 100 %", quote({ discount: { kind: "rate", ratePpm: 1_000_001 } })],
    ["fractional cents", quote({ lines: [line({ unitPriceCents: 10.5 })] })],
    ["fractional thousandths", quote({ lines: [line({ quantityThousandths: 0.5 })] })],
    ["unsafe integer", quote({ lines: [line({ unitPriceCents: 2 ** 53 })] })],
    ["not a number", quote({ lines: [line({ unitPriceCents: Number.NaN })] })],
    ["repeated line id", quote({ lines: [line(), line()] })],
    [
      "repeated tax id",
      quote({
        taxes: [
          { id: "t", name: "A", ratePpm: 1 },
          { id: "t", name: "B", ratePpm: 1 },
        ],
      }),
    ],
  ])("rejects %s", (_name, input) => {
    expect(() => calculateQuote(input)).toThrow(expect.objectContaining({ name: "ZodError" }));
  });
});
