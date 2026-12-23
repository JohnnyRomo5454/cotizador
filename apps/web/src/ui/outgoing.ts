/** A message on its way. The id is what lets the backend store it only once. */
export interface Outgoing {
  readonly id: string;
  readonly text: string;
}

/**
 * The same text keeps its id when it has to be sent again. A changed text gets
 * a new one: the first attempt may have been stored although its answer was
 * lost, and with the same id the correction would be ignored.
 */
export function outgoing(previous: Outgoing | null, text: string, newId: () => string): Outgoing {
  return previous?.text === text ? previous : { id: newId(), text };
}
