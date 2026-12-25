import { customerDocument, formatCalendarDate } from "@ai-quotes/domain";
import { useState } from "react";
import type { QuestionView, QuoteView } from "../api.ts";
import { useApp } from "../context.ts";
import { Photos } from "../editor/Photos.tsx";
import { formatDateTime } from "../i18n/index.ts";
import { ErrorNote, Loaded, PageHeader, TextAreaField } from "../ui/components.tsx";
import { saveFile } from "../ui/download.ts";
import { useAction, useBlobUrl, useResource, type Resource } from "../ui/hooks.ts";
import { QuoteDocument } from "../ui/QuoteDocument.tsx";
import { SignatureImage } from "../ui/Signature.tsx";
import { DuplicateButton, QuoteHeading, type QuoteData } from "./Quote.tsx";

interface Props {
  readonly data: QuoteData;
  /** The link just made by sending it. */
  readonly freshLink: string | null;
  readonly onReload: () => void;
}

/** A quote that left the draft state: what the customer has, and what they answered. */
export function SentQuote({ data, freshLink, onReload }: Props) {
  const { api, t, user } = useApp();
  const { quote, company, customer } = data;
  const parties = quote.sentParties;
  const logo = useBlobUrl((parties?.logoType ?? null) === null ? null : "logo", () => api.versionLogo(quote.id, quote.version));
  const history = useResource(quote.id, () => api.history(quote.id));
  const questions = useResource(quote.id, () => api.questions(quote.id));
  const revise = useAction();
  // What was sent is shown as it was sent, even if the customer was renamed since.
  const document = customerDocument(
    {
      ...quote,
      currency: parties?.currency ?? company.currency,
      companyName: parties?.companyName ?? company.name,
      customerName: parties?.customerName ?? customer.name,
      customerAddress: parties?.customerAddress ?? customer.address,
      sentOn: null,
    },
    quote.acceptance?.chosenLineIds ?? [],
  );
  const declined = history.data?.findLast((entry) => entry.type === "declined")?.note ?? null;
  return (
    <>
      <PageHeader title={t.editor.heading(quote.number)} />
      <QuoteHeading quote={quote} />
      {freshLink !== null && (
        <p className="notice ok" role="status">
          {t.sending.sent}
        </p>
      )}
      <Acceptance quote={quote} />
      {quote.status === "declined" && declined !== null && (
        <div className="notice danger">
          <p>
            <strong>{t.sending.declinedBecause}</strong>
          </p>
          <p className="pre">{declined}</p>
        </div>
      )}
      <p className="notice">{t.editor.readOnly}</p>
      <div className="actions">
        {(quote.status === "sent" || quote.status === "viewed") && (
          <button
            type="button"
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
        <PdfButton quote={quote} version={quote.version} label={t.sending.download} />
      </div>
      <ErrorNote code={revise.error} />
      {user.role === "owner" && <Links quote={quote} freshLink={freshLink} onChanged={history.reload} />}
      <Questions quoteId={quote.id} questions={questions} onAnswered={history.reload} />
      <section className="card">
        <QuoteDocument quote={document} logoUrl={logo} headingLevel={2} isAccepted={quote.acceptance !== null} />
      </section>
      <Photos quoteId={quote.id} readOnly />
      <History quote={quote} history={history} />
    </>
  );
}

function PdfButton({ quote, version, label }: { quote: QuoteView; version: number; label: string }) {
  const { api } = useApp();
  const { busy, error, run } = useAction();
  return (
    <>
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          run(async () => {
            saveFile(await api.versionPdf(quote.id, version), `quote-${String(quote.number)}-v${String(version)}.pdf`);
          });
        }}
      >
        {label}
      </button>
      <ErrorNote code={error} />
    </>
  );
}

function Acceptance({ quote }: { quote: QuoteView }) {
  const { t, locale } = useApp();
  if (quote.acceptance === null) return null;
  const { signerName, signature, acceptedAt } = quote.acceptance;
  return (
    <section className="notice ok">
      <p>
        <strong>
          {t.sending.acceptedOn(formatDateTime(acceptedAt, locale))}
          {signerName !== null && ` · ${signerName}`}
        </strong>
      </p>
      {signature !== null && <SignatureImage signature={signature} label={t.sending.signature} />}
    </section>
  );
}

function Links({ quote, freshLink, onChanged }: { quote: QuoteView; freshLink: string | null; onChanged: () => void }) {
  const { api, t, locale, local } = useApp();
  const s = t.sending;
  const sending = useResource(quote.id, () => api.sending(quote.id));
  const [url, setUrl] = useState(freshLink);
  const [copied, setCopied] = useState(false);
  const [revoked, setRevoked] = useState(false);
  const { busy, error, run } = useAction();
  const create = () => {
    run(async () => {
      setUrl(await api.createLink(quote.id));
      setCopied(false);
      setRevoked(false);
      sending.reload();
    });
  };
  return (
    <section className="card">
      <h2>{s.linkTitle}</h2>
      {url !== null && (
        <>
          <div className="field">
            <label htmlFor="customer-link">{s.link}</label>
            <input
              id="customer-link"
              readOnly
              value={url}
              onFocus={(event) => {
                event.target.select();
              }}
            />
            <p className="hint">{s.linkOnce}</p>
          </div>
          <div className="actions">
            <button
              type="button"
              className="primary"
              onClick={() => {
                // Without permission to copy, the address is still there to be selected.
                navigator.clipboard.writeText(url).then(
                  () => {
                    setCopied(true);
                  },
                  () => undefined,
                );
              }}
            >
              {copied ? s.copied : s.copy}
            </button>
            {"share" in navigator && (
              <button
                type="button"
                onClick={() => {
                  // Closing the share sheet is not a failure.
                  navigator.share({ title: quote.title, url }).catch(() => undefined);
                }}
              >
                {s.share}
              </button>
            )}
            <a className="button" href={url}>
              {s.open}
            </a>
          </div>
          <p className="hint">{s.openHint}</p>
        </>
      )}
      <Loaded resource={sending}>
        {({ openLinks, mail, email }) => (
          <>
            {local && <p className="hint">{s.demoLink}</p>}
            <p data-testid="open-links">{s.working(openLinks)}</p>
            {mail.length > 0 && (
              <ul className="calls">
                {mail
                  .filter((each) => each.version === quote.version)
                  .map((each) => (
                    <li key={each.id}>
                      <span>{s.mailKinds[each.kind]}</span>
                      <span className="hint">
                        {each.status === "pending"
                          ? s.mailStatus.pending(formatCalendarDate(each.dueOn, locale))
                          : s.mailStatus[each.status]}
                      </span>
                    </li>
                  ))}
              </ul>
            )}
            {revoked && (
              <p className="notice ok" role="status">
                {s.revoked}
              </p>
            )}
            <ErrorNote code={error} />
            <div className="actions">
              <button type="button" disabled={busy} onClick={create}>
                {s.newLink}
              </button>
              {openLinks > 0 && (
                <button
                  type="button"
                  className="quiet"
                  disabled={busy}
                  onClick={() => {
                    run(async () => {
                      await api.revokeLinks(quote.id);
                      setUrl(null);
                      setRevoked(true);
                      sending.reload();
                      onChanged();
                    });
                  }}
                >
                  {s.revoke}
                </button>
              )}
              {email === "demo" && (
                <a className="button" href="#/mailbox">
                  {t.mailbox.open}
                </a>
              )}
            </div>
          </>
        )}
      </Loaded>
    </section>
  );
}

function Questions({ quoteId, questions, onAnswered }: {
  quoteId: string;
  questions: Resource<QuestionView[]>;
  onAnswered: () => void;
}) {
  const { t } = useApp();
  return (
    <section className="card">
      <h2>{t.sending.questions}</h2>
      <Loaded resource={questions}>
        {(items) =>
          items.length === 0 ? (
            <p className="hint">{t.sending.noQuestions}</p>
          ) : (
            <ul className="questions">
              {items.map((question) => (
                <li key={question.id}>
                  <p className="pre">
                    <strong>{question.text}</strong>
                  </p>
                  {question.answer === null ? (
                    <Answer
                      quoteId={quoteId}
                      question={question}
                      onAnswered={() => {
                        questions.reload();
                        onAnswered();
                      }}
                    />
                  ) : (
                    <p className="pre">{question.answer}</p>
                  )}
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </section>
  );
}

function Answer({ quoteId, question, onAnswered }: { quoteId: string; question: QuestionView; onAnswered: () => void }) {
  const { api, t, user } = useApp();
  const [text, setText] = useState("");
  const { busy, error, run } = useAction();
  if (user.role !== "owner") return <p className="hint">{t.sending.unanswered}</p>;
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (text.trim() === "") return;
        run(async () => {
          await api.answerQuestion(quoteId, question.id, text);
          onAnswered();
        });
      }}
    >
      <TextAreaField label={t.sending.answerLabel(question.text)} maxLength={1000} value={text} onValue={setText} />
      <ErrorNote code={error} />
      <button type="submit" disabled={busy || text.trim() === ""}>
        {t.sending.answer}
      </button>
    </form>
  );
}

function History({ quote, history }: { quote: QuoteView; history: Resource<Awaited<ReturnType<ReturnType<typeof useApp>["api"]["history"]>>> }) {
  const { t, locale } = useApp();
  return (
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
                {entry.type === "sent" && entry.version !== quote.version && (
                  <PdfButton quote={quote} version={entry.version} label={t.sending.downloadVersion(entry.version)} />
                )}
              </li>
            ))}
          </ol>
        )}
      </Loaded>
    </section>
  );
}
