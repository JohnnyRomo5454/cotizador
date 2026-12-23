import { browserFileStorage } from "@ai-quotes/adapters/browser";
import { demoModel } from "@ai-quotes/ai";
import { createApp } from "@ai-quotes/api";
import { createTenantDatabase, DEMO_TENANT_ID } from "@ai-quotes/db";
import { openSharedPglite } from "@ai-quotes/db/browser";
import DatabaseWorker from "./database.worker.ts?worker";

/** Never contacted: requests are handled inside the page. */
export const ORIGIN = "https://ai-quotes.test";

export type Send = (request: Request) => Promise<Response>;

/** Starts the demo backend: database, files and API, all inside this browser. */
export async function startBackend(): Promise<Send> {
  const database = createTenantDatabase(await openSharedPglite(new DatabaseWorker(), "ai-quotes-demo"));
  const app = createApp({
    database,
    files: await browserFileStorage("ai-quotes-files"),
    now: () => new Date(),
    newId: () => crypto.randomUUID(),
    randomBytes: (length) => crypto.getRandomValues(new Uint8Array(length)),
    demoTenantId: DEMO_TENANT_ID,
    assistant: { model: demoModel, limits: { callsPerDay: 200, microsPerMonth: 0 } },
    onUnexpectedError: (error) => {
      // Only the kind of failure: database messages can quote customer data.
      console.error("Unexpected backend error:", error instanceof Error ? error.name : typeof error);
    },
  });
  return async (request) => app.fetch(request);
}
