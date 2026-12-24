import { readdir, readFile } from "node:fs/promises";
import { extname, join, relative, sep } from "node:path";
import { gzipSync } from "node:zlib";

const TYPES: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".wasm": "application/wasm",
  ".woff2": "font/woff2",
  ".data": "application/octet-stream",
};

/** Tells the app that its backend is this server and not the browser. */
const SERVER_MARK = '<meta name="ai-quotes-backend" content="server" />';
/** A technical page for the tests, not part of the product. */
const LEFT_OUT = new Set(["/backend-check.html"]);

interface WebFile {
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly type: string;
  compressed?: Uint8Array<ArrayBuffer>;
}

/**
 * Serves the built web app. The files are read once when the server starts, so
 * a request can only ever name one of them: there is no path to climb out of.
 */
export async function webFiles(folder: string): Promise<(request: Request) => Response | null> {
  const files = new Map<string, WebFile>();
  for (const entry of await readdir(folder, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    const name = `/${relative(folder, path).split(sep).join("/")}`;
    const type = TYPES[extname(name)];
    if (type === undefined || LEFT_OUT.has(name)) continue;
    let bytes = new Uint8Array(await readFile(path));
    if (name === "/index.html") {
      const page = new TextDecoder().decode(bytes).replace("</head>", `  ${SERVER_MARK}\n  </head>`);
      bytes = new TextEncoder().encode(page);
    }
    files.set(name, { bytes, type });
  }
  if (!files.has("/index.html")) throw new Error("The web app is not built. Run `npm run build` first.");

  return (request) => {
    if (request.method !== "GET" && request.method !== "HEAD") return null;
    const { pathname } = new URL(request.url);
    const name = pathname === "/" ? "/index.html" : pathname;
    const file = files.get(name);
    if (file === undefined) return null;
    const accepts = /\bgzip\b/.test(request.headers.get("accept-encoding") ?? "");
    if (accepts) file.compressed ??= new Uint8Array(gzipSync(file.bytes));
    const body = accepts ? (file.compressed ?? file.bytes) : file.bytes;
    return new Response(request.method === "HEAD" ? null : body, {
      headers: {
        "content-type": file.type,
        "content-length": String(body.byteLength),
        vary: "accept-encoding",
        ...(accepts ? { "content-encoding": "gzip" } : {}),
        // The names of the assets change with their contents; the page's does not.
        "cache-control": name === "/index.html" ? "no-cache" : "public, max-age=31536000, immutable",
      },
    });
  };
}
