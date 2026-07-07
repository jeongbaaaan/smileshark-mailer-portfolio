/**
 * Persistence boundary for the OAuth token.
 *
 * Two concrete implementations (ADR-0008):
 * - FileTokenStore     — dev/web stage. AES-256-GCM encrypted file.
 * - KeychainTokenStore — prod Electron stage. macOS Keychain via keytar.
 *
 * Plus an InMemoryTokenStore for tests.
 *
 * Keep the surface minimal: load / save / clear. No partial updates. The token
 * is small enough (~4 KB) that rewriting on every change is fine and avoids
 * having to think about concurrent writers.
 */

export interface StoredToken {
  email: string;
  accessToken: string;
  /**
   * Google may not return a refresh_token on subsequent consents if the user
   * has already granted access (we mitigate via `prompt=consent`, but still
   * guard against it being missing).
   */
  refreshToken: string | null;
  /** ms epoch when the access token expires. */
  expiresAt: number;
  scopes: string[];
  /** ms epoch when the token was obtained. Useful for debugging + audit. */
  obtainedAt: number;
}

export interface TokenStore {
  load(): Promise<StoredToken | null>;
  save(token: StoredToken): Promise<void>;
  clear(): Promise<void>;
}
