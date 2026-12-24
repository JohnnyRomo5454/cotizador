import type { Customer } from "@ai-quotes/db";
import { useState } from "react";
import type { CompanyView, QuoteView } from "../api.ts";
import { useApp } from "../context.ts";
import { Editor } from "../editor/Editor.tsx";
import { navigate } from "../router.ts";
import { ErrorNote, Loaded } from "../ui/components.tsx";
import { useAction, useBlobUrl, useResource } from "../ui/hooks.ts";
import { SentQuote } from "./SentQuote.tsx";

export interface QuoteData {
  readonly quote: QuoteView;
  readonly company: CompanyView;
  readonly customer: Customer;
}

export function Quote({ id }: { id: string }) {
  const { api, t } = useApp();
  // Loading again builds the screen again, from what the server has now.
  const [round, setRound] = useState(0);
  // The only time a link can be shown is right after making it.
  const [freshLink, setFreshLink] = useState<string | null>(null);
  const data = useResource(`${id}|${String(round)}`, async () => {
    const [quote, company] = await Promise.all([api.quote(id), api.company()]);
    return { quote, company, customer: await api.customer(quote.customerId), round };
  });
  const reload = () => {
    setFreshLink(null);
    setRound((value) => value + 1);
  };
  const showSent = (url: string | null) => {
    reload();
    setFreshLink(url);
  };
  return (
    <>
      <p className="back">
        <a href="#/">← {t.editor.back}</a>
      </p>
      <Loaded resource={data}>
        {(loaded) =>
          loaded.round !== round || loaded.quote.id !== id ? null : loaded.quote.status === "draft" ? (
            <Editor key={round} data={loaded} onReload={reload} onSent={showSent} />
          ) : (
            <SentQuote key={round} data={loaded} freshLink={freshLink} onReload={reload} />
          )
        }
      </Loaded>
    </>
  );
}

/** `version` changes when another picture was just uploaded. */
export function useLogo(company: CompanyView, version = 0): string | null {
  const { api } = useApp();
  return useBlobUrl(company.logoType === null ? null : `logo-${String(version)}`, () => api.logo());
}

export function QuoteHeading({ quote }: { quote: QuoteView }) {
  const { t } = useApp();
  return (
    <p className="meta">
      <span className={`badge ${quote.status}`}>{t.status[quote.status]}</span>
      <span>{t.editor.version(quote.version)}</span>
    </p>
  );
}

export function DuplicateButton({ id }: { id: string }) {
  const { api, t } = useApp();
  const { busy, error, run } = useAction();
  return (
    <>
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          run(async () => {
            const copy = await api.duplicateQuote(id);
            navigate(`/quotes/${copy.id}`);
          });
        }}
      >
        {t.editor.duplicate}
      </button>
      <ErrorNote code={error} />
    </>
  );
}
