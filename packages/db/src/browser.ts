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
 */
export async function openSharedPglite(databaseWorker: Worker, name: string): Promise<Database> {
  return fromPglite(await PGliteWorker.create(databaseWorker, { dataDir: `idb://${name}` }));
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
 */
export function serveSharedPglite(prepare: (database: Database) => Promise<void>): void {
  void worker({
    init: async (options) => {
      const database = new SavesOnCommit(options.dataDir ?? "memory://");
      await database.waitReady;
      await prepare(fromPglite(database));
      return database;
    },
  });
}
