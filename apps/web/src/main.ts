import { createApp } from "@ai-quotes/api";
import { createTenantDatabase, migrate, openPglite } from "@ai-quotes/db";
import { tenantIdSchema } from "@ai-quotes/domain";
import { runBackendCheck, type CheckResult } from "./backend-check.ts";
import "./style.css";

const TENANT_HEADER = "x-check-company";
/** Never contacted: requests are handled inside the page. */
const ORIGIN = "https://ai-quotes.test";
const RETURNING_COMPANY = "00000000-0000-4000-8000-000000000001";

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

async function run(): Promise<void> {
  const database = await openPglite("idb://ai-quotes-check");
  await migrate(database);
  const app = createApp({
    database: createTenantDatabase(database),
    resolveTenant: (request) =>
      tenantIdSchema.safeParse(request.headers.get(TENANT_HEADER)).data ?? null,
    newId: () => crypto.randomUUID(),
    onUnexpectedError: (error) => {
      console.error("Unexpected backend error", error);
    },
  });
  const send = async (request: Request) => app.fetch(request);

  const results = await runBackendCheck({
    send,
    origin: ORIGIN,
    tenantHeader: TENANT_HEADER,
    newId: () => crypto.randomUUID(),
  });
  render(results);

  const headers = { [TENANT_HEADER]: RETURNING_COMPANY, "content-type": "application/json" };
  const before = await send(new Request(`${ORIGIN}/api/customers`, { headers }));
  const saved = ((await before.json()) as { customers: unknown[] }).customers.length;
  await send(
    new Request(`${ORIGIN}/api/customers`, {
      method: "POST",
      headers,
      body: JSON.stringify({ name: `Visit ${String(saved + 1)}` }),
    }),
  );
  element("visits").textContent = `Records kept from earlier visits: ${String(saved)}`;
  element("status").textContent = results.every((result) => result.passed)
    ? "The backend is running in this browser tab."
    : "Some checks did not pass.";
}

run().catch((error: unknown) => {
  console.error("Backend check failed", error);
  element("status").textContent =
    "This browser could not start the demo. Please try a recent version of Chrome, Edge, Firefox or Safari.";
});
