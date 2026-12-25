import type { CustomerDocumentSource } from "./customer-document.ts";

/**
 * Everything the customer is offered, as one text that is always written the
 * same way. Its hash identifies the version: if a single character of the
 * offer were different, so would be the hash.
 *
 * Fields are listed one by one, in order. Changing this list changes every
 * fingerprint, so a new format needs a new name at the front.
 *
 * @param logo Identifies the picture shown at the top, or `null` without one.
 */
export function fingerprintText(source: CustomerDocumentSource, logo: string | null): string {
  const adjustment = (value: CustomerDocumentSource["discount"]) =>
    value === null ? null : value.kind === "rate" ? ["rate", value.ratePpm] : ["fixed", value.amountCents];
  return JSON.stringify([
    // Quotes in dollars keep the first format, from before there were other currencies.
    ...(source.currency === "USD" ? ["ai-quotes/quote/1"] : ["ai-quotes/quote/2", source.currency]),
    source.locale,
    source.companyName,
    logo,
    source.customerName,
    source.customerAddress,
    source.number,
    source.version,
    source.title,
    source.notes,
    source.sentOn,
    source.validUntil,
    source.lines.map((line) => [
      line.id,
      line.description,
      line.unit,
      line.quantityThousandths,
      line.unitPriceCents,
      line.optional ?? false,
    ]),
    adjustment(source.discount),
    source.taxes.map((tax) => [tax.name, tax.ratePpm]),
    adjustment(source.deposit),
  ]);
}
