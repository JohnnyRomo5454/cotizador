import { describe, expect, it } from "vitest";
import { extend, pathOf, pointIn } from "../src/ui/signature.ts";

describe("drawing a name", () => {
  it("measures the finger in the units of the drawing, whatever the size of the screen", () => {
    const box = { left: 10, top: 20, width: 300, height: 100 };
    expect(pointIn(box, 10, 20)).toEqual([0, 0]);
    expect(pointIn(box, 160, 70)).toEqual([300, 100]);
    // A finger that leaves the box draws along its edge.
    expect(pointIn(box, 9_999, -50)).toEqual([600, 0]);
  });

  it("skips points that add nothing", () => {
    expect(extend([[10, 10]], [11, 11])).toEqual([[10, 10]]);
    expect(extend([[10, 10]], [14, 10])).toEqual([[10, 10], [14, 10]]);
    expect(extend([], [1, 1])).toEqual([[1, 1]]);
  });

  it("draws each stroke apart", () => {
    expect(pathOf([[[1, 2], [3, 4]], [[5, 6], [7, 8]]])).toBe("M1 2L3 4M5 6L7 8");
  });
});
