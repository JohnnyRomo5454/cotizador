import { getCompany, updateCompany } from "@ai-quotes/db";
import { companyInputSchema } from "@ai-quotes/domain";
import { Hono } from "hono";
import { z } from "zod";
import { inCompany, readBody, requires, revisionSchema, type AppDependencies, type AppEnv } from "../context.ts";

const updateBody = z.strictObject({ revision: revisionSchema, company: companyInputSchema });

export function companyRoutes(deps: AppDependencies) {
  const routes = new Hono<AppEnv>();

  routes.get("/", requires("company:read"), async (c) =>
    c.json({ company: await inCompany(deps, c, getCompany) }),
  );

  routes.put("/", requires("company:write"), async (c) => {
    const body = await readBody(c, updateBody);
    const company = await inCompany(deps, c, (tx) => updateCompany(tx, body.revision, body.company));
    return c.json({ company });
  });

  return routes;
}
