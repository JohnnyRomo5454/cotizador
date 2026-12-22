import type { Customer } from "@ai-quotes/db";
import { useState } from "react";
import { useApp } from "../context.ts";
import { Loaded, TextField } from "../ui/components.tsx";
import { useDebounced, useResource } from "../ui/hooks.ts";

/** Finds one of the company's customers by any word of their details. */
export function CustomerPicker({ selected, onSelect }: { selected: string | null; onSelect: (customer: Customer) => void }) {
  const { api, t } = useApp();
  const [search, setSearch] = useState("");
  const words = useDebounced(search, 250);
  const list = useResource(words, () => api.customers({ search: words, limit: 20 }));
  return (
    <div>
      <TextField type="search" label={t.newQuote.searchCustomer} value={search} onValue={setSearch} />
      <Loaded resource={list}>
        {({ items }) =>
          items.length === 0 ? (
            <p className="hint">{t.newQuote.noCustomers}</p>
          ) : (
            <ul className="choices">
              {items.map((customer) => (
                <li key={customer.id}>
                  <button
                    type="button"
                    className="choice"
                    aria-pressed={customer.id === selected}
                    onClick={() => {
                      onSelect(customer);
                    }}
                  >
                    <span>{customer.name}</span>
                    <span className="hint">{customer.address}</span>
                  </button>
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}
