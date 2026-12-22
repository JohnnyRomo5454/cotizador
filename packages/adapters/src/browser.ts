import type { FileStorage } from "./files.ts";

const STORE = "files";

function done<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => {
      resolve(request.result);
    };
    request.onerror = () => {
      reject(request.error ?? new Error("File storage failed."));
    };
  });
}

/** Keeps files in this browser's IndexedDB, shared by its tabs. */
export async function browserFileStorage(name: string): Promise<FileStorage> {
  const opening = indexedDB.open(name, 1);
  opening.onupgradeneeded = () => {
    opening.result.createObjectStore(STORE);
  };
  const database = await done(opening);
  const run = <T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>) =>
    new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(STORE, mode);
      const request = work(transaction.objectStore(STORE));
      // A write counts only once its transaction commits.
      transaction.oncomplete = () => {
        resolve(request.result);
      };
      transaction.onabort = () => {
        reject(transaction.error ?? new Error("File storage failed."));
      };
    });
  return {
    put: async (key, bytes) => {
      await run("readwrite", (store) => store.put(bytes, key));
    },
    get: async (key) => {
      const bytes: unknown = await run("readonly", (store) => store.get(key));
      return bytes instanceof Uint8Array ? bytes : null;
    },
    delete: async (key) => {
      await run("readwrite", (store) => store.delete(key));
    },
  };
}
