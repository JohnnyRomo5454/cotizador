import { z } from "zod";
import { ORIGIN, type Backend, type Send } from "./backend.ts";

const optionsSchema = z.object({ demo: z.boolean(), password: z.boolean() });

/** Sends the app's requests to the server that served the page. */
function sendTo(base: URL): Send {
  return async (request) => {
    const { pathname, search } = new URL(request.url);
    // Read whole: a streamed body needs a newer kind of connection than some servers have.
    const body = request.method === "GET" || request.method === "HEAD" ? null : await request.arrayBuffer();
    try {
      return await fetch(new URL(`.${pathname}${search}`, base), {
        method: request.method,
        headers: request.headers,
        body,
        cache: "no-store",
      });
    } catch {
      return Response.json({ error: { code: "unreachable", message: "The server cannot be reached." } }, { status: 503 });
    }
  };
}

export async function startServerBackend(): Promise<Backend> {
  const send = sendTo(new URL(".", location.href));
  const response = await send(new Request(`${ORIGIN}/api/session/options`));
  return { ...optionsSchema.parse(await response.json()), send, forgets: false };
}
