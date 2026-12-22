import { useApp } from "../context.ts";
import { SelectField, TextField } from "../ui/components.tsx";
import type { AdjustmentForm, FieldErrors, TaxForm } from "./form.ts";

/** A discount or deposit: none, a share, or a fixed sum. */
export function AdjustmentFields({
  label,
  value,
  error,
  onChange,
}: {
  label: string;
  value: AdjustmentForm;
  error: string | undefined;
  onChange: (value: AdjustmentForm) => void;
}) {
  const { t } = useApp();
  return (
    <div className="pair">
      <SelectField
        label={label}
        value={value.kind}
        onValue={(kind) => {
          onChange({ kind: kind as AdjustmentForm["kind"], value: "" });
        }}
        options={[
          ["none", t.editor.none],
          ["rate", t.editor.percent],
          ["fixed", t.editor.amount],
        ]}
      />
      {value.kind !== "none" && (
        <TextField
          label={t.editor.value(label)}
          inputMode="decimal"
          value={value.value}
          error={error}
          onValue={(text) => {
            onChange({ ...value, value: text });
          }}
        />
      )}
    </div>
  );
}

export function TaxFields({
  taxes,
  errors,
  onChange,
}: {
  taxes: readonly TaxForm[];
  errors: FieldErrors;
  onChange: (taxes: TaxForm[]) => void;
}) {
  const { t } = useApp();
  const set = (id: string, changes: Partial<TaxForm>) => {
    onChange(taxes.map((tax) => (tax.id === id ? { ...tax, ...changes } : tax)));
  };
  const problem = (key: string) => {
    const code = errors[key];
    return code === undefined ? undefined : t.errorsInField[code];
  };
  return (
    <div className="tax-fields">
      {taxes.map((tax) => (
        <div className="tax" key={tax.id}>
          <TextField
            label={t.editor.taxName}
            value={tax.name}
            maxLength={100}
            error={problem(`tax.${tax.id}.name`)}
            onValue={(name) => {
              set(tax.id, { name });
            }}
          />
          <TextField
            label={t.editor.taxRate}
            inputMode="decimal"
            value={tax.rate}
            error={problem(`tax.${tax.id}.rate`)}
            onValue={(rate) => {
              set(tax.id, { rate });
            }}
          />
          <button
            type="button"
            className="quiet"
            aria-label={t.editor.removeTax(tax.name)}
            onClick={() => {
              onChange(taxes.filter((each) => each.id !== tax.id));
            }}
          >
            {t.common.remove}
          </button>
        </div>
      ))}
      {taxes.length < 10 && (
        <button
          type="button"
          onClick={() => {
            onChange([...taxes, { id: crypto.randomUUID(), name: "", rate: "" }]);
          }}
        >
          {t.editor.addTax}
        </button>
      )}
    </div>
  );
}
