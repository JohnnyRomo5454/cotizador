import { createTenantDatabase, migrate, seedDemo } from "@ai-quotes/db";
import { serveSharedPglite } from "@ai-quotes/db/browser";

serveSharedPglite(async (database) => {
  await migrate(database);
  await seedDemo(createTenantDatabase(database), { now: new Date(), newId: () => crypto.randomUUID() });
});
