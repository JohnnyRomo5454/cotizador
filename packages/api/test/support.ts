import { demoMailer } from "@ai-quotes/adapters";
import { renderQuotePdf } from "@ai-quotes/adapters/pdf";

/** What an app needs to send quotes, for tests that are about something else. */
export const DELIVERY = {
  renderPdf: renderQuotePdf,
  publicUrl: (token: string) => `https://quotes.test/#/q/${token}`,
  mail: { mailer: demoMailer, isDemo: true },
};
