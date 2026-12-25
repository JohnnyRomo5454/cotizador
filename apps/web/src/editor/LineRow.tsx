import { formatMeasure, parsePriceText, parseQuantityText, unitSchema, type Unit } from "@ai-quotes/domain";
import { memo, useEffect, useRef, useState } from "react";
import { useApp, useMoney } from "../context.ts";
import { CheckField, SelectField, TextField } from "../ui/components.tsx";
import type { LineForm } from "./form.ts";

interface Props {
  readonly line: LineForm;
  readonly position: number;
  readonly totalCents: number | null;
  readonly quantityError: string | undefined;
  readonly priceError: string | undefined;
  readonly descriptionError: string | undefined;
  /** A line just added from the price list asks for its quantity. */
  readonly focusQuantity: boolean;
  readonly focusDescription: boolean;
  readonly onChange: (id: string, changes: Partial<LineForm>) => void;
  readonly onRemove: (id: string) => void;
}

/**
 * One line of the quote. Where there is no room for its fields in one row, it is a summary that opens, and it opens by
 * itself when something is left to do. Memoized so typing stays quick with hundreds of lines.
 */
export const LineRow = memo(function LineRow(props: Props) {
  const { t, locale, currency } = useApp();
  const money = useMoney();
  const { line, onChange } = props;
  const root = useRef<HTMLLIElement>(null);
  const hasError = (props.descriptionError ?? props.quantityError ?? props.priceError) !== undefined;
  const isPending = line.quantityCheck !== null || props.totalCents === null || hasError || props.focusQuantity || props.focusDescription;
  const [isOpen, setOpen] = useState(isPending);
  // It stays open once it is solved: whoever is writing in it has not finished.
  if (isPending && !isOpen) setOpen(true);
  useEffect(() => {
    const selector = props.focusQuantity ? "[data-field=quantity]" : props.focusDescription ? "[data-field=description]" : null;
    if (selector === null) return;
    const input = root.current?.querySelector<HTMLInputElement>(selector);
    input?.focus();
    input?.select();
  }, [props.focusQuantity, props.focusDescription]);
  const quantity = parseQuantityText(line.quantity);
  const unitPrice = parsePriceText(line.price, currency);
  const name = line.description.trim() === "" ? t.editor.lineNumber(props.position) : line.description;
  return (
    <li className={isOpen ? "line open" : "line"} ref={root}>
      <button
        type="button"
        className="line-summary"
        aria-expanded={isOpen}
        disabled={isPending}
        onClick={() => {
          setOpen(!isOpen);
        }}
      >
        <strong>{name}</strong>
        <b className="money">{props.totalCents === null ? "" : money(props.totalCents)}</b>
        <span className="hint">
          {t.editor.lineSummary(quantity === null ? `${line.quantity} ${t.units[line.unit]}` : formatMeasure(quantity, line.unit, locale), unitPrice === null ? null : money(unitPrice))}
          {line.optional && `, ${t.editor.optionalShort}`}
        </span>
      </button>
      <div role="group" aria-label={t.editor.lineNumber(props.position)} className="line-fields">
        <TextField
          className="description"
          label={t.editor.description}
          value={line.description}
          maxLength={500}
          data-field="description"
          error={props.descriptionError}
          onValue={(description) => {
            onChange(line.id, { description });
          }}
        />
        <TextField
          label={t.editor.quantity}
          inputMode="decimal"
          value={line.quantity}
          data-field="quantity"
          error={props.quantityError}
          onValue={(value) => {
            // Whoever writes a quantity has looked at it.
            onChange(line.id, { quantity: value, quantityCheck: null });
          }}
        />
        <SelectField
          label={t.editor.unit}
          value={line.unit}
          onValue={(unit) => {
            // A price or cost per hour says nothing about one per square foot.
            onChange(line.id, { unit: unit as Unit, price: "", costCents: null });
          }}
          options={unitSchema.options.map((unit) => [unit, t.units[unit]] as const)}
        />
        <TextField
          label={t.editor.price}
          inputMode="decimal"
          value={line.price}
          placeholder={t.editor.noPrice}
          error={props.priceError}
          onValue={(price) => {
            onChange(line.id, { price });
          }}
        />
        <div className="line-end">
          <span className="hint">{t.editor.lineTotal}</span>
          <output className="money">
            {props.totalCents === null ? "—" : money(props.totalCents)}
          </output>
          <button
            type="button"
            className="quiet"
            aria-label={t.editor.removeLine(name)}
            onClick={() => {
              props.onRemove(line.id);
            }}
          >
            {t.common.remove}
          </button>
        </div>
        <CheckField
          label={t.editor.optionalLine}
          checked={line.optional}
          onChecked={(optional) => {
            onChange(line.id, { optional });
          }}
        />
        {line.quantityCheck !== null && (
          <div className="line-check">
            <p>
              <strong>{t.editor.toConfirm}: </strong>
              {t.editor.quantityChecks[line.quantityCheck]}
            </p>
            {(quantity ?? 0) > 0 && (
              <button
                type="button"
                aria-label={t.editor.quantityIsRightFor(name)}
                onClick={() => {
                  onChange(line.id, { quantityCheck: null });
                }}
              >
                {t.editor.quantityIsRight}
              </button>
            )}
          </div>
        )}
        {line.reason !== null && <p className="line-reason hint">{t.editor.reason(line.reason)}</p>}
      </div>
    </li>
  );
});
