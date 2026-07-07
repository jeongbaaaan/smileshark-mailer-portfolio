import { createHash, randomBytes } from 'node:crypto';

/**
 * PKCE (Proof Key for Code Exchange) helper. RFC 7636.
 *
 * The verifier is a high-entropy random string the client keeps secret until
 * the token exchange step. The challenge (SHA-256 of verifier, base64url-no-pad)
 * is sent in the authorization request — Google later verifies that the
 * verifier we present at /token hashes to that challenge.
 *
 * Why we need it for a desktop OAuth client:
 * - The client_secret of a desktop app is "public" by Google's own classification
 *   (it ships in the app bundle and can be extracted).
 * - PKCE binds the authorization code to a one-time secret only this process
 *   holds, defeating code-interception attacks (RFC 7636 §1).
 */

/**
 * Base64url-encode a buffer without padding. RFC 7636 §3.
 * Node's `buf.toString('base64url')` already omits padding.
 */
function base64Url(buf: Buffer): string {
  return buf.toString('base64url');
}

/**
 * Generate a 32-byte random verifier and return it as a 43-character
 * base64url string. RFC 7636 §4.1 requires 43–128 chars from the
 * unreserved set; base64url of 32 bytes lands at exactly 43.
 */
export function generateVerifier(): string {
  return base64Url(randomBytes(32));
}

/**
 * SHA-256(verifier) → base64url-no-pad. RFC 7636 §4.2 method "S256".
 *
 * Deterministic: same verifier always produces the same challenge.
 * Tests rely on this to verify the auth URL.
 */
export function challengeFor(verifier: string): string {
  return base64Url(createHash('sha256').update(verifier).digest());
}

/**
 * Convenience: generate a fresh verifier/challenge pair.
 */
export function newPkcePair(): { verifier: string; challenge: string } {
  const verifier = generateVerifier();
  return { verifier, challenge: challengeFor(verifier) };
}
