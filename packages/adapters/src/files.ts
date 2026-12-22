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
