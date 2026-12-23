/**
 * Fresh databases on a real PostgreSQL, owned by a user that is not a
 * superuser, which is how managed databases are.
 */
import pg from "pg";
import type { Database } from "../../packages/db/src/index.ts";
import { openPostgres } from "../../packages/db/src/postgres.ts";

const OWNER = "ai_quotes_test_owner";
const PASSWORD = "test-only-password";

function adminUrl(): string {
  const url = process.env["TEST_DATABASE_URL"];
  if (url === undefined || url === "") {
    throw new Error("Set TEST_DATABASE_URL to a PostgreSQL superuser connection, such as postgres://postgres:postgres@127.0.0.1:5432/postgres.");
  }
  return url;
}

async function asAdmin(work: (client: pg.Client) => Promise<void>): Promise<void> {
  const client = new pg.Client({ connectionString: adminUrl() });
  await client.connect();
  try {
    await work(client);
  } finally {
    await client.end();
  }
}

let counter = 0;

/** An empty database and the address its owner connects with. It is dropped by `drop`. */
export async function createDatabase(): Promise<{ url: string; drop: () => Promise<void> }> {
  counter += 1;
  const name = `ai_quotes_test_${String(process.pid)}_${String(counter)}`;
  await asAdmin(async (client) => {
    const owner = await client.query("SELECT FROM pg_roles WHERE rolname = $1", [OWNER]);
    if (owner.rowCount === 0) await client.query(`CREATE ROLE ${OWNER} LOGIN CREATEROLE PASSWORD '${PASSWORD}'`);
    // A server used before already has the application role, made by someone else.
    const app = await client.query("SELECT FROM pg_roles WHERE rolname = 'ai_quotes_app'");
    if (app.rowCount !== 0) await client.query(`GRANT ai_quotes_app TO ${OWNER} WITH ADMIN OPTION`);
    await client.query(`CREATE DATABASE ${name} OWNER ${OWNER}`);
  });
  const url = new URL(adminUrl());
  url.username = OWNER;
  url.password = PASSWORD;
  url.pathname = `/${name}`;
  return {
    url: url.href,
    drop: () =>
      asAdmin(async (client) => {
        await client.query(`DROP DATABASE ${name} WITH (FORCE)`);
      }),
  };
}

/** A `Database` that removes itself when it is closed. */
export async function openFreshDatabase(): Promise<Database> {
  const { url, drop } = await createDatabase();
  // A connection that is closing can still hear that its database was dropped.
  const database = openPostgres({ connectionString: url, onError: () => undefined });
  return {
    transaction: (work) => database.transaction(work),
    close: async () => {
      await database.close();
      await drop();
    },
  };
}
