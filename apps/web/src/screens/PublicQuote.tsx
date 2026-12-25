import {
  acceptanceInputSchema,
  DOCUMENT_TEXT,
  formatCalendarDate,
  formatInstant,
  formatMoney,
  signatureSchema,
  type Currency,
  type CustomerDocument,
  type Locale,
  type Signature,
} from "@ai-quotes/domain";
import { useEffect, useMemo, useRef, useState, type SyntheticEvent } from "react";
import { codeOf, createCustomerApi, type CustomerApi, type PublicQuote as Quote } from "../api.ts";
import type { Send } from "../backend.ts";
import { TextContext, useTexts } from "../context.ts";
import { dictionaries } from "../i18n/index.ts";
import { Dialog, ErrorNote, TextAreaField, TextField } from "../ui/components.tsx";
import { saveFile } from "../ui/download.ts";
import { useAction, useBlobUrl, useResource } from "../ui/hooks.ts";
import { outgoing, type Outgoing } from "../ui/outgoing.ts";
import { QuoteDocument } from "../ui/QuoteDocument.tsx";
import { SignatureImage, SignaturePad } from "../ui/Signature.tsx";

/** What the customer opens from the link. It speaks the language of the quote. */
export function PublicQuote(props: { send: Send; token: string; fallbackLocale: Locale; local: boolean }) {
  const { send, token, fallbackLocale, local } = props;
  const api = useMemo(() => createCustomerApi(send, token), [send, token]);
  const loaded = useResource(token, () => api.quote());
  const [answered, setAnswered] = useState<Quote | null>(null);
  const quote = answered ?? loaded.data;
  const locale = quote?.document.locale ?? fallbackLocale;
  const t = dictionaries[locale];
  const isOpen = loaded.data?.state === "open";

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
  // Only a page that is really on screen says the customer opened it.
  useEffect(() => {
    if (isOpen) api.viewed().catch(() => undefined);
  }, [api, isOpen]);

  return (
    <TextContext value={{ t, locale }}>
      <main className="public">
        {local && (
          <p className="notice demo-note">
            {t.customerPage.demo} <a href="#/">{t.customerPage.back}</a>
          </p>
        )}
        {loaded.error !== null ? (
          <Unavailable code={loaded.error} local={local} onRetry={loaded.reload} />
        ) : quote === undefined ? (
          <p className="state" role="status">
            {t.customerPage.loading}
          </p>
        ) : (
          <Offer api={api} quote={quote} onAnswer={setAnswered} />
        )}
      </main>
    </TextContext>
  );
}

function Unavailable({ code, local, onRetry }: { code: string; local: boolean; onRetry: () => void }) {
  const { t } = useTexts();
  useEffect(() => {
    document.title = `${t.customerPage.unavailableTitle} · AI Quotes`;
  }, [t]);
  if (code !== "link_not_available") {
    return (
      <div className="state">
        <ErrorNote code={code} />
        <button type="button" onClick={onRetry}>
          {t.common.retry}
        </button>
      </div>
    );
  }
  return (
    <section className="card">
      <h1>{t.customerPage.unavailableTitle}</h1>
      <p>{t.customerPage.unavailable}</p>
      {local && <p className="hint">{t.customerPage.unavailableDemo}</p>}
    </section>
  );
}

function Offer({ api, quote, onAnswer }: { api: CustomerApi; quote: Quote; onAnswer: (quote: Quote) => void }) {
  const { t, locale } = useTexts();
  const c = t.customerPage;
  const d = DOCUMENT_TEXT[locale];
  const { state, acceptance } = quote;
  const isOpen = state === "open";
  const logo = useBlobUrl(quote.hasLogo ? "logo" : null, () => api.logo());
  const choice = useChoice(api, quote.document);
  const document = isOpen ? choice.document : quote.document;
  const [declining, setDeclining] = useState(false);
  const pdf = useAction();
  const heading = `${d.quote} #${String(document.number)} · ${document.companyName}`;
  const status = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    window.document.title = heading;
  }, [heading]);

  const answer = (next: Quote) => {
    onAnswer(next);
    // The form is gone, so the reading position moves to what happened.
    if (next.state !== state) setTimeout(() => status.current?.focus(), 0);
  };

  /** Someone may have answered on another page. Then what happened says more than an error. */
  const settle = async (attempt: Promise<Quote>) => {
    try {
      answer(await attempt);
    } catch (failure) {
      const now = await api.quote().catch(() => null);
      if (now === null || now.state === state) throw failure;
      answer(now);
    }
  };

  return (
    <>
      <h1>{heading}</h1>
      <p
        ref={status}
        tabIndex={-1}
        role="status"
        data-testid="quote-state"
        data-state={state}
        className={`notice ${{ open: "", accepted: "ok", declined: "", expired: "warn", superseded: "warn" }[state]}`}
      >
        {state === "open" ? c.states.open(formatCalendarDate(document.validUntil ?? "", locale)) : c.states[state]}
      </p>

      <section className="card">
        <QuoteDocument
          quote={document}
          logoUrl={logo}
          headingLevel={2}
          isAccepted={acceptance !== null}
          {...(isOpen ? { choice: { note: c.options, label: c.add, chosen: choice.chosen, onChange: choice.change } } : {})}
        />
        <div className="actions">
          <button
            type="button"
            disabled={pdf.busy || (isOpen && choice.updating)}
            onClick={() => {
              pdf.run(async () => {
                saveFile(await api.pdf(isOpen ? choice.chosen : []), `quote-${String(document.number)}-v${String(document.version)}.pdf`);
              });
            }}
          >
            {c.download}
          </button>
        </div>
        <ErrorNote code={pdf.error} />
      </section>

      {acceptance !== null && (
        <section className="card">
          <h2>{d.acceptedTitle}</h2>
          <p>{acceptance.signerName === null ? d.acceptedDrawn : d.acceptedBy(acceptance.signerName)}</p>
          {acceptance.signature !== null && <SignatureImage signature={acceptance.signature} label={t.sending.signature} />}
          <p>{formatInstant(new Date(acceptance.acceptedAt), quote.timeZone, locale)}</p>
          <p className="hint">{d.recordNote}</p>
          <p className="hint">
            {d.fingerprint}: <span className="fingerprint">{quote.fingerprint}</span>
          </p>
        </section>
      )}

      {isOpen && (
        <Accept
          api={api}
          chosen={choice.chosen}
          total={choice.updating ? null : document.totals.totalCents}
          currency={document.currency}
          choiceError={choice.error}
          settle={settle}
          onRefresh={choice.refresh}
          onDecline={() => {
            setDeclining(true);
          }}
        />
      )}
      {state !== "superseded" && <Questions api={api} quote={quote} onAnswer={answer} />}
      {declining && isOpen && (
        <Decline
          api={api}
          onClose={() => {
            setDeclining(false);
          }}
          settle={settle}
        />
      )}
    </>
  );
}

/** The lines the customer ticked, with the total the server calculates for them. */
function useChoice(api: CustomerApi, offered: CustomerDocument) {
  const [chosen, setChosen] = useState<string[]>([]);
  const [document, setDocument] = useState(offered);
  const [updating, setUpdating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);
  const update = (next: string[]) => {
    latest.current += 1;
    const request = latest.current;
    setChosen(next);
    setUpdating(true);
    setError(null);
    api.total(next).then(
      (result) => {
        // Only the answer to the last change counts, in whatever order they arrive.
        if (request !== latest.current) return;
        setDocument(result);
        setUpdating(false);
      },
      (failure: unknown) => {
        // The total stays unknown, so nothing can be accepted with an old one.
        if (request === latest.current) setError(codeOf(failure));
      },
    );
  };
  return {
    chosen,
    document,
    updating,
    error,
    change: (id: string, isChosen: boolean) => {
      update(isChosen ? [...chosen, id] : chosen.filter((each) => each !== id));
    },
    refresh: () => {
      update(chosen);
    },
  };
}

type Settle = (attempt: Promise<Quote>) => Promise<void>;

interface AcceptProps {
  readonly api: CustomerApi;
  readonly chosen: string[];
  /** `null` while it is being calculated. */
  readonly total: number | null;
  readonly currency: Currency;
  readonly choiceError: string | null;
  readonly settle: Settle;
  readonly onRefresh: () => void;
  readonly onDecline: () => void;
}

function Accept({ api, chosen, total, currency, choiceError, settle, onRefresh, onDecline }: AcceptProps) {
  const { t, locale } = useTexts();
  const c = t.customerPage;
  const [how, setHow] = useState<"write" | "draw">("write");
  const [name, setName] = useState("");
  const [drawing, setDrawing] = useState<Signature>([]);
  const [tried, setTried] = useState(false);
  const { busy, error, run } = useAction();
  // A tap leaves a line of one point, which is not a line.
  const strokes = drawing.filter((stroke) => stroke.length > 1);
  const signature = signatureSchema.safeParse(strokes);
  const problem =
    how === "write" ? (name.trim() === "" ? c.needName : undefined) : signature.success ? undefined : c.needDrawing;

  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    setTried(true);
    if (total === null || problem !== undefined) return;
    const input = acceptanceInputSchema.safeParse({
      chosenLineIds: chosen,
      totalCents: total,
      signerName: how === "write" ? name : null,
      signature: how === "draw" ? strokes : null,
    });
    if (!input.success) return;
    run(async () => {
      try {
        await settle(api.accept(input.data));
      } catch (failure) {
        if (codeOf(failure) === "total_changed") onRefresh();
        throw failure;
      }
    });
  };

  return (
    <form className="card" onSubmit={submit} noValidate>
      <h2>{c.acceptTitle}</h2>
      <fieldset>
        <legend>{c.how}</legend>
        <div className="segmented">
          {(["write", "draw"] as const).map((option) => (
            <label key={option}>
              <input
                type="radio"
                name="how"
                checked={how === option}
                onChange={() => {
                  setHow(option);
                  setTried(false);
                }}
              />
              {c[option]}
            </label>
          ))}
        </div>
      </fieldset>
      {how === "write" ? (
        <TextField
          label={c.name}
          autoComplete="name"
          maxLength={200}
          value={name}
          onValue={setName}
          error={tried ? problem : undefined}
        />
      ) : (
        <div className="field">
          <SignaturePad value={drawing} onChange={setDrawing} label={c.pad} />
          {tried && problem !== undefined && (
            <p className="field-error" role="alert">
              {problem}
            </p>
          )}
          <button
            type="button"
            className="quiet"
            onClick={() => {
              setDrawing([]);
            }}
          >
            {c.clear}
          </button>
        </div>
      )}
      <p className="hint">{DOCUMENT_TEXT[locale].recordNote}</p>
      <ErrorNote code={error ?? choiceError} />
      <div className="actions">
        <button type="submit" className="primary" disabled={busy || total === null}>
          {total === null ? c.updating : c.accept(formatMoney(total, locale, currency))}
        </button>
        <button type="button" disabled={busy} onClick={onDecline}>
          {c.decline}
        </button>
        {choiceError !== null && (
          <button type="button" onClick={onRefresh}>
            {t.common.retry}
          </button>
        )}
      </div>
    </form>
  );
}

function Decline({ api, onClose, settle }: { api: CustomerApi; onClose: () => void; settle: Settle }) {
  const { t } = useTexts();
  const c = t.customerPage;
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const { busy, error, run } = useAction();
  const missing = reason.trim() === "";
  return (
    <Dialog title={c.declineTitle} onClose={onClose}>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          setTried(true);
          if (missing) return;
          run(async () => {
            await settle(api.decline(reason));
            onClose();
          });
        }}
      >
        <TextAreaField
          label={c.reason}
          maxLength={1000}
          value={reason}
          onValue={setReason}
          error={tried && missing ? t.errorsInField.required : undefined}
        />
        <ErrorNote code={error} />
        <div className="actions end">
          <button type="button" onClick={onClose}>
            {t.common.cancel}
          </button>
          <button type="submit" className="primary" disabled={busy}>
            {c.declineConfirm}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function Questions({ api, quote, onAnswer }: { api: CustomerApi; quote: Quote; onAnswer: (quote: Quote) => void }) {
  const { t } = useTexts();
  const c = t.customerPage;
  const [text, setText] = useState("");
  const [tried, setTried] = useState(false);
  const [done, setDone] = useState(false);
  const sending = useRef<Outgoing | null>(null);
  const { busy, error, run } = useAction();
  const missing = text.trim() === "";
  return (
    <section className="card">
      <h2>{c.askTitle}</h2>
      {quote.questions.length > 0 && (
        <ul className="questions">
          {quote.questions.map((question) => (
            <li key={question.id}>
              <p className="pre">
                <strong>{question.text}</strong>
              </p>
              {question.answer === null ? (
                <p className="hint">{c.noAnswer}</p>
              ) : (
                <>
                  <p className="hint">{c.answered(quote.document.companyName)}</p>
                  <p className="pre">{question.answer}</p>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          setTried(true);
          setDone(false);
          if (missing) return;
          run(async () => {
            sending.current = outgoing(sending.current, text, () => crypto.randomUUID());
            onAnswer(await api.ask(sending.current.id, text));
            sending.current = null;
            setText("");
            setTried(false);
            setDone(true);
          });
        }}
      >
        <TextAreaField
          label={c.ask}
          maxLength={1000}
          value={text}
          onValue={(value) => {
            setText(value);
            setDone(false);
          }}
          error={tried && missing ? t.errorsInField.required : undefined}
        />
        <ErrorNote code={error} />
        {done && (
          <p className="notice ok" role="status">
            {c.asked}
          </p>
        )}
        <button type="submit" disabled={busy}>
          {c.askSend}
        </button>
      </form>
    </section>
  );
}
