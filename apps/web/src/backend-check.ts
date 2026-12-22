export type SendRequest = (request: Request) => Promise<Response>;

export interface CheckResult {
  readonly name: string;
  readonly passed: boolean;
}

export interface CheckOptions {
  readonly send: SendRequest;
  readonly origin: string;
  readonly tenantHeader: string;
  readonly newId: () => string;
}

/**
 * Exercises the API as two companies, using HTTP semantics only.
 *
 * The same function runs inside a browser tab, in-process on Node and against
 * a real Node server, which is how we know the backend behaves the same in all three.
 */
export async function runBackendCheck(options: CheckOptions): Promise<CheckResult[]> {
  const { send, origin, tenantHeader, newId } = options;
  const companyA = newId();
  const companyB = newId();

  const call = async (tenant: string | null, method: string, body?: unknown) => {
    const headers = new Headers({ "content-type": "application/json" });
    if (tenant !== null) headers.set(tenantHeader, tenant);
    const response = await send(
      new Request(`${origin}/api/customers`, {
        method,
        headers,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );
    return { status: response.status, text: await response.text() };
  };

  const createdA = await call(companyA, "POST", { name: "Ana Núñez" });
  const createdB = await call(companyB, "POST", { name: "Bob Tester" });
  const listA = await call(companyA, "GET");
  const listB = await call(companyB, "GET");
  const anonymous = await call(null, "GET");
  const invalid = await call(companyA, "POST", { name: "  " });

  return [
    { name: "Saves records", passed: createdA.status === 201 && createdB.status === 201 },
    {
      name: "Each company sees only its own records",
      passed:
        listA.text.includes("Ana Núñez") &&
        !listA.text.includes("Bob Tester") &&
        listB.text.includes("Bob Tester") &&
        !listB.text.includes("Ana Núñez"),
    },
    { name: "Requests without a company are refused", passed: anonymous.status === 401 },
    { name: "Invalid input is refused", passed: invalid.status === 400 },
  ];
}
