import { demoMailer } from "@ai-quotes/adapters";
import { browserFileStorage } from "@ai-quotes/adapters/browser";
import { demoModel } from "@ai-quotes/ai";
import { createApp, runDueWork, type AppDependencies } from "@ai-quotes/api";
import { createTenantDatabase, DEMO_TENANT_ID } from "@ai-quotes/db";
import { openSharedPglite } from "@ai-quotes/db/browser";
import DatabaseWorker from "./database.worker.ts?worker";

/** Never contacted: requests are handled inside the page. */
export const ORIGIN = "https://ai-quotes.test";

const HOUR_MS = 3_600_000;

export type Send = (request: Request) => Promise<Response>;

/** Starts the demo backend: database, files and API, all inside this browser. */
export async function startBackend(): Promise<Send> {
  const database = createTenantDatabase(await openSharedPglite(new DatabaseWorker(), "ai-quotes-demo"));
  const deps: AppDependencies = {
    database,
    files: await browserFileStorage("ai-quotes-files"),
    now: () => new Date(),
    newId: () => crypto.randomUUID(),
    randomBytes: (length) => crypto.getRandomValues(new Uint8Array(length)),
    demoTenantId: DEMO_TENANT_ID,
    assistant: { model: demoModel, limits: { callsPerDay: 200, microsPerMonth: 0 } },
    // The fonts make it large, so it is loaded the first time someone wants a PDF.
    renderPdf: async (quote) => (await import("@ai-quotes/adapters/pdf")).renderQuotePdf(quote),
    publicUrl: (token) => `${location.origin}${location.pathname}#/q/${token}`,
    mail: { mailer: demoMailer, isDemo: true },
    onUnexpectedError: (error) => {
      // Only the kind of failure: database messages can quote customer data.
      console.error("Unexpected backend error:", error instanceof Error ? error.name : typeof error);
    },
  };
  // There is no server to do it: reminders and expired quotes are looked at while the app is open.
  const work = () => runDueWork(deps, DEMO_TENANT_ID).catch(deps.onUnexpectedError);
  await work();
  setInterval(() => void work(), HOUR_MS);
  const app = createApp(deps);
  return async (request) => app.fetch(request);
}
