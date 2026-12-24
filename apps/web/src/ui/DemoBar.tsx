import { useState } from "react";
import { useApp } from "../context.ts";
import { resetDemo } from "../demo-storage.ts";
import { Author } from "./Author.tsx";
import { Dialog } from "./components.tsx";

/** Says on every screen that this is a demo, and offers the tour and a fresh start. */
export function DemoBar({ forgets, onTour }: { forgets: boolean; onTour: (() => void) | null }) {
  const { t, local } = useApp();
  const [asking, setAsking] = useState(false);
  return (
    <aside className="demo-bar" aria-label={t.demo.label}>
      <Author t={t} />
      <p>{t.demo.bar}</p>
      {onTour !== null && (
        <button type="button" className="quiet" onClick={onTour}>
          {t.demo.tour}
        </button>
      )}
      {local && (
        <button
          type="button"
          className="quiet"
          onClick={() => {
            setAsking(true);
          }}
        >
          {t.demo.reset}
        </button>
      )}
      {forgets && <p className="notice warn">{t.demo.forgets}</p>}
      {asking && (
        <Dialog
          title={t.demo.resetTitle}
          onClose={() => {
            setAsking(false);
          }}
        >
          <p>{t.demo.resetBody}</p>
          <div className="actions end">
            <button
              type="button"
              onClick={() => {
                setAsking(false);
              }}
            >
              {t.common.cancel}
            </button>
            <button type="button" className="primary" onClick={resetDemo}>
              {t.demo.resetConfirm}
            </button>
          </div>
        </Dialog>
      )}
    </aside>
  );
}
