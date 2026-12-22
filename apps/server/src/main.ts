import { mkdir } from "node:fs/promises";
import { createApp } from "@ai-quotes/api";
import { createTenantDatabase, migrate, openPglite } from "@ai-quotes/db";
import { readConfig, startServer } from "./server.ts";

const config = readConfig(process.env);
await mkdir(config.DATA_DIR, { recursive: true });
const database = await openPglite(config.DATA_DIR);
await migrate(database);

const app = createApp({
  database: createTenantDatabase(database),
  // There is no sign-in yet, so every company route answers 401.
  resolveTenant: () => null,
  newId: () => crypto.randomUUID(),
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
