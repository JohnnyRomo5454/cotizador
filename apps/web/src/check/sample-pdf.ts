import { renderQuotePdf } from "@ai-quotes/adapters/pdf";
import { customerDocument } from "@ai-quotes/domain";

/** Two pixels, one of them half transparent. */
const LOGO = Uint8Array.from(
  atob("iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEUlEQVR42mMQyYv6/6xHrgEAELoD7EC7XmEAAAAASUVORK5CYII="),
  (character) => character.charCodeAt(0),
);

/** Always the same quote, to compare what a browser and Node print. */
export function samplePdf(): Promise<Uint8Array> {
  const document = customerDocument(
    {
      locale: "es",
      currency: "USD",
      companyName: "Maple Harbor Renovations",
      customerName: "Íñigo Muñoz",
      customerAddress: "34 Elm Court",
      number: 7,
      version: 2,
      title: "Remodelación de baño",
      notes: "¿Dudas? ¡Llámanos! ".repeat(80),
      sentOn: "2026-05-10",
      validUntil: "2026-06-09",
      validityDays: 30,
      discount: { kind: "rate", ratePpm: 50_000 },
      taxes: [{ id: "tax", name: "Impuesto", ratePpm: 88_750 }],
      deposit: { kind: "rate", ratePpm: 300_000 },
      lines: Array.from({ length: 40 }, (_, index) => ({
        id: `line-${String(index)}`,
        description: `Partida ${String(index + 1)} con una descripción que ocupa más de una línea en el documento impreso`,
        unit: "sq_ft" as const,
        quantityThousandths: 1_333 * (index + 1),
        unitPriceCents: 1_175 + index,
        optional: index > 37,
      })),
    },
    ["line-39"],
  );
  return renderQuotePdf({
    document,
    sentAt: new Date("2026-05-10T15:00:00Z"),
    timeZone: "America/New_York",
    fingerprint: "0123456789abcdef".repeat(4),
    acceptance: {
      signerName: "Íñigo Muñoz",
      signature: [[[10, 150], [80, 30], [150, 150]]],
      acceptedAt: new Date("2026-05-12T19:05:00Z"),
    },
    logo: { bytes: LOGO, type: "image/png" },
  });
}
