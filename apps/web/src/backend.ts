/**
 * The app talks to one backend: the demo that runs inside this browser, or the
 * server of a real install, which says so in the page it serves.
 */

/** Never contacted: the demo answers inside the page, and the server's address replaces it. */
export const ORIGIN = "https://ai-quotes.test";

export type Send = (request: Request) => Promise<Response>;

export interface Backend {
  readonly send: Send;
  /** Sample data that anyone may enter. */
  readonly demo: boolean;
  /** Signing in with an email and a password. */
  readonly password: boolean;
  /** The browser cannot store anything, so the demo lasts only until the page is closed. */
  readonly forgets: boolean;
}

/** `browser` is the demo: everything happens in this page. */
export type BackendKind = "browser" | "server";

export function backendKind(): BackendKind {
  return document.querySelector('meta[name="ai-quotes-backend"][content="server"]') === null ? "browser" : "server";
}

export async function startBackend(): Promise<Backend> {
  // Loaded only when needed: a real install never downloads the database.
  if (backendKind() === "browser") return (await import("./browser-backend.ts")).startBrowserBackend();
  return (await import("./server-backend.ts")).startServerBackend();
}
