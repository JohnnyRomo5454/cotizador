import type { Locale, Role } from "@ai-quotes/domain";
import { useEffect, useState } from "react";
import { errorText, type Dictionary } from "../i18n/index.ts";
import { TextContext } from "../context.ts";
import { Author, OtherDemos } from "../ui/Author.tsx";
import { TextField } from "../ui/components.tsx";
import { useAction } from "../ui/hooks.ts";
import { Show } from "../ui/Show.tsx";

/** What the first screen opens: the list, the guided tour, or a job already written. */
export type Start = "list" | "tour" | "draft";

interface Props {
  readonly t: Dictionary;
  readonly locale: Locale;
  readonly setLocale: (locale: Locale) => void;
  /** Anyone may enter the sample company. */
  readonly demo: boolean;
  /** The demo of this browser cannot save anything. */
  readonly forgets: boolean;
  readonly enter: (role: Role, start: Start) => Promise<void>;
  /** `null` where accounts with a password do not exist. */
  readonly signIn: ((email: string, password: string) => Promise<void>) | null;
}

export function Entry({ t, locale, setLocale, demo, forgets, enter, signIn }: Props) {
  const { busy, error, run } = useAction();
  useEffect(() => {
    document.title = t.appName;
  }, [t]);
  const option = (first: "draft" | "tour", className?: string) => (
    <button
      type="button"
      className={className}
      disabled={busy}
      onClick={() => {
        run(() => enter("owner", first));
      }}
    >
      {t.entry[first]}
    </button>
  );
  return (
    <TextContext value={{ t, locale }}>
      <main className={demo ? "entry with-show" : "entry"}>
        <div className="entry-top">
          <div>
            <p className="brand">{t.appName}</p>
            {demo && <Author t={t} />}
          </div>
          <div className="languages" role="group" aria-label={t.entry.language}>
            {([["en", "English"], ["es", "Español"]] as const).map(([code, name]) => (
              <button
                key={code}
                type="button"
                lang={code}
                aria-pressed={locale === code}
                onClick={() => {
                  if (locale !== code) setLocale(code);
                }}
              >
                <span aria-hidden="true">{code.toUpperCase()}</span>
                <span className="visually-hidden">{name}</span>
              </button>
            ))}
          </div>
        </div>
        <h1>{demo ? t.entry.title : t.entry.signInTitle}</h1>
        {demo && (
          <>
            <p className="lead">{t.entry.lead}</p>
            <Show t={t} locale={locale} />
            <div className="entry-start">
              {option("draft", "primary")}
              {option("tour")}
            </div>
            <div className="entry-roles">
              {(["owner", "employee"] as const).map((role) => (
                <button
                  key={role}
                  type="button"
                  className="quiet"
                  disabled={busy}
                  aria-describedby="hint-role"
                  onClick={() => {
                    run(() => enter(role, "list"));
                  }}
                >
                  {t.entry[role]}
                </button>
              ))}
              <p className="hint" id="hint-role">
                {t.entry.roleHint}
              </p>
            </div>
          </>
        )}
        {signIn !== null && <SignIn t={t} busy={busy} onSubmit={(email, password) => {
          run(() => signIn(email, password));
        }} />}
        {busy && demo && (
          <p className="hint" role="status">
            {t.entry.preparing}
          </p>
        )}
        {error !== null && (
          <p className="notice danger" role="alert">
            {errorText(t, error)}
          </p>
        )}
        {demo && <p className="hint entry-note">{t.entry.demo}</p>}
        {forgets && <p className="notice warn">{t.demo.forgets}</p>}
        {demo && <OtherDemos t={t} locale={locale} />}
      </main>
    </TextContext>
  );
}

function SignIn({ t, busy, onSubmit }: { t: Dictionary; busy: boolean; onSubmit: (email: string, password: string) => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  return (
    <form
      className="card"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(email, password);
      }}
    >
      <TextField label={t.entry.email} type="email" autoComplete="username" required value={email} onValue={setEmail} />
      <TextField
        label={t.entry.password}
        type="password"
        autoComplete="current-password"
        required
        value={password}
        onValue={setPassword}
      />
      <div className="actions">
        <button type="submit" className="primary" disabled={busy}>
          {t.entry.signIn}
        </button>
      </div>
      <p className="hint">{t.entry.signInHint}</p>
    </form>
  );
}
