import { serve } from "@hono/node-server";

export { readConfig, type Config } from "./config.ts";

export interface RunningServer {
  readonly origin: string;
  close(): Promise<void>;
}

/** Serves a web-standard handler over HTTP. Port 0 picks a free port. */
export function startServer(
  handler: (request: Request) => Response | Promise<Response>,
  address: { readonly host: string; readonly port: number },
): Promise<RunningServer> {
  return new Promise((resolve, reject) => {
    const server = serve(
      { fetch: handler, hostname: address.host, port: address.port },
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
