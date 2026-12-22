import { z } from "zod";

const configSchema = z.object({
  HOST: z.string().min(1).default("127.0.0.1"),
  PORT: z.coerce.number().int().min(0).max(65535).default(8787),
  DATA_DIR: z.string().min(1).default(".data/pglite"),
  /** Creates the sample company and lets anyone enter it without a password. */
  DEMO_MODE: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
});
export type Config = z.infer<typeof configSchema>;

/** Reads settings from the environment. Every setting has a safe default. */
export function readConfig(env: Record<string, string | undefined>): Config {
  // A blank line in .env means "use the default".
  const present = Object.entries(env).filter(([, value]) => value !== undefined && value !== "");
  return configSchema.parse(Object.fromEntries(present));
}
