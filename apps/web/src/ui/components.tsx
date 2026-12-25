import { useEffect, useId, useRef, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from "react";
import { useTexts } from "../context.ts";
import { errorText } from "../i18n/index.ts";
import type { Resource } from "./hooks.ts";

export function PageHeader({ title, actions }: { title: string; actions?: ReactNode }) {
  const heading = useRef<HTMLHeadingElement>(null);
  // Moving to a new screen moves the reading position to its title.
  useEffect(() => {
    document.title = `${title} · AI Quotes`;
    heading.current?.focus({ preventScroll: true });
  }, [title]);
  return (
    <header className="page-header">
      <h1 ref={heading} tabIndex={-1}>
        {title}
      </h1>
      {actions !== undefined && <div className="actions">{actions}</div>}
    </header>
  );
}

interface FieldProps {
  readonly label: string;
  readonly hint?: string | undefined;
  readonly error?: string | undefined;
  readonly className?: string;
  readonly hideLabel?: boolean;
  readonly children: (ids: { id: string; "aria-describedby"?: string; "aria-invalid"?: true }) => ReactNode;
}

export function Field({ label, hint, error, className, hideLabel, children }: FieldProps) {
  const id = useId();
  const describedBy = [hint === undefined ? "" : `${id}-hint`, error === undefined ? "" : `${id}-error`]
    .join(" ")
    .trim();
  return (
    <div className={`field ${className ?? ""}`}>
      <label htmlFor={id} className={hideLabel === true ? "visually-hidden" : undefined}>
        {label}
      </label>
      {children({
        id,
        ...(describedBy === "" ? {} : { "aria-describedby": describedBy }),
        ...(error === undefined ? {} : { "aria-invalid": true as const }),
      })}
      {hint !== undefined && (
        <p className="hint" id={`${id}-hint`}>
          {hint}
        </p>
      )}
      {error !== undefined && (
        <p className="field-error" id={`${id}-error`}>
          {error}
        </p>
      )}
    </div>
  );
}

type TextFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, "onChange" | "className"> & {
  readonly label: string;
  readonly value: string;
  readonly onValue: (value: string) => void;
  readonly hint?: string | undefined;
  readonly error?: string | undefined;
  readonly className?: string;
  readonly hideLabel?: boolean;
};

export function TextField({ label, value, onValue, hint, error, className, hideLabel, ...input }: TextFieldProps) {
  return (
    <Field label={label} hint={hint} error={error} className={className ?? ""} hideLabel={hideLabel ?? false}>
      {(ids) => (
        <input
          type="text"
          {...input}
          {...ids}
          value={value}
          onChange={(event) => {
            onValue(event.target.value);
          }}
        />
      )}
    </Field>
  );
}

/** A row of a list that opens what it shows. For who cannot change it, only the row. */
export function EditableRow({ onEdit, children }: { onEdit: (() => void) | null; children: ReactNode }) {
  const { t } = useTexts();
  if (onEdit === null) return <div className="row">{children}</div>;
  return (
    <button type="button" className="row" onClick={onEdit}>
      <span className="visually-hidden">{t.common.edit} </span>
      {children}
    </button>
  );
}

/** A button that opens the file chooser. The control of the browser is hidden: its words are in the browser's language. */
export function FileButton({ label, hint, ...input }: Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "className"> & {
  readonly label: string;
  readonly hint?: string;
}) {
  const id = useId();
  return (
    <div className="file">
      <label className="button">
        {label}
        <input {...input} type="file" className="visually-hidden" aria-describedby={hint === undefined ? undefined : id} />
      </label>
      {hint !== undefined && (
        <p className="hint" id={id}>
          {hint}
        </p>
      )}
    </div>
  );
}

type SelectFieldProps = Omit<SelectHTMLAttributes<HTMLSelectElement>, "onChange" | "className"> & {
  readonly label: string;
  readonly value: string;
  readonly onValue: (value: string) => void;
  readonly options: readonly (readonly [value: string, label: string])[];
  readonly className?: string;
  readonly hideLabel?: boolean;
};

export function SelectField({ label, value, onValue, options, className, hideLabel, ...select }: SelectFieldProps) {
  return (
    <Field label={label} className={className ?? ""} hideLabel={hideLabel ?? false}>
      {(ids) => (
        <select
          {...select}
          {...ids}
          value={value}
          onChange={(event) => {
            onValue(event.target.value);
          }}
        >
          {options.map(([option, text]) => (
            <option key={option} value={option}>
              {text}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

export function CheckField({ label, checked, onChecked, disabled }: {
  label: string;
  checked: boolean;
  onChecked: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className="check">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled ?? false}
        onChange={(event) => {
          onChecked(event.target.checked);
        }}
      />
      <span>{label}</span>
    </label>
  );
}

type TextAreaProps = Omit<FieldProps, "children"> & {
  readonly value: string;
  readonly onValue: (value: string) => void;
  readonly maxLength: number;
};

export function TextAreaField({ value, onValue, maxLength, ...field }: TextAreaProps) {
  return (
    <Field {...field}>
      {(ids) => (
        <textarea
          {...ids}
          rows={3}
          maxLength={maxLength}
          value={value}
          onChange={(event) => {
            onValue(event.target.value);
          }}
        />
      )}
    </Field>
  );
}

/** A modal dialog. The browser keeps focus inside, closes on Escape and returns focus. */
export function Dialog({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const { t } = useTexts();
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const dialog = ref.current;
    const opener = document.activeElement;
    if (dialog?.open === false) dialog.showModal();
    dialog?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    return () => {
      dialog?.close();
      // The dialog has already left the page here, so the browser cannot do this itself.
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className={wide === true ? "dialog wide" : "dialog"}
      aria-labelledby={id}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div className="dialog-header">
        <h2 id={id}>{title}</h2>
        <button type="button" className="quiet" onClick={onClose}>
          {t.common.close}
        </button>
      </div>
      {children}
    </dialog>
  );
}

export function ErrorNote({ code }: { code: string | null }) {
  const { t } = useTexts();
  return code === null ? null : (
    <p className="notice danger" role="alert">
      {errorText(t, code)}
    </p>
  );
}

/** Shows loading and failure, and the content once there is data. */
export function Loaded<T>({ resource, children }: { resource: Resource<T>; children: (data: T) => ReactNode }) {
  const { t } = useTexts();
  if (resource.error !== null) {
    return (
      <div className="state">
        <ErrorNote code={resource.error} />
        <button type="button" onClick={resource.reload}>
          {t.common.retry}
        </button>
      </div>
    );
  }
  if (resource.data === undefined) {
    return (
      <p className="state loading" role="status">
        {t.common.loading}
      </p>
    );
  }
  return <>{children(resource.data)}</>;
}

export function Empty({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <div className="state empty">
      {title !== undefined && <h2>{title}</h2>}
      <p>{children}</p>
    </div>
  );
}
