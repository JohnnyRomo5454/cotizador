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
  const call = async (backend: Backend, path: string, token: string | null, body?: unknown) => {
    const headers = new Headers({ "content-type": "application/json" });
    if (token !== null) headers.set("authorization", `Bearer ${token}`);
    const response = await backend.send(
      new Request(`${backend.origin}/api/${path}`, {
        headers,
        ...(body === undefined ? {} : { method: "POST", body: JSON.stringify(body) }),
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

  return [
    { name: "Signs in and saves records", passed: created.status === 201 },
    {
      name: "Each company sees only its own records",
      passed: own.text.includes("Íñigo Check") && foreign.status === 404,
    },
    { name: "Employees cannot change prices", passed: forbidden.status === 403 },
    { name: "Requests without a session are refused", passed: anonymous.status === 401 },
    { name: "Invalid input is refused", passed: invalid.status === 400 },
    { name: "Sample quotes are ready", passed: quotes.json["total"] === 3 },
  ];
}
