import type { Customer } from "@ai-quotes/db";
import { customerInputSchema } from "@ai-quotes/domain";
import { useState, type SyntheticEvent } from "react";
import { useApp } from "../context.ts";
import { Dialog, Empty, ErrorNote, Field, Loaded, PageHeader, TextField } from "../ui/components.tsx";
import { useAction, useDebounced, useResource } from "../ui/hooks.ts";

const PAGE = 30;

export function Customers() {
  const { api, t } = useApp();
  const [search, setSearch] = useState("");
  const [archived, setArchived] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const [editing, setEditing] = useState<Customer | "new" | null>(null);
  const words = useDebounced(search, 250);
  const list = useResource(`${words}|${String(archived)}|${String(limit)}`, () =>
    api.customers({ search: words, archived, limit }),
  );
  const action = useAction();

  return (
    <>
      <PageHeader
        title={t.customers.title}
        actions={
          <button
            type="button"
            className="primary"
            onClick={() => {
              setEditing("new");
            }}
          >
            {t.customers.add}
          </button>
        }
      />
      <div className="filters">
        <TextField className="grow" type="search" label={t.customers.searchLabel} value={search} onValue={setSearch} />
        <label className="check">
          <input
            type="checkbox"
            checked={archived}
            onChange={(event) => {
              setArchived(event.target.checked);
            }}
          />
          {t.customers.showArchived}
        </label>
      </div>
      <ErrorNote code={action.error} />
      <Loaded resource={list}>
        {({ items, total }) =>
          items.length === 0 ? (
            words !== "" || archived ? (
              <Empty>{t.customers.noMatch}</Empty>
            ) : (
              <Empty title={t.customers.emptyTitle}>{t.customers.empty}</Empty>
            )
          ) : (
            <>
              <ul className="list">
                {items.map((customer) => (
                  <li key={customer.id} className="row">
                    <span className="row-main">
                      <strong>{customer.name}</strong>
                      <span className="hint">
                        {[customer.phone, customer.email, customer.address].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                    <span className="actions">
                      <button
                        type="button"
                        aria-label={`${t.common.edit} ${customer.name}`}
                        onClick={() => {
                          setEditing(customer);
                        }}
                      >
                        {t.common.edit}
                      </button>
                      <button
                        type="button"
                        className="quiet"
                        disabled={action.busy}
                        aria-label={`${customer.archived ? t.common.restore : t.common.archive} ${customer.name}`}
                        onClick={() => {
                          action.run(async () => {
                            await api.archiveCustomer(customer.id, customer.revision, !customer.archived);
                            list.reload();
                          });
                        }}
                      >
                        {customer.archived ? t.common.restore : t.common.archive}
                      </button>
                    </span>
                  </li>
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
      {editing !== null && (
        <CustomerDialog
          customer={editing === "new" ? null : editing}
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

function CustomerDialog({ customer, onClose, onSaved }: { customer: Customer | null; onClose: () => void; onSaved: () => void }) {
  const { api, t } = useApp();
  const [form, setForm] = useState({
    name: customer?.name ?? "",
    email: customer?.email ?? "",
    phone: customer?.phone ?? "",
    address: customer?.address ?? "",
    notes: customer?.notes ?? "",
  });
  const [tried, setTried] = useState(false);
  const { busy, error, run } = useAction();
  const blank = (text: string) => (text.trim() === "" ? null : text);
  const parsed = customerInputSchema.safeParse({ ...form, email: blank(form.email.trim()), phone: blank(form.phone) });
  const wrong = new Set(parsed.error?.issues.map((issue) => issue.path[0]));
  const problem = (field: keyof typeof form) => {
    if (!tried || !wrong.has(field)) return undefined;
    if (field === "email") return t.errorsInField.email;
    return form[field].trim() === "" ? t.errorsInField.required : t.errorsInField.text;
  };
  const set = (field: keyof typeof form) => (value: string) => {
    setForm({ ...form, [field]: value });
  };

  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    setTried(true);
    if (!parsed.success) return;
    run(async () => {
      if (customer === null) await api.createCustomer(parsed.data);
      else await api.saveCustomer(customer.id, customer.revision, parsed.data);
      onSaved();
    });
  };

  return (
    <Dialog title={customer === null ? t.customers.add : t.customers.edit} onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <TextField label={t.customers.name} value={form.name} onValue={set("name")} error={problem("name")} maxLength={200} data-autofocus />
        <TextField label={t.customers.email} type="email" value={form.email} onValue={set("email")} error={problem("email")} maxLength={254} />
        <TextField label={t.customers.phone} type="tel" value={form.phone} onValue={set("phone")} error={problem("phone")} maxLength={40} />
        <TextField label={t.customers.address} value={form.address} onValue={set("address")} error={problem("address")} maxLength={500} />
        <Field label={t.customers.notes} error={problem("notes")}>
          {(ids) => (
            <textarea
              {...ids}
              rows={3}
              maxLength={5000}
              value={form.notes}
              onChange={(event) => {
                set("notes")(event.target.value);
              }}
            />
          )}
        </Field>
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
