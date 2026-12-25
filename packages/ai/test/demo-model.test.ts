import { describe, expect, it } from "vitest";
import { demoModel, prepareRequest, proposeDraft, SAMPLE_JOBS } from "../src/index.ts";
import type { ListItem } from "../src/index.ts";
import { ITEMS } from "./support.ts";

const run = (job: string, locale: "en" | "es" = "en", items: readonly ListItem[] = ITEMS) =>
  proposeDraft(demoModel, prepareRequest({ locale, job, items, photos: [] }), new AbortController().signal);

const CEILING: ListItem = { id: "00000000-0000-4000-8000-0000000000aa", name: "Paint ceiling", unit: "sq_ft", category: "Painting", description: "" };

describe("the demo assistant", () => {
  it("always answers the same, for free, and says that it is a demo that sees no photos", async () => {
    const job = "Room 12x15 ft, 8 ft ceilings: paint the walls and install baseboard.";
    expect(await run(job)).toEqual(await run(job));
    expect((await run(job)).usage.costMicros).toBe(0);
    expect(demoModel).toMatchObject({ kind: "demo", seesPhotos: false });
  });

  it("explains itself and asks in the language of the person", async () => {
    const english = (await run("Paint the walls")).proposal;
    const spanish = (await run("Pintar las paredes", "es")).proposal;
    expect(english).toMatchObject({ lines: [{ reason: "You wrote: “Paint the walls”." }], questions: ["What are the measures for “Paint walls”?"] });
    expect(spanish).toMatchObject({ lines: [{ reason: "Escribiste: «Pintar las paredes»." }], questions: ["¿Qué medidas tiene «Paint walls»?"] });
  });

  it("asks which one when two items fit equally well", async () => {
    const doors = ["Install interior door", "Install exterior door"].map((name, index) => ({
      ...(ITEMS[1] ?? { id: "", unit: "each" as const, category: "", description: "", unitPriceCents: 0, unitCostCents: 0 }), id: String(index), name,
    }));
    const { proposal } = await run("Install a door", "en", doors);
    expect(proposal.lines).toMatchObject([{ item: null }]);
    expect(proposal.questions[0]).toContain("Install interior door / Install exterior door");
  });

  it.each([
    ["Two bedrooms, 12x15 and 10x10. Paint the ceiling.", "en"],
    ["Bedroom 12x15 and office 10x10. Paint the ceiling in both.", "en"],
    ["Cuartos de 12x15 y 10x10. Pintar el techo.", "es"],
  ] as const)("asks instead of using one size when several were given: %s", async (job, locale) => {
    const { proposal } = await run(job, locale, [CEILING]);
    expect(proposal.lines).toMatchObject([{ description: "Paint ceiling", quantityThousandths: 0, quantityCheck: "missing" }]);
    expect(proposal.questions).toHaveLength(1);
  });

  it.each([
    ["Paint a 12x15 bedroom with 8 foot walls.", "en"],
    ["Paint a 12x15 bedroom where the walls are 8 ft.", "en"],
    ["Pintar una recámara de 12x15 con paredes de 8 pies.", "es"],
  ] as const)("reads the height that goes with the walls: %s", async (job, locale) => {
    const { proposal } = await run(job, locale);
    expect(proposal.lines).toMatchObject([{ description: "Paint walls", quantityThousandths: 432_000 }]);
    expect(proposal.questions).toEqual([]);
  });

  it("does not take the length of one wall for its height", async () => {
    const { proposal } = await run("In a 12x15 bedroom paint only the 10 ft wall.");
    expect(proposal.lines).toMatchObject([{ quantityThousandths: 0, quantityCheck: "missing" }]);
  });

  it("keeps apart two rooms that are described one after the other", async () => {
    const { proposal } = await run("Living room 12x15. Paint the ceiling. Kitchen 10x10. Paint the ceiling.", "en", [CEILING]);
    expect(proposal.lines.map((line) => line.quantityThousandths)).toEqual([180_000, 100_000]);
  });

  it.each(["Install 3 or 4 toilets.", "Install 3-4 toilets.", "Install between 3 and 4 toilets.", "Instalar de 3 a 4 inodoros."])(
    "asks how many when it was told a range: %s",
    async (job) => {
      const { proposal } = await run(job);
      expect(proposal.lines).toMatchObject([{ quantityThousandths: 0, quantityCheck: "missing" }]);
    },
  );

  it.each([
    ["No need to paint the ceiling.", "en"],
    ["Never mind the ceiling.", "en"],
    ["Ya no pintar el techo.", "es"],
    ["No pintar el techo.", "es"],
  ] as const)("does not add work that was called off: %s", async (job, locale) => {
    expect((await run(job, locale, [CEILING])).proposal.lines).toEqual([]);
  });

  const both = (["Remove carpet and pad", "Install carpet", "Remove bathtub", "Install bathtub", "Install toilet"] as const).map((name, index): ListItem => ({
    id: `00000000-0000-4000-8000-0000000001${String(index).padStart(2, "0")}`, name, unit: name.includes("carpet") ? "sq_ft" : "each", category: "", description: "",
  }));

  it.each([
    "Take out the carpet.", "Take the old carpet out.", "Pull up the carpet.", "Get rid of the carpet.", "The carpet has to go.", "Rip up the carpet.", "Haul the carpet away.",
    "Quitar la alfombra.", "Eliminar la alfombra.", "Botar la alfombra.", "Levantar la alfombra.", "Desinstalar la alfombra.",
  ])("never installs what has to go: %s", async (job) => {
    expect((await run(job, "en", both)).proposal.lines.map((line) => line.description)).toEqual(["Remove carpet and pad"]);
  });

  it.each([
    ["Remove the bathtub, install a new one.", "en", ["Remove bathtub", "Install bathtub"]],
    ["Take out the toilet and put in a new one.", "en", ["Take out the toilet", "Install toilet"]],
    ["Sacar la tina y poner otra.", "es", ["Remove bathtub", "Install bathtub"]],
  ] as const)("knows what the new one is: %s", async (job, locale, lines) => {
    expect((await run(job, locale, both)).proposal.lines.map((line) => line.description)).toEqual(lines);
  });

  const item = (name: string, index: number, unit: ListItem["unit"] = "each"): ListItem => ({ id: `00000000-0000-4000-8000-0000000002${String(index).padStart(2, "0")}`, name, unit, category: "", description: "" });
  const questions = async (job: string, locale: "en" | "es", names: readonly string[]) => (await run(job, locale, names.map((name, index) => item(name, index)))).proposal.questions;

  it.each([
    ["The faucet is leaking.", "en", "You also wrote: “The faucet is leaking”. Is there anything to do there?"],
    ["The roof leaks.", "en", "You also wrote: “The roof leaks”. Is there anything to do there?"],
    ["El inodoro y el fregadero están goteando.", "es", "También escribiste: «El inodoro y el fregadero están goteando». ¿Hay que hacer algo ahí?"],
  ] as const)("does not turn a remark into work, and does not lose it either: %s", async (job, locale, question) => {
    const { proposal } = await run(job, locale, ["Replace faucet", "Install toilet", "Install kitchen sink"].map((name, index) => item(name, index)));
    expect(proposal).toEqual({ lines: [], questions: [question] });
  });

  it("does not ask about a remark that was answered by what came next, nor about what is only talk", async () => {
    expect(await questions("The faucet is leaking. Replace it.", "en", ["Replace faucet"])).toEqual([]);
    expect(await questions("She has two dogs. Replace the faucet.", "en", ["Replace faucet"])).toEqual([]);
    expect(await questions("Install the sink with two faucets, keep the cabinets.", "en", ["Install kitchen sink"])).toEqual([]);
  });

  it("asks what goes in a room that is done again, unless the notes say it", async () => {
    expect(await questions("Bathroom remodel", "en", ["Install toilet"])).toEqual([expect.stringContaining("What goes in the bathroom")]);
    expect(await questions("Cocina nueva", "es", ["Install toilet"])).toEqual([expect.stringContaining("¿Qué incluye la cocina")]);
    expect(await questions("Bathroom remodel. Install a toilet.", "en", ["Install toilet"])).toEqual([]);
  });

  it("takes a room to paint for its walls, and asks about the rest", async () => {
    const { proposal } = await run("Paint the living room, 12x15, 8 ft ceilings.");
    expect(proposal.lines).toMatchObject([{ description: "Paint walls", quantityThousandths: 432_000, quantityCheck: null }]);
    expect(proposal.questions).toEqual(["Are the ceiling and the trim painted too?"]);
    expect((await run("Paint the living room, 12x15, 8 ft ceilings, walls only.")).proposal).toMatchObject({ lines: [{ quantityThousandths: 432_000 }], questions: [] });
  });

  it("finds what each company added to its list, by its own words", async () => {
    const own = [item("Install skylight", 1), item("Replace water heater", 2), item("Instalar cámara de seguridad", 3)];
    const lines = async (job: string, locale: "en" | "es" = "en") => (await run(job, locale, own)).proposal.lines.map(({ item: found, quantityThousandths }) => [found?.name, quantityThousandths / 1_000]);
    expect(await lines("Put in 2 skylights and a new water heater.")).toEqual([["Install skylight", 2], ["Replace water heater", 1]]);
    expect(await lines("Instalar 4 cámaras de seguridad.", "es")).toEqual([["Instalar cámara de seguridad", 4]]);
    // Water alone is not a water heater.
    expect(await lines("Replace the water filter.")).toEqual([[undefined, 1]]);
  });

  it("says who is left to take the old one out when the list does not have it", async () => {
    const { proposal } = await run("Replace the vanity with a toilet.", "en", [item("Install toilet", 1)]);
    expect(proposal.lines).toMatchObject([{ description: "Install toilet" }]);
    expect(proposal.questions).toEqual(["Who takes the old one out in “Replace the vanity with a toilet”? That is not in your price list."]);
  });

  it("asks about a Spanish order that it does not know, instead of guessing", async () => {
    const { proposal } = await run("Encerar la alfombra de 10 por 12.", "es", both);
    expect(proposal.lines).toMatchObject([{ item: null }]);
    expect(proposal.questions[0]).toContain("no está en tu lista de precios");
  });

  it("uses the size of the room when it comes at the end, and only when it is the size of the room", async () => {
    const at = async (job: string) => (await run(job, "en", [CEILING])).proposal.lines[0]?.quantityThousandths;
    expect(await at("Paint the ceiling. The room is 12 x 14.")).toBe(168_000);
    expect(await at("Paint the ceiling. Build a deck 10x12.")).toBe(0);
    expect(await at("Paint the ceiling. The room is 12x14. The other one is 10x10.")).toBe(0);
  });

  it("copes with an empty list and with odd text", async () => {
    expect((await run("Paint the walls", "en", [])).proposal.lines).toMatchObject([{ item: null }]);
    for (const job of ["...", "🛁🛁🛁", "12 x", "x".repeat(5_000), "a,".repeat(2_500), "1/0 ft"]) {
      await expect(run(job)).resolves.toBeDefined();
    }
  });

  it("offers six sample jobs, in both languages", () => {
    expect(SAMPLE_JOBS).toHaveLength(6);
    expect(new Set(SAMPLE_JOBS.map((sample) => sample.locale))).toEqual(new Set(["en", "es"]));
    expect(new Set(SAMPLE_JOBS.map((sample) => sample.id)).size).toBe(6);
  });
});
