import { describe, expect, it } from "vitest";
import { divideHalfUp, priceQuantity, toExactNumber } from "../src/amounts.ts";
import { AmountTooLargeError } from "../src/index.ts";

describe("divideHalfUp", () => {
  it.each([
    [0n, 10n, 0n],
    [4n, 10n, 0n],
    [5n, 10n, 1n],
    [14n, 10n, 1n],
    [15n, 10n, 2n],
    [25n, 10n, 3n],
    [1n, 3n, 0n],
    [2n, 3n, 1n],
    [-4n, 10n, 0n],
    [-5n, 10n, 0n],
    [-6n, 10n, -1n],
    [-15n, 10n, -1n],
    [-16n, 10n, -2n],
    [-20n, 10n, -2n],
  ])("%s / %s = %s", (numerator, denominator, expected) => {
    expect(divideHalfUp(numerator, denominator)).toBe(expected);
  });

  it("is always the nearest integer, with ties going up", () => {
    for (let numerator = -60n; numerator <= 60n; numerator += 1n) {
      for (let denominator = 1n; denominator <= 12n; denominator += 1n) {
        const doubledError = 2n * (divideHalfUp(numerator, denominator) * denominator - numerator);
        expect(doubledError).toBeGreaterThan(-denominator);
        expect(doubledError).toBeLessThanOrEqual(denominator);
      }
    }
  });

  it.each([0n, -1n])("refuses the denominator %s", (denominator) => {
    expect(() => divideHalfUp(1n, denominator)).toThrow(RangeError);
  });
});

describe("priceQuantity", () => {
  it("rounds an exact half cent up", () => {
    expect(priceQuantity(1, 500)).toBe(1n);
    expect(priceQuantity(1, 499)).toBe(0n);
    expect(priceQuantity(333, 1_500)).toBe(500n); // 499.5
  });

  it("keeps every digit when the product exceeds what a float can hold", () => {
    // The exact product ends in 500, so it rounds up. Floating point loses that half.
    const [unitCents, quantity] = [4_000_000_001, 2_000_000_500];
    expect(Math.round((unitCents * quantity) / 1_000)).toBe(8_000_002_002_000_000);
    expect(priceQuantity(unitCents, quantity)).toBe(8_000_002_002_000_001n);
  });
});

describe("toExactNumber", () => {
  it("accepts the largest safe integer and refuses the next one", () => {
    const largest = BigInt(Number.MAX_SAFE_INTEGER);
    expect(toExactNumber(largest)).toBe(Number.MAX_SAFE_INTEGER);
    expect(() => toExactNumber(largest + 1n)).toThrow(AmountTooLargeError);
    expect(() => toExactNumber(-largest - 1n)).toThrow(AmountTooLargeError);
  });
});
