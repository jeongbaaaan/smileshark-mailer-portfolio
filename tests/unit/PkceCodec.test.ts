import { describe, it, expect } from 'vitest';
import {
  challengeFor,
  generateVerifier,
  newPkcePair,
} from '@server/infra/oauth/PkceCodec';

/**
 * RFC 7636 conformance + invariants.
 * Spec-derived checks are pinned with public test vectors where applicable.
 */
describe('PkceCodec', () => {
  describe('generateVerifier', () => {
    it('produces a 43-character base64url string', () => {
      const v = generateVerifier();
      expect(v).toHaveLength(43);
      expect(v).toMatch(/^[A-Za-z0-9_-]{43}$/);
      // No padding (base64url-no-pad).
      expect(v).not.toContain('=');
    });

    it('produces different verifiers on each call (randomness check)', () => {
      const samples = new Set(Array.from({ length: 32 }, () => generateVerifier()));
      // Birthday paradox is trivial at this size; collision = bug.
      expect(samples.size).toBe(32);
    });
  });

  describe('challengeFor', () => {
    it('matches RFC 7636 Appendix B test vector', () => {
      // From RFC 7636 §B: verifier "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"
      // → challenge "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
      const verifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
      expect(challengeFor(verifier)).toBe(
        'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
      );
    });

    it('is deterministic for a given verifier', () => {
      const v = generateVerifier();
      expect(challengeFor(v)).toBe(challengeFor(v));
    });

    it('produces base64url-no-pad output', () => {
      const c = challengeFor(generateVerifier());
      expect(c).toMatch(/^[A-Za-z0-9_-]+$/);
      expect(c).not.toContain('=');
    });
  });

  describe('newPkcePair', () => {
    it('returns a consistent verifier+challenge pair', () => {
      const { verifier, challenge } = newPkcePair();
      expect(challenge).toBe(challengeFor(verifier));
    });
  });
});
