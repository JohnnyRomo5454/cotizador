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

export type LengthSystem = "feet" | "meters";
/** A foot is 0.3048 m, exactly, by its definition. */
const FOOT = { of: 3_048n, in: 10_000n } as const;

/**
 * The same length or area in feet, or in meters, to the nearest hundredth.
 * Both quantities are integer thousandths of their own unit.
 */
export function convertMeasure(thousandths: number, kind: "length" | "area", to: LengthSystem): number {
  const power = (value: bigint) => (kind === "area" ? value * value : value);
  const [times, over] = to === "feet" ? [power(FOOT.in), power(FOOT.of)] : [power(FOOT.of), power(FOOT.in)];
  return toExactNumber(divideHalfUp(BigInt(thousandths) * times, over * 10n) * 10n);
}
