import { formatMoney, type Locale } from "@ai-quotes/domain";
import { useEffect, useState, type CSSProperties } from "react";
import type { Dictionary } from "../i18n/index.ts";

/** Items and prices of the sample price list, so the drawing never promises other numbers. */
const LINES = [15_800, 47_200, 38_000] as const;
const TOTAL = LINES.reduce((sum, cents) => sum + cents, 0);
const TYPING_MS = 34;
/** After the notes are written: each line, the total, the signature, and a pause to read it all. */
const AFTER_MS = [500, 1_150, 1_800, 2_500, 3_400, 8_500] as const;
const DONE = AFTER_MS.length - 1;

/**
 * What the app does, drawn: a job said out loud becomes a quote that gets signed.
 * Decoration only; the same is said in words next to it.
 */
export function Show({ t, locale }: { t: Dictionary; locale: Locale }) {
  const [calm] = useState(() => matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [round, setRound] = useState(0);
  const [typed, setTyped] = useState(0);
  const [step, setStep] = useState(0);
  const parts = t.show.job;
  const length = parts.join("").length;

  useEffect(() => {
    if (calm) return;
    const timers = Array.from({ length }, (_, index) =>
      setTimeout(() => {
        setTyped(index + 1);
      }, 400 + index * TYPING_MS),
    );
    const written = 400 + length * TYPING_MS;
    AFTER_MS.forEach((wait, index) => {
      timers.push(
        setTimeout(() => {
          if (index < DONE) {
            setStep(index + 1);
            return;
          }
          setTyped(0);
          setStep(0);
          setRound((value) => value + 1);
        }, written + wait),
      );
    });
    return () => {
      timers.forEach(clearTimeout);
    };
  }, [calm, length, round]);

  const shownStep = calm ? DONE : step;
  const shownLength = calm ? length : typed;
  let start = 0;
  return (
    <div className="show" aria-hidden="true" key={round}>
      <div className={`show-voice ${shownLength < length ? "on" : ""}`}>
        <span className="show-wave">
          {Array.from({ length: 14 }, (_, index) => (
            <i key={index} style={{ "--n": index } as CSSProperties} />
          ))}
        </span>
        <p>
          {parts.map((part, index) => {
            const text = part.slice(0, Math.max(0, shownLength - start));
            start += part.length;
            // Every second part is what the app recognizes.
            const line = (index - 1) / 2;
            return index % 2 === 0 ? (
              <span key={part}>{text}</span>
            ) : (
              <mark key={part} className={shownStep > line ? "on" : ""}>
                {text}
              </mark>
            );
          })}
        </p>
      </div>
      <div className="show-paper">
        <header>
          <b>Maple Harbor</b>
          <span>{t.show.quote} #13</span>
        </header>
        <ul>
          {LINES.map((cents, index) => (
            <li key={cents} className={shownStep > index ? "on" : ""}>
              <span>
                {t.show.lines[index]?.[0]}
                <small>{t.show.lines[index]?.[1]}</small>
              </span>
              <b>{formatMoney(cents, locale, "USD")}</b>
            </li>
          ))}
        </ul>
        <p className={`show-total ${shownStep > 3 ? "on" : ""}`}>
          <span>{t.show.total}</span>
          <b>{formatMoney(TOTAL, locale, "USD")}</b>
        </p>
        <div className={`show-sign ${shownStep > 4 ? "on" : ""}`}>
          <svg viewBox="0 0 220 60">
            <path d="M8 42C22 8 34 6 32 28S18 56 30 44s16-24 24-22-8 22 2 22 12-20 20-20-4 20 4 20 10-14 16-14 0 14 8 14 14-34 22-34-12 34-2 34 14-16 22-16 2 16 12 14 18-10 34-14" />
          </svg>
          <span>{t.show.accepted}</span>
        </div>
      </div>
    </div>
  );
}
