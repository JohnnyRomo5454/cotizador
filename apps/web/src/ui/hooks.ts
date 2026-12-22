import { useCallback, useEffect, useRef, useState } from "react";
import { codeOf } from "../api.ts";

export interface Resource<T> {
  readonly data: T | undefined;
  /** Code of the failure, when loading did not work. */
  readonly error: string | null;
  readonly loading: boolean;
  readonly reload: () => void;
}

/** Loads data again whenever `key` changes. Late answers for an old key are ignored. */
export function useResource<T>(key: string, load: () => Promise<T>): Resource<T> {
  const [state, setState] = useState<{ data?: T; error: string | null; loading: boolean }>({
    error: null,
    loading: true,
  });
  const [attempt, setAttempt] = useState(0);
  const latest = useRef(load);
  useEffect(() => {
    latest.current = load;
  });
  useEffect(() => {
    let current = true;
    setState((previous) => ({ ...previous, error: null, loading: true }));
    latest.current().then(
      (data) => {
        if (current) setState({ data, error: null, loading: false });
      },
      (error: unknown) => {
        if (current) setState({ error: codeOf(error), loading: false });
      },
    );
    return () => {
      current = false;
    };
  }, [key, attempt]);
  const reload = useCallback(() => {
    setAttempt((value) => value + 1);
  }, []);
  return { data: state.data, error: state.error, loading: state.loading, reload };
}

/** A value that follows `value` once it has stayed the same for a moment. */
export function useDebounced<T>(value: T, delayMs: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => {
      setSettled(value);
    }, delayMs);
    return () => {
      clearTimeout(timer);
    };
  }, [value, delayMs]);
  return settled;
}

/** Runs one action at a time, so a double click does not create two records. */
export function useAction(): {
  readonly busy: boolean;
  readonly error: string | null;
  readonly run: (action: () => Promise<void>) => void;
} {
  const [state, setState] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  const busy = useRef(false);
  const run = useCallback((action: () => Promise<void>) => {
    if (busy.current) return;
    busy.current = true;
    setState({ busy: true, error: null });
    action().then(
      () => {
        busy.current = false;
        setState({ busy: false, error: null });
      },
      (error: unknown) => {
        busy.current = false;
        setState({ busy: false, error: codeOf(error) });
      },
    );
  }, []);
  return { busy: state.busy, error: state.error, run };
}

/** A blob from the backend as a URL an image can show. */
export function useBlobUrl(key: string | null, load: () => Promise<Blob>): string | null {
  const [url, setUrl] = useState<string | null>(null);
  const latest = useRef(load);
  useEffect(() => {
    latest.current = load;
  });
  useEffect(() => {
    if (key === null) return;
    let current = true;
    let created: string | null = null;
    latest.current().then(
      (blob) => {
        if (!current) return;
        created = URL.createObjectURL(blob);
        setUrl(created);
      },
      () => {
        if (current) setUrl(null);
      },
    );
    return () => {
      current = false;
      setUrl(null);
      if (created !== null) URL.revokeObjectURL(created);
    };
  }, [key]);
  return url;
}

export interface Paged<T> extends Resource<{ readonly items: T[]; readonly total: number }> {
  readonly more: () => void;
}

/** A list that grows one page at a time, however long it is. `key` is what is being listed. */
export function usePages<T>(
  key: string,
  size: number,
  load: (page: { limit: number; offset: number }) => Promise<{ items: T[]; total: number }>,
): Paged<T> {
  const [shown, setShown] = useState({ key, pages: 1 });
  // Another search starts from its first page.
  const pages = shown.key === key ? shown.pages : 1;
  const resource = useResource(`${key}|${String(pages)}`, async () => {
    const loaded = await Promise.all(
      Array.from({ length: pages }, (_, page) => load({ limit: size, offset: page * size })),
    );
    return { items: loaded.flatMap((page) => page.items), total: loaded[0]?.total ?? 0 };
  });
  const more = useCallback(() => {
    setShown({ key, pages: pages + 1 });
  }, [key, pages]);
  return { ...resource, more };
}
