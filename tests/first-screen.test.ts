/** The first screen draws a job that becomes a quote. Whoever writes that same job in the app has to get that same quote. */
import { readFileSync } from "node:fs";
import { demoModel, prepareRequest, proposeDraft } from "@ai-quotes/ai";
import { DEMO_PRICES, DEMO_SPANISH } from "@ai-quotes/db";
import { formatMeasure } from "@ai-quotes/domain";
import { describe, expect, it } from "vitest";
import { en } from "../apps/web/src/i18n/en.ts";
import { es } from "../apps/web/src/i18n/es.ts";

const drawn = /const LINES = \[(.+?)\]/u.exec(readFileSync(new URL("../apps/web/src/ui/Show.tsx", import.meta.url), "utf8"))?.[1]
  ?.split(",").map((amount) => Number(amount.replaceAll("_", "")));

describe.each([["en", en], ["es", es]] as const)("the drawing of the first screen, in %s", (locale, { show }) => {
  it("is what the app answers to those words", async () => {
    const list = Object.entries(DEMO_PRICES).flatMap(([category, items]) =>
      items.map(([name, unit, price]) => ({ name: locale === "es" ? (DEMO_SPANISH[name] ?? name) : name, unit, category, description: "", price })),
    ).map((item, index) => ({ ...item, id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}` }));
    const request = prepareRequest({ locale, job: show.job.join(""), items: list, photos: [] });
    const { proposal } = await proposeDraft(demoModel, request, new AbortController().signal);

    expect(proposal.questions).toEqual([]);
    expect(proposal.lines.map((line) => [line.description, formatMeasure(line.quantityThousandths, line.unit, locale)])).toEqual(show.lines);
    expect(proposal.lines.map((line) => (line.quantityThousandths / 1_000) * (list.find(({ id }) => id === line.item?.id)?.price ?? 0))).toEqual(drawn);
  });
});
