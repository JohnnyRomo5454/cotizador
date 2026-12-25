import {
  DOCUMENT_TEXT,
  formatCalendarDate,
  currencyNote,
  formatMoney,
  formatPercent,
  formatMeasure,
  type CustomerDocument,
} from "@ai-quotes/domain";
import type { ReactNode } from "react";

interface Props {
  readonly quote: CustomerDocument;
  readonly logoUrl: string | null;
  /** 2 right under the title of a page, 3 inside a dialog, whose own title is a 2. */
  readonly headingLevel: 2 | 3;
  /** The customer already decided about the optional lines. */
  readonly isAccepted?: boolean;
  /** Lets the reader choose the optional lines. Without it they are only shown. */
  readonly choice?: {
    readonly note: string;
    readonly label: (name: string) => string;
    readonly chosen: readonly string[];
    readonly onChange: (id: string, chosen: boolean) => void;
  };
}

/** The quote as the customer reads it, in the language of the quote. */
export function QuoteDocument({ quote, logoUrl, headingLevel, isAccepted = false, choice }: Props) {
  const { locale, currency, totals } = quote;
  const Heading = headingLevel === 2 ? "h2" : "h3";
  const d = DOCUMENT_TEXT[locale];
  const money = (cents: number) => formatMoney(cents, locale, currency);
  const note = currencyNote(currency, locale);
  const fixed = quote.lines.filter((line) => !line.optional);
  const optional = quote.lines.filter((line) => line.optional);

  const table = (label: string, lines: CustomerDocument["lines"], before?: (line: (typeof lines)[number]) => ReactNode) => (
    <table aria-label={label}>
      <thead>
        <tr>
          <th scope="col">{d.item}</th>
          <th scope="col" className="number">
            {d.quantity}
          </th>
          <th scope="col" className="number">
            {d.price}
          </th>
          <th scope="col" className="number">
            {d.amount}
          </th>
        </tr>
      </thead>
      <tbody>
        {lines.map((line) => (
          <tr key={line.id}>
            <td>{before === undefined ? line.description : before(line)}</td>
            <td className="number" data-label={d.quantity}>
              {formatMeasure(line.quantityThousandths, line.unit, locale)}
            </td>
            <td className="number" data-label={d.price}>
              {line.unitPriceCents === null ? d.priceToConfirm : money(line.unitPriceCents)}
            </td>
            <td className="number" data-label={d.amount}>
              {line.totalCents === null ? "—" : money(line.totalCents)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );

  return (
    <article className="document" lang={locale}>
      <header>
        {logoUrl !== null && <img src={logoUrl} alt={d.logo(quote.companyName)} />}
        <div>
          <p className="company">{quote.companyName}</p>
          <p>
            {d.quote} #{quote.number}
            {quote.version > 1 && ` · ${d.version(quote.version)}`}
          </p>
        </div>
      </header>
      <p className="hint">{d.preparedFor}</p>
      <p>
        <strong>{quote.customerName}</strong>
        {quote.customerAddress !== "" && <span className="block pre">{quote.customerAddress}</span>}
      </p>
      <Heading>{quote.title}</Heading>
      {fixed.length > 0 && table(quote.title, fixed)}
      {optional.length > 0 && (
        <>
          <Heading>{d.optionalItems}</Heading>
          <p className="hint">{choice === undefined ? d.optionalNote : choice.note}</p>
          {table(d.optionalItems, optional, (line) =>
            choice === undefined ? (
              <>
                {line.description}
                {isAccepted && <span className="block hint">{line.included ? d.added : d.notAdded}</span>}
              </>
            ) : (
              <label className="check">
                <input
                  type="checkbox"
                  aria-label={choice.label(line.description)}
                  checked={choice.chosen.includes(line.id)}
                  onChange={(event) => {
                    choice.onChange(line.id, event.target.checked);
                  }}
                />
                <span>{line.description}</span>
              </label>
            ),
          )}
        </>
      )}
      <dl className="sums">
        <div>
          <dt>{d.subtotal}</dt>
          <dd>{money(totals.subtotalCents)}</dd>
        </div>
        {totals.discountCents > 0 && (
          <div>
            <dt>{d.discount}</dt>
            <dd>−{money(totals.discountCents)}</dd>
          </div>
        )}
        {totals.taxes.map((tax) => (
          <div key={tax.id}>
            <dt>
              {tax.name} ({formatPercent(tax.ratePpm, locale)})
            </dt>
            <dd>{money(tax.amountCents)}</dd>
          </div>
        ))}
        <div className="total">
          <dt>{d.total}</dt>
          <dd data-testid="document-total">{money(totals.totalCents)}</dd>
        </div>
        {totals.suggestedDepositCents > 0 && (
          <div>
            <dt>{d.deposit}</dt>
            <dd>{money(totals.suggestedDepositCents)}</dd>
          </div>
        )}
      </dl>
      {note !== null && <p className="hint">{note}</p>}
      {quote.notes !== "" && (
        <>
          <Heading>{d.notes}</Heading>
          <p className="pre">{quote.notes}</p>
        </>
      )}
      <p className="hint">
        {quote.validUntil === null ? d.validFor(quote.validityDays) : d.validUntil(formatCalendarDate(quote.validUntil, locale))}
      </p>
    </article>
  );
}
