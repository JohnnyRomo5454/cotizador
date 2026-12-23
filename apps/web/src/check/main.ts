import { demoMailer, memoryFileStorage } from "@ai-quotes/adapters";
import { renderQuotePdf } from "@ai-quotes/adapters/pdf";
import { createApp } from "@ai-quotes/api";
import { createTenantDatabase, DEMO_TENANT_ID, sha256Hex } from "@ai-quotes/db";
import { openSharedPglite } from "@ai-quotes/db/browser";
import { runBackendCheck, type Backend, type CheckResult } from "../backend-check.ts";
import { SECOND_COMPANY } from "./companies.ts";
import { prepareNewer, prepareOlder } from "./prepare.ts";
import { samplePdf } from "./sample-pdf.ts";
import DatabaseWorker from "./database.worker.ts?worker";
import "./style.css";

/** Never contacted: requests are handled inside the page. */
const ORIGIN = "https://ai-quotes.test";
const VISIT = "Visit";

function element(id: string): HTMLElement {
  const found = document.getElementById(id);
  if (found === null) throw new Error(`Missing element #${id}`);
  return found;
}

function render(results: readonly CheckResult[]): void {
  element("results").replaceChildren(
    ...results.map((result) => {
      const item = document.createElement("li");
      item.dataset["passed"] = String(result.passed);
      item.textContent = `${result.passed ? "✓" : "✗"} ${result.name}`;
      return item;
    }),
  );
}

async function startBackends(): Promise<[Backend, Backend]> {
  const database = createTenantDatabase(
    await openSharedPglite(new DatabaseWorker(), "idb://ai-quotes-preview"),
  );
  const start = (tenantId: typeof DEMO_TENANT_ID): Backend => {
    const app = createApp({
      database,
      files: memoryFileStorage(),
      now: () => new Date(),
      newId: () => crypto.randomUUID(),
      randomBytes: (length) => crypto.getRandomValues(new Uint8Array(length)),
      demoTenantId: tenantId,
      assistant: null,
      renderPdf: renderQuotePdf,
      publicUrl: (token) => `${ORIGIN}/#/q/${token}`,
      mail: { mailer: demoMailer, isDemo: true },
      onUnexpectedError: (error) => {
        console.error("Unexpected backend error", error);
      },
    });
    return { origin: ORIGIN, send: async (request) => app.fetch(request) };
  };
  return [start(DEMO_TENANT_ID), start(SECOND_COMPANY)];
}

/** Adds one record per visit and says how many there were before. */
async function countVisit({ origin, send }: Backend): Promise<number> {
  const signIn = await send(
    new Request(`${origin}/api/session/demo`, { method: "POST", body: '{"role":"owner"}' }),
  );
  const { token } = (await signIn.json()) as { token: string };
  const headers = { authorization: `Bearer ${token}` };
  const list = await send(new Request(`${origin}/api/customers?search=${VISIT}`, { headers }));
  const { total } = (await list.json()) as { total: number };
  const body = JSON.stringify({ name: VISIT });
  await send(new Request(`${origin}/api/customers`, { method: "POST", headers, body }));
  return total;
}

async function run(): Promise<void> {
  const [first, second] = await startBackends();
  const results = await runBackendCheck(first, second);
  render(results);
  element("pdf").textContent = `Sample PDF: ${await sha256Hex(await samplePdf())}`;
  const visits = await countVisit(first);
  element("visits").textContent = `Records kept from earlier visits: ${String(visits)}`;
  element("status").textContent = results.every((result) => result.passed)
    ? "The backend is running in this browser tab."
    : "Some checks did not pass.";
}

/** `?prepare=older` or `newer` only leaves data behind, for the tests of the app itself. */
async function prepare(version: string): Promise<void> {
  await (version === "newer" ? prepareNewer() : prepareOlder());
  element("status").textContent = "Prepared.";
}

const wanted = new URLSearchParams(location.search).get("prepare");

(wanted === null ? run() : prepare(wanted)).catch((error: unknown) => {
  console.error("Backend check failed", error);
  element("status").textContent =
    "This browser could not start the demo. Please try a recent version of Chrome, Edge, Firefox or Safari.";
});
