import { useState, type SyntheticEvent } from "react";
import { useApp } from "../context.ts";
import { navigate } from "../router.ts";
import { Dialog, ErrorNote, TextField } from "../ui/components.tsx";
import { useAction } from "../ui/hooks.ts";
import { CustomerPicker } from "./CustomerPicker.tsx";

export function NewQuote({ onClose }: { onClose: () => void }) {
  const { api, t } = useApp();
  const [title, setTitle] = useState("");
  const [mode, setMode] = useState<"existing" | "fresh">("existing");
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [tried, setTried] = useState(false);
  const { busy, error, run } = useAction();

  const missingTitle = title.trim() === "";
  const missingName = mode === "fresh" && name.trim() === "";
  const missingCustomer = mode === "existing" && customerId === null;

  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    setTried(true);
    if (missingTitle || missingName || missingCustomer) return;
    run(async () => {
      let id = customerId;
      if (mode === "fresh") {
        id = (await api.createCustomer({ name })).id;
        // If creating the quote fails, trying again must not add the customer twice.
        setCustomerId(id);
        setMode("existing");
      }
      const quote = await api.createQuote(id ?? "", title);
      navigate(`/quotes/${quote.id}`);
    });
  };

  return (
    <Dialog title={t.newQuote.title} onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <TextField
          label={t.newQuote.quoteTitle}
          hint={t.newQuote.quoteTitleHint}
          value={title}
          onValue={setTitle}
          maxLength={200}
          error={tried && missingTitle ? t.errorsInField.required : undefined}
          data-autofocus
        />
        <fieldset>
          <legend>{t.newQuote.customer}</legend>
          <div className="segmented">
            {(["existing", "fresh"] as const).map((option) => (
              <label key={option}>
                <input
                  type="radio"
                  name="customer-mode"
                  checked={mode === option}
                  onChange={() => {
                    setMode(option);
                  }}
                />
                <span>{t.newQuote[option]}</span>
              </label>
            ))}
          </div>
          {mode === "fresh" ? (
            <TextField
              label={t.newQuote.name}
              value={name}
              onValue={setName}
              maxLength={200}
              error={tried && missingName ? t.errorsInField.required : undefined}
            />
          ) : (
            <CustomerPicker
              selected={customerId}
              onSelect={(customer) => {
                setCustomerId(customer.id);
              }}
            />
          )}
          {tried && missingCustomer && (
            <p className="field-error" role="alert">
              {t.newQuote.pickCustomer}
            </p>
          )}
        </fieldset>
        <ErrorNote code={error} />
        <div className="actions end">
          <button type="submit" className="primary" disabled={busy}>
            {t.newQuote.create}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
