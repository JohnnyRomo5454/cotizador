import { z } from "zod";
import { centsSchema } from "./amounts.ts";
import { MAX_QUOTE_LINES } from "./records.ts";
import { lineTextSchema, longTextSchema } from "./text.ts";

/** A name is drawn in a box of this size, whatever the size of the screen. */
export const SIGNATURE_WIDTH = 600;
export const SIGNATURE_HEIGHT = 200;
const MAX_STROKES = 100;
const MAX_POINTS = 4_000;

const strokeSchema = z
  .array(z.tuple([z.int().min(0).max(SIGNATURE_WIDTH), z.int().min(0).max(SIGNATURE_HEIGHT)]))
  .min(2);

/** Lines, not a picture: there is no file to decode, and it prints sharp. */
export const signatureSchema = z
  .array(strokeSchema)
  .min(1)
  .max(MAX_STROKES)
  .refine((strokes) => strokes.reduce((total, stroke) => total + stroke.length, 0) <= MAX_POINTS, "The drawing is too long.")
  .refine((strokes) => inkOf(strokes) >= 60, "Draw your name.");
export type Signature = z.infer<typeof signatureSchema>;

/** Length of the lines drawn. A stray tap is not a name. */
function inkOf(strokes: readonly (readonly (readonly [number, number])[])[]): number {
  let ink = 0;
  for (const stroke of strokes) {
    for (const [index, [x, y]] of stroke.entries()) {
      const before = stroke[index - 1];
      if (before !== undefined) ink += Math.abs(x - before[0]) + Math.abs(y - before[1]);
    }
  }
  return ink;
}

const chosenSchema = z
  .array(z.uuid())
  .max(MAX_QUOTE_LINES)
  .refine((ids) => new Set(ids).size === ids.length, "Each item can be chosen once.");

/** Which optional lines the customer has ticked. */
export const choiceSchema = z.strictObject({ chosenLineIds: chosenSchema });

export const acceptanceInputSchema = z
  .strictObject({
    chosenLineIds: chosenSchema,
    /** What the customer saw. It decides nothing: if it is not the real total, nothing is accepted. */
    totalCents: centsSchema,
    signerName: lineTextSchema(200).nullable(),
    signature: signatureSchema.nullable(),
  })
  .refine(({ signerName, signature }) => signerName !== null || signature !== null, {
    path: ["signerName"],
    error: "Write or draw your name.",
  });
export type AcceptanceInput = z.infer<typeof acceptanceInputSchema>;

export const messageSchema = longTextSchema(1_000).refine((text) => text !== "", "Write something.");
