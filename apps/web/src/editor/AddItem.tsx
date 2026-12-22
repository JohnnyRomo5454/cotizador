import { formatMoney } from "@ai-quotes/domain";
import { useRef, useState } from "react";
import type { PriceItemView } from "../api.ts";
import { useApp } from "../context.ts";
import { ErrorNote, TextField } from "../ui/components.tsx";
import { useDebounced, useResource } from "../ui/hooks.ts";

/** Searches the price list and adds what is picked. Enter adds the first match. */
export function AddItem({ onAdd, onCustom }: { onAdd: (item: PriceItemView) => void; onCustom: () => void }) {
  const { api, t, locale } = useApp();
  const [search, setSearch] = useState("");
  const words = useDebounced(search, 150);
  const box = useRef<HTMLDivElement>(null);
  const found = useResource(words.trim(), async () => ({
    words: words.trim(),
    items: words.trim() === "" ? [] : (await api.priceItems({ search: words, limit: 8 })).items,
  }));
  // Results of an earlier search are never offered for what is typed now.
  const current = found.data?.words === search.trim() && search.trim() !== "" ? found.data.items : null;
  const [added, setAdded] = useState("");

  const add = (item: PriceItemView) => {
    onAdd(item);
    setSearch("");
    setAdded(t.editor.added(item.name));
  };

  return (
    <div className="add-item" ref={box}>
      <TextField
        type="search"
        label={t.editor.addLabel}
        placeholder={t.editor.addPlaceholder}
        value={search}
        onValue={setSearch}
        autoComplete="off"
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          const first = current?.[0];
          if (first !== undefined) add(first);
        }}
      />
      <ErrorNote code={found.error} />
      {current !== null &&
        (current.length === 0 ? (
          <p className="hint" role="status">
            {t.editor.noResults}
          </p>
        ) : (
          <ul className="choices">
            {current.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  className="choice"
                  onClick={() => {
                    add(item);
                  }}
                >
                  <span>{item.name}</span>
                  <span className="hint money">
                    {formatMoney(item.unitPriceCents, locale)} / {t.units[item.unit]}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ))}
      <p className="visually-hidden" role="status">
        {added}
      </p>
      <button type="button" onClick={onCustom}>
        {t.editor.addCustom}
      </button>
    </div>
  );
}
