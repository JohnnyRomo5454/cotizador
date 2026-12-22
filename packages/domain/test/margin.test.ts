import { describe, expect, it } from "vitest";
import { calculateMargin, calculateQuote, priceForMargin } from "../src/index.ts";
import { line, quote } from "./fixtures.ts";

describe("calculateMargin", () => {
  it("is what remains after the discount and before taxes", () => {
    const margin = calculateMargin(
      quote({
        lines: [line({ unitCostCents: 6_000 })],
        discount: { kind: "fixed", amountCents: 2_000 },
        taxes: [{ id: "t", name: "Tax", ratePpm: 100_000 }],
      }),
    );
    expect(margin).toEqual({ costCents: 6_000, marginCents: 2_000, marginPpm: 250_000 });
  });

  it("is negative when the job loses money", () => {
    const margin = calculateMargin(quote({ lines: [line({ unitCostCents: 15_000 })] }));
    expect(margin).toEqual({ costCents: 15_000, marginCents: -5_000, marginPpm: -500_000 });
  });

  it("has no percentage when nothing is charged", () => {
    const margin = calculateMargin(
      quote({ lines: [line({ unitPriceCents: 0, unitCostCents: 100 })] }),
    );
    expect(margin).toEqual({ costCents: 100, marginCents: -100, marginPpm: null });
  });

  it.each([
    ["a cost is missing", [line({ id: "a", unitCostCents: 1 }), line({ id: "b" })]],
    ["a price is missing", [line({ unitPriceCents: null, unitCostCents: 1 })]],
    ["there are no lines", []],
  ])("is unknown when %s", (_name, lines) => {
    expect(calculateMargin(quote({ lines }))).toBeNull();
  });

  it("does not leak into the totals shown to the customer", () => {
    const totals = calculateQuote(quote({ lines: [line({ unitCostCents: 6_789 })] }));
    expect(JSON.stringify(totals)).not.toMatch(/cost|margin|6789/i);
  });
});

describe("priceForMargin", () => {
  it.each([
    [7_500, 250_000, 10_000],
    [7_500, 0, 7_500],
    [0, 500_000, 0],
    [100, 333_333, 150],
    [1, 999_999, 1_000_000],
  ])("cost %s with margin %s gives %s", (cost, margin, expected) => {
    expect(priceForMargin(cost, margin)).toBe(expected);
  });

  it.each([
    [100, 1_000_000],
    [100, -1],
    [-1, 100],
    [1.5, 100],
  ])("rejects cost %s with margin %s", (cost, margin) => {
    expect(() => priceForMargin(cost, margin)).toThrow();
  });
});
