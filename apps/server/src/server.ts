import { serve, type Http2Bindings, type HttpBindings } from "@hono/node-server";

export { ConfigError, readConfig, type Config } from "./config.ts";

export interface RunningServer {
  readonly origin: string;
  close(): Promise<void>;
}

interface Address {
  readonly host: string;
  readonly port: number;
  /** Where a proxy in front writes the address of the caller. Anyone could write it without one. */
  readonly addressHeader?: string | null;
}

/** Serves a web-standard handler over HTTP. Port 0 picks a free port. */
export function startServer(
  handler: (request: Request, clientAddress: string) => Response | Promise<Response>,
  address: Address,
): Promise<RunningServer> {
  return new Promise((resolve, reject) => {
    const addressOf = (request: Request, connected: string | undefined): string => {
      const header = address.addressHeader ?? null;
      // Each proxy adds what it saw at the end, so only the last one is not up to the caller.
      const reported = header === null ? undefined : request.headers.get(header)?.split(",").at(-1)?.trim();
      return reported === undefined || reported === "" ? (connected ?? "unknown") : reported;
    };
    const server = serve(
      {
        fetch: (request: Request, env: HttpBindings | Http2Bindings) => handler(request, addressOf(request, env.incoming.socket.remoteAddress)),
        hostname: address.host,
        port: address.port,
        // A caller that sends its request a little at a time does not hold a connection for ever.
        serverOptions: { headersTimeout: 20_000, requestTimeout: 120_000 },
      },
      (info) => {
        const host = info.family === "IPv6" ? `[${info.address}]` : info.address;
        resolve({
          origin: `http://${host}:${String(info.port)}`,
          close: () =>
            new Promise((done, fail) => {
              server.close((error) => {
                if (error) fail(error);
                else done();
              });
            }),
        });
      },
    );
    server.once("error", reject);
  });
}
