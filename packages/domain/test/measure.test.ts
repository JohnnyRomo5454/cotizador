import { describe, expect, it } from "vitest";
import { convertMeasure, measureQuantity } from "../src/index.ts";

describe("working out a quantity from measures", () => {
  it.each([
    [{ kind: "amount", amount: 2_500 } as const, 1_000, 2_500],
    [{ kind: "area", length: 12_000, width: 15_000 } as const, 1_000, 180_000],
    [{ kind: "area", length: 10_500, width: 9_250 } as const, 1_000, 97_125],
    [{ kind: "perimeter", length: 12_000, width: 15_000 } as const, 1_000, 54_000],
    [{ kind: "walls", length: 12_000, width: 15_000, height: 8_000 } as const, 1_000, 432_000],
    [{ kind: "area", length: 10_000, width: 10_000 } as const, 3_000, 300_000],
    // 0.333 x 0.333 = 0.110889, rounded once to thousandths.
    [{ kind: "area", length: 333, width: 333 } as const, 1_000, 111],
  ])("%o x %i is %i", (measure, count, expected) => {
    expect(measureQuantity(measure, count)).toBe(expected);
  });

  it.each([
    [{ kind: "amount", amount: 0 } as const, 1_000],
    [{ kind: "amount", amount: -5 } as const, 1_000],
    [{ kind: "amount", amount: Number.NaN } as const, 1_000],
    [{ kind: "area", length: Number.MAX_SAFE_INTEGER, width: Number.MAX_SAFE_INTEGER } as const, 1_000],
    [{ kind: "amount", amount: 1_000 } as const, 0],
    [{ kind: "area", length: 1, width: 1 } as const, 1_000],
  ])("refuses %o x %i", (measure, count) => {
    expect(measureQuantity(measure, count)).toBeNull();
  });
});

describe("feet and meters", () => {
  it.each([
    [45_000, "area", "feet", 484_380],
    [320_000, "area", "meters", 29_730],
    [20_000, "length", "feet", 65_620],
    [12_000, "length", "meters", 3_660],
    // A square meter is 10.7639 square feet, and a meter 3.2808 feet.
    [1_000, "area", "feet", 10_760],
    [1_000, "length", "feet", 3_280],
  ] as const)("%i as %s in %s is %i", (thousandths, kind, to, expected) => {
    expect(convertMeasure(thousandths, kind, to)).toBe(expected);
  });

  it("comes back to the same size, to the hundredth", () => {
    for (const size of [1_000, 18_500, 250_000, 5_000_000]) {
      expect(Math.abs(convertMeasure(convertMeasure(size, "area", "feet"), "area", "meters") - size)).toBeLessThanOrEqual(10);
    }
  });
});
