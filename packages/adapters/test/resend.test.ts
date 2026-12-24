import { describe, expect, it } from "vitest";
import type { OutgoingMail } from "../src/index.ts";
import { resendMailer, type MailRefusedError } from "../src/resend.ts";
import fixtures from "./fixtures/resend.json" with { type: "json" };

const MAIL: OutgoingMail = {
  id: "00000000-0000-4000-8000-000000000001",
  to: "ana@example.test",
  fromName: "Maple Harbor Renovations",
  subject: "Your quote",
  text: "Hello",
};

function mailer(answer: { status: number; body: unknown }) {
  const calls: { url: string; init: RequestInit }[] = [];
  const made = resendMailer({
    apiKey: "test-key",
    from: "quotes@example.test",
    fetch: (url, init) => {
      calls.push({ url, init });
      return Promise.resolve(new Response(JSON.stringify(answer.body), { status: answer.status }));
    },
  });
  return { made, calls };
}

describe("email through Resend", () => {
  it("asks for one message, named after the company, that can be repeated safely", async () => {
    const { made, calls } = mailer(fixtures.accepted);
    await made.send(MAIL);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe("https://api.resend.com/emails");
    expect(calls[0]?.init.method).toBe("POST");
    expect(calls[0]?.init.headers).toEqual({
      authorization: "Bearer test-key",
      "content-type": "application/json",
      "idempotency-key": MAIL.id,
    });
    expect(JSON.parse(calls[0]?.init.body as string)).toEqual({
      from: "Maple Harbor Renovations <quotes@example.test>",
      to: ["ana@example.test"],
      subject: "Your quote",
      text: "Hello",
    });
    expect(calls[0]?.init.signal).toBeInstanceOf(AbortSignal);
  });

  it("does not let a company name change who the email is from", async () => {
    const { made, calls } = mailer(fixtures.accepted);
    await made.send({ ...MAIL, fromName: 'Eve <eve@evil.test>,\r\n"Bob"' });
    const { from } = JSON.parse(calls[0]?.init.body as string) as { from: string };
    expect(from).toBe("Eve eve evil.test Bob <quotes@example.test>");
  });

  it.each(["unverifiedDomain", "rateLimited"] as const)(
    "counts %s as not sent, without repeating what the service wrote",
    async (name) => {
      const answer = fixtures[name];
      const failure = await mailer(answer).made.send(MAIL).then(
        () => null,
        (error: unknown) => error as MailRefusedError,
      );
      expect(failure).toMatchObject({ status: answer.status, reason: answer.body.name });
      expect(failure?.message).not.toContain(answer.body.message);
    },
  );

  it("takes as sent the one that an earlier attempt already delivered", async () => {
    await expect(mailer(fixtures.repeatedWithOtherContent).made.send(MAIL)).resolves.toBeUndefined();
  });

  it("does not take an answer it does not understand as sent", async () => {
    await expect(mailer({ status: 200, body: { ok: true } }).made.send(MAIL)).rejects.toMatchObject({ reason: "unknown" });
    await expect(mailer({ status: 502, body: "<html>" }).made.send(MAIL)).rejects.toMatchObject({ status: 502 });
  });

  it("gives up on a service that does not answer", async () => {
    const slow = resendMailer({
      apiKey: "test-key",
      from: "quotes@example.test",
      timeoutMs: 20,
      fetch: (_url, init) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => {
            reject(new Error("aborted"));
          });
        }),
    });
    await expect(slow.send(MAIL)).rejects.toThrow("aborted");
  });
});
