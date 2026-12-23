import type { DraftInput } from "@ai-quotes/domain";
import { z } from "zod";
import { quoteFormSchema, type QuoteForm } from "./form.ts";

/** What is kept on this device while a change is not yet saved. */
export const backupSchema = z.object({
  /** The revision the changes were made on. */
  revision: z.number(),
  form: quoteFormSchema,
  /** The last draft sent to the server, as JSON, to recognize it after a reload. */
  sent: z.string().nullable(),
});
export type Backup = z.infer<typeof backupSchema>;

export type SaveStatus = "saved" | "pending" | "saving" | "invalid" | "failed" | "conflict" | "locked";

export interface SaverOptions {
  readonly revision: number;
  /** The draft the server has, as JSON. */
  readonly saved: string;
  readonly delayMs: number;
  readonly send: (revision: number, draft: DraftInput) => Promise<{ readonly revision: number }>;
  readonly store: (backup: Backup | null) => void;
  readonly onStatus: (status: SaveStatus) => void;
  /** Reads the code of a failed `send`. */
  readonly codeOf: (error: unknown) => string;
}

/**
 * Saves a draft as it is written: keeps every change on the device at once, and
 * sends it to the server after a short pause, one request at a time.
 */
export class DraftSaver {
  private revision: number;
  private saved: string;
  private sent: string | null = null;
  private form: QuoteForm | null = null;
  private draft: DraftInput | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private inFlight = false;
  private stopped = false;

  private readonly options: SaverOptions;

  constructor(options: SaverOptions) {
    this.options = options;
    this.revision = options.revision;
    this.saved = options.saved;
  }

  /** The revision the server has of what was last saved. */
  get savedRevision(): number {
    return this.revision;
  }

  update(form: QuoteForm, draft: DraftInput | null): void {
    this.form = form;
    this.draft = draft;
    this.clearTimer();
    if (this.stopped) {
      this.keep();
      return;
    }
    if (draft === null) {
      this.keep();
      this.options.onStatus("invalid");
      return;
    }
    if (!this.inFlight && JSON.stringify(draft) === this.saved) {
      this.options.store(null);
      this.options.onStatus("saved");
      return;
    }
    this.keep();
    this.options.onStatus(this.inFlight ? "saving" : "pending");
    this.timer = setTimeout(() => {
      this.flush();
    }, this.options.delayMs);
  }

  /** Sends what is waiting now, without the pause. */
  flush(): void {
    this.clearTimer();
    const { draft } = this;
    if (this.stopped || this.inFlight || draft === null) return;
    const body = JSON.stringify(draft);
    if (body === this.saved) return;
    this.inFlight = true;
    this.sent = body;
    this.keep();
    this.options.onStatus("saving");
    this.options.send(this.revision, draft).then(
      ({ revision }) => {
        this.inFlight = false;
        this.revision = revision;
        this.saved = body;
        this.settle();
      },
      (error: unknown) => {
        this.inFlight = false;
        const code = this.options.codeOf(error);
        if (code === "changed_by_someone_else" || code === "quote_not_editable") {
          this.stopped = true;
          this.options.onStatus(code === "quote_not_editable" ? "locked" : "conflict");
        } else this.options.onStatus("failed");
      },
    );
  }

  /** After a save: either everything is stored, or what was typed meanwhile goes next. */
  private settle(): void {
    if (this.draft === null) {
      this.keep();
      this.options.onStatus("invalid");
    } else if (JSON.stringify(this.draft) === this.saved) {
      this.options.store(null);
      this.options.onStatus("saved");
    } else this.flush();
  }

  private keep(): void {
    if (this.form !== null) this.options.store({ revision: this.revision, form: this.form, sent: this.sent });
  }

  private clearTimer(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }
}

export type Start =
  /** Nothing is waiting: show what the server has. */
  | { readonly kind: "server" }
  /** Continue with the changes that were not saved. */
  | { readonly kind: "restore"; readonly form: QuoteForm }
  /** The quote moved on by other means: the person decides which to keep. */
  | { readonly kind: "ask"; readonly form: QuoteForm };

/** What to show when a quote is opened and this device still holds changes. */
export function decideStart(
  backup: Backup | null,
  server: { readonly revision: number; readonly draft: string },
  draftOfForm: (form: QuoteForm) => string | null,
): Start {
  if (backup === null) return { kind: "server" };
  const { form } = backup;
  // Either nothing changed on the server, or what changed is our own last save.
  if (backup.revision === server.revision || backup.sent === server.draft) return { kind: "restore", form };
  if (draftOfForm(form) === server.draft) return { kind: "server" };
  return { kind: "ask", form };
}
