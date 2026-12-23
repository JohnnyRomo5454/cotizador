import { describe, expect, it } from "vitest";
import { measureQuantity } from "../src/index.ts";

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
