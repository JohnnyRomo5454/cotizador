import { getCompany, setLogoType, updateCompany } from "@ai-quotes/db";
import { companyInputSchema } from "@ai-quotes/domain";
import { Hono } from "hono";
import { z } from "zod";
import {
  imageResponse,
  inCompany,
  LOGO_BODY_LIMIT,
  readBody,
  readImage,
  requires,
  revisionSchema,
  type AppContext,
  type AppDependencies,
  type AppEnv,
} from "../context.ts";
import { ApiError } from "../errors.ts";

const updateBody = z.strictObject({ revision: revisionSchema, company: companyInputSchema });

export function companyRoutes(deps: AppDependencies) {
  const routes = new Hono<AppEnv>();
  const logoKey = (c: AppContext) => `${c.get("session").tenantId}/logo`;

  routes.get("/logo", requires("company:read"), async (c) => {
    const { logoType } = await inCompany(deps, c, getCompany);
    const bytes = logoType === null ? null : await deps.files.get(logoKey(c));
    if (logoType === null || bytes === null) {
      throw new ApiError(404, "not_found", "We could not find that.");
    }
    return imageResponse(bytes, logoType);
  });

  routes.put("/logo", requires("company:write"), async (c) => {
    const { bytes, type } = await readImage(c, LOGO_BODY_LIMIT);
    await inCompany(deps, c, async (tx) => {
      await setLogoType(tx, type);
      await deps.files.put(logoKey(c), bytes);
    });
    return c.body(null, 204);
  });

  routes.delete("/logo", requires("company:write"), async (c) => {
    await inCompany(deps, c, (tx) => setLogoType(tx, null));
    await deps.files.delete(logoKey(c));
    return c.body(null, 204);
  });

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
