/** An email of plain text. */
export interface OutgoingMail {
  /** The same on every attempt, so a provider that supports it can discard a repeated one. */
  readonly id: string;
  readonly to: string;
  /** The company it is written for. The customer answers to them, not to us. */
  readonly fromName: string;
  readonly subject: string;
  readonly text: string;
}

/**
 * Sends email. It resolves once the provider has taken the message and rejects
 * when it did not; it must also give up on its own after a few seconds.
 */
export interface Mailer {
  send(mail: OutgoingMail): Promise<void>;
}

/** Delivers nothing. The demo keeps a copy of each message and shows it in its own mailbox. */
export const demoMailer: Mailer = { send: () => Promise.resolve() };
