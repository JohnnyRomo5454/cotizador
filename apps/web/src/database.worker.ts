import { createTenantDatabase, migrate, seedDemo } from "@ai-quotes/db";
import { localeSchema } from "@ai-quotes/domain";
import { serveSharedPglite } from "@ai-quotes/db/browser";
import { failureChannel } from "./demo-storage.ts";

/** The page starts this worker with the language of the visitor as its name. */
const locale = localeSchema.catch("en").parse(self.name);

serveSharedPglite(
  async (database) => {
    await migrate(database);
    await seedDemo(createTenantDatabase(database), { now: new Date(), newId: () => crypto.randomUUID(), locale });
  },
  (dataDir) => {
    new BroadcastChannel(failureChannel(dataDir)).postMessage("failed");
  },
);
