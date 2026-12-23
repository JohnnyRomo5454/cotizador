import { mkdir } from "node:fs/promises";
import { demoMailer, memoryFileStorage } from "@ai-quotes/adapters";
import { renderQuotePdf } from "@ai-quotes/adapters/pdf";
import { demoModel } from "@ai-quotes/ai";
import { claudeModel } from "@ai-quotes/ai/claude";
import { createApp, runDueWork, type AppDependencies } from "@ai-quotes/api";
import { createTenantDatabase, DEMO_TENANT_ID, listTenantIds, migrate, openPglite, seedDemo } from "@ai-quotes/db";
import { readConfig, startServer } from "./server.ts";

const DUE_WORK_EVERY_MS = 15 * 60_000;

const config = readConfig(process.env);
await mkdir(config.DATA_DIR, { recursive: true });
const database = await openPglite(config.DATA_DIR);
await migrate(database);
const tenants = createTenantDatabase(database);
const now = () => new Date();
const newId = () => crypto.randomUUID();
if (config.DEMO_MODE) await seedDemo(tenants, { now: now(), newId });

const model = config.liveAssistant !== null ? claudeModel(config.liveAssistant) : config.DEMO_MODE ? demoModel : null;
const deps: AppDependencies = {
  database: tenants,
  // Photos and logos are lost on restart until a disk adapter exists.
  files: memoryFileStorage(),
  now,
  newId,
  randomBytes: (length) => crypto.getRandomValues(new Uint8Array(length)),
  // Outside the demo there is no way to sign in yet, so company routes answer 401.
  demoTenantId: config.DEMO_MODE ? DEMO_TENANT_ID : null,
  assistant: model === null ? null : { model, limits: config.aiLimits },
  renderPdf: renderQuotePdf,
  publicUrl: (token) => `${config.PUBLIC_URL}/#/q/${token}`,
  // There is no adapter for a real mail service yet: outside the demo, links are shared by hand.
  mail: config.DEMO_MODE ? { mailer: demoMailer, isDemo: true } : null,
  onQuoteEvent: ({ type, quoteId, version }) => {
    console.log(`${type} ${quoteId} v${String(version)}`);
  },
  onUnexpectedError: (error) => {
    // Database messages can quote customer data, so only the kind of error is logged.
    console.error("Unexpected error:", error instanceof Error ? error.name : typeof error);
  },
};
const app = createApp(deps);

/** Closes expired quotes and sends reminders. A company that fails does not stop the others. */
let working: Promise<void> | null = null;
async function doDueWork(): Promise<void> {
  try {
    for (const tenantId of await listTenantIds(database)) {
      await runDueWork(deps, tenantId).catch(deps.onUnexpectedError);
    }
  } catch (error) {
    deps.onUnexpectedError(error);
  } finally {
    working = null;
  }
}
const schedule = () => {
  working ??= doDueWork();
};
schedule();
const timer = setInterval(schedule, DUE_WORK_EVERY_MS);

const server = await startServer((request, clientAddress) => app.fetch(request, { clientAddress }), {
  host: config.HOST,
  port: config.PORT,
  addressHeader: config.CLIENT_ADDRESS_HEADER,
});
console.log(`AI Quotes API listening on ${server.origin}`);

const stop = () => {
  clearInterval(timer);
  void server
    .close()
    .then(() => working)
    .then(() => database.close())
    .then(() => process.exit(0));
};
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
