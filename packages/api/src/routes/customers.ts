import { createCustomer, getCustomer, listCustomers, setCustomerArchived, updateCustomer } from "@ai-quotes/db";
import { customerInputSchema } from "@ai-quotes/domain";
import { Hono } from "hono";
import { z } from "zod";
import {
  archiveBody,
  archivedQuery,
  inCompany,
  pageQuery,
  readBody,
  readParam,
  readQuery,
  requires,
  revisionSchema,
  searchQuery,
  type AppDependencies,
  type AppEnv,
} from "../context.ts";

const listQuery = z.object({ ...pageQuery, search: searchQuery, archived: archivedQuery });
const updateBody = z.strictObject({ revision: revisionSchema, customer: customerInputSchema });

export function customerRoutes(deps: AppDependencies) {
  const routes = new Hono<AppEnv>();

  routes.get("/", requires("customers:read"), async (c) => {
    const query = readQuery(c, listQuery);
    return c.json(await inCompany(deps, c, (tx) => listCustomers(tx, query, query)));
  });

  routes.post("/", requires("customers:write"), async (c) => {
    const input = await readBody(c, customerInputSchema);
    const customer = await inCompany(deps, c, (tx) => createCustomer(tx, deps.newId(), input));
    return c.json({ customer }, 201);
  });

  routes.get("/:id", requires("customers:read"), async (c) => {
    const id = readParam(c, "id", z.uuid());
    return c.json({ customer: await inCompany(deps, c, (tx) => getCustomer(tx, id)) });
  });

  routes.put("/:id", requires("customers:write"), async (c) => {
    const id = readParam(c, "id", z.uuid());
    const body = await readBody(c, updateBody);
    const customer = await inCompany(deps, c, (tx) => updateCustomer(tx, id, body.revision, body.customer));
    return c.json({ customer });
  });

  routes.put("/:id/archived", requires("customers:write"), async (c) => {
    const id = readParam(c, "id", z.uuid());
    const body = await readBody(c, archiveBody);
    const customer = await inCompany(deps, c, (tx) =>
      setCustomerArchived(tx, id, body.revision, body.archived),
    );
    return c.json({ customer });
  });

  return routes;
}
