import { fileURLToPath } from "node:url";
import { z } from "zod";

/** Where the built web app is, unless told otherwise. */
const BUILT_WEB_APP = fileURLToPath(new URL("../../web/dist", import.meta.url));

/** Dollars per million tokens. */
const tokenPrice = z.coerce.number().positive().max(1_000).optional();

const settingsSchema = z.object({
  HOST: z.string().min(1).default("127.0.0.1"),
  PORT: z.coerce.number().int().min(0).max(65535).default(8787),
  /** A real install: PostgreSQL, a folder for photos and logos, and the address customers open. */
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }).optional(),
  FILES_DIR: z.string().min(1).optional(),
  PUBLIC_URL: z
    .url({ protocol: /^https?$/ })
    .transform((url) => url.replace(/\/+$/, ""))
    .optional(),
  /** Where a demo without PostgreSQL keeps its database. */
  DATA_DIR: z.string().min(1).default(".data/pglite"),
  WEB_DIR: z.string().min(1).default(BUILT_WEB_APP),
  /** Set by a proxy in front of the server, such as `x-forwarded-for`. */
  CLIENT_ADDRESS_HEADER: z.string().regex(/^[A-Za-z0-9-]+$/).nullable().default(null),
  /** Requests one address may make to the API in a minute. */
  REQUESTS_PER_MINUTE: z.coerce.number().int().min(1).max(100_000).default(600),
  /** Creates the sample company and lets anyone enter it without a password. */
  DEMO_MODE: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
  /** Sends email through Resend. Without it, links are shared by hand. */
  RESEND_API_KEY: z.string().min(1).optional(),
  MAIL_FROM: z.email().optional(),
  /** Turns the live assistant on. Without it a demo uses the demo assistant, and anyone else writes by hand. */
  ANTHROPIC_API_KEY: z.string().min(1).optional(),
  AI_MODEL: z.string().min(1).optional(),
  AI_PRICE_INPUT: tokenPrice,
  AI_PRICE_OUTPUT: tokenPrice,
  /** What each company may use. */
  AI_CALLS_PER_DAY: z.coerce.number().int().min(0).default(50),
  AI_DOLLARS_PER_MONTH: z.coerce.number().min(0).max(100_000).default(20),
});

/** A setting that is missing or wrong. The message names it and never repeats a value. */
export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

/** Names of the settings in `wanted` that have no value. */
const unset = (wanted: Record<string, unknown>) =>
  Object.entries(wanted)
    .filter(([, value]) => value === undefined)
    .map(([name]) => name);

/** Reads settings from the environment. */
export function readConfig(env: Record<string, string | undefined>) {
  // A blank line in .env means "use the default".
  const present = Object.entries(env).filter(([, value]) => value !== undefined && value !== "");
  const parsed = settingsSchema.safeParse(Object.fromEntries(present));
  if (!parsed.success) {
    const names = [...new Set(parsed.error.issues.map((issue) => issue.path.join(".")))];
    throw new ConfigError(`Invalid settings: ${names.join(", ")}. See .env.example.`);
  }
  const {
    DATABASE_URL, FILES_DIR, PUBLIC_URL, DATA_DIR, DEMO_MODE, RESEND_API_KEY, MAIL_FROM, ANTHROPIC_API_KEY, AI_MODEL,
    AI_PRICE_INPUT, AI_PRICE_OUTPUT, AI_CALLS_PER_DAY, AI_DOLLARS_PER_MONTH, ...rest
  } = parsed.data;

  // Everything that is missing is named at once, so it can be fixed in one go.
  const missing = [
    ...(DEMO_MODE ? [] : unset({ DATABASE_URL, FILES_DIR, PUBLIC_URL })),
    ...(RESEND_API_KEY === undefined && MAIL_FROM === undefined ? [] : unset({ RESEND_API_KEY, MAIL_FROM })),
    // With a guessed model or price, the spending limit would mean nothing.
    ...(ANTHROPIC_API_KEY === undefined ? [] : unset({ AI_MODEL, AI_PRICE_INPUT, AI_PRICE_OUTPUT })),
  ];
  if (missing.length > 0) throw new ConfigError(`Missing settings: ${missing.join(", ")}. See .env.example.`);
  // The sample company lets anyone in, so it must not share a database with real ones.
  if (DEMO_MODE && DATABASE_URL !== undefined) {
    throw new ConfigError("DEMO_MODE cannot be used with DATABASE_URL: anyone could enter the demo company.");
  }

  return {
    ...rest,
    DEMO_MODE,
    PUBLIC_URL: PUBLIC_URL ?? `http://127.0.0.1:${String(rest.PORT)}`,
    storage:
      DATABASE_URL !== undefined && FILES_DIR !== undefined
        ? ({ kind: "postgres", url: DATABASE_URL, filesDir: FILES_DIR } as const)
        : ({ kind: "local", dataDir: DATA_DIR } as const),
    mail: RESEND_API_KEY !== undefined && MAIL_FROM !== undefined ? { apiKey: RESEND_API_KEY, from: MAIL_FROM } : null,
    liveAssistant:
      ANTHROPIC_API_KEY !== undefined && AI_MODEL !== undefined && AI_PRICE_INPUT !== undefined && AI_PRICE_OUTPUT !== undefined
        ? { apiKey: ANTHROPIC_API_KEY, model: AI_MODEL, price: { input: AI_PRICE_INPUT, output: AI_PRICE_OUTPUT } }
        : null,
    aiLimits: { callsPerDay: AI_CALLS_PER_DAY, microsPerMonth: Math.round(AI_DOLLARS_PER_MONTH * 1_000_000) },
  };
}
export type Config = ReturnType<typeof readConfig>;
