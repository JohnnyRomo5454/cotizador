import pg from "pg";
import type { Database } from "./database.ts";

/** A statement or a waiting transaction that takes longer than this is stopped. */
const STATEMENT_TIMEOUT_MS = 30_000;
const CONNECT_TIMEOUT_MS = 10_000;

export interface PostgresOptions {
  readonly connectionString: string;
  /** Connections at once. */
  readonly max?: number;
  /** A connection that broke while nobody was using it. The pool replaces it. */
  readonly onError: (error: unknown) => void;
}

/**
 * Opens a database on a PostgreSQL server, version 16 or later.
 * https://node-postgres.com/apis/pool
 */
export function openPostgres({ connectionString, max = 10, onError }: PostgresOptions): Database {
  const pool = new pg.Pool({
    connectionString,
    max,
    connectionTimeoutMillis: CONNECT_TIMEOUT_MS,
    statement_timeout: STATEMENT_TIMEOUT_MS,
    idle_in_transaction_session_timeout: STATEMENT_TIMEOUT_MS,
  });
  // Without a listener, a connection dropped by the server would end the process.
  pool.on("error", onError);

  return {
    // A transaction stays on one connection. https://node-postgres.com/features/transactions
    transaction: async (work) => {
      const client = await pool.connect();
      let broken = false;
      try {
        await client.query("BEGIN");
        const result = await work({
          query: async (sql, params = []) => (await client.query<Record<string, unknown>>(sql, [...params])).rows,
          // Without parameters, one call may hold several statements.
          executeScript: async (sql) => {
            await client.query(sql);
          },
        });
        // PostgreSQL answers COMMIT with ROLLBACK when a statement had failed.
        const { command } = await client.query("COMMIT");
        if (command !== "COMMIT") throw new Error("The transaction was not saved.");
        return result;
      } catch (error) {
        await client.query("ROLLBACK").catch(() => {
          broken = true;
        });
        throw error;
      } finally {
        client.release(broken);
      }
    },
    close: () => pool.end(),
  };
}
