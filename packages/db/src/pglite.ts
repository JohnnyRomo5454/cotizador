import { PGlite, type PGliteInterface, type Transaction } from "@electric-sql/pglite";
import type { Database } from "./database.ts";

/**
 * Opens a private PGlite instance.
 *
 * In a browser this is only safe for `memory://`: two tabs with their own
 * instance over the same `idb://` folder overwrite each other. Use
 * `openSharedPglite` there.
 *
 * @param dataDir `memory://` or, on Node, a folder.
 */
export async function openPglite(dataDir = "memory://"): Promise<Database> {
  return fromPglite(await PGlite.create(dataDir));
}

/** `syncToFs` exists on both PGlite clients but not on their shared interface. */
type StoredPglite = PGliteInterface & { syncToFs(): Promise<void> };

export function fromPglite(client: StoredPglite): Database {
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
    transaction: (work) =>
      commit((tx) =>
        work({
          query: async (sql, params = []) => (await tx.query(sql, [...params])).rows,
          executeScript: async (sql) => {
            await tx.exec(sql);
          },
        }),
      ),
    close: () => client.close(),
  };
}
