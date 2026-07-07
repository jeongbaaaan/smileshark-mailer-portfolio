/**
 * Ephemeral storage for the OAuth state → PKCE verifier mapping.
 *
 * Lives only between /auth/google/start and /auth/google/callback. After the
 * callback consumes the entry (success or failure), it is deleted. Entries
 * older than `ttlMs` are also discarded — limits the window for replay if a
 * stale state somehow gets injected.
 *
 * Implementation: in-memory Map. ADR-0009 covers why we don't need anything
 * heavier (single-user desktop app; entry lifetime is seconds).
 */

export interface AuthStateEntry {
  verifier: string;
  createdAt: number;
}

export interface AuthStateStoreOpts {
  /** Time-to-live in ms. Default 10 minutes — Google's auth URL is also short-lived. */
  ttlMs?: number;
  /** Injectable clock for tests. */
  now?: () => number;
}

export class AuthStateStore {
  private readonly entries = new Map<string, AuthStateEntry>();
  private readonly ttlMs: number;
  private readonly now: () => number;

  constructor(opts: AuthStateStoreOpts = {}) {
    this.ttlMs = opts.ttlMs ?? 10 * 60 * 1000;
    this.now = opts.now ?? Date.now;
  }

  put(state: string, verifier: string): void {
    this.entries.set(state, { verifier, createdAt: this.now() });
  }

  /**
   * Look up + delete in one shot ("take" semantics). Returns null if the
   * entry doesn't exist or has expired. Always deletes on access so a leaked
   * state cannot be replayed even if the callback fails partway through.
   */
  take(state: string): AuthStateEntry | null {
    const entry = this.entries.get(state);
    if (!entry) return null;
    this.entries.delete(state);
    if (this.now() - entry.createdAt > this.ttlMs) return null;
    return entry;
  }

  /** Test/diagnostic helper. */
  size(): number {
    return this.entries.size;
  }

  /** Manually drop expired entries (caller decides when). */
  sweep(): void {
    const cutoff = this.now() - this.ttlMs;
    for (const [k, v] of this.entries) {
      if (v.createdAt < cutoff) this.entries.delete(k);
    }
  }
}
