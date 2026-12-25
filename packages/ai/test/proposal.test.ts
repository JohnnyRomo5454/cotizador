import { describe, expect, it } from "vitest";
import { checkProposal, ModelError, proposeDraft } from "../src/index.ts";
import { checkOne, ITEMS, prepare, rawLine, scriptedModel } from "./support.ts";

const TOILET = "Replace the toilet.";
const signal = new AbortController().signal;

describe("checking what a model answered", () => {
  it("keeps the name and unit of the list, and says why the line is there", () => {
    expect(checkOne(TOILET, { description: "Golden toilet" })).toEqual({
      item: ITEMS[1], description: "Install toilet", unit: "each", quantityThousandths: 1_000, quantityCheck: null,
      reason: "It was asked for.",
    });
  });

  it("ignores a price, a total or anything else it was not asked for", () => {
    const line = { ...rawLine(), price: 1, unitPriceCents: 0, total: 5, status: "sent", tenantId: "x" };
    const { lines } = checkProposal({ lines: [line], questions: [], discount: 100, status: "sent" }, prepare(TOILET));
    expect(Object.keys(lines[0] ?? {}).sort()).toEqual(
      ["description", "item", "quantityCheck", "quantityThousandths", "reason", "unit"],
    );
  });

  it("removes money from what it writes", () => {
    expect(checkOne(TOILET, { reason: "It costs $400." })?.reason).toBe("Replace the toilet");
    expect(checkOne(TOILET, { item: null, description: "Bidet for $900" })?.description).toBe("Bidet for [amount]");
    const { questions } = checkProposal(
      { lines: [], questions: ["Is 500 dollars fine?", "Which color?", "Which color?", 7] },
      prepare(TOILET),
    );
    expect(questions).toEqual(["Which color?"]);
  });

  it.each(["i999", "", "00000000-0000-4000-8000-000000000001", "i2 "])(
    "treats the item %j, which was not in the request, as work without a price",
    (item) => {
      expect(checkOne(TOILET, { item })).toMatchObject({ item: null, description: "Toilet" });
    },
  );

  it.each([
    ["zero", 0], ["negative", -3], ["part of a piece", 1.5],
    ["beyond what can be stored", 1e300], ["too precise", 1.00001],
  ])("leaves a quantity that is %s to be filled in", (_name, amount) => {
    expect(checkOne(TOILET, { amount })).toMatchObject({ quantityThousandths: 0, quantityCheck: "missing" });
  });

  it("asks to confirm a count that nobody said, and a very large one", () => {
    expect(checkOne(TOILET, { amount: 4 })).toMatchObject({ quantityThousandths: 4_000, quantityCheck: "not_stated" });
    // The number is in the notes, but it is about something else.
    expect(checkOne("Room 4 x 5 ft. Replace the toilet.", { amount: 4 })).toMatchObject({ quantityCheck: "not_stated" });
    expect(checkOne("Install 400 toilets", { amount: 400, evidence: "Install 400 toilets" })).toMatchObject({
      quantityThousandths: 400_000, quantityCheck: "unusual",
    });
  });

  it("asks to confirm work based on words the contractor never said", () => {
    expect(checkOne(TOILET, { evidence: "Replace the bathtub" })).toMatchObject({ quantityCheck: "not_stated" });
    expect(checkOne(TOILET, { evidence: null })).toMatchObject({ quantityCheck: "not_stated" });
    expect(checkOne(TOILET, { evidence: "  replace THE  toilet! " })).toMatchObject({ quantityCheck: null });
    expect(checkOne(TOILET, { item: "i6", evidence: null })).toMatchObject({ quantityThousandths: 1_000, quantityCheck: "not_stated" });
  });

  describe("measures", () => {
    const walls = { item: "i1", unit: "sq_ft", measure: "walls", amount: null, length: 12, width: 15, height: 8, evidence: "paint the walls" } as const;

    it("does the arithmetic itself, from numbers in the notes", () => {
      expect(checkOne("Room 12x15 ft, 8 ft high, paint the walls", walls)).toMatchObject({ quantityThousandths: 432_000, quantityCheck: null });
      expect(
        checkOne("Two rooms, twelve by fifteen feet, 8' high, paint the walls", { ...walls, count: 2 }),
      ).toMatchObject({ quantityThousandths: 864_000, quantityCheck: null });
    });

    it.each([
      ["a height nobody gave", "Room 12x15 ft, paint the walls", walls],
      ["a height it says it does not know", "Room 12x15 ft, paint the walls", { ...walls, height: null }],
      ["a total it worked out alone", "Room 12x15 ft, 8 ft high, paint the walls", { ...walls, measure: "amount", amount: 432 } as const],
      ["a number of rooms nobody gave", "Room 12x15 ft, 8 ft high, paint the walls", { ...walls, count: 3 }],
      ["inches taken for feet", 'Panel 12x15 inches, 8 ft high, paint the walls', walls],
      ["an area for a price by the length", "Room 12x15 ft", { ...walls, item: "i3", measure: "area" } as const],
      ["a price, not a size", "Room 12x15 ft, 8 ft high, paint the walls for $90", { ...walls, measure: "amount", amount: 90 } as const],
    ])("leaves %s to be filled in", (_name, job, line) => {
      expect(checkOne(job, line)).toMatchObject({ quantityThousandths: 0, quantityCheck: "missing" });
    });

    it("turns meters into feet for a price by the foot, and shows how", () => {
      const inMeters = { ...walls, unit: "sq_m", length: 4, width: 5, height: 2.5, reason: "Said." } as const;
      expect(checkOne("Room 4x5 m, 2.5 m high, paint the walls", inMeters)).toMatchObject({
        unit: "sq_ft", quantityThousandths: 484_380, quantityCheck: null, reason: "Said. 2 × (4 + 5) × 2.5 = 45 m² = 484.38 sq ft",
      });
      const amount = { ...inMeters, measure: "amount", length: null, width: null, height: null, amount: 40 } as const;
      expect(checkOne("Paint the walls, 40 m2", amount)).toMatchObject({ quantityThousandths: 430_560, quantityCheck: null, reason: "Said. 40 m² = 430.56 sq ft" });
      const board = { item: "i3", unit: "linear_ft", reason: "Said." } as const;
      expect(checkOne("Baseboard, 20 meters", { ...board, amount: 20, evidence: "Baseboard" })).toMatchObject({ quantityThousandths: 65_620, reason: "Said. 20 m = 65.62 linear ft" });
      expect(checkOne("Room 4 x 5 m, new baseboard", { ...board, measure: "perimeter", amount: null, length: 4, width: 5, evidence: "new baseboard" }))
        .toMatchObject({ quantityThousandths: 59_060, quantityCheck: null, reason: "Said. 2 × (4 + 5) = 18 m = 59.06 linear ft" });
    });

    it("turns feet into meters for a price by the meter", () => {
      const deck = { item: "i5", unit: "sq_ft", measure: "area", amount: null, length: 16, width: 20, evidence: "deck" } as const;
      expect(checkOne("Build a deck 16 x 20 ft", deck)).toMatchObject({ unit: "sq_m", quantityThousandths: 29_730, quantityCheck: null });
    });

    it("believes the notes and not the model about feet and meters, and asks to confirm", () => {
      expect(checkOne("Room 4x5 m, 2.5 m high, paint the walls", { ...walls, length: 4, width: 5, height: 2.5 })).toMatchObject({ quantityThousandths: 484_380, quantityCheck: "not_stated" });
      // Only the height has a unit.
      expect(checkOne("Room 4x5, 2.5 m high, paint the walls", { ...walls, unit: "sq_m", length: 4, width: 5, height: 2.5 })).toMatchObject({ quantityThousandths: 484_380, quantityCheck: "not_stated" });
    });

    it("does not mix feet and meters in one measure", () => {
      expect(checkOne("Room 12x15 ft, 2.5 m high, paint the walls", { ...walls, height: 2.5 })).toMatchObject({ quantityThousandths: 0, quantityCheck: "missing" });
    });

    it("asks to confirm sides with no unit when the price is by the meter", () => {
      const deck = { item: "i5", unit: "sq_m", measure: "area", amount: null, length: 5, width: 4, evidence: "deck" } as const;
      expect(checkOne("Build a deck 5 x 4", deck)).toMatchObject({ quantityThousandths: 20_000, quantityCheck: "not_stated" });
      expect(checkOne("Build a deck 5 x 4 m", deck)).toMatchObject({ quantityThousandths: 20_000, quantityCheck: null });
    });

    it("asks to confirm several rooms counted as if all had the size of one", () => {
      expect(checkOne("Two rooms, 12x15 and 10x10 ft, 8 ft high, paint the walls", { ...walls, count: 2 })).toMatchObject({ quantityCheck: "not_stated" });
    });

    it("does not take either end of a range for the measure", () => {
      const amount = { ...walls, measure: "amount", length: null, width: null, height: null } as const;
      expect(checkOne("Paint the walls, 200 to 250 sq ft", { ...amount, amount: 250 })).toMatchObject({ quantityCheck: "missing" });
      expect(checkOne("Paint the walls, 200 sq ft to 250 sq ft", { ...amount, amount: 200 })).toMatchObject({ quantityCheck: "missing" });
      expect(checkOne("Paint the walls, 250 sq ft", { ...amount, amount: 250 })).toMatchObject({ quantityCheck: null });
    });

    it("takes hours only from hours", () => {
      const hours = { item: "i4", unit: "hour", amount: 3 } as const;
      expect(checkOne("Electrician 3 hours", { ...hours, evidence: "Electrician 3 hours" })).toMatchObject({ quantityCheck: null });
      expect(checkOne("Electrician 3 days", { ...hours, evidence: "Electrician 3 days" })).toMatchObject({ quantityCheck: "missing" });
      expect(checkOne("Electrician. Plumber 3 hours", { ...hours, evidence: "Electrician" })).toMatchObject({ quantityCheck: "not_stated" });
    });
  });

  it("drops work repeated word for word and keeps the same work in two rooms", () => {
    const job = "Bedroom: install baseboard 40 ft. Office: install baseboard 30 ft.";
    const board = (amount: number) =>
      rawLine({ item: "i3", unit: "linear_ft", amount, evidence: `install baseboard ${String(amount)} ft` });
    const { lines } = checkProposal({ lines: [board(40), board(40), board(30)], questions: [] }, prepare(job));
    expect(lines.map((line) => line.quantityThousandths)).toEqual([40_000, 30_000]);
  });

  it("keeps the readable lines when some are broken, and never more than a page of them", () => {
    const lines = [{ item: 5 }, null, ...Array.from({ length: 90 }, (_, index) => rawLine({ item: null, description: `Work ${String(index)}` }))];
    expect(checkProposal({ lines }, prepare(TOILET)).lines).toHaveLength(60);
  });

  it("accepts that there is nothing to add", () => {
    expect(checkProposal({ lines: [], questions: [] }, prepare("Hello"))).toEqual({ lines: [], questions: [] });
  });

  it.each([undefined, null, "", "{", [], {}, { lines: "none" }, { lines: [{ price: 5 }] }, 42])(
    "refuses %j as an answer, and still reports what it cost",
    async (output) => {
      const failure = proposeDraft(scriptedModel(output), prepare(TOILET), signal);
      await expect(failure).rejects.toBeInstanceOf(ModelError);
      await expect(failure).rejects.toMatchObject({ reason: "unusable_answer", usage: { costMicros: 42 } });
    },
  );

  it("survives control characters, huge texts and half characters", () => {
    const line = checkOne(TOILET, { item: null, description: `Tub\u0000\n${"x".repeat(2_000)}`, reason: `a\ud83d ${"😀".repeat(400)}` });
    expect(line?.reason.length).toBeLessThanOrEqual(300);
    expect(line?.description).toBe("Replace the toilet");
  });
});
