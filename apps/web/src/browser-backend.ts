/** Starts the demo backend: database, files and API, all inside this browser. */
import { demoMailer, memoryFileStorage } from "@ai-quotes/adapters";
import { browserFileStorage } from "@ai-quotes/adapters/browser";
import { demoModel } from "@ai-quotes/ai";
import { createApp, runDueWork, type AppDependencies } from "@ai-quotes/api";
import { createTenantDatabase, DEMO_TENANT_ID, type Database } from "@ai-quotes/db";
import { openSharedPglite } from "@ai-quotes/db/browser";
import type { Backend } from "./backend.ts";
import DatabaseWorker from "./database.worker.ts?worker";
import { canStore, CONTROL_CHANNEL, demoNames, failureChannel, removeOldData } from "./demo-storage.ts";
import { initialLocale } from "./preferences.ts";

const HOUR_MS = 3_600_000;
/** Far longer than a slow phone needs. After this, something is wrong. */
const START_TIMEOUT_MS = 120_000;

/** Opens the shared database, and gives up if its worker says it cannot or never answers. */
function openDatabase(dataDir: string): Promise<Database> {
  return new Promise((resolve, reject) => {
    const failures = new BroadcastChannel(failureChannel(dataDir));
    const worker = new DatabaseWorker({ name: initialLocale() });
    const stop = () => {
      clearTimeout(timer);
      failures.close();
    };
    const fail = () => {
      stop();
      // PGlite would otherwise try to open the data again and again.
      worker.terminate();
      reject(new Error("The demo database could not be opened."));
    };
    const timer = setTimeout(fail, START_TIMEOUT_MS);
    failures.onmessage = fail;
    worker.addEventListener("error", fail);
    openSharedPglite(worker, dataDir).then((database) => {
      stop();
      resolve(database);
    }, fail);
  });
}

export async function startBrowserBackend(): Promise<Backend> {
  // Another tab started the demo over: this one would keep showing the old data.
  new BroadcastChannel(CONTROL_CHANNEL).onmessage = () => {
    location.reload();
  };
  const keeps = await canStore();
  const names = demoNames();
  const database = createTenantDatabase(await openDatabase(`${keeps ? "idb" : "memory"}://${names.database}`));
  const deps: AppDependencies = {
    database,
    files: keeps ? await browserFileStorage(names.files) : memoryFileStorage(),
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
  if (keeps) removeOldData(names).catch(deps.onUnexpectedError);
  const app = createApp(deps);
  return { send: async (request) => app.fetch(request), demo: true, password: false, forgets: !keeps };
}
