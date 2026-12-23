/**
 * The part of the Web Speech API that dictation uses. TypeScript has no types
 * for the recognizer itself, and most browsers still name it with a prefix.
 * https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition
 */
export interface Recognizer {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: { readonly results: ArrayLike<ArrayLike<{ readonly transcript: string }>> }) => void) | null;
  onerror: ((event: { readonly error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
export type RecognizerClass = new () => Recognizer;

/** `null` in a browser that cannot turn speech into text. */
export function findRecognizer(scope: object): RecognizerClass | null {
  for (const name of ["SpeechRecognition", "webkitSpeechRecognition"]) {
    const found: unknown = Reflect.get(scope, name);
    if (typeof found === "function") return found as RecognizerClass;
  }
  return null;
}

export type DictationProblem = "blocked" | "no_microphone" | "failed";

const PROBLEMS: Readonly<Record<string, DictationProblem | null>> = {
  "not-allowed": "blocked",
  "service-not-allowed": "blocked",
  "audio-capture": "no_microphone",
  // Silence and stopping on purpose are not problems.
  "no-speech": null,
  aborted: null,
};

export interface DictationEvents {
  /** Everything heard since `start`, including the words still being recognized. */
  readonly onText: (heard: string) => void;
  /** Called once, whatever ended it. */
  readonly onEnd: (problem: DictationProblem | null) => void;
}

export interface Dictation {
  /** Stops listening and keeps what was said. */
  readonly stop: () => void;
  /** Stops listening and ignores what had not arrived yet. */
  readonly cancel: () => void;
  readonly isOver: () => boolean;
}

export function startDictation(Recognizer: RecognizerClass, lang: string, events: DictationEvents): Dictation {
  const recognizer = new Recognizer();
  let problem: DictationProblem | null = null;
  let isOver = false;
  const end = () => {
    if (isOver) return;
    isOver = true;
    events.onEnd(problem);
  };
  recognizer.lang = lang;
  recognizer.continuous = true;
  recognizer.interimResults = true;
  recognizer.onresult = ({ results }) => {
    if (isOver) return;
    // Each event brings the whole list again, so nothing is added up here.
    const pieces = Array.from(results, (result) => result[0]?.transcript.trim() ?? "");
    events.onText(pieces.filter((piece) => piece !== "").join(" "));
  };
  recognizer.onerror = ({ error }) => {
    problem = Object.hasOwn(PROBLEMS, error) ? (PROBLEMS[error] ?? null) : "failed";
  };
  recognizer.onend = end;
  try {
    recognizer.start();
  } catch {
    problem = "failed";
    end();
  }
  return {
    stop: () => {
      if (!isOver) recognizer.stop();
    },
    cancel: () => {
      if (isOver) return;
      end();
      recognizer.abort();
    },
    isOver: () => isOver,
  };
}

/** Adds what was dictated after what was already written, within `maxLength`. */
export function withDictation(written: string, heard: string, maxLength: number): string {
  if (heard === "") return written;
  const gap = written === "" || /\s$/u.test(written) ? "" : " ";
  return `${written}${gap}${heard}`.slice(0, maxLength);
}
