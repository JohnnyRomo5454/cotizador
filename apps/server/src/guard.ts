/** What every answer of a real install carries, and how often one caller may ask. */

const CONTENT_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  // Photos and logos are shown from memory, and the icon is written in the page.
  "img-src 'self' data: blob:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

export function withSecurityHeaders(response: Response, https: boolean): Response {
  const headers = new Headers(response.headers);
  headers.set("content-security-policy", CONTENT_POLICY);
  headers.set("x-content-type-options", "nosniff");
  headers.set("x-frame-options", "DENY");
  headers.set("referrer-policy", "no-referrer");
  headers.set("cross-origin-opener-policy", "same-origin");
  headers.set("cross-origin-resource-policy", "same-origin");
  // Dictation uses the microphone; nothing uses the rest.
  headers.set("permissions-policy", "camera=(), geolocation=(), payment=(), microphone=(self)");
  // Only said over HTTPS, or a try on plain HTTP would lock the browser out.
  if (https) headers.set("strict-transport-security", "max-age=31536000");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

const WINDOW_MS = 60_000;
/** Addresses remembered at once, so that nobody can fill the memory. */
const MAX_ADDRESSES = 10_000;

/** Counts requests by address, one minute at a time. Each running server counts on its own. */
export function requestLimit(perMinute: number, now: () => Date): (address: string) => boolean {
  const seen = new Map<string, number>();
  let minute = 0;
  return (address) => {
    const current = Math.floor(now().getTime() / WINDOW_MS);
    if (current !== minute) {
      minute = current;
      seen.clear();
    }
    const count = (seen.get(address) ?? 0) + 1;
    const [oldest] = seen.keys();
    if (!seen.has(address) && seen.size >= MAX_ADDRESSES && oldest !== undefined) seen.delete(oldest);
    seen.set(address, count);
    return count <= perMinute;
  };
}
