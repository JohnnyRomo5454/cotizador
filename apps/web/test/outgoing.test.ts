import { describe, expect, it } from "vitest";
import { outgoing } from "../src/ui/outgoing.ts";

let counter = 0;
const newId = () => {
  counter += 1;
  return String(counter);
};

describe("a question on its way", () => {
  it("keeps its id when the same text is sent again", () => {
    const first = outgoing(null, "When can you start?", newId);
    expect(outgoing(first, "When can you start?", newId)).toBe(first);
  });

  it("gets a new id once the text was changed, so the change is not lost", () => {
    const first = outgoing(null, "When can you start?", newId);
    const second = outgoing(first, "When can you start? Mornings only.", newId);
    expect(second.id).not.toBe(first.id);
    expect(second.text).toBe("When can you start? Mornings only.");
  });
});
