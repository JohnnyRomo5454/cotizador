import { centsToText, formatMoney, parsePriceText, priceItemInputSchema, unitSchema } from "@ai-quotes/domain";
import { useState, type SyntheticEvent } from "react";
import type { PriceItemView } from "../api.ts";
import { useApp } from "../context.ts";
import { Dialog, Empty, ErrorNote, Loaded, PageHeader, SelectField, TextField } from "../ui/components.tsx";
import { useAction, useDebounced, useResource } from "../ui/hooks.ts";

const PAGE = 50;

export function Prices() {
  const { api, t, locale, user } = useApp();
  const owner = user.role === "owner";
  const [search, setSearch] = useState("");
  const [archived, setArchived] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const [editing, setEditing] = useState<PriceItemView | "new" | null>(null);
  const words = useDebounced(search, 250);
  const list = useResource(`${words}|${String(archived)}|${String(limit)}`, () =>
    api.priceItems({ search: words, archived, limit }),
  );
  const action = useAction();

  return (
    <>
      <PageHeader
        title={t.prices.title}
        actions={
          owner && (
            <>
              <a className="button" href="#/prices/import">
                {t.prices.import}
              </a>
              <button
                type="button"
                className="primary"
                onClick={() => {
                  setEditing("new");
                }}
              >
                {t.prices.add}
              </button>
            </>
          )
        }
      />
      {!owner && <p className="notice">{t.prices.readOnly}</p>}
      <div className="filters">
        <TextField className="grow" type="search" label={t.prices.searchLabel} value={search} onValue={setSearch} />
        <label className="check">
          <input
            type="checkbox"
            checked={archived}
            onChange={(event) => {
              setArchived(event.target.checked);
            }}
          />
          {t.prices.showArchived}
        </label>
      </div>
      <ErrorNote code={action.error} />
      <Loaded resource={list}>
        {({ items, total }) =>
          items.length === 0 ? (
            words !== "" || archived ? (
              <Empty>{t.prices.noMatch}</Empty>
            ) : (
              <Empty title={t.prices.emptyTitle}>{t.prices.empty}</Empty>
            )
          ) : (
            <>
              {[...new Set(items.map((item) => item.category))].map((category) => (
                <section key={category}>
                  <h2 className="category">{category === "" ? t.prices.noCategory : category}</h2>
                  <ul className="list">
                    {items
                      .filter((item) => item.category === category)
                      .map((item) => (
                        <li key={item.id} className="row">
                          <span className="row-main">
                            <strong>{item.name}</strong>
                            {item.description !== "" && <span className="hint">{item.description}</span>}
                          </span>
                          <span className="row-end">
                            <span className="money">
                              {formatMoney(item.unitPriceCents, locale)} / {t.units[item.unit]}
                            </span>
                            {item.unitCostCents !== undefined && item.unitCostCents !== null && (
                              <span className="hint">
                                {t.prices.cost}: {formatMoney(item.unitCostCents, locale)}
                              </span>
                            )}
                          </span>
                          {owner && (
                            <span className="actions">
                              <button
                                type="button"
                                aria-label={`${t.common.edit} ${item.name}`}
                                onClick={() => {
                                  setEditing(item);
                                }}
                              >
                                {t.common.edit}
                              </button>
                              <button
                                type="button"
                                className="quiet"
                                disabled={action.busy}
                                aria-label={`${item.archived ? t.common.restore : t.common.archive} ${item.name}`}
                                onClick={() => {
                                  action.run(async () => {
                                    await api.archivePriceItem(item.id, item.revision, !item.archived);
                                    list.reload();
                                  });
                                }}
                              >
                                {item.archived ? t.common.restore : t.common.archive}
                              </button>
                            </span>
                          )}
                        </li>
                      ))}
                  </ul>
                </section>
              ))}
              {items.length < total && (
                <button
                  type="button"
                  disabled={limit >= 100}
                  hidden={limit >= 100}
                  onClick={() => {
                    setLimit(100);
                  }}
                >
                  {t.common.loadMore}
                </button>
              )}
            </>
          )
        }
      </Loaded>
      {editing !== null && (
        <PriceDialog
          item={editing === "new" ? null : editing}
          onClose={() => {
            setEditing(null);
          }}
          onSaved={() => {
            setEditing(null);
            list.reload();
          }}
        />
      )}
    </>
  );
}

function PriceDialog({ item, onClose, onSaved }: { item: PriceItemView | null; onClose: () => void; onSaved: () => void }) {
  const { api, t } = useApp();
  const [form, setForm] = useState({
    name: item?.name ?? "",
    description: item?.description ?? "",
    category: item?.category ?? "",
    unit: item?.unit ?? "each",
    price: item === null ? "" : centsToText(item.unitPriceCents),
    cost: item?.unitCostCents === undefined || item.unitCostCents === null ? "" : centsToText(item.unitCostCents),
  });
  const [tried, setTried] = useState(false);
  const { busy, error, run } = useAction();
  const price = parsePriceText(form.price);
  const cost = form.cost.trim() === "" ? null : parsePriceText(form.cost);
  const badCost = form.cost.trim() !== "" && cost === null;
  const parsed = priceItemInputSchema.safeParse({
    name: form.name,
    description: form.description,
    category: form.category,
    unit: form.unit,
    unitPriceCents: price ?? 0,
    unitCostCents: cost,
  });
  const set = (field: keyof typeof form) => (value: string) => {
    setForm({ ...form, [field]: value });
  };

  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    setTried(true);
    if (!parsed.success || price === null || badCost) return;
    run(async () => {
      if (item === null) await api.createPriceItem(parsed.data);
      else await api.savePriceItem(item.id, item.revision, parsed.data);
      onSaved();
    });
  };

  return (
    <Dialog title={item === null ? t.prices.add : t.prices.edit} onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <TextField
          label={t.prices.name}
          value={form.name}
          onValue={set("name")}
          maxLength={200}
          error={tried && form.name.trim() === "" ? t.errorsInField.required : undefined}
          data-autofocus
        />
        <TextField label={t.prices.category} value={form.category} onValue={set("category")} maxLength={100} />
        <TextField label={t.prices.description} value={form.description} onValue={set("description")} maxLength={1000} />
        <div className="columns">
          <SelectField
            label={t.prices.unit}
            value={form.unit}
            onValue={set("unit")}
            options={unitSchema.options.map((unit) => [unit, t.units[unit]] as const)}
          />
          <TextField
            label={t.prices.price}
            inputMode="decimal"
            value={form.price}
            onValue={set("price")}
            error={tried && price === null ? t.errorsInField.price : undefined}
          />
          <TextField
            label={t.prices.cost}
            inputMode="decimal"
            value={form.cost}
            onValue={set("cost")}
            error={tried && badCost ? t.errorsInField.price : undefined}
          />
        </div>
        <ErrorNote code={error} />
        <div className="actions end">
          <button type="button" onClick={onClose}>
            {t.common.cancel}
          </button>
          <button type="submit" className="primary" disabled={busy}>
            {t.common.save}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
