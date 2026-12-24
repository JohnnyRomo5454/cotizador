import type { Api } from "../api.ts";
import { useApp } from "../context.ts";
import { navigate } from "../router.ts";
import { useAction } from "./hooks.ts";

export const TOUR_STEPS = 5;
/** Enough to find an empty draft among the sample ones. */
const DRAFTS_LOOKED_AT = 20;

/** An empty draft to try the assistant on, or any draft, or the list to create one. */
export async function draftPath(api: Api): Promise<string> {
  const { items } = await api.quotes({ status: "draft", limit: DRAFTS_LOOKED_AT });
  const draft = items.find((quote) => quote.totalCents === 0) ?? items[0];
  return draft === undefined ? "/" : `/quotes/${draft.id}`;
}

/** The screen each step talks about. The fourth one stays on the quote of the third. */
export async function tourPath(api: Api, step: number): Promise<string | null> {
  if (step === 0) return "/";
  if (step === 1) return "/prices";
  if (step === 2) return draftPath(api);
  if (step === 4) return "/mailbox";
  return null;
}

interface Props {
  /** From 0. */
  readonly step: number;
  readonly onStep: (step: number) => void;
  readonly onClose: () => void;
}

/** Five steps from a price list to an accepted quote. It is part of the page, so it never covers a control. */
export function Tour({ step, onStep, onClose }: Props) {
  const { api, t } = useApp();
  const { busy, run } = useAction();
  const texts = t.tour.steps[step];
  const go = (next: number) => {
    run(async () => {
      const path = await tourPath(api, next);
      onStep(next);
      if (path !== null) navigate(path);
    });
  };
  return (
    <section className="card tour" aria-label={t.tour.label}>
      <div aria-live="polite">
        <p className="tour-step">
          {t.tour.step(step + 1)}
          <span className="tour-bar" aria-hidden="true">
            {Array.from({ length: TOUR_STEPS }, (_, index) => (
              <i key={index} className={index <= step ? "on" : ""} />
            ))}
          </span>
        </p>
        <h2>{texts?.title}</h2>
        <p>{texts?.text}</p>
      </div>
      <div className="actions">
        {step > 0 && (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              go(step - 1);
            }}
          >
            {t.tour.back}
          </button>
        )}
        {step < TOUR_STEPS - 1 ? (
          <button
            type="button"
            className="primary"
            disabled={busy}
            onClick={() => {
              go(step + 1);
            }}
          >
            {t.tour.next}
          </button>
        ) : (
          <button type="button" className="primary" onClick={onClose}>
            {t.tour.finish}
          </button>
        )}
        {step < TOUR_STEPS - 1 && (
          <button type="button" className="quiet" onClick={onClose}>
            {t.tour.close}
          </button>
        )}
      </div>
    </section>
  );
}
