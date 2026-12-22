import { z } from "zod";

/** Every record belongs to a company, identified by this id. */
export const tenantIdSchema = z.uuid().brand<"TenantId">();
export type TenantId = z.infer<typeof tenantIdSchema>;
