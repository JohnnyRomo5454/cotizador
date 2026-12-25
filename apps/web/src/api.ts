import type { AssistantStatus, AssistantUsage, ErrorBody, ProposedDraft, PublicQuoteState } from "@ai-quotes/api";
import type {
  Company,
  Customer,
  HistoryEntry,
  ImportPlan,
  MailCopy,
  MailStatus,
  Page,
  PriceItem,
  Question,
  Quote,
  QuoteSummary,
  QuoteSummaryByStatus,
  User,
} from "@ai-quotes/db";
import type {
  AcceptanceInput,
  CompanyInput,
  CustomerDocument,
  CustomerInput,
  DraftInput,
  Locale,
  PriceItemInput,
  QuoteStatus,
  Role,
  Signature,
} from "@ai-quotes/domain";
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
export type QuoteView = Omit<Wire<Quote>, "lines" | "margin" | "sentParties" | "acceptance"> & {
  acceptance: (Omit<Wire<Quote>["acceptance"] & object, "signature"> & { signature: Signature | null }) | null;
  sentParties: (Omit<Wire<Quote>["sentParties"] & object, "logo"> & { logoType: string | null }) | null;
  lines: (Omit<Wire<Quote>["lines"][number], "unitCostCents"> & { unitCostCents?: number | null })[];
};
export type CompanyView = Omit<Company, "logo"> & { logoType: string | null };
export type QuestionView = Wire<Question>;
export interface Sending {
  openLinks: number;
  mail: Wire<MailStatus>[];
  /** `demo` keeps the emails in the demo mailbox and sends nothing. */
  email: "off" | "demo" | "on";
}
/** Everything the customer's page knows. */
export interface PublicQuote {
  state: PublicQuoteState;
  document: CustomerDocument;
  fingerprint: string;
  timeZone: string;
  hasLogo: boolean;
  acceptance: { signerName: string | null; signature: Signature | null; acceptedAt: string } | null;
  questions: Omit<QuestionView, "version">[];
}
export type PriceItemView = Omit<PriceItem, "unitCostCents"> & { unitCostCents?: number | null };
export type QuoteListItem = Wire<QuoteSummary>;
export interface AttachmentView {
  id: string;
  fileName: string;
  contentType: string;
  byteSize: number;
  createdAt: string;
}
/** Who is in, and what every screen needs to know of their company. */
export interface Identity {
  user: User;
  company: Pick<Company, "name" | "currency">;
}
export interface SignedIn extends Identity {
  token: string;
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

function createClient(send: Send, token: () => string | null, onSignedOut: () => void) {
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
  return { request, get, json, bytes, none };
}

export type CustomerApi = ReturnType<typeof createCustomerApi>;

/** What the holder of a link can do. It never uses the session of the contractor. */
export function createCustomerApi(send: Send, token: string) {
  const { request, get, json, bytes, none } = createClient(send, () => token, () => undefined);
  const answer = async (path: string, body: unknown) =>
    (await json<{ quote: PublicQuote }>("POST", `/public/quote/${path}`, body)).quote;
  return {
    quote: async () => (await get<{ quote: PublicQuote }>("/public/quote")).quote,
    logo: () => bytes("/public/quote/logo"),
    pdf: async (chosenLineIds: string[]) =>
      (await request("POST", "/public/quote/pdf", JSON.stringify({ chosenLineIds }))).blob(),
    viewed: () => none("POST", "/public/quote/view"),
    total: async (chosenLineIds: string[]) =>
      (await json<{ document: CustomerDocument }>("POST", "/public/quote/total", { chosenLineIds })).document,
    accept: (input: AcceptanceInput) => answer("accept", input),
    decline: (reason: string) => answer("decline", { reason }),
    ask: (id: string, text: string) => answer("questions", { id, text }),
  };
}

export type Api = ReturnType<typeof createApi>;

export function createApi(send: Send, token: () => string | null, onSignedOut: () => void) {
  const { get, json, bytes, none } = createClient(send, token, onSignedOut);
  return {
    signIn: (role: Role) => json<SignedIn>("POST", "/session/demo", { role }),
    signInWithPassword: (email: string, password: string) => json<SignedIn>("POST", "/session", { email, password }),
    changePassword: (current: string, next: string) => json<SignedIn>("PUT", "/session/password", { current, next }),
    session: () => get<Identity>("/session"),
    signOut: () => none("DELETE", "/session"),

    company: async () => (await get<{ company: CompanyView }>("/company")).company,
    saveCompany: async (revision: number, company: CompanyInput) =>
      (await json<{ company: CompanyView }>("PUT", "/company", { revision, company })).company,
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

    sendQuote: (id: string, body: { version: number; revision: number; email: boolean; remind: boolean }) =>
      json<{ quote: QuoteView; url: string | null }>("POST", `/quotes/${id}/send`, body),
    sending: (id: string) => get<Sending>(`/quotes/${id}/sending`),
    createLink: async (id: string) => (await json<{ url: string }>("POST", `/quotes/${id}/links`)).url,
    revokeLinks: (id: string) => none("DELETE", `/quotes/${id}/links`),
    questions: async (id: string) => (await get<{ questions: QuestionView[] }>(`/quotes/${id}/questions`)).questions,
    answerQuestion: (id: string, questionId: string, answer: string) =>
      json<{ question: QuestionView }>("POST", `/quotes/${id}/questions/${questionId}/answer`, { answer }),
    versionPdf: (id: string, version: number) => bytes(`/quotes/${id}/versions/${String(version)}/pdf`),
    versionLogo: (id: string, version: number) => bytes(`/quotes/${id}/versions/${String(version)}/logo`),
    mailbox: async () => (await get<{ mail: Wire<MailCopy>[] }>("/mailbox")).mail,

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
