import { createInterface } from "node:readline";
import { ConfigError, readConfig } from "./config.ts";
import { kindOf, openDatabase } from "./install.ts";
import { runSetup, SetupError } from "./setup.ts";

async function password(): Promise<string> {
  const given = process.env["SETUP_PASSWORD"];
  if (given !== undefined && given !== "") return given;
  const lines = createInterface({ input: process.stdin, terminal: false });
  if (process.stdin.isTTY) process.stderr.write("Password (it will be visible): ");
  for await (const line of lines) {
    lines.close();
    return line;
  }
  return "";
}

try {
  const database = await openDatabase(readConfig(process.env), console);
  try {
    console.log(
      await runSetup(process.argv.slice(2), {
        database,
        password,
        newId: () => crypto.randomUUID(),
        randomBytes: (length) => crypto.getRandomValues(new Uint8Array(length)),
      }),
    );
  } finally {
    await database.close();
  }
} catch (error) {
  const known = error instanceof ConfigError || error instanceof SetupError;
  console.error(known ? error.message : `The command failed: ${kindOf(error)}`);
  process.exitCode = 1;
}
