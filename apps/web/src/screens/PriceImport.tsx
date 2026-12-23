import { formatMoney } from "@ai-quotes/domain";
import { useRef, useState } from "react";
import type { ImportPreview } from "../api.ts";
import { useApp } from "../context.ts";
import { ErrorNote, Field, PageHeader } from "../ui/components.tsx";
import { useAction } from "../ui/hooks.ts";
import { readTextFile } from "../text-file.ts";

const SHOWN_ROWS = 100;

const SAMPLES = {
  en: "name,category,unit,price,cost\nPaint fence,Painting,linear ft,6.50,3.10\nPressure washing,Exterior,sq ft,0.45,0.15\n",
  es: "partida;categoria;unidad;precio;costo\nPintar cerca;Pintura;pie lineal;6,50;3,10\nLavado a presión;Exterior;pie2;0,45;0,15\n",
} as const;

export function PriceImport() {
  const { api, t, locale, user } = useApp();
  const [csv, setCsv] = useState("");
  // What is in the box now, for answers that arrive after it changed.
  const latest = useRef("");
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [skip, setSkip] = useState(false);
  const [done, setDone] = useState(false);
  const { busy, error, run } = useAction();

  const change = (text: string) => {
    setCsv(text);
    latest.current = text;
    setPreview(null);
    setDone(false);
  };
  const rowsToSave = preview === null ? 0 : preview.counts.create + preview.counts.update;
  const blocked = preview !== null && preview.counts.error > 0 && !skip;

  return (
    <>
      <p>
        <a href="#/prices">← {t.import.back}</a>
      </p>
      <PageHeader title={t.import.title} />
      {user.role !== "owner" ? (
        <p className="notice">{t.prices.readOnly}</p>
      ) : (
        <div className="card">
          <p>{t.import.lead}</p>
          <p>
            <a href={`data:text/csv;charset=utf-8,${encodeURIComponent(SAMPLES[locale])}`} download="price-list.csv">
              {t.import.sample}
            </a>
          </p>
          <Field label={t.import.file}>
            {(ids) => (
              <input
                {...ids}
                type="file"
                accept=".csv,.tsv,.txt,text/csv"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  // Cleared so that choosing the same file again, once corrected, reads it again.
                  event.target.value = "";
                  if (file === undefined) return;
                  run(async () => {
                    change(await readTextFile(file));
                  });
                }}
              />
            )}
          </Field>
          <Field label={t.import.paste}>
            {(ids) => (
              <textarea
                {...ids}
                rows={6}
                value={csv}
                spellCheck={false}
                onChange={(event) => {
                  change(event.target.value);
                }}
              />
            )}
          </Field>
          <button
            type="button"
            className="primary"
            disabled={busy || csv.trim() === ""}
            onClick={() => {
              run(async () => {
                setDone(false);
                const result = await api.previewImport(csv);
                // Nobody may confirm a preview of text that is no longer there.
                if (latest.current === csv) setPreview(result);
              });
            }}
          >
            {t.import.preview}
          </button>
          <ErrorNote code={error} />
          {done && (
            <p className="notice ok" role="status">
              {t.import.done}
            </p>
          )}
        </div>
      )}
      {preview !== null && (
        <section className="card">
          <p role="status">
            <strong>
              {t.import.summary(preview.counts.create, preview.counts.update, preview.counts.unchanged, preview.counts.error)}
            </strong>
          </p>
          {preview.ignoredColumns.length > 0 && <p className="hint">{t.import.ignored(preview.ignoredColumns.join(", "))}</p>}
          {preview.rows.length > SHOWN_ROWS && <p className="hint">{t.import.showing(SHOWN_ROWS)}</p>}
          <ul className="list">
            {preview.rows.slice(0, SHOWN_ROWS).map((row) => (
              <li key={row.line} className="row">
                <span className="row-main">
                  <strong>{row.name}</strong>
                  <span className="hint">
                    {t.import.line} {row.line}
                  </span>
                  {row.errors.map((problem) => (
                    <span className="field-error" key={`${problem.code}-${String(problem.column)}`}>
                      {problem.column === null ? t.import.row : t.import.columns[problem.column]}{" "}
                      {t.import.cell[problem.code]}
                    </span>
                  ))}
                </span>
                <span className="row-end">
                  {row.item !== null && (
                    <span className="money">
                      {formatMoney(row.item.unitPriceCents, locale)} / {t.units[row.item.unit]}
                    </span>
                  )}
                  <span className={`badge ${row.action}`}>{t.import.actions[row.action]}</span>
                </span>
              </li>
            ))}
          </ul>
          {preview.counts.error > 0 && (
            <label className="check">
              <input
                type="checkbox"
                checked={skip}
                onChange={(event) => {
                  setSkip(event.target.checked);
                }}
              />
              {t.import.skipErrors}
            </label>
          )}
          <div className="actions end">
            <button
              type="button"
              className="primary"
              disabled={busy || blocked || rowsToSave === 0}
              onClick={() => {
                run(async () => {
                  await api.importPrices(csv, skip);
                  setPreview(null);
                  setCsv("");
                  latest.current = "";
                  setDone(true);
                });
              }}
            >
              {t.import.confirm}
            </button>
          </div>
        </section>
      )}
    </>
  );
}
