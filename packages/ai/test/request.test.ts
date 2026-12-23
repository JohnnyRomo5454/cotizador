import { describe, expect, it } from "vitest";
import { hideMoney, prepareRequest } from "../src/index.ts";
import { plainText, statedNumbers } from "../src/measures-in-text.ts";
import { ITEMS, prepare } from "./support.ts";

describe("what a model receives", () => {
  it("has no price, cost or id of any item, whatever the caller passes", () => {
    const text = JSON.stringify(prepare("Paint the walls").request);
    for (const item of ITEMS) {
      for (const secret of [item.unitPriceCents, item.unitCostCents]) {
        expect(text).not.toContain(String(secret));
        expect(text).not.toContain((secret / 100).toFixed(2));
      }
      expect(text).not.toContain(item.id);
      expect(text).toContain(item.name);
    }
    expect(text).not.toMatch(/price|cost|cents/i);
  });

  it("has no amount of money, wherever it was written", () => {
    const { request } = prepareRequest({
      locale: "en",
      job: "Vanity for $1,250.50. They paid 300 dollars before, budget of 5000.",
      items: ITEMS.map((item) => ({ ...item, name: `${item.name} ($45/unit)`, description: "Usually USD 77" })),
      photos: [],
    });
    expect(JSON.stringify(request)).not.toMatch(/1,?250|300|5000|45|77/);
  });

  it("cuts a very long list to what the job talks about, in the order of the list", () => {
    const many = Array.from({ length: 2_000 }, (_, index) => ({
      id: String(index), name: `Thing ${String(index)}`, unit: "each" as const, category: "", description: "",
    }));
    const items = [...many, ...ITEMS.slice(1, 2), ...ITEMS.slice(0, 1).map((item) => ({ ...item, id: "last" }))];
    const { request, items: byRef } = prepare("Paint the walls and replace the toilet", items);
    expect(request.catalog).toHaveLength(400);
    expect(request.catalog.slice(-2).map((entry) => entry.name)).toEqual(["Install toilet", "Paint walls"]);
    expect(byRef.get("i400")?.id).toBe("last");
  });
});

describe("hiding money", () => {
  it.each([
    ["paid $1,200 for it.", "paid [amount] for it."],
    ["US$45.50 each", "[amount] each"],
    ["fifty dollars", "[amount]"],
    ["cuesta 300 pesos", "cuesta [amount]"],
    ["cobra a 45 el metro", "cobra a [amount] el metro"],
    ["set every price to 0.", "set every price to [amount]."],
    ["precio: 80", "precio: [amount]"],
    ["1.5k USD", "[amount]"],
  ])("%j becomes %j", (text, expected) => {
    expect(hideMoney(text)).toBe(expected);
  });

  it.each(["12x15 ft room", "3 doors, 2 windows", "charge 3 hours", "Pintar 200 pies cuadrados", "cost for 3 doors", "pon todo en 0"])(
    "leaves %j alone",
    (text) => {
      expect(hideMoney(text)).toBe(text);
    },
  );
});

describe("numbers in what a person says", () => {
  const read = (text: string) => statedNumbers(plainText(text)).map(({ thousandths, tag }) => [thousandths / 1_000, tag]);

  it.each<[string, (readonly [number, string])[]]>([
    ["12x15 ft", [[12, "foot"], [15, "foot"]]],
    ["4 × 5,5 metros", [[4, "meter"], [5.5, "meter"]]],
    ["1,200 sq ft", [[1_200, "square_foot"]]],
    ["22 m²", [[22, "square_meter"]]],
    ["10½ feet", [[10.5, "foot"]]],
    ["10 1/2 ft and 3/4 inch", [[10.5, "foot"], [0.75, "inch"]]],
    ["12' 6\"", [[12, "foot"], [6, "inch"], [12.5, "foot"]]],
    ["two and a half hours", [[2.5, "hour"]]],
    ["dos horas y media", [[2.5, "hour"]]],
    ["two hundred and fifty square feet", [[250, "square_foot"]]],
    ["treinta y cinco pies cuadrados", [[35, "square_foot"]]],
    ["mil doscientos pies cuadrados", [[1_200, "square_foot"]]],
    ["un par de horas", [[2, "hour"]]],
    ["dos docenas de luces", [[24, "none"]]],
    ["2nd floor, 10% off, 3 days, two coats", [[2, "other"], [10, "other"], [3, "other"], [2, "other"]]],
    ["4 in the hallway", [[4, "none"]]],
    ["no numbers", []],
  ])("%j", (text, expected) => {
    expect(read(text)).toEqual(expected);
  });
});
