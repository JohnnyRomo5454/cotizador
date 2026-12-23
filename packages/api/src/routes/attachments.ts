import {
  addAttachment,
  DataError,
  findAttachment,
  getQuote,
  listAttachments,
  lockDraft,
  removeAttachment,
  type Attachment,
  type TenantTransaction,
} from "@ai-quotes/db";
import { longTextSchema } from "@ai-quotes/domain";
import { Hono } from "hono";
import { z } from "zod";
import {
  imageResponse,
  inCompany,
  PHOTO_BODY_LIMIT,
  readImage,
  readParam,
  readQuery,
  requires,
  type AppContext,
  type AppDependencies,
  type AppEnv,
} from "../context.ts";
import { ApiError } from "../errors.ts";

export const MAX_PHOTOS = 20;

const uploadQuery = z.object({ name: longTextSchema(200).default("") });

/** The storage key never leaves the server. */
function view({ id, fileName, contentType, byteSize, createdAt }: Attachment) {
  return { id, fileName, contentType, byteSize, createdAt };
}

/** The attachment, only when it belongs to that quote. */
async function ownAttachment(tx: TenantTransaction, quoteId: string, id: string) {
  const found = await findAttachment(tx, id);
  if (found?.quoteId !== quoteId) throw new ApiError(404, "not_found", "We could not find that.");
  return found;
}

/**
 * Job photos. They are working material of the contractor and are not part of
 * what the customer sees.
 */
export function attachmentRoutes(deps: AppDependencies) {
  const routes = new Hono<AppEnv>();
  const ids = (c: AppContext) => ({
    quoteId: readParam(c, "id", z.uuid()),
    attachmentId: readParam(c, "attachmentId", z.uuid()),
  });

  routes.get("/", requires("quotes:read"), async (c) => {
    const id = readParam(c, "id", z.uuid());
    const items = await inCompany(deps, c, async (tx) => {
      await getQuote(tx, id);
      return listAttachments(tx, id);
    });
    return c.json({ attachments: items.map(view) });
  });

  // The caller chooses the id, so an upload that is retried adds one photo.
  routes.put("/:attachmentId", requires("quotes:write"), async (c) => {
    const { quoteId, attachmentId } = ids(c);
    const { name } = readQuery(c, uploadQuery);
    const { bytes, type } = await readImage(c, PHOTO_BODY_LIMIT);
    const attachment = await inCompany(deps, c, async (tx) => {
      await lockDraft(tx, quoteId);
      const existing = await findAttachment(tx, attachmentId);
      if (existing !== null) {
        if (existing.quoteId !== quoteId) throw new DataError("attachment_conflict");
        return existing;
      }
      if ((await listAttachments(tx, quoteId)).length >= MAX_PHOTOS) {
        throw new DataError("too_many_attachments");
      }
      const file: Attachment = {
        id: attachmentId,
        quoteId,
        fileName: name,
        contentType: type,
        byteSize: bytes.byteLength,
        storageKey: `${c.get("session").tenantId}/${attachmentId}`,
        createdAt: deps.now(),
      };
      await addAttachment(tx, file);
      // Inside the transaction: if the bytes cannot be kept, neither is the record.
      await deps.files.put(file.storageKey, bytes);
      return file;
    });
    return c.json({ attachment: view(attachment) });
  });

  routes.get("/:attachmentId", requires("quotes:read"), async (c) => {
    const { quoteId, attachmentId } = ids(c);
    const file = await inCompany(deps, c, (tx) => ownAttachment(tx, quoteId, attachmentId));
    const bytes = await deps.files.get(file.storageKey);
    if (bytes === null) throw new ApiError(404, "not_found", "We could not find that.");
    return imageResponse(bytes, file.contentType);
  });

  // Removing a photo twice succeeds twice.
  routes.delete("/:attachmentId", requires("quotes:write"), async (c) => {
    const { quoteId, attachmentId } = ids(c);
    const removed = await inCompany(deps, c, async (tx) => {
      await lockDraft(tx, quoteId);
      if ((await findAttachment(tx, attachmentId)) === null) return null;
      await ownAttachment(tx, quoteId, attachmentId);
      return removeAttachment(tx, attachmentId);
    });
    if (removed !== null) await deps.files.delete(removed.storageKey);
    return c.body(null, 204);
  });

  return routes;
}
