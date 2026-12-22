import type { Locale, Role } from "@ai-quotes/domain";
import { useEffect } from "react";
import { errorText, type Dictionary } from "../i18n/index.ts";
import { useAction } from "../ui/hooks.ts";

interface Props {
  readonly t: Dictionary;
  readonly locale: Locale;
  readonly setLocale: (locale: Locale) => void;
  readonly enter: (role: Role) => Promise<void>;
}

export function Entry({ t, locale, setLocale, enter }: Props) {
  const { busy, error, run } = useAction();
  useEffect(() => {
    document.title = t.appName;
  }, [t]);
  const option = (role: Role, label: string, hint: string, primary: boolean) => (
    <div className="entry-option">
      <button
        type="button"
        className={primary ? "primary" : undefined}
        disabled={busy}
        aria-describedby={`hint-${role}`}
        onClick={() => {
          run(() => enter(role));
        }}
      >
        {label}
      </button>
      <p className="hint" id={`hint-${role}`}>
        {hint}
      </p>
    </div>
  );
  return (
    <main className="entry">
      <p className="brand">{t.appName}</p>
      <h1>{t.entry.title}</h1>
      <p className="lead">{t.entry.lead}</p>
      {option("owner", t.entry.owner, t.entry.ownerHint, true)}
      {option("employee", t.entry.employee, t.entry.employeeHint, false)}
      {error !== null && (
        <p className="notice danger" role="alert">
          {errorText(t, error)}
        </p>
      )}
      <p className="notice">{t.entry.demo}</p>
      <button
        type="button"
        className="quiet"
        lang={locale === "en" ? "es" : "en"}
        onClick={() => {
          setLocale(locale === "en" ? "es" : "en");
        }}
      >
        {locale === "en" ? "Español" : "English"}
      </button>
    </main>
  );
}
