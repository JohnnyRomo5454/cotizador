/**
 * Email through Resend's HTTP API, without its SDK: one request.
 *
 * The request and the answers follow the official SDK, `resend` 6.51.0
 * (https://www.npmjs.com/package/resend). The reference page is
 * https://resend.com/docs/api-reference/emails/send-email
 */
import { z } from "zod";
import type { Mailer, OutgoingMail } from "./mail.ts";

export const RESEND_ENDPOINT = "https://api.resend.com/emails";
const TIMEOUT_MS = 10_000;

const acceptedSchema = z.object({ id: z.string().min(1) });
/** Only the name of the failure is kept: its message may quote an address. */
const refusedSchema = z.object({ name: z.string().regex(/^[a-z_]{1,60}$/) });

export class MailRefusedError extends Error {
  readonly status: number;
  readonly reason: string;
  constructor(status: number, reason: string) {
    super(`The mail service refused the message: ${String(status)} ${reason}.`);
    this.name = "MailRefusedError";
    this.status = status;
    this.reason = reason;
  }
}

export interface ResendOptions {
  readonly apiKey: string;
  /** An address of a domain verified with Resend, without a name. */
  readonly from: string;
  readonly fetch: (url: string, init: RequestInit) => Promise<Response>;
  readonly timeoutMs?: number;
}

/** The company's name, without the characters that would break a `From` header. */
function displayName(name: string): string {
  return name.replace(/[\p{Cc}"<>()[\]\\,;:@]+/gu, " ").replace(/\s+/gu, " ").trim();
}

export function resendMailer({ apiKey, from, fetch, timeoutMs = TIMEOUT_MS }: ResendOptions): Mailer {
  return {
    send: async (mail: OutgoingMail) => {
      const name = displayName(mail.fromName);
      const response = await fetch(RESEND_ENDPOINT, {
        method: "POST",
        headers: {
          authorization: `Bearer ${apiKey}`,
          "content-type": "application/json",
          // The same for every attempt, so a repeated one is not delivered twice.
          // https://resend.com/docs/dashboard/emails/idempotency-keys
          "idempotency-key": mail.id,
        },
        body: JSON.stringify({
          from: name === "" ? from : `${name} <${from}>`,
          to: [mail.to],
          subject: mail.subject,
          text: mail.text,
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const body: unknown = await response.json().catch(() => null);
      if (response.ok && acceptedSchema.safeParse(body).success) return;
      const reason = refusedSchema.safeParse(body).data?.name ?? "unknown";
      // Each attempt carries a new link, so its text changes. This answer means that an earlier one, whose
      // reply was lost, already arrived: https://resend.com/docs/dashboard/emails/idempotency-keys
      if (reason === "invalid_idempotent_request") return;
      throw new MailRefusedError(response.status, reason);
    },
  };
}
