import type { Company, Customer } from "@ai-quotes/db";
import { customerDocument, type CustomerDocument } from "@ai-quotes/domain";
import { useState } from "react";
import type { QuoteView } from "../api.ts";
import { useApp } from "../context.ts";
import { Editor } from "../editor/Editor.tsx";
import { Photos } from "../editor/Photos.tsx";
import { formatDateTime } from "../i18n/index.ts";
import { navigate } from "../router.ts";
import { ErrorNote, Loaded, PageHeader } from "../ui/components.tsx";
import { useAction, useBlobUrl, useResource } from "../ui/hooks.ts";
import { QuoteDocument } from "../ui/QuoteDocument.tsx";

export interface QuoteData {
  readonly quote: QuoteView;
  readonly company: Company;
  readonly customer: Customer;
}

export function Quote({ id }: { id: string }) {
  const { api, t } = useApp();
  // Loading again builds the screen again, from what the server has now.
  const [round, setRound] = useState(0);
  const data = useResource(`${id}|${String(round)}`, async () => {
    const [quote, company] = await Promise.all([api.quote(id), api.company()]);
    return { quote, company, customer: await api.customer(quote.customerId), round };
  });
  const reload = () => {
    setRound((value) => value + 1);
  };
  return (
    <>
      <p>
        <a href="#/">← {t.editor.back}</a>
      </p>
      <Loaded resource={data}>
        {(loaded) =>
          loaded.round !== round || loaded.quote.id !== id ? null : loaded.quote.status === "draft" ? (
            <Editor key={round} data={loaded} onReload={reload} />
          ) : (
            <SentQuote key={round} data={loaded} onReload={reload} />
          )
        }
      </Loaded>
    </>
  );
}

/** `version` changes when another picture was just uploaded. */
export function useLogo(company: Company, version = 0): string | null {
  const { api } = useApp();
  return useBlobUrl(company.logoType === null ? null : `logo-${String(version)}`, () => api.logo());
}

export function QuoteHeading({ quote }: { quote: QuoteView }) {
  const { t } = useApp();
  return (
    <p className="meta">
      <span className={`badge ${quote.status}`}>{t.status[quote.status]}</span>
      <span>{t.editor.version(quote.version)}</span>
    </p>
  );
}

export function DuplicateButton({ id }: { id: string }) {
  const { api, t } = useApp();
  const { busy, error, run } = useAction();
  return (
    <>
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          run(async () => {
            const copy = await api.duplicateQuote(id);
            navigate(`/quotes/${copy.id}`);
          });
        }}
      >
        {t.editor.duplicate}
      </button>
      <ErrorNote code={error} />
    </>
  );
}

/** A quote that left the draft state: read it, copy it or start a new version. */
function SentQuote({ data, onReload }: { data: QuoteData; onReload: () => void }) {
  const { api, t, locale } = useApp();
  const { quote, company, customer } = data;
  const logo = useLogo(company);
  const history = useResource(quote.id, () => api.history(quote.id));
  const revise = useAction();
  // What was sent is shown as it was sent, even if the customer was renamed since.
  const parties = quote.sentParties;
  const document: CustomerDocument = customerDocument({
    ...quote,
    companyName: parties?.companyName ?? company.name,
    customerName: parties?.customerName ?? customer.name,
    customerAddress: parties?.customerAddress ?? customer.address,
  });
  return (
    <>
      <PageHeader title={t.editor.heading(quote.number)} />
      <QuoteHeading quote={quote} />
      <p className="notice">{t.editor.readOnly}</p>
      <div className="actions">
        {(quote.status === "sent" || quote.status === "viewed") && (
          <button
            type="button"
            className="primary"
            disabled={revise.busy}
            onClick={() => {
              revise.run(async () => {
                await api.reviseQuote(quote.id, quote.version);
                onReload();
              });
            }}
          >
            {t.editor.revise}
          </button>
        )}
        <DuplicateButton id={quote.id} />
      </div>
      <ErrorNote code={revise.error} />
      <section className="card">
        <QuoteDocument quote={document} locale={company.locale} logoUrl={logo} />
      </section>
      <Photos quoteId={quote.id} readOnly />
      <section className="card">
        <h2>{t.editor.history}</h2>
        <Loaded resource={history}>
          {(entries) => (
            <ol className="history">
              {entries.map((entry, index) => (
                <li key={index}>
                  <strong>{t.editor.events[entry.type]}</strong>
                  <span className="hint">
                    {t.editor.version(entry.version)} · {formatDateTime(entry.occurredAt, locale)}
                    {entry.userName !== null && ` · ${t.editor.by(entry.userName)}`}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </Loaded>
      </section>
    </>
  );
}
