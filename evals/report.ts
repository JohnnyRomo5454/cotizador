import { demoModel } from "@ai-quotes/ai";
import { runEvals, total } from "./run.ts";

/** Prints how the demo assistant does on every case, and what it gets wrong. */
const results = await runEvals(demoModel);
for (const kind of new Set(results.map((result) => result.kind))) {
  const { perfect, cases } = total(results.filter((result) => result.kind === kind).map((result) => result.score));
  console.log(`${kind.padEnd(10)} ${String(perfect)}/${String(cases)} cases right`);
}
console.log(JSON.stringify(total(results.map((result) => result.score)), null, 2));
for (const { id, score, got, expected } of results) {
  if (score.perfect === 0) console.log(`\n${id}\n  expected: ${expected.join("; ")}\n  got:      ${got.join("; ")}`);
}
