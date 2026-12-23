import { describe, expect, it } from "vitest";
import { demoModel, prepareRequest, proposeDraft, SAMPLE_JOBS } from "../src/index.ts";
import { ITEMS } from "./support.ts";

const run = (job: string, locale: "en" | "es" = "en", items = ITEMS) =>
  proposeDraft(demoModel, prepareRequest({ locale, job, items, photos: [] }), new AbortController().signal);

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
