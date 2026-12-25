/** Creates the company of an install and the people who sign in to it. */
import { parseArgs } from "node:util";
import { hashPassword, MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from "@ai-quotes/api";
import {
  createCompany,
  createTenantDatabase,
  createUser,
  deactivateUser,
  findSignIn,
  listTenantIds,
  reactivateUser,
  setSignIn,
  type Database,
} from "@ai-quotes/db";
import { companyInputSchema, lineTextSchema, roleSchema, tenantIdSchema, type TenantId } from "@ai-quotes/domain";
import { z } from "zod";

export const USAGE = `Usage:
  create-company --name "…" --time-zone America/Chicago [--locale en|es] [--currency USD] --owner "…" --email …
  add-user       --role owner|employee --owner "…" --email … [--company <id>]
  set-password   --email … [--company <id>]
  turn-off       --email … [--company <id>]

The password is read from SETUP_PASSWORD or, without it, from the first line of input.`;

/** Something the person running the command can fix. */
export class SetupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SetupError";
  }
}

export interface SetupContext {
  readonly database: Database;
  readonly password: () => Promise<string>;
  readonly newId: () => string;
  readonly randomBytes: (length: number) => Uint8Array;
}

const OPTIONS = {
  name: { type: "string" },
  "time-zone": { type: "string" },
  locale: { type: "string" },
  currency: { type: "string" },
  owner: { type: "string" },
  email: { type: "string" },
  role: { type: "string" },
  company: { type: "string" },
} as const;

function read<T extends z.ZodType>(schema: T, value: unknown, what: string): z.infer<T> {
  const result = schema.safeParse(value);
  if (!result.success) throw new SetupError(`${what} is missing or not valid.`);
  return result.data;
}

/** Runs one command and returns what to tell whoever ran it. */
export async function runSetup(args: readonly string[], context: SetupContext): Promise<string> {
  const { database } = context;
  const tenants = createTenantDatabase(database);
  let parsed;
  try {
    parsed = parseArgs({ args: [...args], options: OPTIONS, allowPositionals: true });
  } catch {
    throw new SetupError(USAGE);
  }
  const [command, ...rest] = parsed.positionals;
  const { values } = parsed;
  if (rest.length > 0) throw new SetupError(USAGE);

  const email = () => read(z.email(), values.email?.trim().toLowerCase(), "--email");
  const personName = () => read(lineTextSchema(200), values.owner, "--owner");
  const passwordHash = async () => {
    const password = await context.password();
    if (password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
      throw new SetupError(`The password needs ${String(MIN_PASSWORD_LENGTH)} to ${String(MAX_PASSWORD_LENGTH)} characters.`);
    }
    return hashPassword(password, context.randomBytes);
  };
  const company = async (): Promise<TenantId> => {
    const all = await listTenantIds(database);
    if (values.company !== undefined) {
      const id = read(tenantIdSchema, values.company, "--company");
      if (!all.includes(id)) throw new SetupError("There is no company with that id.");
      return id;
    }
    const [only, ...others] = all;
    if (only === undefined) throw new SetupError("There is no company yet. Use create-company first.");
    if (others.length > 0) throw new SetupError("There is more than one company: say which with --company.");
    return only;
  };
  const userOf = async (tenantId: TenantId, address: string) => {
    const found = await tenants.withTenant(tenantId, (tx) => findSignIn(tx, address));
    if (found === null) throw new SetupError("Nobody signs in with that email.");
    return found.id;
  };

  if (command === "create-company") {
    const settings = read(
      companyInputSchema,
      {
        name: values.name,
        locale: values.locale ?? "en",
        currency: values.currency?.toUpperCase() ?? "USD",
        timeZone: values["time-zone"],
        validityDays: 30,
        taxes: [],
        deposit: null,
      },
      "--name, --time-zone, --locale or --currency",
    );
    const [address, name, hash] = [email(), personName(), await passwordHash()];
    const tenantId = tenantIdSchema.parse(context.newId());
    const userId = context.newId();
    await tenants.withTenant(tenantId, async (tx) => {
      await createCompany(tx, settings);
      await createUser(tx, { id: userId, name, role: "owner" });
      await setSignIn(tx, userId, { email: address, passwordHash: hash });
    });
    return `Company created with id ${tenantId}. The owner can sign in.`;
  }
  if (command === "add-user") {
    const tenantId = await company();
    const role = read(roleSchema, values.role, "--role");
    const [address, name, hash] = [email(), personName(), await passwordHash()];
    const userId = context.newId();
    await tenants.withTenant(tenantId, async (tx) => {
      if ((await findSignIn(tx, address)) !== null) throw new SetupError("Someone already signs in with that email.");
      if (await reactivateUser(tx, { name, role, email: address, passwordHash: hash })) return;
      await createUser(tx, { id: userId, name, role });
      await setSignIn(tx, userId, { email: address, passwordHash: hash });
    });
    return `${role === "owner" ? "Owner" : "Employee"} added.`;
  }
  if (command === "set-password") {
    const tenantId = await company();
    const address = email();
    const [userId, hash] = [await userOf(tenantId, address), await passwordHash()];
    await tenants.withTenant(tenantId, (tx) => setSignIn(tx, userId, { email: address, passwordHash: hash }));
    return "Password changed. Open sessions of that person were closed.";
  }
  if (command === "turn-off") {
    const tenantId = await company();
    const userId = await userOf(tenantId, email());
    await tenants.withTenant(tenantId, (tx) => deactivateUser(tx, userId));
    return "That person can no longer sign in.";
  }
  throw new SetupError(USAGE);
}
