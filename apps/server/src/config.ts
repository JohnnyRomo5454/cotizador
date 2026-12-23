import { z } from "zod";

/** Dollars per million tokens. */
const tokenPrice = z.coerce.number().positive().max(1_000).optional();

const settingsSchema = z.object({
  HOST: z.string().min(1).default("127.0.0.1"),
  PORT: z.coerce.number().int().min(0).max(65535).default(8787),
  DATA_DIR: z.string().min(1).default(".data/pglite"),
  /** Where customers open their links: the address of the web app. */
  PUBLIC_URL: z
    .url({ protocol: /^https?$/ })
    .transform((url) => url.replace(/\/+$/, ""))
    .default("http://127.0.0.1:5173"),
  /** Set by a proxy in front of the server, such as `x-forwarded-for`. */
  CLIENT_ADDRESS_HEADER: z.string().regex(/^[A-Za-z0-9-]+$/).nullable().default(null),
  /** Creates the sample company and lets anyone enter it without a password. */
  DEMO_MODE: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
  /** Turns the live assistant on. Without it a demo uses the demo assistant, and anyone else writes by hand. */
  ANTHROPIC_API_KEY: z.string().min(1).optional(),
  AI_MODEL: z.string().min(1).optional(),
  AI_PRICE_INPUT: tokenPrice,
  AI_PRICE_OUTPUT: tokenPrice,
  /** What each company may use. */
  AI_CALLS_PER_DAY: z.coerce.number().int().min(0).default(50),
  AI_DOLLARS_PER_MONTH: z.coerce.number().min(0).max(100_000).default(20),
});

const configSchema = settingsSchema.transform((settings, context) => {
  const { ANTHROPIC_API_KEY, AI_MODEL, AI_PRICE_INPUT, AI_PRICE_OUTPUT, AI_CALLS_PER_DAY, AI_DOLLARS_PER_MONTH, ...rest } =
    settings;
  const config = {
    ...rest,
    aiLimits: { callsPerDay: AI_CALLS_PER_DAY, microsPerMonth: Math.round(AI_DOLLARS_PER_MONTH * 1_000_000) },
  };
  if (ANTHROPIC_API_KEY === undefined) return { ...config, liveAssistant: null };
  if (AI_MODEL !== undefined && AI_PRICE_INPUT !== undefined && AI_PRICE_OUTPUT !== undefined) {
    const price = { input: AI_PRICE_INPUT, output: AI_PRICE_OUTPUT };
    return { ...config, liveAssistant: { apiKey: ANTHROPIC_API_KEY, model: AI_MODEL, price } };
  }
  // With a guessed model or price, the spending limit would mean nothing.
  const missing = Object.entries({ AI_MODEL, AI_PRICE_INPUT, AI_PRICE_OUTPUT })
    .filter(([, value]) => value === undefined)
    .map(([name]) => name);
  context.addIssue({ code: "custom", message: `ANTHROPIC_API_KEY also needs ${missing.join(", ")}.` });
  return z.NEVER;
});
export type Config = z.infer<typeof configSchema>;

/** Reads settings from the environment. Every setting has a safe default. */
export function readConfig(env: Record<string, string | undefined>): Config {
  // A blank line in .env means "use the default".
  const present = Object.entries(env).filter(([, value]) => value !== undefined && value !== "");
  return configSchema.parse(Object.fromEntries(present));
}
