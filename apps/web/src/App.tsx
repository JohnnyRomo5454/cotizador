import { roleSchema, type Locale, type Role } from "@ai-quotes/domain";
import type { User } from "@ai-quotes/db";
import { useEffect, useMemo, useRef, useState } from "react";
import { z } from "zod";
import { ApiFailure, createApi } from "./api.ts";
import { startBackend, type Send } from "./backend.ts";
import { AppContext, TextContext, useApp } from "./context.ts";
import { dictionaries } from "./i18n/index.ts";
import { applyPreferences, initialLocale, initialTheme, readStored, writeStored } from "./preferences.ts";
import { navigate, useRoute, type Route } from "./router.ts";
import { Customers } from "./screens/Customers.tsx";
import { Entry } from "./screens/Entry.tsx";
import { PriceImport } from "./screens/PriceImport.tsx";
import { Mailbox } from "./screens/Mailbox.tsx";
import { Prices } from "./screens/Prices.tsx";
import { PublicQuote } from "./screens/PublicQuote.tsx";
import { Quote } from "./screens/Quote.tsx";
import { Quotes } from "./screens/Quotes.tsx";
import { Settings } from "./screens/Settings.tsx";

const SESSION_KEY = "ai-quotes.session";
const sessionSchema = z.object({ token: z.string(), role: roleSchema });
type Stored = z.infer<typeof sessionSchema>;

// Started once per visit, however many times React mounts the app.
let starting: Promise<Send> | null = null;

export function App() {
  const [send, setSend] = useState<Send | null>(null);
  const [failed, setFailed] = useState(false);
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [locale, setLocale] = useState<Locale>(initialLocale);
  const [theme, setTheme] = useState(initialTheme);
  const session = useRef<Stored | null>(readStored(SESSION_KEY, sessionSchema));
  const t = dictionaries[locale];
  const route = useRoute();
  const isPublic = route.name === "public";

  useEffect(() => {
    applyPreferences(locale, theme);
    // The customer's page sets the language of the quote; leaving it brings this one back.
  }, [locale, theme, isPublic]);

  useEffect(() => {
    starting ??= startBackend();
    starting.then(
      (started) => {
        setSend(() => started);
      },
      () => {
        console.error("The demo backend did not start.");
        setFailed(true);
      },
    );
  }, []);

  const api = useMemo(
    () =>
      send === null
        ? null
        : createApi(
            send,
            () => session.current?.token ?? null,
            () => {
              session.current = null;
              writeStored(SESSION_KEY, null);
              setUser(null);
            },
          ),
    [send],
  );

  useEffect(() => {
    if (api === null) return;
    if (session.current === null) {
      setUser(null);
      return;
    }
    api.session().then(
      ({ user: found }) => {
        setUser(found);
      },
      (error: unknown) => {
        // An expired session was already cleared. Anything else is a real failure.
        if (!(error instanceof ApiFailure && error.status === 401)) setFailed(true);
      },
    );
  }, [api]);

  if (failed) {
    return (
      <main className="centered">
        <h1>{t.start.failedTitle}</h1>
        <p>{t.start.failed}</p>
        <button
          type="button"
          onClick={() => {
            location.reload();
          }}
        >
          {t.common.retry}
        </button>
      </main>
    );
  }
  if (send !== null && route.name === "public") {
    return <PublicQuote key={route.token} send={send} token={route.token} fallbackLocale={locale} />;
  }
  if (api === null || user === undefined) {
    return (
      <main className="centered" aria-busy="true">
        <div className="spinner" aria-hidden="true" />
        <p role="status">{t.start.loading}</p>
      </main>
    );
  }

  const enter = async (role: Role) => {
    const signedIn = await api.signIn(role);
    session.current = { token: signedIn.token, role };
    writeStored(SESSION_KEY, session.current);
    setUser(signedIn.user);
  };

  if (user === null) return <Entry t={t} locale={locale} setLocale={setLocale} enter={enter} />;

  const signOut = () => {
    void api.signOut().finally(() => {
      session.current = null;
      writeStored(SESSION_KEY, null);
      navigate("/");
      setUser(null);
    });
  };

  return (
    <AppContext value={{ api, user, t, locale, theme, setLocale, setTheme, signOut }}>
      <TextContext value={{ t, locale }}>
        {route.name !== "public" && <Shell route={route} />}
      </TextContext>
    </AppContext>
  );
}

const SECTIONS = [
  { name: "quotes", path: "/", icon: "M5 3h14v18l-3.5-2.2L12 21l-3.5-2.2L5 21zM9 8h6M9 12h6" },
  { name: "customers", path: "/customers", icon: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c.8-4 4-6 8-6s7.200 2 8 6" },
  { name: "prices", path: "/prices", icon: "M4 4h7l9 9-7 7-9-9zM8.500 8.500h.01" },
  { name: "settings", path: "/settings", icon: "M4 7h10M18 7h2M4 17h4M12 17h8M16 5v4M10 15v4" },
] as const;

type SignedInRoute = Exclude<Route, { name: "public" }>;

function sectionOf(route: SignedInRoute): (typeof SECTIONS)[number]["name"] {
  if (route.name === "quote") return "quotes";
  if (route.name === "mailbox") return "settings";
  return route.name === "import" ? "prices" : route.name;
}

function Screen({ route }: { route: SignedInRoute }) {
  switch (route.name) {
    case "quotes":
      return <Quotes />;
    case "quote":
      return <Quote key={route.id} id={route.id} />;
    case "customers":
      return <Customers />;
    case "prices":
      return <Prices />;
    case "import":
      return <PriceImport />;
    case "settings":
      return <Settings />;
    case "mailbox":
      return <Mailbox />;
  }
}

function Shell({ route }: { route: SignedInRoute }) {
  const { t } = useApp();
  const main = useRef<HTMLElement>(null);
  const current = sectionOf(route);
  useEffect(() => {
    scrollTo(0, 0);
  }, [route.name]);
  return (
    <div className="shell">
      <button
        type="button"
        className="skip"
        onClick={() => {
          main.current?.focus();
        }}
      >
        {t.common.skip}
      </button>
      <nav aria-label={t.nav.label}>
        <p className="brand">{t.appName}</p>
        <ul>
          {SECTIONS.map((section) => (
            <li key={section.name}>
              <a href={`#${section.path}`} aria-current={current === section.name ? "page" : undefined}>
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d={section.icon} />
                </svg>
                <span>{t.nav[section.name]}</span>
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <main ref={main} tabIndex={-1}>
        <Screen route={route} />
      </main>
    </div>
  );
}
