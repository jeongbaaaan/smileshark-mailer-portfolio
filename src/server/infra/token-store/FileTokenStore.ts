import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
} from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { StoredToken, TokenStore } from './TokenStore';

/**
 * AES-256-GCM encrypted token file. ADR-0008.
 *
 * Layout on disk (`tokenPath`):
 *   {
 *     "v": 1,
 *     "iv": "<base64>",        // 12 bytes
 *     "ciphertext": "<base64>",
 *     "authTag": "<base64>"    // 16 bytes
 *   }
 *
 * Layout of key file (`keyPath`):
 *   raw 32 bytes base64-encoded (single line).
 *
 * Why GCM: authenticated encryption — detects tampering, so a corrupted file
 * surfaces as a clean error rather than producing garbage that gets parsed.
 *
 * Why a separate key file: the token file is the high-value secret and may end
 * up in backups or accidental copies; keeping the key in a sibling file with
 * mode 0600 means a casual leak of `google-token.json` alone is useless.
 * (The dev threat model is documented in ADR-0008 — this is not a defense
 * against an attacker with full filesystem access.)
 */

const ALGO = 'aes-256-gcm';
const KEY_LEN = 32;
const IV_LEN = 12;
const FILE_FORMAT_VERSION = 1;

interface OnDiskBlob {
  v: number;
  iv: string;
  ciphertext: string;
  authTag: string;
}

export interface FileTokenStoreOpts {
  tokenPath: string;
  keyPath: string;
}

export class FileTokenStore implements TokenStore {
  constructor(private readonly opts: FileTokenStoreOpts) {}

  async load(): Promise<StoredToken | null> {
    let raw: string;
    try {
      raw = await fs.readFile(this.opts.tokenPath, 'utf8');
    } catch (err: unknown) {
      if (isEnoent(err)) return null;
      throw err;
    }

    let blob: OnDiskBlob;
    try {
      blob = JSON.parse(raw) as OnDiskBlob;
    } catch {
      throw new Error(
        `Token file at ${this.opts.tokenPath} is not valid JSON. Delete it and reconnect.`,
      );
    }
    if (blob.v !== FILE_FORMAT_VERSION) {
      throw new Error(
        `Token file version ${blob.v} is not supported by this build. Delete ${this.opts.tokenPath} and reconnect.`,
      );
    }

    const key = await this.loadKey();
    const iv = Buffer.from(blob.iv, 'base64');
    const authTag = Buffer.from(blob.authTag, 'base64');
    const ciphertext = Buffer.from(blob.ciphertext, 'base64');

    const decipher = createDecipheriv(ALGO, key, iv);
    decipher.setAuthTag(authTag);

    let plaintext: Buffer;
    try {
      plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    } catch {
      throw new Error(
        'Token file failed integrity check (wrong key or tampered file). Delete it and reconnect.',
      );
    }
    return JSON.parse(plaintext.toString('utf8')) as StoredToken;
  }

  async save(token: StoredToken): Promise<void> {
    const key = await this.loadOrCreateKey();
    const iv = randomBytes(IV_LEN);
    const cipher = createCipheriv(ALGO, key, iv);

    const plaintext = Buffer.from(JSON.stringify(token), 'utf8');
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const authTag = cipher.getAuthTag();

    const blob: OnDiskBlob = {
      v: FILE_FORMAT_VERSION,
      iv: iv.toString('base64'),
      ciphertext: ciphertext.toString('base64'),
      authTag: authTag.toString('base64'),
    };

    // mode 0700 on the parent dir: file-level 0600 prevents content read, but
    // a 0755 dir leaks the *existence* of the token file to other local users.
    await fs.mkdir(path.dirname(this.opts.tokenPath), { recursive: true, mode: 0o700 });
    // Write to a temp file then rename — gives atomicity on POSIX so a crash
    // mid-write doesn't leave a corrupted token file.
    const tmpPath = `${this.opts.tokenPath}.tmp-${process.pid}-${Date.now()}`;
    await fs.writeFile(tmpPath, JSON.stringify(blob), { mode: 0o600 });
    await fs.rename(tmpPath, this.opts.tokenPath);
    // Re-chmod after rename in case the rename preserved different perms.
    await fs.chmod(this.opts.tokenPath, 0o600);
  }

  async clear(): Promise<void> {
    try {
      await fs.unlink(this.opts.tokenPath);
    } catch (err: unknown) {
      if (!isEnoent(err)) throw err;
    }
    // Intentionally keep the key file: if the user reconnects later we
    // reuse the same key. Clearing the key would also be valid but adds
    // no security benefit (no plaintext token exists on disk anymore).
  }

  // ---- key handling -------------------------------------------------------

  private async loadKey(): Promise<Buffer> {
    const raw = await fs.readFile(this.opts.keyPath, 'utf8');
    const key = Buffer.from(raw.trim(), 'base64');
    if (key.length !== KEY_LEN) {
      throw new Error(
        `Key file at ${this.opts.keyPath} has invalid length ${key.length} (expected ${KEY_LEN}). Delete it and reconnect.`,
      );
    }
    return key;
  }

  private async loadOrCreateKey(): Promise<Buffer> {
    try {
      return await this.loadKey();
    } catch (err: unknown) {
      if (!isEnoent(err)) throw err;
    }
    const key = randomBytes(KEY_LEN);
    await fs.mkdir(path.dirname(this.opts.keyPath), { recursive: true, mode: 0o700 });
    await fs.writeFile(this.opts.keyPath, key.toString('base64'), { mode: 0o600 });
    await fs.chmod(this.opts.keyPath, 0o600);
    return key;
  }
}

function isEnoent(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: string }).code === 'ENOENT'
  );
}
