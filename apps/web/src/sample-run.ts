/** The first screen can ask for a sample job: the next empty draft that opens writes it and drafts the quote. */
let isWanted = false;

export function askForSample(): void {
  isWanted = true;
}

/** Answers once, so opening another draft later does nothing by itself. */
export function takeSample(): boolean {
  const taken = isWanted;
  isWanted = false;
  return taken;
}
