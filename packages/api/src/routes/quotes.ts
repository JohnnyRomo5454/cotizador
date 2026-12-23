import {
  changeQuote,
  createQuote,
  duplicateQuote,
  getQuote,
  listHistory,
  listQuotes,
  saveDraft,
  summarizeQuotes,
} from "@ai-quotes/db";
import { draftInputSchema, QUOTE_STATUSES } from "@ai-quotes/domain";
import { Hono } from "hono";
import { z } from "zod";
import {
  actorOf,
  inCompany,
  pageQuery,
  readBody,
  readParam,
  readQuery,
  requires,
  revisionSchema,
  searchQuery,
  type AppContext,
  type AppDependencies,
  type AppEnv,
} from "../context.ts";
import { can } from "../permissions.ts";
import { quoteView } from "../views.ts";
import { draftWithAssistant } from "./assistant.ts";
import { attachmentRoutes } from "./attachments.ts";
import { sendingRoutes } from "./sending.ts";

const versionSchema = z.coerce.number().int().min(1).max(1_000_000);
const listQuery = z.object({
  ...pageQuery,
  search: searchQuery,
  status: z.enum(QUOTE_STATUSES).nullable().default(null),
  customerId: z.uuid().nullable().default(null),
});
const createBody = draftInputSchema.pick({ customerId: true, title: true });
const draftBody = z.strictObject({ revision: revisionSchema, draft: draftInputSchema });
const reviseBody = z.strictObject({ version: z.int().min(1) });

export function quoteRoutes(deps: AppDependencies) {
  const routes = new Hono<AppEnv>();
  const view = (c: AppContext) => quoteView(can(c.get("session").user.role, "costs:read"));

  routes.get("/", requires("quotes:read"), async (c) => {
    const query = readQuery(c, listQuery);
    return c.json(await inCompany(deps, c, (tx) => listQuotes(tx, query, query)));
  });

  routes.post("/", requires("quotes:write"), async (c) => {
    const input = await readBody(c, createBody);
    const quote = await inCompany(deps, c, (tx) =>
      createQuote(tx, deps.newId(), input, actorOf(deps, c)),
    );
    return c.json({ quote: view(c)(quote) }, 201);
  });

  routes.get("/summary", requires("quotes:read"), async (c) =>
    c.json({ summary: await inCompany(deps, c, summarizeQuotes) }),
  );

  routes.get("/:id", requires("quotes:read"), async (c) => {
    const id = readParam(c, "id", z.uuid());
    return c.json({ quote: view(c)(await inCompany(deps, c, (tx) => getQuote(tx, id))) });
  });

  routes.get("/:id/versions/:version", requires("quotes:read"), async (c) => {
    const id = readParam(c, "id", z.uuid());
    const version = readParam(c, "version", versionSchema);
    return c.json({ quote: view(c)(await inCompany(deps, c, (tx) => getQuote(tx, id, version))) });
  });

  routes.get("/:id/history", requires("quotes:read"), async (c) => {
    const id = readParam(c, "id", z.uuid());
    return c.json({ history: await inCompany(deps, c, (tx) => listHistory(tx, id)) });
  });

  routes.put("/:id/draft", requires("quotes:write"), async (c) => {
    const id = readParam(c, "id", z.uuid());
    const { revision, draft } = await readBody(c, draftBody);
    const quote = await inCompany(deps, c, (tx) =>
      saveDraft(tx, id, revision, draft, actorOf(deps, c)),
    );
    return c.json({ quote: view(c)(quote) });
  });

  routes.post("/:id/duplicate", requires("quotes:write"), async (c) => {
    const id = readParam(c, "id", z.uuid());
    const quote = await inCompany(deps, c, (tx) =>
      duplicateQuote(tx, id, { id: deps.newId(), newLineId: deps.newId }, actorOf(deps, c)),
    );
    return c.json({ quote: view(c)(quote) }, 201);
  });

  routes.post("/:id/revise", requires("quotes:write"), async (c) => {
    const id = readParam(c, "id", z.uuid());
    const { version } = await readBody(c, reviseBody);
    const quote = await inCompany(deps, c, (tx) =>
      changeQuote(tx, id, { type: "revise", version }, actorOf(deps, c)),
    );
    return c.json({ quote: view(c)(quote) });
  });

  routes.post("/:id/assistant-draft", requires("ai:use"), async (c) => c.json(await draftWithAssistant(deps, c)));

  routes.route("/:id/attachments", attachmentRoutes(deps));
  routes.route("/:id", sendingRoutes(deps));

  return routes;
}
