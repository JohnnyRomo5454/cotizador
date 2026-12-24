import { MAX_JOB_LENGTH, SAMPLE_JOBS } from "@ai-quotes/ai";
import type { ProposedDraft } from "@ai-quotes/api";
import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { codeOf } from "../api.ts";
import { useApp } from "../context.ts";
import { readStored, writeStored } from "../preferences.ts";
import { takeSample } from "../sample-run.ts";
import { ErrorNote, Field } from "../ui/components.tsx";
import { useAction, useResource } from "../ui/hooks.ts";
import { findRecognizer, startDictation, withDictation, type Dictation, type DictationProblem } from "./dictation.ts";

const notesSchema = z.object({ job: z.string(), questions: z.array(z.string()) });
const notesKey = (userId: string, quoteId: string) => `ai-quotes.notes.${userId}.${quoteId}`;
const SPEECH_LANGUAGE = { en: "en-US", es: "es-US" } as const;
/** The answer may still be on its way, so trying again asks for the same one. */
const TYPING_MS = 18;
/** Time to read the job before it becomes a quote. */
const READING_MS = 900;
const MAY_STILL_ARRIVE = new Set(["unknown", "ai_in_progress"]);

interface Props {
  readonly quoteId: string;
  /** Whether the quote already has work in it. */
  readonly hasLines: boolean;
  /** Puts the draft in the quote, and says how many of its lines need the contractor. */
  readonly onDraft: (draft: ProposedDraft) => { readonly added: number; readonly toReview: number };
  readonly onUndo: () => void;
}

/** Turns notes into lines to review. Without a model, the rest of the editor works the same. */
export function Assistant(props: Props) {
  const { api, t, user } = useApp();
  const status = useResource("assistant", () => api.assistant());
  // Questions that are still open are never hidden behind a closed panel.
  const [startsOpen] = useState(
    () => !props.hasLines || (readStored(notesKey(user.id, props.quoteId), notesSchema)?.questions.length ?? 0) > 0,
  );
  if (status.loading) return null;
  if (status.data === undefined || status.data === null) {
    return <p className="notice">{t.assistant.unavailable}</p>;
  }
  const { kind, photosRead } = status.data;
  return (
    <details className="card assistant" open={startsOpen}>
      <summary>
        <h2>{t.assistant.title}</h2>
      </summary>
      <p>{t.assistant.lead}</p>
      <Notes {...props} isDemo={kind === "demo"} />
      <p className="hint assistant-about">
        {kind === "demo" ? t.assistant.demo : t.assistant.live(photosRead)}{" "}
        {photosRead === 0 && t.assistant.demoPhotos}
      </p>
    </details>
  );
}

function Notes({ quoteId, hasLines, onDraft, onUndo, isDemo }: Props & { readonly isDemo: boolean }) {
  const { api, t, locale, user } = useApp();
  const storageKey = notesKey(user.id, quoteId);
  const [notes, setNotes] = useState(() => readStored(storageKey, notesSchema) ?? { job: "", questions: [] });
  const [result, setResult] = useState<{ added: number; toReview: number } | "undone" | null>(null);
  const attempt = useRef<{ requestId: string; job: string; locale: typeof locale } | null>(null);
  const { busy, error, run } = useAction();
  useEffect(() => {
    writeStored(storageKey, notes.job === "" && notes.questions.length === 0 ? null : notes);
  }, [storageKey, notes]);
  const { dictation, toggle, cancel } = useDictation(notes.job, (job) => {
    setNotes((current) => ({ ...current, job }));
  });

  const typing = useRef<readonly ReturnType<typeof setTimeout>[]>([]);
  const write = (job: string) => {
    cancel();
    typing.current.forEach(clearTimeout);
    setNotes((current) => ({ ...current, job }));
  };
  const propose = (written: string) => {
    const job = written.trim();
    if (job === "") return;
    cancel();
    run(async () => {
      setResult(null);
      const previous = attempt.current;
      const request =
        previous?.job === job && previous.locale === locale ? previous : { requestId: crypto.randomUUID(), job, locale };
      attempt.current = request;
      try {
        const draft = await api.draftWithAssistant(quoteId, request);
        attempt.current = null;
        setNotes((current) => ({ ...current, questions: [...draft.questions] }));
        setResult(onDraft(draft));
      } catch (failure) {
        if (!MAY_STILL_ARRIVE.has(codeOf(failure))) attempt.current = null;
        throw failure;
      }
    });
  };

  /** Whoever asked for a sample sees it being written, and then the quote it makes. */
  const [sample] = useState(() =>
    isDemo && !hasLines && notes.job === "" && takeSample() ? SAMPLE_JOBS.find((job) => job.locale === locale)?.job : undefined,
  );
  const play = useRef(propose);
  useEffect(() => {
    play.current = propose;
  });
  useEffect(() => {
    if (sample === undefined) return;
    const isCalm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const show = (length: number) => {
      setNotes((current) => ({ ...current, job: sample.slice(0, length) }));
    };
    const timers = isCalm
      ? [setTimeout(show, 0, sample.length)]
      : Array.from(sample, (_, index) => setTimeout(show, index * TYPING_MS, index + 1));
    timers.push(
      setTimeout(
        () => {
          play.current(sample);
        },
        (isCalm ? 0 : sample.length * TYPING_MS) + READING_MS,
      ),
    );
    typing.current = timers;
    return () => {
      timers.forEach(clearTimeout);
    };
  }, [sample]);

  return (
    <>
      {isDemo && (
        <fieldset className="samples" disabled={busy}>
          <legend>{t.assistant.samples}</legend>
          <div className="actions">
            {SAMPLE_JOBS.filter((sample) => sample.locale === locale).map((sample) => (
              <button
                key={sample.id}
                type="button"
                onClick={() => {
                  write(sample.job);
                }}
              >
                {sample.title}
              </button>
            ))}
          </div>
        </fieldset>
      )}
      <Field label={t.assistant.jobLabel} hint={t.assistant.jobHint}>
        {(ids) => (
          <textarea
            {...ids}
            rows={5}
            maxLength={MAX_JOB_LENGTH}
            value={notes.job}
            onFocus={() => {
              typing.current.forEach(clearTimeout);
            }}
            onChange={(event) => {
              write(event.target.value);
            }}
          />
        )}
      </Field>
      <div className="actions">
        <button type="button" className="primary" disabled={busy || notes.job.trim() === ""} onClick={() => {
            propose(notes.job);
          }}>
          {t.assistant.propose}
        </button>
        {dictation.isSupported && (
          <button type="button" disabled={busy} onClick={toggle}>
            {dictation.isListening ? t.assistant.stopDictating : t.assistant.dictate}
          </button>
        )}
      </div>
      <p className="hint">{dictation.isSupported ? t.assistant.dictationNote : t.assistant.noDictation}</p>
      {dictation.problem !== null && (
        <p className="notice warn" role="alert">
          {t.assistant.dictationProblems[dictation.problem]}
        </p>
      )}
      <ErrorNote code={error} />
      <div role="status" className="assistant-result">
        {dictation.isListening && <p>{t.assistant.listening}</p>}
        {busy && <p>{t.assistant.working}</p>}
        {result === "undone" && <p>{t.assistant.undone}</p>}
        {result !== null && result !== "undone" && (
          <p>
            {result.added === 0 ? t.assistant.nothing : t.assistant.added(result.added)}{" "}
            {result.toReview > 0 && t.assistant.toReview(result.toReview)}
          </p>
        )}
      </div>
      {result !== null && result !== "undone" && result.added > 0 && (
        <button
          type="button"
          className="undo"
          onClick={() => {
            onUndo();
            setNotes((current) => ({ ...current, questions: [] }));
            setResult("undone");
          }}
        >
          {t.assistant.undo}
        </button>
      )}
      {notes.questions.length > 0 && (
        <div className="notice warn">
          <h3>{t.assistant.questions}</h3>
          <ul>
            {notes.questions.map((question) => (
              <li key={question}>{question}</li>
            ))}
          </ul>
          <button
            type="button"
            onClick={() => {
              setNotes((current) => ({ ...current, questions: [] }));
            }}
          >
            {t.assistant.settled}
          </button>
        </div>
      )}
    </>
  );
}

function useDictation(written: string, onText: (text: string) => void) {
  const { locale } = useApp();
  const [Recognizer] = useState(() => ({ type: findRecognizer(window) }));
  const [state, setState] = useState<{ isListening: boolean; problem: DictationProblem | null }>({
    isListening: false,
    problem: null,
  });
  const active = useRef<Dictation | null>(null);
  // Leaving the screen turns the microphone off.
  useEffect(
    () => () => {
      active.current?.cancel();
    },
    [],
  );
  return {
    dictation: { ...state, isSupported: Recognizer.type !== null },
    toggle: () => {
      if (active.current !== null) {
        active.current.stop();
        return;
      }
      if (Recognizer.type === null) return;
      setState({ isListening: true, problem: null });
      const session = startDictation(Recognizer.type, SPEECH_LANGUAGE[locale], {
        onText: (heard) => {
          onText(withDictation(written, heard, MAX_JOB_LENGTH));
        },
        onEnd: (problem) => {
          active.current = null;
          setState({ isListening: false, problem });
        },
      });
      // It ends at once when the browser refuses to start.
      active.current = session.isOver() ? null : session;
    },
    cancel: () => {
      active.current?.cancel();
    },
  };
}
