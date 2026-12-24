/**
 * Serves the built demo the way GitHub Pages does: plain files under the
 * project's path, compressed. It can also be as slow as a phone on a bad day.
 */
import { createServer } from "node:http";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import { gzipSync } from "node:zlib";

const DIST = fileURLToPath(new URL("../apps/web/dist", import.meta.url));
export const PREFIX = "/ai-quotes/";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".wasm": "application/wasm",
  ".woff2": "font/woff2",
};

export interface SlowNetwork {
  /** Added before each answer starts. */
  readonly latencyMs: number;
  /** Shared by every answer in flight, as one phone connection is. */
  readonly bytesPerSecond: number;
}

export interface Served {
  readonly url: string;
  /** Bytes of the bodies sent so far. */
  readonly sent: () => number;
  /** What one file weighs on the wire. */
  readonly weightOf: (name: string) => number;
  /** Every path that was asked for. */
  readonly paths: readonly string[];
  readonly close: () => Promise<void>;
}

const CHUNK = 16 * 1024;

function files(folder: string, under = ""): [string, Buffer][] {
  return readdirSync(join(folder, under)).flatMap((name): [string, Buffer][] => {
    const path = under === "" ? name : `${under}/${name}`;
    if (statSync(join(folder, path)).isDirectory()) return files(folder, path);
    return [[path, gzipSync(readFileSync(join(folder, path)))]];
  });
}

export async function serveStatic(network?: SlowNetwork): Promise<Served> {
  const content = new Map(files(DIST));
  const paths: string[] = [];
  let sent = 0;
  let freeAt = 0;

  const server = createServer((request, response) => {
    void (async () => {
      const { pathname } = new URL(request.url ?? "/", "http://localhost");
      paths.push(pathname);
      const name = pathname.startsWith(PREFIX) ? pathname.slice(PREFIX.length) || "index.html" : null;
      const body = name === null ? undefined : content.get(name);
      if (network !== undefined) await sleep(network.latencyMs);
      if (name === null || body === undefined) {
        response.writeHead(404).end("Not found");
        return;
      }
      response.writeHead(200, {
        "content-type": TYPES[extname(name)] ?? "application/octet-stream",
        "content-encoding": "gzip",
        "content-length": body.length,
      });
      for (let at = 0; at < body.length; at += CHUNK) {
        const chunk = body.subarray(at, at + CHUNK);
        if (network !== undefined) {
          freeAt = Math.max(Date.now(), freeAt) + (chunk.length / network.bytesPerSecond) * 1000;
          await sleep(freeAt - Date.now());
        }
        if (response.destroyed) return;
        response.write(chunk);
        sent += chunk.length;
      }
      response.end();
    })();
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("The server has no port.");
  return {
    url: `http://127.0.0.1:${String(address.port)}${PREFIX}`,
    sent: () => sent,
    weightOf: (name) => {
      const body = content.get(name);
      if (body === undefined) throw new Error(`There is no file ${name}.`);
      return body.length;
    },
    paths,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => {
          resolve();
        });
      }),
  };
}
