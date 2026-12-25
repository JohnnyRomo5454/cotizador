import { roleSchema, type Currency, type Locale } from "@ai-quotes/domain";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { z } from "zod";
import { ApiFailure, createApi, type Api, type Identity, type SignedIn } from "./api.ts";
import { backendKind, startBackend, type Backend, type Send } from "./backend.ts";
import { AppContext, TextContext, useApp } from "./context.ts";
import { isDemoUntouched, markDemoUsed, resetDemo } from "./demo-storage.ts";
import { dictionaries } from "./i18n/index.ts";
import { applyPreferences, initialLocale, initialTheme, readStored, writeStored } from "./preferences.ts";
import { askForSample } from "./sample-run.ts";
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
import { DemoBar } from "./ui/DemoBar.tsx";
import { draftPath, Tour } from "./ui/Tour.tsx";

const SESSION_KEY = "ai-quotes.session";
const sessionSchema = z.object({ token: z.string(), role: roleSchema });
type Stored = z.infer<typeof sessionSchema>;

// Started once per visit, however many times React mounts the app.
let starting: Promise<Backend> | null = null;
const start = () => (starting ??= startBackend());

export function App() {
  const [kind] = useState(backendKind);
  const [backend, setBackend] = useState<Backend | null>(null);
  const [failed, setFailed] = useState(false);
  const session = useRef<Stored | null>(readStored(SESSION_KEY, sessionSchema));
  // Without a session there is nothing to check, so the first screen need not wait for the backend.
  const [identity, setIdentity] = useState<Identity | null | undefined>(() => (session.current === null ? null : undefined));
  const [locale, setLocale] = useState<Locale>(initialLocale);
  const [theme, setTheme] = useState(initialTheme);
  const [tour, setTour] = useState<number | null>(null);
  const t = dictionaries[locale];
  const route = useRoute();
  const isPublic = route.name === "public";

  useEffect(() => {
    applyPreferences(locale, theme);
    // The customer's page sets the language of the quote; leaving it brings this one back.
  }, [locale, theme, isPublic]);

  useEffect(() => {
    start().then(setBackend, () => {
      console.error("The app did not start.");
      setFailed(true);
    });
  }, []);

  const client = useCallback(
    (send: Send): Api =>
      createApi(
        send,
        () => session.current?.token ?? null,
        () => {
          session.current = null;
          writeStored(SESSION_KEY, null);
          setIdentity(null);
          setTour(null);
        },
      ),
    [],
  );
  const api = useMemo(() => (backend === null ? null : client(backend.send)), [backend, client]);

  useEffect(() => {
    if (api === null || session.current === null) return;
    api.session().then(
      setIdentity,
      (error: unknown) => {
        // An expired session was already cleared. Anything else is a real failure.
        if (!(error instanceof ApiFailure && error.status === 401)) setFailed(true);
      },
    );
  }, [api]);

  if (failed) {
    return (
      <main className="centered">
        <h1>{kind === "browser" ? t.start.failedTitle : t.start.failedServerTitle}</h1>
        <p>{kind === "browser" ? t.start.failed : t.start.failedServer}</p>
        <div className="actions">
          <button
            type="button"
            onClick={() => {
              location.reload();
            }}
          >
            {t.common.retry}
          </button>
          {kind === "browser" && (
            <button type="button" onClick={resetDemo}>
              {t.demo.reset}
            </button>
          )}
        </div>
      </main>
    );
  }

  const loading = (
    <main className="centered" aria-busy="true">
      <div className="spinner" aria-hidden="true" />
      <p role="status">{kind === "browser" ? t.entry.preparing : t.common.loading}</p>
    </main>
  );
  const local = kind === "browser";
  if (route.name === "public") {
    if (backend === null) return loading;
    return <PublicQuote key={route.token} send={backend.send} token={route.token} fallbackLocale={locale} local={local} />;
  }
  // A real install has to say how people get in before the first screen can be drawn.
  if (identity === undefined || (backend === null && !local)) return loading;

  const enterWith = async (request: (client: Api) => Promise<SignedIn>) => {
    const signedIn = await request(client((await start()).send));
    session.current = { token: signedIn.token, role: signedIn.user.role };
    writeStored(SESSION_KEY, session.current);
    if (local) markDemoUsed();
    setIdentity(signedIn);
  };

  if (identity === null) {
    return (
      <Entry
        t={t}
        locale={locale}
        setLocale={(next) => {
          setLocale(next);
          if (!local || !isDemoUntouched()) return;
          // The sample prices and jobs were made in the other language.
          applyPreferences(next, theme);
          resetDemo();
        }}
        demo={backend?.demo ?? local}
        forgets={backend?.forgets ?? false}
        enter={async (role, first) => {
          await enterWith((fresh) => fresh.signIn(role));
          setTour(first === "tour" ? 0 : null);
          if (first !== "draft") {
            navigate("/");
            return;
          }
          askForSample();
          navigate(await draftPath(client((await start()).send)));
        }}
        signIn={
          backend?.password === true
            ? (email, password) => enterWith((fresh) => fresh.signInWithPassword(email, password))
            : null
        }
      />
    );
  }
  if (api === null || backend === null) return loading;

  const signOut = () => {
    void api.signOut().finally(() => {
      session.current = null;
      writeStored(SESSION_KEY, null);
      navigate("/");
      setTour(null);
      setIdentity(null);
    });
  };
  const { user, company } = identity;
  /** Every session is closed, this one too, and the answer brings a new one. */
  const changePassword = async (current: string, next: string) => {
    const signedIn = await api.changePassword(current, next);
    session.current = { token: signedIn.token, role: signedIn.user.role };
    writeStored(SESSION_KEY, session.current);
  };
  const setCurrency = (currency: Currency) => {
    setIdentity({ user, company: { ...company, currency } });
  };

  return (
    <AppContext
      value={{
        api,
        user,
        t,
        locale,
        currency: company.currency,
        theme,
        setLocale,
        setCurrency,
        setTheme,
        signOut,
        changePassword: backend.password ? changePassword : null,
        demo: backend.demo,
        local,
      }}
    >
      <TextContext value={{ t, locale }}>
        <Shell route={route} forgets={backend.forgets} tour={tour} setTour={setTour} />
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

interface ShellProps {
  readonly route: SignedInRoute;
  readonly forgets: boolean;
  /** The step of the guided tour on screen, or `null`. */
  readonly tour: number | null;
  readonly setTour: (step: number | null) => void;
}

function Shell({ route, forgets, tour, setTour }: ShellProps) {
  const { t, demo, user } = useApp();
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
        {demo && (
          <DemoBar
            forgets={forgets}
            // The tour ends with sending, which only the owner does.
            onTour={
              user.role === "owner"
                ? () => {
                    setTour(0);
                    navigate("/");
                  }
                : null
            }
          />
        )}
        {tour !== null && (
          <Tour
            step={tour}
            onStep={setTour}
            onClose={() => {
              setTour(null);
            }}
          />
        )}
        <Screen route={route} />
      </main>
    </div>
  );
}
