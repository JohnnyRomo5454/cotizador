import { PGlite, type Transaction } from "@electric-sql/pglite";
import type { Database } from "./database.ts";

/**
 * Opens PGlite. Works in the browser and on Node.
 *
 * @param dataDir `memory://`, `idb://name` in a browser, or a folder on Node.
 */
export async function openPglite(dataDir = "memory://"): Promise<Database> {
  const client = await PGlite.create(dataDir);

  /**
   * PGlite writes to IndexedDB after a standalone query but not after a
   * transaction commits, so without this a page reload loses committed data.
   * The flush holds the query lock so it never copies a half-applied statement.
   */
  const commit = async <T>(work: (tx: Transaction) => Promise<T>): Promise<T> => {
    const result = await client.transaction(work);
    await client.runExclusive(() => client.syncToFs());
    return result;
  };

  return {
    executeScript: (sql) =>
      commit(async (tx) => {
        await tx.exec(sql);
      }),
    transaction: (work) =>
      commit((tx) =>
        work({
          query: async (sql, params = []) => (await tx.query(sql, [...params])).rows,
        }),
      ),
    close: () => client.close(),
  };
}
