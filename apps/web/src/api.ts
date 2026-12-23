import type { AssistantStatus, AssistantUsage, ErrorBody, ProposedDraft } from "@ai-quotes/api";
import type {
  Company,
  Customer,
  HistoryEntry,
  ImportPlan,
  Page,
  PriceItem,
  Quote,
  QuoteSummary,
  QuoteSummaryByStatus,
  User,
} from "@ai-quotes/db";
import type { CompanyInput, CustomerInput, DraftInput, Locale, PriceItemInput, QuoteStatus, Role } from "@ai-quotes/domain";
import { ORIGIN, type Send } from "./backend.ts";

/** How a value looks after travelling as JSON. */
export type Wire<T> = T extends Date
  ? string
  : T extends readonly (infer Item)[]
    ? Wire<Item>[]
    : T extends object
      ? { [Key in keyof T]: Wire<T[Key]> }
      : T;

/** Employees receive no costs or margin, so both are optional. */
export type QuoteView = Omit<Wire<Quote>, "lines" | "margin"> & {
  lines: (Omit<Wire<Quote>["lines"][number], "unitCostCents"> & { unitCostCents?: number | null })[];
};
export type PriceItemView = Omit<PriceItem, "unitCostCents"> & { unitCostCents?: number | null };
export type QuoteListItem = Wire<QuoteSummary>;
export interface AttachmentView {
  id: string;
  fileName: string;
  contentType: string;
  byteSize: number;
  createdAt: string;
}
export interface SignedIn {
  token: string;
  user: User;
}
type Readable = Extract<ImportPlan, { ok: true }>;
export type ImportPreview = Pick<Readable, "rows" | "counts" | "ignoredColumns">;

/** A request the backend refused. `code` is stable and the interface translates it. */
export class ApiFailure extends Error {
  readonly status: number;
  readonly code: string;
  readonly fields: NonNullable<ErrorBody["error"]["fields"]>;
  constructor(status: number, error: ErrorBody["error"]) {
    super(error.code);
    this.name = "ApiFailure";
    this.status = status;
    this.code = error.code;
    this.fields = error.fields ?? [];
  }
}

export function codeOf(error: unknown): string {
  return error instanceof ApiFailure ? error.code : "unknown";
}

interface ListQuery {
  readonly search?: string;
  readonly limit?: number;
  readonly offset?: number;
  readonly archived?: boolean;
  readonly status?: QuoteStatus | null;
}

function query(values: object): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined && value !== null && value !== "") params.set(key, String(value));
  }
  const text = params.toString();
  return text === "" ? "" : `?${text}`;
}

export type Api = ReturnType<typeof createApi>;

export function createApi(send: Send, token: () => string | null, onSignedOut: () => void) {
  const request = async (method: string, path: string, body?: BodyInit): Promise<Response> => {
    const current = token();
    const response = await send(
      new Request(`${ORIGIN}/api${path}`, {
        method,
        headers: current === null ? {} : { authorization: `Bearer ${current}` },
        ...(body === undefined ? {} : { body }),
      }),
    );
    if (response.ok) return response;
    const { error } = (await response.json()) as ErrorBody;
    if (response.status === 401) onSignedOut();
    throw new ApiFailure(response.status, error);
  };
  const get = async <T>(path: string) => (await (await request("GET", path)).json()) as T;
  const json = async <T>(method: string, path: string, body?: unknown) =>
    (await (await request(method, path, body === undefined ? undefined : JSON.stringify(body))).json()) as T;
  const bytes = async (path: string): Promise<Blob> => (await request("GET", path)).blob();
  const none = async (method: string, path: string, body?: BodyInit) => {
    await request(method, path, body);
  };

  return {
    signIn: (role: Role) => json<SignedIn>("POST", "/session/demo", { role }),
    session: () => get<{ user: User }>("/session"),
    signOut: () => none("DELETE", "/session"),

    company: async () => (await get<{ company: Company }>("/company")).company,
    saveCompany: async (revision: number, company: CompanyInput) =>
      (await json<{ company: Company }>("PUT", "/company", { revision, company })).company,
    logo: () => bytes("/company/logo"),
    saveLogo: (picture: Uint8Array<ArrayBuffer>) => none("PUT", "/company/logo", picture),
    removeLogo: () => none("DELETE", "/company/logo"),

    customers: (q: ListQuery) => get<Page<Customer>>(`/customers${query(q)}`),
    customer: async (id: string) => (await get<{ customer: Customer }>(`/customers/${id}`)).customer,
    createCustomer: async (input: Partial<CustomerInput> & { name: string }) =>
      (await json<{ customer: Customer }>("POST", "/customers", input)).customer,
    saveCustomer: (id: string, revision: number, customer: CustomerInput) =>
      json<{ customer: Customer }>("PUT", `/customers/${id}`, { revision, customer }),
    archiveCustomer: (id: string, revision: number, archived: boolean) =>
      json<{ customer: Customer }>("PUT", `/customers/${id}/archived`, { revision, archived }),

    priceItems: (q: ListQuery) => get<Page<PriceItemView>>(`/price-items${query(q)}`),
    createPriceItem: (input: PriceItemInput) => json<{ priceItem: PriceItemView }>("POST", "/price-items", input),
    savePriceItem: (id: string, revision: number, priceItem: PriceItemInput) =>
      json<{ priceItem: PriceItemView }>("PUT", `/price-items/${id}`, { revision, priceItem }),
    archivePriceItem: (id: string, revision: number, archived: boolean) =>
      json<{ priceItem: PriceItemView }>("PUT", `/price-items/${id}/archived`, { revision, archived }),
    previewImport: (csv: string) => json<ImportPreview>("POST", "/price-items/import/preview", { csv }),
    importPrices: (csv: string, skipErrors: boolean) =>
      json<{ counts: ImportPreview["counts"] }>("POST", "/price-items/import", { csv, skipErrors }),

    quotes: (q: ListQuery) => get<Page<QuoteListItem>>(`/quotes${query(q)}`),
    quoteSummary: async () => (await get<{ summary: QuoteSummaryByStatus }>("/quotes/summary")).summary,
    quote: async (id: string) => (await get<{ quote: QuoteView }>(`/quotes/${id}`)).quote,
    history: async (id: string) =>
      (await get<{ history: Wire<HistoryEntry>[] }>(`/quotes/${id}/history`)).history,
    createQuote: async (customerId: string, title: string) =>
      (await json<{ quote: QuoteView }>("POST", "/quotes", { customerId, title })).quote,
    saveDraft: async (id: string, revision: number, draft: DraftInput) =>
      (await json<{ quote: QuoteView }>("PUT", `/quotes/${id}/draft`, { revision, draft })).quote,
    duplicateQuote: async (id: string) =>
      (await json<{ quote: QuoteView }>("POST", `/quotes/${id}/duplicate`)).quote,
    reviseQuote: async (id: string, version: number) =>
      (await json<{ quote: QuoteView }>("POST", `/quotes/${id}/revise`, { version })).quote,

    assistant: async () => (await get<{ assistant: AssistantStatus }>("/assistant")).assistant,
    assistantUsage: () => get<Wire<AssistantUsage>>("/assistant/usage"),
    draftWithAssistant: (quoteId: string, request: { requestId: string; job: string; locale: Locale }) =>
      json<ProposedDraft>("POST", `/quotes/${quoteId}/assistant-draft`, request),

    photos: async (quoteId: string) =>
      (await get<{ attachments: AttachmentView[] }>(`/quotes/${quoteId}/attachments`)).attachments,
    photo: (quoteId: string, id: string) => bytes(`/quotes/${quoteId}/attachments/${id}`),
    addPhoto: (quoteId: string, id: string, name: string, picture: Uint8Array<ArrayBuffer>) =>
      none("PUT", `/quotes/${quoteId}/attachments/${id}${query({ name: name.slice(0, 200) })}`, picture),
    removePhoto: (quoteId: string, id: string) => none("DELETE", `/quotes/${quoteId}/attachments/${id}`),
  };
}
