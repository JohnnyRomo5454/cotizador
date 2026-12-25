import { centsToText, customerDocument, localeSchema, type Currency, type CustomerDocument } from "@ai-quotes/domain";
import type { ProposedDraft } from "@ai-quotes/api";
import { useCallback, useEffect, useRef, useState } from "react";
import { codeOf, type PriceItemView } from "../api.ts";
import { useApp, useMoney } from "../context.ts";
import { readStored, writeStored } from "../preferences.ts";
import { CustomerPicker } from "../screens/CustomerPicker.tsx";
import { SendQuote } from "../screens/SendQuote.tsx";
import { DuplicateButton, QuoteHeading, useLogo, type QuoteData } from "../screens/Quote.tsx";
import { Dialog, ErrorNote, PageHeader, SelectField, TextAreaField, TextField } from "../ui/components.tsx";
import { useAction } from "../ui/hooks.ts";
import { QuoteDocument } from "../ui/QuoteDocument.tsx";
import { AddItem } from "./AddItem.tsx";
import { AdjustmentFields, TaxFields } from "./Adjustments.tsx";
import { formFromQuote, liveTotals, readableContent, readForm, type LineForm, type QuoteForm } from "./form.ts";
import { Assistant } from "./Assistant.tsx";
import { LineRow } from "./LineRow.tsx";
import { Photos } from "./Photos.tsx";
import { NOTHING_PLACED, placeDraft, undoDraft } from "./proposal.ts";
import { backupSchema, decideStart, DraftSaver, type SaveStatus } from "./saver.ts";
import { Totals } from "./Totals.tsx";

const SAVE_DELAY_MS = 600;
const MAX_LINES = 500;
/** More than these would push the total out of view. */
const LINES_IN_SHAPE = 8;
/** From this width on, the totals sit beside the editor. The same as in the styles. */
const BESIDE = "(min-width: 64rem)";
const LANGUAGES = [
  ["en", "English"],
  ["es", "Español"],
] as const;

/** Per person: what the owner left unsaved, costs included, is not opened by an employee. */
const backupKey = (userId: string, quoteId: string) => `ai-quotes.draft.${userId}.${quoteId}`;

const draftText = (form: QuoteForm, currency: Currency): string | null => {
  const { draft } = readForm(form, currency);
  return draft === null ? null : JSON.stringify(draft);
};

/** Opens a draft, first settling what to do with changes this device still holds. */
interface EditorProps {
  readonly data: QuoteData;
  readonly onReload: () => void;
  readonly onSent: (url: string | null) => void;
}

export function Editor({ data, onReload, onSent }: EditorProps) {
  const { user } = useApp();
  const [opening] = useState(() => {
    const { currency } = data.company;
    const serverForm = formFromQuote(data.quote);
    const saved = draftText(serverForm, currency) ?? "";
    const backup = readStored(backupKey(user.id, data.quote.id), backupSchema);
    const start = decideStart(backup, { revision: data.quote.revision, draft: saved }, (form) =>
      draftText(form, currency),
    );
    return { serverForm, saved, start };
  });
  if (opening.start.kind === "ask") {
    return <Conflict quoteId={data.quote.id} onReload={onReload} />;
  }
  const form = opening.start.kind === "restore" ? opening.start.form : opening.serverForm;
  return <Draft data={data} initial={form} saved={opening.saved} onReload={onReload} onSent={onSent} />;
}

/** The quote changed elsewhere while this device held changes: the person decides. */
function Conflict({ quoteId, onReload }: { quoteId: string; onReload: () => void }) {
  const { api, t, user } = useApp();
  const key = backupKey(user.id, quoteId);
  const { busy, error, run } = useAction();
  const keepMine = () => {
    run(async () => {
      const backup = readStored(key, backupSchema);
      const latest = await api.quote(quoteId);
      if (backup !== null) writeStored(key, { ...backup, revision: latest.revision });
      onReload();
    });
  };
  return (
    <div className="notice warn" role="alert">
      <h2>{t.editor.conflictTitle}</h2>
      <p>{t.editor.conflict}</p>
      <div className="actions">
        <button type="button" disabled={busy} onClick={keepMine}>
          {t.editor.keepMine}
        </button>
        <button
          type="button"
          onClick={() => {
            writeStored(key, null);
            onReload();
          }}
        >
          {t.editor.useTheirs}
        </button>
      </div>
      <ErrorNote code={error} />
    </div>
  );
}

interface DraftProps extends EditorProps {
  readonly initial: QuoteForm;
  /** The draft the server has, as JSON. */
  readonly saved: string;
}

function Draft({ data, initial, saved, onReload, onSent }: DraftProps) {
  const { api, t, user } = useApp();
  const money = useMoney();
  const { quote, company } = data;
  const [form, setForm] = useState(initial);
  const [status, setStatus] = useState<SaveStatus>("saved");
  const [customer, setCustomer] = useState(data.customer);
  const [focus, setFocus] = useState<{ id: string; field: "quantity" | "description" } | null>(null);
  const [dialog, setDialog] = useState<"preview" | "customer" | "send" | null>(null);
  const logo = useLogo(company);
  // One saver for the life of the screen: it owns the revision being edited.
  const [saver] = useState(
    () =>
      new DraftSaver({
        revision: quote.revision,
        saved,
        delayMs: SAVE_DELAY_MS,
        send: (revision, draft) => api.saveDraft(quote.id, revision, draft),
        store: (backup) => {
          writeStored(backupKey(user.id, quote.id), backup);
        },
        onStatus: setStatus,
        codeOf,
      }),
  );
  const { currency } = company;
  const { draft, errors } = readForm(form, currency);
  const live = liveTotals(form, currency);
  const isReady = draft !== null && live?.totals.issues.length === 0;

  useEffect(() => {
    saver.update(form, readForm(form, currency).draft);
  }, [saver, form, currency]);
  // Leaving the screen sends what is waiting instead of dropping it.
  useEffect(
    () => () => {
      saver.flush();
    },
    [saver],
  );
  useEffect(() => {
    if (status === "locked") onReload();
  }, [status, onReload]);

  const change = (changes: Partial<QuoteForm>) => {
    setForm((current) => ({ ...current, ...changes }));
  };
  const changeLine = useCallback((id: string, changes: Partial<LineForm>) => {
    setForm((current) => ({
      ...current,
      lines: current.lines.map((line) => (line.id === id ? { ...line, ...changes } : line)),
    }));
  }, []);
  const removeLine = useCallback((id: string) => {
    setForm((current) => ({ ...current, lines: current.lines.filter((line) => line.id !== id) }));
  }, []);
  const addLine = (line: Omit<LineForm, "id">, field: "quantity" | "description") => {
    if (form.lines.length >= MAX_LINES) return;
    const id = crypto.randomUUID();
    setForm((current) => ({ ...current, lines: [...current.lines, { ...line, id }] }));
    setFocus({ id, field });
  };
  // A draft arrives seconds after it was asked for, so it is added to the lines there are by then.
  const latestLines = useRef(form.lines);
  useEffect(() => {
    latestLines.current = form.lines;
  }, [form.lines]);
  const placed = useRef(NOTHING_PLACED);
  const items = useRef<HTMLElement>(null);
  const acceptDraft = (proposal: ProposedDraft) => {
    const next = placeDraft(latestLines.current, proposal, placed.current, MAX_LINES);
    placed.current = next.placed;
    change({ lines: next.lines });
    const { added } = next.placed;
    // On a phone the new lines are below the notes. Beside them, on a wide screen, the quote already shows them.
    if (added.length > 0 && !matchMedia(BESIDE).matches) {
      setTimeout(() => items.current?.scrollIntoView({ block: "start" }), 0);
    }
    return {
      added: added.length,
      toReview: added.filter((line) => line.price === "" || line.quantityCheck !== null).length,
    };
  };
  const removeDraft = () => {
    change({ lines: undoDraft(latestLines.current, placed.current) });
    placed.current = NOTHING_PLACED;
  };
  const addItem = (item: PriceItemView) => {
    addLine(
      {
        priceItemId: item.id,
        description: item.name,
        unit: item.unit,
        quantity: "1",
        price: centsToText(item.unitPriceCents),
        costCents: item.unitCostCents ?? null,
        reason: null,
        quantityCheck: null,
        optional: false,
      },
      "quantity",
    );
  };

  const problem = (key: string) => {
    const code = errors[key];
    return code === undefined ? undefined : t.errorsInField[code];
  };
  const totalsById = new Map(live?.totals.lines.map((line) => [line.id, line.totalCents]));
  const statusText = {
    saved: t.editor.saved,
    pending: t.editor.unsaved,
    saving: t.editor.saving,
    invalid: t.editor.invalid,
    failed: t.editor.saveFailed,
    conflict: t.editor.conflictTitle,
    locked: t.editor.unsaved,
  }[status];

  if (status === "conflict") return <Conflict quoteId={quote.id} onReload={onReload} />;

  return (
    <>
      <PageHeader title={t.editor.heading(quote.number)} />
      <div className="quote-state">
        <QuoteHeading quote={quote} />
        <div className={`save-status ${status}`}>
          <p role="status" data-testid="save-status" data-status={status}>
            {statusText}
          </p>
          {status === "failed" && (
            <button
              type="button"
              onClick={() => {
                saver.flush();
              }}
            >
              {t.common.retry}
            </button>
          )}
        </div>
      </div>

      <div className="editor">
        <div className="editor-main">
          <Assistant quoteId={quote.id} hasLines={form.lines.length > 0} onDraft={acceptDraft} onUndo={removeDraft} />

          <section className="card items" ref={items}>
            <h2>{t.editor.items}</h2>
            {form.lines.length === 0 ? (
              <p className="hint">{t.editor.noItems}</p>
            ) : (
              <ol className="lines">
                {form.lines.map((line, index) => (
                  <LineRow
                    key={line.id}
                    line={line}
                    position={index + 1}
                    totalCents={totalsById.get(line.id) ?? null}
                    descriptionError={problem(`line.${line.id}.description`)}
                    quantityError={problem(`line.${line.id}.quantity`)}
                    priceError={problem(`line.${line.id}.price`)}
                    focusQuantity={focus?.id === line.id && focus.field === "quantity"}
                    focusDescription={focus?.id === line.id && focus.field === "description"}
                    onChange={changeLine}
                    onRemove={removeLine}
                  />
                ))}
              </ol>
            )}
            <AddItem
              onAdd={addItem}
              onCustom={() => {
                addLine(
                  {
                    priceItemId: null,
                    description: "",
                    unit: "each",
                    quantity: "1",
                    price: "",
                    costCents: null,
                    reason: null,
                    quantityCheck: null,
                    optional: false,
                  },
                  "description",
                );
              }}
            />
          </section>

          <section className="card">
            <h2>{t.editor.details}</h2>
            <TextField
              label={t.editor.titleLabel}
              value={form.title}
              maxLength={200}
              error={problem("title")}
              onValue={(title) => {
                change({ title });
              }}
            />
            <div className="customer">
              <p>
                <span className="hint block">{t.editor.customerLabel}</span>
                <strong>{customer.name}</strong>
              </p>
              <button
                type="button"
                onClick={() => {
                  setDialog("customer");
                }}
              >
                {t.editor.changeCustomer}
              </button>
            </div>
            <TextField
              className="short"
              label={t.editor.validityLabel}
              inputMode="numeric"
              value={form.validityDays}
              error={problem("validityDays")}
              onValue={(validityDays) => {
                change({ validityDays });
              }}
            />
            <SelectField
              className="short"
              label={t.editor.languageLabel}
              value={form.locale ?? quote.locale}
              onValue={(value) => {
                change({ locale: localeSchema.parse(value) });
              }}
              options={LANGUAGES}
            />
          </section>

          <section className="card">
            <h2>{t.editor.adjustments}</h2>
            <AdjustmentFields
              label={t.editor.discount}
              value={form.discount}
              error={problem("discount")}
              onChange={(discount) => {
                change({ discount });
              }}
            />
            <TaxFields
              taxes={form.taxes}
              errors={errors}
              onChange={(taxes) => {
                change({ taxes });
              }}
            />
            <AdjustmentFields
              label={t.editor.deposit}
              value={form.deposit}
              error={problem("deposit")}
              onChange={(deposit) => {
                change({ deposit });
              }}
            />
          </section>

          <section className="card">
            <h2>{t.editor.notes}</h2>
            <TextAreaField
              label={t.editor.customerNotes}
              error={problem("notes")}
              maxLength={5000}
              value={form.notes}
              onValue={(notes) => {
                change({ notes });
              }}
            />
            <TextAreaField
              label={t.editor.privateNotes}
              hint={t.editor.privateHint}
              error={problem("privateNotes")}
              maxLength={5000}
              value={form.privateNotes}
              onValue={(privateNotes) => {
                change({ privateNotes });
              }}
            />
          </section>

          <Photos quoteId={quote.id} readOnly={false} />
        </div>

        <aside className="card summary" aria-label={t.editor.totals}>
          <h2>{t.editor.totals}</h2>
          {/* The quote taking shape, next to where it is written. The fields say the same to a screen reader. */}
          {form.lines.length > 0 && (
            <ul className="taking-shape" aria-hidden="true">
              {form.lines.slice(0, LINES_IN_SHAPE).map((line) => {
                const cents = totalsById.get(line.id) ?? null;
                return (
                  <li key={line.id} className={cents === null ? "open" : undefined}>
                    <span>{line.description}</span>
                    <b className="money">{cents === null ? "" : money(cents)}</b>
                  </li>
                );
              })}
            </ul>
          )}
          <Totals live={live} lines={form.lines} taxes={form.taxes} />
          <div className="actions">
            <button
              type="button"
              onClick={() => {
                setDialog("preview");
              }}
            >
              {t.editor.preview}
            </button>
            {user.role === "owner" ? (
              <button
                type="button"
                className="primary"
                disabled={!isReady}
                onClick={() => {
                  setDialog("send");
                }}
              >
                {t.sending.send}
              </button>
            ) : (
              <p className="hint">{t.sending.ownerOnly}</p>
            )}
            {/* A copy is made from what is saved, so it waits for the save. */}
            {status === "saved" && draft !== null && <DuplicateButton id={quote.id} />}
          </div>
        </aside>
      </div>

      {live !== null && (
        <div className="total-bar">
          <span>
            {t.editor.total} <strong className="money">{money(live.totals.totalCents)}</strong>
          </span>
          <button
            type="button"
            onClick={() => {
              setDialog("preview");
            }}
          >
            {t.editor.preview}
          </button>
        </div>
      )}

      {dialog === "customer" && (
        <Dialog
          title={t.editor.customerLabel}
          onClose={() => {
            setDialog(null);
          }}
        >
          <CustomerPicker
            selected={customer.id}
            onSelect={(picked) => {
              setCustomer(picked);
              change({ customerId: picked.id });
              setDialog(null);
            }}
          />
        </Dialog>
      )}
      {dialog === "preview" && (
        <Dialog
          title={t.preview.title}
          wide
          onClose={() => {
            setDialog(null);
          }}
        >
          {draft === null && (
            <p className="notice warn" role="alert">
              {t.preview.incomplete}
            </p>
          )}
          {live === null ? (
            <p className="notice danger">{t.editor.tooLarge}</p>
          ) : (
            <QuoteDocument quote={preview(form, data, customer)} logoUrl={logo} headingLevel={3} />
          )}
        </Dialog>
      )}
      {dialog === "send" && isReady && (
        <SendQuote
          quoteId={quote.id}
          version={quote.version}
          document={preview(form, data, customer)}
          logoUrl={logo}
          customerEmail={customer.email}
          saver={saver}
          isSaved={status === "saved"}
          onClose={() => {
            setDialog(null);
          }}
          onSent={onSent}
        />
      )}
    </>
  );
}

/** What the customer would see of what is on screen now, saved or not. */
function preview(form: QuoteForm, { quote, company }: QuoteData, customer: QuoteData["customer"]): CustomerDocument {
  const content = readableContent(form, company.currency);
  const days = Number(form.validityDays);
  return customerDocument({
    ...content,
    locale: form.locale ?? quote.locale,
    currency: company.currency,
    sentOn: null,
    companyName: company.name,
    customerName: customer.name,
    customerAddress: customer.address,
    number: quote.number,
    version: quote.version,
    title: form.title,
    notes: form.notes,
    validUntil: null,
    validityDays: Number.isInteger(days) && days >= 1 && days <= 365 ? days : quote.validityDays,
  });
}
