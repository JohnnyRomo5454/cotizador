export interface Backend {
  readonly origin: string;
  readonly send: (request: Request) => Promise<Response>;
}

export interface CheckResult {
  readonly name: string;
  readonly passed: boolean;
}

/**
 * Exercises the API of two companies, using HTTP semantics only.
 *
 * The same function runs inside a browser tab, in-process on Node and against
 * a real Node server, which is how we know the backend behaves the same in all three.
 */
export async function runBackendCheck(first: Backend, second: Backend): Promise<CheckResult[]> {
  const call = async (backend: Backend, path: string, token: string | null, body?: unknown, method = "POST") => {
    const headers = new Headers({ "content-type": "application/json" });
    if (token !== null) headers.set("authorization", `Bearer ${token}`);
    const response = await backend.send(
      new Request(`${backend.origin}/api/${path}`, {
        headers,
        ...(body === undefined ? {} : { method, body: JSON.stringify(body) }),
      }),
    );
    const json = (await response.json()) as Record<string, unknown>;
    return { status: response.status, json, text: JSON.stringify(json) };
  };
  const signIn = async (backend: Backend, role: string) =>
    String((await call(backend, "session/demo", null, { role })).json["token"]);

  const owner = await signIn(first, "owner");
  const employee = await signIn(first, "employee");
  const otherOwner = await signIn(second, "owner");

  const created = await call(first, "customers", employee, { name: "Íñigo Check" });
  const { id } = created.json["customer"] as { id: string };
  const own = await call(first, `customers/${id}`, owner);
  const foreign = await call(second, `customers/${id}`, otherOwner);
  const price = { name: "Not allowed", unit: "each", unitPriceCents: 1 };
  const forbidden = await call(first, "price-items", employee, price);
  const anonymous = await call(first, "quotes", null);
  const invalid = await call(first, "customers", owner, { name: "  " });
  const quotes = await call(first, "quotes?status=accepted", owner);

  const customer = await call(first, "customers", owner, { name: "Link Check" });
  const { id: customerId } = customer.json["customer"] as { id: string };
  const started = await call(first, "quotes", owner, { customerId, title: "Link Check" });
  const { id: quoteId } = started.json["quote"] as { id: string };
  const line = { id: crypto.randomUUID(), description: "Work", unit: "each", quantityThousandths: 1000, unitPriceCents: 100 };
  const draft = {
    customerId, title: "Link Check", notes: "", privateNotes: "", validityDays: 30, discount: null, taxes: [], deposit: null, lines: [line],
  };
  await call(first, `quotes/${quoteId}/draft`, owner, { revision: 1, draft }, "PUT");
  const sent = await call(first, `quotes/${quoteId}/send`, owner, { version: 1, revision: 2, email: false, remind: false });
  const link = String(sent.json["url"]).split("/q/")[1] ?? "";
  const acceptance = { chosenLineIds: [], signerName: "Íñigo Check", signature: null };
  const tampered = await call(first, "public/quote/accept", link, { ...acceptance, totalCents: 1 });
  const accepted = await call(first, "public/quote/accept", link, { ...acceptance, totalCents: 100 });
  const guessed = await call(first, "public/quote", `${link.slice(0, -4)}0000`);

  return [
    { name: "Signs in and saves records", passed: created.status === 201 },
    {
      name: "Each company sees only its own records",
      passed: own.text.includes("Íñigo Check") && foreign.status === 404,
    },
    { name: "Employees cannot change prices", passed: forbidden.status === 403 },
    { name: "Requests without a session are refused", passed: anonymous.status === 401 },
    { name: "Invalid input is refused", passed: invalid.status === 400 },
    {
      name: "A customer accepts by link, at the real total",
      passed: tampered.status === 409 && accepted.status === 200 && accepted.text.includes('"accepted"'),
    },
    { name: "A guessed link opens nothing", passed: guessed.status === 404 },
    { name: "Sample quotes are ready", passed: Number(quotes.json["total"]) >= 3 },
  ];
}
