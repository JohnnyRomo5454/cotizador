/** The Spanish names of the sample prices have to mean the same to the demo assistant as the English ones. */
import { demoModel, prepareRequest, proposeDraft, SAMPLE_JOBS, type ListItem } from "@ai-quotes/ai";
import { DEMO_PRICES, DEMO_SPANISH } from "@ai-quotes/db";
import { expect, it } from "vitest";

const english: readonly ListItem[] = Object.entries(DEMO_PRICES)
  .flatMap(([category, prices]) => prices.map(([name, unit]) => ({ name, unit, category })))
  .map((item, index) => ({ ...item, id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`, description: "" }));
const spanish = english.map((item) => ({ ...item, name: DEMO_SPANISH[item.name] ?? item.name }));

const chosen = async (job: string, items: readonly ListItem[]) => {
  const request = prepareRequest({ locale: "es", job, items, photos: [] });
  const { proposal } = await proposeDraft(demoModel, request, new AbortController().signal);
  return proposal.lines.map((line) => ({ id: line.item?.id ?? null, quantity: line.quantityThousandths, check: line.quantityCheck }));
};

it.each([
  ...SAMPLE_JOBS.map((sample) => sample.job),
  "El piso del baño mide 5 x 8 pies. Quitar la cerámica vieja e instalar piso de cerámica. Cambiar el inodoro y el lavamanos. Instalar azulejo en la ducha.",
  "Pintar las paredes y el techo de un cuarto de 12 x 14, techo de 8 pies. Instalar 2 puertas interiores.",
  "Levantar una pared de 20 pies. Reparar 3 huecos pequeños. Plomero 3 horas.",
])("chooses the same prices in both languages: %s", async (job) => {
  expect(await chosen(job, spanish)).toEqual(await chosen(job, english));
});

it("finds each price by its own Spanish name", async () => {
  const lost: string[] = [];
  for (const item of spanish) {
    const [first] = await chosen(`${item.name}.`, spanish);
    if (first?.id !== item.id) lost.push(item.name);
  }
  expect(lost).toEqual([]);
});
