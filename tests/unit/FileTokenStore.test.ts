import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, rm, writeFile, readFile, chmod, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { FileTokenStore } from '@server/infra/token-store/FileTokenStore';
import type { StoredToken } from '@server/infra/token-store/TokenStore';

function sampleToken(overrides: Partial<StoredToken> = {}): StoredToken {
  return {
    email: 'jb.jang@smileshark.kr',
    accessToken: 'ya29.dummy_access',
    refreshToken: '1//dummy_refresh',
    expiresAt: Date.now() + 3600_000,
    scopes: ['openid', 'email', 'https://www.googleapis.com/auth/gmail.send'],
    obtainedAt: Date.now(),
    ...overrides,
  };
}

describe('FileTokenStore', () => {
  let dir: string;
  let store: FileTokenStore;
  let tokenPath: string;
  let keyPath: string;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'tokenstore-'));
    tokenPath = path.join(dir, 'google-token.json');
    keyPath = path.join(dir, '.token-key');
    store = new FileTokenStore({ tokenPath, keyPath });
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('returns null when no token has been saved', async () => {
    expect(await store.load()).toBeNull();
  });

  it('save → load round-trip preserves all fields', async () => {
    const token = sampleToken();
    await store.save(token);
    const loaded = await store.load();
    expect(loaded).toEqual(token);
  });

  it('creates the key file on first save with 0600 perms', async () => {
    await store.save(sampleToken());
    const keyStat = await stat(keyPath);
    // POSIX mode masks the file-type bits. We assert the access bits == 0600.
    expect(keyStat.mode & 0o777).toBe(0o600);
  });

  it('reuses an existing key across saves (no key churn)', async () => {
    await store.save(sampleToken({ accessToken: 'first' }));
    const keyAfterFirst = (await readFile(keyPath, 'utf8')).trim();

    await store.save(sampleToken({ accessToken: 'second' }));
    const keyAfterSecond = (await readFile(keyPath, 'utf8')).trim();

    expect(keyAfterSecond).toBe(keyAfterFirst);
    const loaded = await store.load();
    expect(loaded?.accessToken).toBe('second');
  });

  it('clear removes the token file but keeps the key', async () => {
    await store.save(sampleToken());
    await store.clear();
    expect(await store.load()).toBeNull();
    const keyStat = await stat(keyPath);
    expect(keyStat.isFile()).toBe(true);
  });

  it('clear is a no-op when token file does not exist', async () => {
    await expect(store.clear()).resolves.toBeUndefined();
  });

  it('refuses to load if the key file has wrong length', async () => {
    await store.save(sampleToken());
    // Corrupt the key to be only 8 bytes (invalid length).
    await chmod(keyPath, 0o600);
    await writeFile(keyPath, Buffer.from('shortkey').toString('base64'));
    await expect(store.load()).rejects.toThrow(/invalid length/);
  });

  it('throws a clear error when the ciphertext has been tampered with', async () => {
    await store.save(sampleToken());
    const raw = JSON.parse(await readFile(tokenPath, 'utf8')) as {
      ciphertext: string;
    };
    // Flip one bit in the ciphertext.
    const flipped = Buffer.from(raw.ciphertext, 'base64');
    flipped[0] = flipped[0]! ^ 0x01;
    raw.ciphertext = flipped.toString('base64');
    await writeFile(tokenPath, JSON.stringify(raw));
    await expect(store.load()).rejects.toThrow(/integrity check/);
  });

  it('throws a clear error on malformed JSON', async () => {
    await store.save(sampleToken());
    await writeFile(tokenPath, '{ not valid json');
    await expect(store.load()).rejects.toThrow(/not valid JSON/);
  });

  it('throws on unsupported file format version', async () => {
    await store.save(sampleToken());
    const blob = JSON.parse(await readFile(tokenPath, 'utf8'));
    blob.v = 999;
    await writeFile(tokenPath, JSON.stringify(blob));
    await expect(store.load()).rejects.toThrow(/version 999/);
  });
});
