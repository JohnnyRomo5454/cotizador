import { createTenantDatabase, migrate, seedDemo } from "@ai-quotes/db";
import { serveSharedPglite } from "@ai-quotes/db/browser";
import { failureChannel } from "./demo-storage.ts";

serveSharedPglite(
  async (database) => {
    await migrate(database);
    await seedDemo(createTenantDatabase(database), { now: new Date(), newId: () => crypto.randomUUID() });
  },
  (dataDir) => {
    new BroadcastChannel(failureChannel(dataDir)).postMessage("failed");
  },
);
