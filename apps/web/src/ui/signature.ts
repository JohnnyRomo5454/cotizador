import { SIGNATURE_HEIGHT, SIGNATURE_WIDTH, type Signature } from "@ai-quotes/domain";

type Point = Signature[number][number];

/** Where a finger is, in the units of the drawing. Outside the box counts as its edge. */
export function pointIn(box: { left: number; top: number; width: number; height: number }, x: number, y: number): Point {
  const within = (value: number, max: number) => Math.min(max, Math.max(0, Math.round(value)));
  return [
    within(((x - box.left) / box.width) * SIGNATURE_WIDTH, SIGNATURE_WIDTH),
    within(((y - box.top) / box.height) * SIGNATURE_HEIGHT, SIGNATURE_HEIGHT),
  ];
}

/** Adds a point unless it is where the line already was, which keeps the drawing small. */
export function extend(stroke: Signature[number], point: Point): Signature[number] {
  const last = stroke.at(-1);
  const isNear = last !== undefined && Math.abs(last[0] - point[0]) + Math.abs(last[1] - point[1]) < 3;
  return isNear ? stroke : [...stroke, point];
}

export function pathOf(signature: Signature): string {
  return signature
    .filter((stroke) => stroke.length > 0)
    .map((stroke) => `M${stroke.map(([x, y]) => `${String(x)} ${String(y)}`).join("L")}`)
    .join("");
}
