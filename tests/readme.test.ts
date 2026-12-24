/** The public texts say only what the code does: every promise names tests that exist, and every number is worked out here. */
import { existsSync, readFileSync } from "node:fs";
import { claudeModel } from "@ai-quotes/ai/claude";
import { demoModel, prepareRequest, proposeDraft } from "@ai-quotes/ai";
import { describe, expect, it } from "vitest";
import { EVAL_ITEMS } from "../evals/run.ts";
import baseline from "../evals/baseline.json" with { type: "json" };

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const ENGLISH = read("README.md");
const SPANISH = read("README.es.md");

/** What a section says between its title and the next one. */
function section(text: string, title: string): string {
  const [, body] = text.split(`\n## ${title}\n`);
  if (body === undefined) throw new Error(`There is no section "${title}".`);
  return body.split("\n## ")[0] ?? "";
}
const promisesIn = (text: string) => [...text.matchAll(/^- \*\*(.+?)\*\*/gmu)].map(([, promise]) => promise);

const rows = [...read("docs/evidence.md").matchAll(/^\| (.+?) \| (.+?) \| (\[.+) \|$/gmu)].map(([, english = "", spanish = "", tests = ""]) => ({
  english,
  spanish,
  tests: tests.split("<br>").map((test) => /^\[(.+?)\]\(\.\.\/(.+?)\): (.+)$/u.exec(test)),
}));

describe("the promises of the README", () => {
  it("are all in the evidence, in both languages and in the same order", () => {
    expect(rows.length).toBeGreaterThan(20);
    expect(promisesIn(section(ENGLISH, "What it does") + section(ENGLISH, "The demo"))).toEqual(rows.map((row) => row.english));
    expect(promisesIn(section(SPANISH, "Qué hace") + section(SPANISH, "La demo"))).toEqual(rows.map((row) => row.spanish));
  });

  it.each(rows)("point to tests that exist: $english", ({ tests }) => {
    for (const test of tests) {
      const [, shown = "", path = "", title = ""] = test ?? [];
      expect(path).toBe(shown);
      expect(path).toMatch(/^(?:e2e|evals|tests|packages)\/.+\.ts$/u);
      const source = read(path);
      // The title opens a test: `it("…"`, `test(\`…\`` or the second call of `it.each(…)("…"`.
      expect(['("', "(`"].some((opening) => source.includes(`${opening}${title}${opening.slice(1)}`)), `${path}: ${title}`).toBe(true);
    }
  });

  it("have the same sections, pictures that exist and links that lead somewhere in both languages", () => {
    const shape = (text: string) => [...text.matchAll(/^(#+) |^(\||- )/gmu)].map(([, title, other]) => title ?? other);
    // The table of commands is only in English, and the Spanish text says so.
    const common = (text: string, last: string) => shape(text.split(`\n## ${last}\n`)[0] ?? "");
    expect(common(SPANISH, "Cómo usarlo")).toEqual(common(ENGLISH, "Run it"));
    for (const text of [ENGLISH, SPANISH, read("docs/evidence.md").replaceAll("](../", "](")]) {
      const local = [...text.matchAll(/\]\((?!https?:|#)([^)#]+)[^)]*\)|src="([^"]+)"/gu)].map(([, link, image]) => link ?? image ?? "");
      expect(local.length).toBeGreaterThan(5);
      expect(local.filter((path) => !existsSync(new URL(`../${path}`, import.meta.url)))).toEqual([]);
    }
  });

  it("give the score of the demo assistant as it is", () => {
    expect(baseline.guessedQuantities).toBe(0);
    expect(ENGLISH).toContain(`It gets ${String(baseline.perfect)} of ${String(baseline.cases)} written cases right`);
    expect(SPANISH).toContain(`Acierta ${String(baseline.perfect)} de ${String(baseline.cases)} casos escritos`);
  });
});

it("a job that does not say how many doors leaves only the doors to confirm", async () => {
  const job = "Paint a 12x15 bedroom with 8 foot walls. Install baseboard. Paint the doors.";
  const { proposal } = await proposeDraft(demoModel, prepareRequest({ locale: "en", job, items: EVAL_ITEMS, photos: [] }), new AbortController().signal);
  expect(proposal.lines).toMatchObject([
    { description: "Paint walls, two coats", quantityCheck: null },
    { description: "Install baseboard", quantityCheck: null },
    { description: "Paint interior door", quantityCheck: "missing" },
  ]);
});

it("have no working notes or unfilled placeholders", () => {
  for (const path of ["README.md", "README.es.md", "SECURITY.md", "docs/architecture.md", "docs/decisions.md", "docs/evidence.md", "docs/install.md", "docs/origin.md"]) {
    expect(read(path), path).not.toMatch(/VERIFICAR|\[[A-Z]+_LINK\]|TODO:|trabajo\//u);
  }
});

describe("the cost of the AI in the README", () => {
  /** What the text assumes. The prices are Anthropic's, on the date and page that the text gives. */
  const TOKENS = { input: 3_000, output: 2_000, photo: Math.ceil(1_600 / 28) * Math.ceil(1_200 / 28) };
  const MODELS = [
    { name: "Claude Opus 5.6", price: { input: 4, output: 20 }, digits: 3 },
    { name: "Claude Sonnet 5.6", price: { input: 2, output: 10 }, digits: 3 },
    { name: "Claude Haiku 5.5", price: { input: 0.1, output: 0.5 }, digits: 4 },
  ];

  /** The cost the app would record for a call that used those tokens, and the text it would send. */
  async function draft(price: { input: number; output: number }, photos: number) {
    let characters = 0;
    const usage = { input_tokens: 0, cache_creation_input_tokens: TOKENS.input + photos * TOKENS.photo, cache_read_input_tokens: 0, output_tokens: TOKENS.output };
    const model = claudeModel({
      apiKey: "test-key",
      model: "test-model",
      price,
      fetch: (_, init) => {
        const sent = JSON.parse(typeof init?.body === "string" ? init.body : "{}") as { system: { text: string }[]; messages: { content: { text?: string }[] }[]; output_config: unknown };
        const texts = [...sent.system, ...sent.messages.flatMap(({ content }) => content)].map(({ text = "" }) => text);
        characters = [...texts, JSON.stringify(sent.output_config)].join("").length;
        const content = [{ type: "text", text: JSON.stringify({ lines: [], questions: [] }) }];
        const body = { id: "msg_test", type: "message", role: "assistant", model: "test-model", stop_reason: "end_turn", stop_sequence: null, content, usage };
        return Promise.resolve(new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } }));
      },
    });
    const job = "Hall bathroom, floor is 5 x 8 ft. Rip out the old tile and install ceramic floor tile. Replace the toilet and the vanity.";
    const { usage: spent } = await proposeDraft(model, prepareRequest({ locale: "en", job, items: EVAL_ITEMS, photos: [] }), new AbortController().signal);
    return { dollars: spent.costMicros / 1_000_000, characters };
  }

  it.each(MODELS)("is what the app would record for $name", async ({ name, price, digits }) => {
    const [notes, photos] = [await draft(price, 0), await draft(price, 3)];
    const row = `| ${name} | $${notes.dollars.toFixed(digits)} | $${photos.dollars.toFixed(digits)} | $${(photos.dollars * 100).toFixed(2)} |`;
    expect(ENGLISH).toContain(row);
    expect(SPANISH).toContain(row);
  });

  it("assumes a request that is not smaller than the real one", async () => {
    const { characters } = await draft({ input: 1, output: 1 }, 0);
    // Nobody has counted the tokens: three characters for each is the assumption.
    expect(characters / 3).toBeLessThanOrEqual(TOKENS.input);
    const rounded = (Math.round(characters / 100) * 100).toLocaleString("en-US");
    expect(ENGLISH).toContain(`some ${rounded} characters`);
    expect(SPANISH).toContain(`unos ${rounded} caracteres`);
    expect(ENGLISH).toContain(`${TOKENS.photo.toLocaleString("en-US")} tokens`);
    expect(SPANISH).toContain(`${TOKENS.photo.toLocaleString("en-US")} tokens`);
  });
});
