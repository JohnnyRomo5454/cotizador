import type { CustomerDocument } from "@ai-quotes/domain";
import { useEffect, useState } from "react";
import { useApp } from "../context.ts";
import type { DraftSaver } from "../editor/saver.ts";
import { CheckField, Dialog, ErrorNote, Loaded } from "../ui/components.tsx";
import { useAction, useResource } from "../ui/hooks.ts";
import { QuoteDocument } from "../ui/QuoteDocument.tsx";

interface Props {
  readonly quoteId: string;
  readonly version: number;
  /** What the customer will see, as it is on screen. */
  readonly document: CustomerDocument;
  readonly logoUrl: string | null;
  readonly customerEmail: string | null;
  readonly saver: DraftSaver;
  readonly isSaved: boolean;
  readonly onClose: () => void;
  /** With the link, unless it had been sent before. */
  readonly onSent: (url: string | null) => void;
}

/** The last look before the customer gets it. Nothing is sent without passing here. */
export function SendQuote(props: Props) {
  const { api, t } = useApp();
  const { quoteId, saver, isSaved, customerEmail } = props;
  const sending = useResource(quoteId, () => api.sending(quoteId));
  const [email, setEmail] = useState(true);
  const [remind, setRemind] = useState(true);
  const { busy, error, run } = useAction();
  useEffect(() => {
    saver.flush();
  }, [saver]);
  return (
    <Dialog title={t.sending.title} wide onClose={props.onClose}>
      <p>{t.sending.review}</p>
      <div className="paper">
        <QuoteDocument quote={props.document} logoUrl={props.logoUrl} headingLevel={3} />
      </div>
      <Loaded resource={sending}>
        {({ email: service }) => {
          const address = service === "off" ? null : customerEmail;
          return (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                if (!isSaved) return;
                run(async () => {
                  const { url } = await api.sendQuote(quoteId, {
                    version: props.version,
                    revision: saver.savedRevision,
                    email: address !== null && email,
                    remind: address !== null && remind,
                  });
                  props.onSent(url);
                });
              }}
            >
              {address === null ? (
                <p className="notice">{service === "off" ? t.sending.emailOff : t.sending.noEmail}</p>
              ) : (
                <>
                  <CheckField label={t.sending.email(address)} checked={email} onChecked={setEmail} />
                  <CheckField label={t.sending.remind} checked={remind} onChecked={setRemind} />
                  {service === "demo" && <p className="notice">{t.sending.demoEmail}</p>}
                </>
              )}
              <ErrorNote code={error} />
              <div className="actions end">
                <button type="button" onClick={props.onClose}>
                  {t.common.cancel}
                </button>
                <button type="submit" className="primary" disabled={busy || !isSaved}>
                  {isSaved ? t.sending.confirm : t.sending.waiting}
                </button>
              </div>
            </form>
          );
        }}
      </Loaded>
    </Dialog>
  );
}
