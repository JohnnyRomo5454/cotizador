import { PGlite } from "@electric-sql/pglite";
import { PGliteWorker, worker } from "@electric-sql/pglite/worker";
import type { Database } from "./database.ts";
import { fromPglite } from "./pglite.ts";

/**
 * Opens a database stored in this browser and shared by all its tabs.
 *
 * One tab's worker owns PostgreSQL and the others send it their queries. When
 * that tab closes, another one takes over.
 * https://pglite.dev/docs/multi-tab-worker
 *
 * Errors that cross the worker keep their message but lose their PostgreSQL
 * code, so repositories never branch on error codes.
 *
 * @param databaseWorker a module worker whose script calls `serveSharedPglite`.
 * @param dataDir `idb://name`, or `memory://name` when the browser cannot store anything.
 */
export async function openSharedPglite(databaseWorker: Worker, dataDir: string): Promise<Database> {
  const database = await PGliteWorker.create(databaseWorker, { dataDir });
  // `create` returns before the owning worker has opened and prepared the data.
  await database.waitReady;
  return fromPglite(database);
}

/**
 * PGlite's worker copies the database to IndexedDB after every statement, which
 * takes about a tenth of a second each. `fromPglite` already saves once per
 * committed transaction, so the copies in between are skipped.
 */
class SavesOnCommit extends PGlite {
  override execProtocolStream(...[message, options]: Parameters<PGlite["execProtocolStream"]>) {
    return super.execProtocolStream(message, { ...options, syncToFs: false });
  }
}

/**
 * Entry point of the worker script.
 *
 * @param prepare runs before any tab is served, for migrations and sample
 * data. It talks to PostgreSQL directly, which is far quicker than from a tab.
 * @param onFailure told when the database cannot be opened or prepared. The
 * tabs that are waiting for it would otherwise wait for ever.
 */
export function serveSharedPglite(
  prepare: (database: Database) => Promise<void>,
  onFailure: (dataDir: string) => void = () => undefined,
): void {
  void worker({
    init: async (options) => {
      const dataDir = options.dataDir ?? "memory://";
      try {
        const database = new SavesOnCommit(dataDir);
        await database.waitReady;
        await prepare(fromPglite(database));
        return database;
      } catch (error) {
        onFailure(dataDir);
        throw error;
      }
    },
  });
}
