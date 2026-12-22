import { z } from "zod";

/**
 * Number conventions used across the product:
 *
 * - money: integer cents (`…Cents`)
 * - quantities: integer thousandths of a unit (`…Thousandths`), so 1.5 hours is 1500
 * - rates: integer parts per million (`…Ppm`), so 8.875 % is 88750
 */
export const THOUSANDTHS_PER_UNIT = 1_000n;
export const PPM_PER_WHOLE = 1_000_000n;

/** `z.int()` only accepts safe integers, so every value here is exact. */
export const centsSchema = z.int().min(0);
export const quantityThousandthsSchema = z.int().min(0);
/** From 0 % to 100 %. */
export const ratePpmSchema = z.int().min(0).max(Number(PPM_PER_WHOLE));

/** The result is too large to be stored exactly. */
export class AmountTooLargeError extends Error {
  readonly code = "amount_too_large";
  constructor() {
    super("The amount is too large to be represented exactly.");
    this.name = "AmountTooLargeError";
  }
}

/** Converts an exact result back to a number, refusing to lose precision. */
export function toExactNumber(value: bigint): number {
  const result = Number(value);
  if (!Number.isSafeInteger(result)) throw new AmountTooLargeError();
  return result;
}

/**
 * Divides and rounds to the nearest integer; an exact half goes up.
 *
 * This is the only place in the product that rounds money. It works on
 * integers of any size, so the intermediate product never loses digits.
 */
export function divideHalfUp(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) throw new RangeError("The denominator must be positive.");
  const doubled = 2n * numerator + denominator;
  const divisor = 2n * denominator;
  const quotient = doubled / divisor;
  // BigInt division truncates toward zero; rounding half up needs the floor.
  return doubled % divisor < 0n ? quotient - 1n : quotient;
}

export function applyRate(cents: bigint, ratePpm: number): bigint {
  return divideHalfUp(cents * BigInt(ratePpm), PPM_PER_WHOLE);
}

export function priceQuantity(unitCents: number, quantityThousandths: number): bigint {
  return divideHalfUp(BigInt(unitCents) * BigInt(quantityThousandths), THOUSANDTHS_PER_UNIT);
}
