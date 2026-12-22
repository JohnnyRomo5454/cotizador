import { formatMoney, formatPercent, formatQuantity, type CustomerDocument, type Locale } from "@ai-quotes/domain";
import { dictionaries, formatDate } from "../i18n/index.ts";

/** The quote as the customer reads it, in the company's language. */
export function QuoteDocument({ quote, locale, logoUrl }: { quote: CustomerDocument; locale: Locale; logoUrl: string | null }) {
  const t = dictionaries[locale];
  const d = t.document;
  const money = (cents: number) => formatMoney(cents, locale);
  const { totals } = quote;
  return (
    <article className="document" lang={locale}>
      <header>
        {logoUrl !== null && <img src={logoUrl} alt={d.logo(quote.companyName)} />}
        <div>
          <p className="company">{quote.companyName}</p>
          <p>
            {d.quote} #{quote.number}
            {quote.version > 1 && ` · ${t.editor.version(quote.version)}`}
          </p>
        </div>
      </header>
      <p className="hint">{d.preparedFor}</p>
      <p>
        <strong>{quote.customerName}</strong>
        {quote.customerAddress !== "" && <span className="block">{quote.customerAddress}</span>}
      </p>
      <h3>{quote.title}</h3>
      <table>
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
          {quote.lines.map((line) => (
            <tr key={line.id}>
              <td>{line.description}</td>
              <td className="number" data-label={d.quantity}>
                {formatQuantity(line.quantityThousandths, locale)} {t.units[line.unit]}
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
          <dd>{money(totals.totalCents)}</dd>
        </div>
        {totals.suggestedDepositCents > 0 && (
          <div>
            <dt>{d.deposit}</dt>
            <dd>{money(totals.suggestedDepositCents)}</dd>
          </div>
        )}
      </dl>
      {quote.notes !== "" && (
        <>
          <h3>{d.notes}</h3>
          <p className="pre">{quote.notes}</p>
        </>
      )}
      <p className="hint">
        {quote.validUntil === null ? d.validFor(quote.validityDays) : d.validUntil(formatDate(quote.validUntil, locale))}
      </p>
    </article>
  );
}
