import { calendarDateIn, formatCalendarDate, isPastValidity, type QuoteStatus } from "@ai-quotes/domain";
import { useState } from "react";
import type { QuoteListItem } from "../api.ts";
import { useApp, useMoney } from "../context.ts";
import { Empty, Loaded, PageHeader, SelectField, TextField } from "../ui/components.tsx";
import { useDebounced, usePages, useResource } from "../ui/hooks.ts";
import { NewQuote } from "./NewQuote.tsx";

const PAGE = 20;
const STATUSES = ["draft", "sent", "viewed", "accepted", "declined", "expired"] as const;

export function Quotes() {
  const { api, t } = useApp();
  const money = useMoney();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<QuoteStatus | "">("");
  const [creating, setCreating] = useState(false);
  const words = useDebounced(search, 250);

  const summary = useResource("summary", async () => {
    const [byStatus, company] = await Promise.all([api.quoteSummary(), api.company()]);
    return { byStatus, today: calendarDateIn(company.timeZone, new Date()) };
  });
  const list = usePages(`${words}|${status}`, PAGE, (page) =>
    api.quotes({ search: words, status: status === "" ? null : status, ...page }),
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
            {(
              [
                ["drafts", byStatus.draft.count, byStatus.draft.totalCents],
                ["waiting", byStatus.sent.count + byStatus.viewed.count, byStatus.sent.totalCents + byStatus.viewed.totalCents],
                ["accepted", byStatus.accepted.count, byStatus.accepted.totalCents],
              ] as const
            ).map(([name, count, cents]) => (
              // As wide as its share of the money
              <div className={`stat ${name}`} key={name} style={{ flexGrow: Math.max(1, cents) }}>
                <dt>{t.home[name]}</dt>
                <dd className="money">{money(cents)}</dd>
                <dd className="hint">{t.home.quoteCount(count)}</dd>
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
              {items.length < total && (
                <button type="button" disabled={list.loading} onClick={list.more}>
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

/** How far each quote got: written, sent, opened, accepted. */
const REACHED: Record<QuoteStatus, number> = { draft: 1, sent: 2, viewed: 3, accepted: 4, declined: 3, expired: 3 };

function QuoteRow({ quote, today }: { quote: QuoteListItem; today: string | undefined }) {
  const { t, locale } = useApp();
  const money = useMoney();
  const open = quote.status === "sent" || quote.status === "viewed";
  const past = open && quote.validUntil !== null && today !== undefined && isPastValidity(quote.validUntil, today);
  return (
    <li>
      <a className="row" href={`#/quotes/${quote.id}`}>
        <span className="row-main">
          <strong>{quote.title}</strong>
          <span className="hint">
            #{quote.number} · {quote.customerName}
            {open && !past && quote.validUntil !== null && ` · ${t.home.validUntil(formatCalendarDate(quote.validUntil, locale))}`}
          </span>
        </span>
        <span className={`track ${past ? "expired" : quote.status}`} aria-hidden="true">
          {[1, 2, 3, 4].map((stop) => (
            <i key={stop} className={stop <= REACHED[quote.status] ? "on" : ""} />
          ))}
        </span>
        <span className="row-end">
          <span className="money">{money(quote.totalCents)}</span>
          {quote.openQuestions > 0 && <span className="badge question">{t.home.openQuestions(quote.openQuestions)}</span>}
          <span className={`badge ${past ? "expired" : quote.status}`}>
            {past ? t.home.pastDate : t.status[quote.status]}
          </span>
        </span>
      </a>
    </li>
  );
}
