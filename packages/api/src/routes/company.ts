import { getCompany, setLogo, sha256Hex, updateCompany } from "@ai-quotes/db";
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
  type AppDependencies,
  type AppEnv,
} from "../context.ts";
import { ApiError } from "../errors.ts";
import { companyView } from "../views.ts";

const updateBody = z.strictObject({ revision: revisionSchema, company: companyInputSchema });

export function companyRoutes(deps: AppDependencies) {
  const routes = new Hono<AppEnv>();

  routes.get("/logo", requires("company:read"), async (c) => {
    const { logo } = await inCompany(deps, c, getCompany);
    const bytes = logo === null ? null : await deps.files.get(logo.key);
    if (logo === null || bytes === null) {
      throw new ApiError(404, "not_found", "We could not find that.");
    }
    return imageResponse(bytes, logo.type);
  });

  // The name of the file comes from what is in it, and it is never overwritten
  // or deleted: the quotes already sent keep the logo they were sent with.
  routes.put("/logo", requires("company:write"), async (c) => {
    const { bytes, type } = await readImage(c, LOGO_BODY_LIMIT, ["image/jpeg", "image/png"]);
    const key = `${c.get("session").tenantId}/logo-${await sha256Hex(bytes)}`;
    await deps.files.put(key, bytes);
    await inCompany(deps, c, (tx) => setLogo(tx, { key, type }));
    return c.body(null, 204);
  });

  routes.delete("/logo", requires("company:write"), async (c) => {
    await inCompany(deps, c, (tx) => setLogo(tx, null));
    return c.body(null, 204);
  });

  routes.get("/", requires("company:read"), async (c) =>
    c.json({ company: companyView(await inCompany(deps, c, getCompany)) }),
  );

  routes.put("/", requires("company:write"), async (c) => {
    const body = await readBody(c, updateBody);
    const company = await inCompany(deps, c, (tx) => updateCompany(tx, body.revision, body.company));
    return c.json({ company: companyView(company) });
  });

  return routes;
}
