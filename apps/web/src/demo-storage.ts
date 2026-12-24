/**
 * Where the demo keeps its data in this browser. Starting over moves to a new
 * name instead of erasing in place, so a tab that still has the old database
 * open cannot block it or write into the new one.
 */
import { z } from "zod";
import { readStored, writeStored } from "./preferences.ts";

const GENERATION_KEY = "ai-quotes.demo-generation";
const USED_KEY = "ai-quotes.demo-used";
const PROBE_TIMEOUT_MS = 5_000;
const DATABASE = "ai-quotes-demo";
const FILES = "ai-quotes-files";

/** Tabs tell each other on this channel that the demo started over. */
export const CONTROL_CHANNEL = "ai-quotes-demo-control";
/** The database worker tells the tabs on this channel that it could not open its data. */
export const failureChannel = (dataDir: string) => `ai-quotes-start:${dataDir}`;

const generation = () => readStored(GENERATION_KEY, z.int().min(0)) ?? 0;
const named = (base: string, number: number) => (number === 0 ? base : `${base}-${String(number)}`);

export interface DemoNames {
  readonly database: string;
  readonly files: string;
}

export function demoNames(number = generation()): DemoNames {
  return { database: named(DATABASE, number), files: named(FILES, number) };
}

/** Private windows and blocked storage make opening a database fail, or never answer. */
export async function canStore(): Promise<boolean> {
  try {
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open("ai-quotes-probe", 1);
      const timer = setTimeout(reject, PROBE_TIMEOUT_MS);
      request.onsuccess = () => {
        clearTimeout(timer);
        request.result.close();
        resolve();
      };
      request.onerror = () => {
        clearTimeout(timer);
        reject(new Error("Storage is not available."));
      };
    });
    return true;
  } catch {
    return false;
  }
}

/** PGlite stores `idb://name` as the IndexedDB database `/pglite/name`. */
const OLD = /^(\/pglite\/ai-quotes-demo|ai-quotes-files)(-\d+)?$/;

/** Removes what earlier generations left behind. */
export async function removeOldData(current: DemoNames): Promise<void> {
  // Not every browser can list its databases; the old ones then just stay.
  if (!("databases" in indexedDB)) return;
  const keep = new Set([`/pglite/${current.database}`, current.files]);
  for (const { name } of await indexedDB.databases()) {
    if (name !== undefined && OLD.test(name) && !keep.has(name)) indexedDB.deleteDatabase(name);
  }
}

/** From here on the sample data may have changes of the visitor. */
export const markDemoUsed = (): void => {
  writeStored(USED_KEY, true);
};

/** Nobody has entered yet, so the sample data can still be made in another language. */
export const isDemoUntouched = (): boolean => readStored(USED_KEY, z.boolean()) !== true;

/** Starts the demo over in every tab, from its sample data. */
export function resetDemo(): void {
  writeStored(GENERATION_KEY, generation() + 1);
  writeStored("ai-quotes.session", null);
  writeStored(USED_KEY, null);
  new BroadcastChannel(CONTROL_CHANNEL).postMessage("reset");
  location.hash = "/";
  location.reload();
}
