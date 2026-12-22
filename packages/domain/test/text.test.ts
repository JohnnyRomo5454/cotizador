import { describe, expect, it } from "vitest";
import { customerInputSchema, nameKey, searchKey } from "../src/index.ts";

describe("text input", () => {
  it("keeps accents, quotes and emoji, and stores one form of each letter", () => {
    const parse = (name: string) => customerInputSchema.parse({ name }).name;
    expect(parse("  José O'Hara 🏠 ")).toBe("José O'Hara 🏠");
    expect(parse("Jose\u0301")).toBe("Jos\u00e9");
  });

  it.each([
    ["NUL, which PostgreSQL cannot store", "a\u0000b"],
    ["half a surrogate pair", "a\ud800"],
    ["only invisible characters", "\u200b\u2060"],
    ["a line break in a name", "a\nb"],
    ["nothing", "   "],
  ])("refuses %s", (_name, name) => {
    expect(customerInputSchema.safeParse({ name }).success).toBe(false);
  });

  it("allows line breaks in notes but not NUL", () => {
    expect(customerInputSchema.safeParse({ name: "A", notes: "one\ntwo" }).success).toBe(true);
    expect(customerInputSchema.safeParse({ name: "A", notes: "one\u0000" }).success).toBe(false);
  });
});

it("compares names with accents and searches without them", () => {
  expect(nameKey(" Instalación   DE baño ")).toBe("instalación de baño");
  expect(searchKey("Instalación DE baño")).toBe("instalacion de bano");
});
