import { divideHalfUp, THOUSANDTHS_PER_UNIT, toExactNumber } from "./amounts.ts";

/**
 * How a quantity is worked out from what was measured. All values are integer
 * thousandths of the same length unit, and `count` is how many equal ones there are.
 */
export type Measure =
  | { readonly kind: "amount"; readonly amount: number }
  | { readonly kind: "area" | "perimeter"; readonly length: number; readonly width: number }
  | { readonly kind: "walls"; readonly length: number; readonly width: number; readonly height: number };

/** Ten million units. Beyond any job, and far below what can be stored exactly. */
const MAX_QUANTITY = 10_000_000_000n;

/** The quantity in thousandths, or `null` when it is zero, negative or beyond any real job. */
export function measureQuantity(measure: Measure, count = 1_000): number | null {
  const times = (a: bigint, b: bigint) => divideHalfUp(a * b, THOUSANDTHS_PER_UNIT);
  const sizes = Object.entries(measure).filter(([key]) => key !== "kind");
  if ([count, ...sizes.map(([, size]) => size)].some((size) => !Number.isSafeInteger(size) || (size as number) <= 0)) {
    return null;
  }
  const one = (): bigint => {
    if (measure.kind === "amount") return BigInt(measure.amount);
    const [length, width] = [BigInt(measure.length), BigInt(measure.width)];
    const perimeter = 2n * (length + width);
    if (measure.kind === "walls") return times(perimeter, BigInt(measure.height));
    return measure.kind === "area" ? times(length, width) : perimeter;
  };
  const total = times(one(), BigInt(count));
  return total <= 0n || total > MAX_QUANTITY ? null : toExactNumber(total);
}
