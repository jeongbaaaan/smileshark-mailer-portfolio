import type { StoredToken, TokenStore } from './TokenStore';

/**
 * In-process token store for tests. Never touches the disk.
 */
export class InMemoryTokenStore implements TokenStore {
  private token: StoredToken | null = null;

  async load(): Promise<StoredToken | null> {
    return this.token;
  }
  async save(token: StoredToken): Promise<void> {
    this.token = token;
  }
  async clear(): Promise<void> {
    this.token = null;
  }
}
