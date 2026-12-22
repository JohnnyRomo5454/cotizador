import {
  createPriceItem,
  getPriceItem,
  importPriceItems,
  listPriceItems,
  planPriceImport,
  setPriceItemArchived,
  updatePriceItem,
  type ImportPlan,
} from "@ai-quotes/db";
import { priceItemInputSchema } from "@ai-quotes/domain";
import { Hono } from "hono";
import { z } from "zod";
import {
  archiveBody,
  archivedQuery,
  IMPORT_BODY_LIMIT,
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
import { ApiError } from "../errors.ts";
import { can } from "../permissions.ts";
import { priceItemView } from "../views.ts";

const listQuery = z.object({ ...pageQuery, search: searchQuery, archived: archivedQuery });
const updateBody = z.strictObject({ revision: revisionSchema, priceItem: priceItemInputSchema });
const previewBody = z.strictObject({ csv: z.string() });
const importBody = z.strictObject({ csv: z.string(), skipErrors: z.boolean().default(false) });

/** Turns a file that cannot be read at all into an error the interface can explain. */
function readable(plan: ImportPlan): Extract<ImportPlan, { ok: true }> {
  if (plan.ok) return plan;
  const { error } = plan;
  const paths = "columns" in error ? error.columns : [];
  throw new ApiError(
    422,
    error.code,
    "We could not read that file as a price list.",
    paths.map((path) => ({ path, code: error.code })),
  );
}

export function priceItemRoutes(deps: AppDependencies) {
  const routes = new Hono<AppEnv>();
  const view = (role: "owner" | "employee") => priceItemView(can(role, "costs:read"));

  routes.get("/", requires("prices:read"), async (c) => {
    const query = readQuery(c, listQuery);
    const page = await inCompany(deps, c, (tx) => listPriceItems(tx, query, query));
    return c.json({ ...page, items: page.items.map(view(c.get("session").user.role)) });
  });

  routes.post("/", requires("prices:write"), async (c) => {
    const input = await readBody(c, priceItemInputSchema);
    const priceItem = await inCompany(deps, c, (tx) => createPriceItem(tx, deps.newId(), input));
    return c.json({ priceItem }, 201);
  });

  routes.post("/import/preview", requires("prices:write"), async (c) => {
    const { csv } = await readBody(c, previewBody, IMPORT_BODY_LIMIT);
    const { rows, counts, ignoredColumns } = readable(
      await inCompany(deps, c, (tx) => planPriceImport(tx, csv)),
    );
    return c.json({ rows, counts, ignoredColumns });
  });

  routes.post("/import", requires("prices:write"), async (c) => {
    const { csv, skipErrors } = await readBody(c, importBody, IMPORT_BODY_LIMIT);
    const { counts } = readable(
      await inCompany(deps, c, (tx) => importPriceItems(tx, csv, { skipErrors, newId: deps.newId })),
    );
    return c.json({ counts });
  });

  routes.get("/:id", requires("prices:read"), async (c) => {
    const id = readParam(c, "id", z.uuid());
    const item = await inCompany(deps, c, (tx) => getPriceItem(tx, id));
    return c.json({ priceItem: view(c.get("session").user.role)(item) });
  });

  routes.put("/:id", requires("prices:write"), async (c) => {
    const id = readParam(c, "id", z.uuid());
    const body = await readBody(c, updateBody);
    const priceItem = await inCompany(deps, c, (tx) =>
      updatePriceItem(tx, id, body.revision, body.priceItem),
    );
    return c.json({ priceItem });
  });

  routes.put("/:id/archived", requires("prices:write"), async (c) => {
    const id = readParam(c, "id", z.uuid());
    const body = await readBody(c, archiveBody);
    const priceItem = await inCompany(deps, c, (tx) =>
      setPriceItemArchived(tx, id, body.revision, body.archived),
    );
    return c.json({ priceItem });
  });

  return routes;
}
