import {
  answerQuestion,
  cancelQuoteMail,
  customerSource,
  getCompany,
  getQuote,
  listPublicLinks,
  listQuestions,
  listQuoteMail,
  queueMail,
  recordEvent,
  revokePublicLinks,
  sendQuote,
  type Quote,
  type TenantTransaction,
} from "@ai-quotes/db";
import { calendarDateIn, messageSchema, reminderDate } from "@ai-quotes/domain";
import { Hono } from "hono";
import { z } from "zod";
import {
  actorOf,
  imageResponse,
  inCompany,
  pdfResponse,
  readBody,
  readParam,
  requires,
  revisionSchema,
  type AppContext,
  type AppDependencies,
  type AppEnv,
} from "../context.ts";
import { deliverMail } from "../due-work.ts";
import { ApiError } from "../errors.ts";
import { can } from "../permissions.ts";
import { createLink, printQuote } from "../sent-quote.ts";
import { quoteView } from "../views.ts";

const versionSchema = z.coerce.number().int().min(1).max(1_000_000);
const sendBody = z.strictObject({
  version: z.int().min(1),
  /** What the contractor was looking at when they approved it. */
  revision: revisionSchema,
  /** Email the link to the customer. */
  email: z.boolean(),
  /** Email a reminder a few days before it expires. */
  remind: z.boolean(),
});
const answerBody = z.strictObject({ answer: messageSchema });

/** Everything between the contractor and the customer about one quote. */
export function sendingRoutes(deps: AppDependencies) {
  const routes = new Hono<AppEnv>();
  const view = (c: AppContext) => quoteView(can(c.get("session").user.role, "costs:read"));
  const quoteId = (c: AppContext) => readParam(c, "id", z.uuid());
  const today = async (tx: TenantTransaction) => calendarDateIn((await getCompany(tx)).timeZone, deps.now());

  async function queueSending(tx: TenantTransaction, quote: Quote, wanted: { email: boolean; remind: boolean }) {
    if (!wanted.email && !wanted.remind) return;
    const recipient = quote.sentParties?.customerEmail ?? null;
    if (deps.mail === null) throw new ApiError(422, "email_unavailable", "Email is not set up. Share the link instead.");
    if (recipient === null) throw new ApiError(422, "customer_has_no_email", "This customer has no email address.");
    const { sentOn, validUntil } = customerSource(quote);
    const reminder = sentOn === null || validUntil === null ? null : reminderDate(sentOn, validUntil);
    const queue = (kind: "quote" | "reminder", dueOn: string) =>
      queueMail(
        tx,
        { id: deps.newId(), quoteId: quote.id, version: quote.version, kind, questionId: null, recipient, dueOn },
        deps.now(),
      );
    if (wanted.email) await queue("quote", sentOn ?? (await today(tx)));
    if (wanted.remind && reminder !== null) await queue("reminder", reminder);
  }

  // Sending twice sends once: the second answer has no link, because the first one already gave it.
  routes.post("/send", requires("quotes:send"), async (c) => {
    const id = quoteId(c);
    const { version, revision, ...wanted } = await readBody(c, sendBody);
    const { tenantId } = c.get("session");
    const { quote, url } = await inCompany(deps, c, async (tx) => {
      const sent = await sendQuote(tx, id, { version, revision }, actorOf(deps, c));
      if (!sent.isNew) return { quote: sent.quote, url: null };
      await queueSending(tx, sent.quote, wanted);
      return { quote: sent.quote, url: await createLink(deps, tx, tenantId, sent.quote) };
    });
    if (wanted.email) await deliverMail(deps, tenantId, id);
    return c.json({ quote: view(c)(quote), url });
  });

  routes.get("/sending", requires("quotes:read"), async (c) => {
    const id = quoteId(c);
    const now = deps.now();
    const { links, mail } = await inCompany(deps, c, async (tx) => {
      await getQuote(tx, id);
      return { links: await listPublicLinks(tx, id), mail: await listQuoteMail(tx, id) };
    });
    return c.json({
      openLinks: links.filter((link) => link.revokedAt === null && link.expiresAt > now).length,
      mail,
      email: deps.mail === null ? "off" : deps.mail.isDemo ? "demo" : "on",
    });
  });

  routes.post("/links", requires("quotes:send"), async (c) => {
    const id = quoteId(c);
    const { tenantId } = c.get("session");
    const url = await inCompany(deps, c, async (tx) => createLink(deps, tx, tenantId, await getQuote(tx, id)));
    return c.json({ url }, 201);
  });

  // Also forgets the reminder: it would carry a new link.
  routes.delete("/links", requires("quotes:send"), async (c) => {
    const id = quoteId(c);
    await inCompany(deps, c, async (tx) => {
      const quote = await getQuote(tx, id);
      const revoked = await revokePublicLinks(tx, id, deps.now());
      await cancelQuoteMail(tx, id, deps.now());
      if (revoked > 0) await recordEvent(tx, id, quote.version, "link_revoked", actorOf(deps, c));
    });
    return c.body(null, 204);
  });

  routes.get("/questions", requires("quotes:read"), async (c) => {
    const id = quoteId(c);
    const questions = await inCompany(deps, c, async (tx) => {
      await getQuote(tx, id);
      return listQuestions(tx, id);
    });
    return c.json({ questions });
  });

  routes.post("/questions/:questionId/answer", requires("quotes:send"), async (c) => {
    const id = quoteId(c);
    const questionId = readParam(c, "questionId", z.uuid());
    const { answer } = await readBody(c, answerBody);
    const question = await inCompany(deps, c, async (tx) => {
      const answered = await answerQuestion(tx, id, questionId, answer, actorOf(deps, c));
      const quote = await getQuote(tx, id);
      const recipient = quote.sentParties?.customerEmail ?? null;
      const hasLink = (await listPublicLinks(tx, id)).some((link) => link.revokedAt === null && link.expiresAt > deps.now());
      // Without a link that works, the contractor closed the conversation: nothing goes out on its own.
      if (answered.isNew && deps.mail !== null && recipient !== null && hasLink) {
        const mail = { id: deps.newId(), quoteId: id, version: quote.version, kind: "answer" as const, questionId, recipient };
        await queueMail(tx, { ...mail, dueOn: await today(tx) }, deps.now());
      }
      return answered.question;
    });
    await deliverMail(deps, c.get("session").tenantId);
    return c.json({ question });
  });

  const readVersion = (c: AppContext) => {
    const [id, version] = [quoteId(c), readParam(c, "version", versionSchema)];
    return inCompany(deps, c, (tx) => getQuote(tx, id, version));
  };

  routes.get("/versions/:version/pdf", requires("quotes:read"), async (c) => {
    const { bytes, name } = await printQuote(deps, await readVersion(c));
    return pdfResponse(bytes, name);
  });

  routes.get("/versions/:version/logo", requires("quotes:read"), async (c) => {
    const logo = (await readVersion(c)).sentParties?.logo ?? null;
    const bytes = logo === null ? null : await deps.files.get(logo.key);
    if (logo === null || bytes === null) throw new ApiError(404, "not_found", "We could not find that.");
    return imageResponse(bytes, logo.type);
  });

  return routes;
}
