import {
  acceptQuote,
  askQuestion,
  changeQuote,
  declineQuote,
  findOpenPublicLink,
  getCompany,
  getQuote,
  listQuestions,
  TransitionError,
  type PublicLink,
  type Quote,
  type TenantTransaction,
} from "@ai-quotes/db";
import {
  acceptanceInputSchema,
  calendarDateIn,
  choiceSchema,
  customerDocument,
  isPastValidity,
  messageSchema,
  type TenantId,
} from "@ai-quotes/domain";
import { Hono } from "hono";
import { z } from "zod";
import { AttemptLimit } from "../attempt-limit.ts";
import {
  bearerToken,
  clientAddress,
  imageResponse,
  pdfResponse,
  PUBLIC_BODY_LIMIT,
  readBody,
  type AppContext,
  type AppDependencies,
  type AppEnv,
} from "../context.ts";
import { ApiError } from "../errors.ts";
import { printQuote, sentVersion } from "../sent-quote.ts";
import { hashToken, tenantOfToken } from "../tokens.ts";

const declineBody = z.strictObject({ reason: messageSchema });
const questionBody = z.strictObject({ id: z.uuid(), text: messageSchema });

export type PublicQuoteState = "open" | "accepted" | "declined" | "expired" | "superseded";

interface Visit {
  readonly tenantId: TenantId;
  readonly link: PublicLink;
}

/**
 * What a customer can do with the link they were given, and nothing else. The
 * link says which version of which quote; no route takes an id of either.
 */
export function publicRoutes(deps: AppDependencies) {
  const routes = new Hono<AppEnv>();
  const limit = new AttemptLimit(deps.now);

  /**
   * Finds the link of this request. One that expired, was turned off, belongs
   * to someone else or never existed gets the same answer.
   */
  async function visit<T>(c: AppContext, work: (tx: TenantTransaction, visit: Visit) => Promise<T>): Promise<T> {
    const address = clientAddress(c);
    if (limit.isBlocked(address)) {
      throw new ApiError(429, "too_many_attempts", "Too many attempts. Please wait a few minutes and try again.");
    }
    const refused = new ApiError(404, "link_not_available", "This link is no longer available. Please ask for a new one.");
    const token = bearerToken(c);
    const tenantId = tenantOfToken(token);
    if (tenantId !== null) {
      const tokenHash = await hashToken(token);
      const found = await deps.database.withTenant(tenantId, async (tx) => {
        const link = await findOpenPublicLink(tx, tokenHash, deps.now());
        return link === null ? null : { result: await work(tx, { tenantId, link }) };
      });
      if (found !== null) return found.result;
    }
    limit.recordFailure(address);
    throw refused;
  }

  async function stateOf(tx: TenantTransaction, quote: Quote): Promise<PublicQuoteState> {
    if (quote.version !== quote.currentVersion) return "superseded";
    if (quote.status === "accepted" || quote.status === "declined" || quote.status === "expired") return quote.status;
    const today = calendarDateIn((await getCompany(tx)).timeZone, deps.now());
    return quote.validUntil !== null && isPastValidity(quote.validUntil, today) ? "expired" : "open";
  }

  /** Each field is named, so nothing internal can get in by accident. */
  async function publicView(tx: TenantTransaction, { link }: Visit) {
    const quote = await getQuote(tx, link.quoteId, link.version);
    const { document, fingerprint, timeZone, logo } = await sentVersion(quote);
    const { acceptance } = quote;
    const questions = await listQuestions(tx, quote.id);
    return {
      state: await stateOf(tx, quote),
      document,
      fingerprint,
      timeZone,
      hasLogo: logo !== null,
      acceptance:
        acceptance === null
          ? null
          : { signerName: acceptance.signerName, signature: acceptance.signature, acceptedAt: acceptance.acceptedAt },
      questions: questions.map(({ id, text, askedAt, answer, answeredAt }) => ({ id, text, askedAt, answer, answeredAt })),
    };
  }

  const customer = () => ({ userId: null, now: deps.now() });

  routes.get("/", async (c) => c.json({ quote: await visit(c, publicView) }));

  routes.get("/logo", async (c) => {
    const quote = await visit(c, (tx, { link }) => getQuote(tx, link.quoteId, link.version));
    const logo = quote.sentParties?.logo ?? null;
    const bytes = logo === null ? null : await deps.files.get(logo.key);
    if (logo === null || bytes === null) throw new ApiError(404, "not_found", "We could not find that.");
    return imageResponse(bytes, logo.type);
  });

  // Prints the total on screen, so it needs to know which optional items are ticked there.
  routes.post("/pdf", async (c) => {
    const { chosenLineIds } = await readBody(c, choiceSchema, PUBLIC_BODY_LIMIT);
    const quote = await visit(c, (tx, { link }) => getQuote(tx, link.quoteId, link.version));
    const { bytes, name } = await printQuote(deps, quote, chosenLineIds);
    return pdfResponse(bytes, name);
  });

  // Separate from reading it, so a program that only follows links does not count as the customer.
  routes.post("/view", async (c) => {
    await visit(c, async (tx, { link }) => {
      const quote = await getQuote(tx, link.quoteId, link.version);
      if ((await stateOf(tx, quote)) === "open") {
        await changeQuote(tx, quote.id, { type: "view", version: quote.version }, customer());
      }
    });
    return c.body(null, 204);
  });

  routes.post("/total", async (c) => {
    const { chosenLineIds } = await readBody(c, choiceSchema, PUBLIC_BODY_LIMIT);
    const document = await visit(c, async (tx, { link }) => {
      const { source } = await sentVersion(await getQuote(tx, link.quoteId, link.version));
      return customerDocument(source, chosenLineIds);
    });
    return c.json({ document });
  });

  routes.post("/accept", async (c) => {
    const input = await readBody(c, acceptanceInputSchema, PUBLIC_BODY_LIMIT);
    const { view, notice } = await visit(c, async (tx, visited) => {
      const { quoteId, version } = visited.link;
      const { quote, isNew } = await acceptQuote(tx, quoteId, { ...input, version }, customer());
      const notice = isNew
        ? {
            type: "quote.accepted" as const,
            tenantId: visited.tenantId,
            quoteId,
            version,
            totalCents: quote.acceptance?.totalCents ?? quote.totals.totalCents,
            occurredAt: deps.now(),
          }
        : null;
      return { view: await publicView(tx, visited), notice };
    });
    if (notice !== null) deps.onQuoteEvent?.(notice);
    return c.json({ quote: view });
  });

  routes.post("/decline", async (c) => {
    const { reason } = await readBody(c, declineBody, PUBLIC_BODY_LIMIT);
    const view = await visit(c, async (tx, visited) => {
      const { quoteId, version } = visited.link;
      await declineQuote(tx, quoteId, { version, reason }, customer());
      return publicView(tx, visited);
    });
    return c.json({ quote: view });
  });

  // The page chooses the id, so a question sent twice is asked once.
  routes.post("/questions", async (c) => {
    const { id, text } = await readBody(c, questionBody, PUBLIC_BODY_LIMIT);
    const view = await visit(c, async (tx, visited) => {
      const { quoteId, version } = visited.link;
      const quote = await getQuote(tx, quoteId, version);
      if ((await stateOf(tx, quote)) === "superseded") throw new TransitionError("stale_version");
      await askQuestion(tx, { id, quoteId, version, text }, deps.now());
      return publicView(tx, visited);
    });
    return c.json({ quote: view });
  });

  return routes;
}
