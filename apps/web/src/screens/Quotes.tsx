import { calendarDateIn, formatMoney, isPastValidity, type QuoteStatus } from "@ai-quotes/domain";
import { useState } from "react";
import type { QuoteListItem } from "../api.ts";
import { useApp } from "../context.ts";
import { formatDate } from "../i18n/index.ts";
import { Empty, Loaded, PageHeader, SelectField, TextField } from "../ui/components.tsx";
import { useDebounced, useResource } from "../ui/hooks.ts";
import { NewQuote } from "./NewQuote.tsx";

const PAGE = 20;
const STATUSES = ["draft", "sent", "viewed", "accepted", "declined", "expired"] as const;

export function Quotes() {
  const { api, t, locale } = useApp();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<QuoteStatus | "">("");
  const [limit, setLimit] = useState(PAGE);
  const [creating, setCreating] = useState(false);
  const words = useDebounced(search, 250);

  const summary = useResource("summary", async () => {
    const [byStatus, company] = await Promise.all([api.quoteSummary(), api.company()]);
    return { byStatus, today: calendarDateIn(company.timeZone, new Date()) };
  });
  const list = useResource(`${words}|${status}|${String(limit)}`, () =>
    api.quotes({ search: words, status: status === "" ? null : status, limit }),
  );
  const filtered = words.trim() !== "" || status !== "";

  return (
    <>
      <PageHeader
        title={t.home.title}
        actions={
          <button
            type="button"
            className="primary"
            onClick={() => {
              setCreating(true);
            }}
          >
            {t.home.newQuote}
          </button>
        }
      />
      <Loaded resource={summary}>
        {({ byStatus }) => (
          <dl className="stats">
            {[
              [t.home.drafts, byStatus.draft.count, byStatus.draft.totalCents],
              [t.home.waiting, byStatus.sent.count + byStatus.viewed.count, byStatus.sent.totalCents + byStatus.viewed.totalCents],
              [t.home.accepted, byStatus.accepted.count, byStatus.accepted.totalCents],
            ].map(([label, count, cents]) => (
              <div className="card stat" key={String(label)}>
                <dt>{label}</dt>
                <dd className="money">{formatMoney(Number(cents), locale)}</dd>
                <dd className="hint">{t.home.quoteCount(Number(count))}</dd>
              </div>
            ))}
          </dl>
        )}
      </Loaded>

      <div className="filters">
        <TextField className="grow" type="search" label={t.home.searchLabel} value={search} onValue={setSearch} />
        <SelectField
          label={t.home.filterLabel}
          value={status}
          onValue={(value) => {
            setStatus(value as QuoteStatus | "");
          }}
          options={[["", t.home.all], ...STATUSES.map((each) => [each, t.status[each]] as const)]}
        />
      </div>

      <Loaded resource={list}>
        {({ items, total }) =>
          items.length === 0 ? (
            filtered ? (
              <Empty>{t.home.noMatch}</Empty>
            ) : (
              <Empty title={t.home.emptyTitle}>{t.home.empty}</Empty>
            )
          ) : (
            <>
              <ul className="list">
                {items.map((quote) => (
                  <QuoteRow key={quote.id} quote={quote} today={summary.data?.today} />
                ))}
              </ul>
              {items.length < total && limit < 100 && (
                <button
                  type="button"
                  onClick={() => {
                    setLimit(Math.min(limit + PAGE, 100));
                  }}
                >
                  {t.common.loadMore}
                </button>
              )}
            </>
          )
        }
      </Loaded>
      {creating && (
        <NewQuote
          onClose={() => {
            setCreating(false);
          }}
        />
      )}
    </>
  );
}

function QuoteRow({ quote, today }: { quote: QuoteListItem; today: string | undefined }) {
  const { t, locale } = useApp();
  const open = quote.status === "sent" || quote.status === "viewed";
  const past = open && quote.validUntil !== null && today !== undefined && isPastValidity(quote.validUntil, today);
  return (
    <li>
      <a className="row" href={`#/quotes/${quote.id}`}>
        <span className="row-main">
          <strong>{quote.title}</strong>
          <span className="hint">
            #{quote.number} · {quote.customerName}
            {open && !past && quote.validUntil !== null && ` · ${t.home.validUntil(formatDate(quote.validUntil, locale))}`}
          </span>
        </span>
        <span className="row-end">
          <span className="money">{formatMoney(quote.totalCents, locale)}</span>
          <span className={`badge ${past ? "expired" : quote.status}`}>
            {past ? t.home.pastDate : t.status[quote.status]}
          </span>
        </span>
      </a>
    </li>
  );
}
