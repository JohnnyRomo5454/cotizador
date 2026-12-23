const WINDOW_MS = 15 * 60_000;
const MAX_FAILURES = 20;
/** Addresses remembered at once, so that nobody can fill the memory. */
const MAX_ADDRESSES = 10_000;

/**
 * Stops whoever keeps trying links that do not exist. The links are far too
 * long to be guessed; this keeps the attempts from costing anything.
 *
 * It counts in memory, so each running server counts on its own.
 */
export class AttemptLimit {
  private readonly failures = new Map<string, { count: number; until: number }>();
  private readonly now: () => Date;
  private readonly max: number;
  constructor(now: () => Date, max = MAX_FAILURES) {
    this.now = now;
    this.max = max;
  }

  isBlocked(address: string): boolean {
    const entry = this.failures.get(address);
    if (entry === undefined) return false;
    if (entry.until <= this.now().getTime()) {
      this.failures.delete(address);
      return false;
    }
    return entry.count >= this.max;
  }

  /** Takes back one attempt that turned out to be good. */
  forgive(address: string): void {
    const entry = this.failures.get(address);
    if (entry !== undefined && entry.count > 0) entry.count -= 1;
  }

  recordFailure(address: string): void {
    const now = this.now().getTime();
    const entry = this.failures.get(address);
    if (entry !== undefined && entry.until > now) {
      entry.count += 1;
      return;
    }
    this.failures.delete(address);
    // The first one in is the first one out.
    const [oldest] = this.failures.keys();
    if (this.failures.size >= MAX_ADDRESSES && oldest !== undefined) this.failures.delete(oldest);
    this.failures.set(address, { count: 1, until: now + WINDOW_MS });
  }
}
