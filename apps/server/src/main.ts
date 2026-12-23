import { mkdir } from "node:fs/promises";
import { memoryFileStorage } from "@ai-quotes/adapters";
import { demoModel } from "@ai-quotes/ai";
import { claudeModel } from "@ai-quotes/ai/claude";
import { createApp } from "@ai-quotes/api";
import { createTenantDatabase, DEMO_TENANT_ID, migrate, openPglite, seedDemo } from "@ai-quotes/db";
import { readConfig, startServer } from "./server.ts";

const config = readConfig(process.env);
await mkdir(config.DATA_DIR, { recursive: true });
const database = await openPglite(config.DATA_DIR);
await migrate(database);
const tenants = createTenantDatabase(database);
const now = () => new Date();
const newId = () => crypto.randomUUID();
if (config.DEMO_MODE) await seedDemo(tenants, { now: now(), newId });

const model = config.liveAssistant !== null ? claudeModel(config.liveAssistant) : config.DEMO_MODE ? demoModel : null;
const app = createApp({
  database: tenants,
  // Photos and logos are lost on restart until a disk adapter exists.
  files: memoryFileStorage(),
  now,
  newId,
  randomBytes: (length) => crypto.getRandomValues(new Uint8Array(length)),
  // Outside the demo there is no way to sign in yet, so company routes answer 401.
  demoTenantId: config.DEMO_MODE ? DEMO_TENANT_ID : null,
  assistant: model === null ? null : { model, limits: config.aiLimits },
  onUnexpectedError: (error) => {
    // Database messages can quote customer data, so only the kind of error is logged.
    console.error("Unexpected error:", error instanceof Error ? error.name : typeof error);
  },
});

const server = await startServer((request) => app.fetch(request), {
  host: config.HOST,
  port: config.PORT,
});
console.log(`AI Quotes API listening on ${server.origin}`);

const stop = () => {
  void server
    .close()
    .then(() => database.close())
    .then(() => process.exit(0));
};
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
