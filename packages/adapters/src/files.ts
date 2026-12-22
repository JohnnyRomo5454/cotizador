/** Where the bytes of photos and logos live. The database only records that they exist. */
export interface FileStorage {
  put(key: string, bytes: Uint8Array): Promise<void>;
  /** `null` when there is no file with that key. */
  get(key: string): Promise<Uint8Array | null>;
  /** Removing a file that is not there is not an error. */
  delete(key: string): Promise<void>;
}

/** Keeps files in memory. For tests and for trying the server without a disk. */
export function memoryFileStorage(): FileStorage {
  const files = new Map<string, Uint8Array>();
  return {
    put: (key, bytes) => {
      files.set(key, bytes.slice());
      return Promise.resolve();
    },
    get: (key) => Promise.resolve(files.get(key)?.slice() ?? null),
    delete: (key) => {
      files.delete(key);
      return Promise.resolve();
    },
  };
}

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
