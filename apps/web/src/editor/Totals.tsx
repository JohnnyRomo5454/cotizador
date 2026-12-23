import { formatMoney, formatPercent } from "@ai-quotes/domain";
import { useApp } from "../context.ts";
import { MAX_SHOWN_ISSUES } from "./form.ts";
import type { LineForm, LiveTotals, TaxForm } from "./form.ts";

interface Props {
  readonly live: LiveTotals | null;
  readonly lines: readonly LineForm[];
  readonly taxes: readonly TaxForm[];
}

export function Totals({ live, lines, taxes }: Props) {
  const { t, locale, user } = useApp();
  const money = (cents: number) => formatMoney(cents, locale);
  if (live === null) {
    return (
      <p className="notice danger" role="alert">
        {t.editor.tooLarge}
      </p>
    );
  }
  const { totals, margin } = live;
  const issueText = (issue: (typeof totals.issues)[number]) => {
    if (issue.code === "no_lines") return t.editor.issueNoLines;
    if (issue.code === "only_optional_lines") return t.editor.issueOnlyOptional;
    if (issue.code === "discount_exceeds_subtotal") return t.editor.issueDiscount;
    const index = lines.findIndex((line) => line.id === issue.lineId);
    const name = lines[index]?.description.trim() ?? "";
    const shown = name === "" ? t.editor.lineNumber(index + 1) : name;
    return issue.code === "line_without_price" ? t.editor.issueNoPrice(shown) : t.editor.issueQuantity(shown);
  };
  return (
    <>
      <dl className="sums">
        <div>
          <dt>{t.editor.subtotal}</dt>
          <dd>{money(totals.subtotalCents)}</dd>
        </div>
        {totals.discountCents > 0 && (
          <div>
            <dt>{t.editor.discount}</dt>
            <dd>−{money(totals.discountCents)}</dd>
          </div>
        )}
        {totals.taxes.map((tax) => (
          <div key={tax.id}>
            <dt>
              {taxes.find((each) => each.id === tax.id)?.name ?? ""} ({formatPercent(tax.ratePpm, locale)})
            </dt>
            <dd>{money(tax.amountCents)}</dd>
          </div>
        ))}
        <div className="total">
          <dt>{t.editor.total}</dt>
          <dd data-testid="total">{money(totals.totalCents)}</dd>
        </div>
        {totals.suggestedDepositCents > 0 && (
          <div>
            <dt>{t.editor.suggestedDeposit}</dt>
            <dd>{money(totals.suggestedDepositCents)}</dd>
          </div>
        )}
      </dl>
      {lines.some((line) => line.optional) && <p className="hint">{t.editor.optionalNote}</p>}
      {user.role === "owner" && (
        <div className="margin">
          <p>
            <strong>{t.editor.margin}: </strong>
            {margin === null
              ? t.editor.marginUnknown
              : `${money(margin.marginCents)}${margin.marginPpm === null ? "" : ` (${formatPercent(margin.marginPpm, locale, 1)})`}`}
          </p>
          <p className="hint">{t.editor.marginPrivate}</p>
        </div>
      )}
      {totals.issues.length > 0 && (
        <div className="notice warn">
          <p>
            <strong>{t.editor.beforeSending}</strong>
          </p>
          <ul>
            {totals.issues.slice(0, MAX_SHOWN_ISSUES).map((issue) => (
              <li key={`${issue.code} ${"lineId" in issue ? issue.lineId : ""}`}>{issueText(issue)}</li>
            ))}
            {totals.issues.length > MAX_SHOWN_ISSUES && (
              <li>{t.editor.moreIssues(totals.issues.length - MAX_SHOWN_ISSUES)}</li>
            )}
          </ul>
        </div>
      )}
    </>
  );
}
