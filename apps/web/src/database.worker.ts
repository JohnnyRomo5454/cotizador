import { createTenantDatabase, DEMO_TENANT_ID, migrate, seedDemo } from "@ai-quotes/db";
import { serveSharedPglite } from "@ai-quotes/db/browser";
import { SECOND_COMPANY } from "./companies.ts";

serveSharedPglite(async (database) => {
  await migrate(database);
  const tenants = createTenantDatabase(database);
  for (const tenantId of [DEMO_TENANT_ID, SECOND_COMPANY]) {
    await seedDemo(tenants, { now: new Date(), newId: () => crypto.randomUUID(), tenantId });
  }
});
