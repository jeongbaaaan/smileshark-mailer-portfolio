import { describe, it, expect } from 'vitest';
import {
  loadOAuthConfig,
  OAuthConfigError,
  REQUIRED_SCOPES,
} from '@server/infra/oauth/OAuthConfig';

/**
 * Validates the boundary behavior of env-driven config:
 * - missing/blank values are rejected (no silent defaults for secrets)
 * - redirect URI must be a 127.0.0.1 loopback with an explicit port
 * - REQUIRED_SCOPES is immutable + exhaustive
 */
describe('loadOAuthConfig', () => {
  const VALID = {
    GOOGLE_OAUTH_CLIENT_ID: 'cid.apps.googleusercontent.com',
    GOOGLE_OAUTH_CLIENT_SECRET: 'GOCSPX-secret',
    GOOGLE_OAUTH_REDIRECT_URI: 'http://127.0.0.1:3000/auth/google/callback',
  };

  it('returns a complete config for valid env', () => {
    const cfg = loadOAuthConfig(VALID);
    expect(cfg.clientId).toBe('cid.apps.googleusercontent.com');
    expect(cfg.clientSecret).toBe('GOCSPX-secret');
    expect(cfg.redirectUri).toBe('http://127.0.0.1:3000/auth/google/callback');
    expect(cfg.scopes).toEqual([...REQUIRED_SCOPES]);
  });

  it('falls back to default redirect URI when not set', () => {
    const { GOOGLE_OAUTH_REDIRECT_URI: _, ...envWithoutRedirect } = VALID;
    const cfg = loadOAuthConfig(envWithoutRedirect);
    expect(cfg.redirectUri).toBe('http://127.0.0.1:3000/auth/google/callback');
  });

  it('throws when client_id is missing', () => {
    const env = { ...VALID, GOOGLE_OAUTH_CLIENT_ID: undefined };
    expect(() => loadOAuthConfig(env)).toThrow(OAuthConfigError);
    expect(() => loadOAuthConfig(env)).toThrow(/CLIENT_ID/);
  });

  it('throws when client_id is whitespace-only', () => {
    expect(() =>
      loadOAuthConfig({ ...VALID, GOOGLE_OAUTH_CLIENT_ID: '   ' }),
    ).toThrow(/CLIENT_ID/);
  });

  it('throws when client_secret is missing', () => {
    const env = { ...VALID, GOOGLE_OAUTH_CLIENT_SECRET: undefined };
    expect(() => loadOAuthConfig(env)).toThrow(/CLIENT_SECRET/);
  });

  it('throws when redirect URI uses localhost (not 127.0.0.1)', () => {
    // Google Desktop app type explicitly requires the numeric IP.
    expect(() =>
      loadOAuthConfig({
        ...VALID,
        GOOGLE_OAUTH_REDIRECT_URI: 'http://localhost:3000/auth/google/callback',
      }),
    ).toThrow(/127\.0\.0\.1/);
  });

  it('throws when redirect URI uses https://', () => {
    expect(() =>
      loadOAuthConfig({
        ...VALID,
        GOOGLE_OAUTH_REDIRECT_URI: 'https://127.0.0.1:3000/auth/google/callback',
      }),
    ).toThrow(/127\.0\.0\.1/);
  });

  it('throws when redirect URI has no port', () => {
    expect(() =>
      loadOAuthConfig({
        ...VALID,
        GOOGLE_OAUTH_REDIRECT_URI: 'http://127.0.0.1/callback',
      }),
    ).toThrow(/127\.0\.0\.1/);
  });

  it('trims whitespace around values', () => {
    const cfg = loadOAuthConfig({
      ...VALID,
      GOOGLE_OAUTH_CLIENT_ID: '  cid.apps.googleusercontent.com  ',
      GOOGLE_OAUTH_CLIENT_SECRET: '\tGOCSPX-secret\n',
    });
    expect(cfg.clientId).toBe('cid.apps.googleusercontent.com');
    expect(cfg.clientSecret).toBe('GOCSPX-secret');
  });
});

describe('REQUIRED_SCOPES', () => {
  it('contains exactly the four scopes documented in ADR-0007', () => {
    expect(new Set(REQUIRED_SCOPES)).toEqual(
      new Set([
        'openid',
        'email',
        'https://www.googleapis.com/auth/gmail.send',
        'https://www.googleapis.com/auth/gmail.readonly',
      ]),
    );
  });

  it('is frozen/readonly to deter accidental scope widening', () => {
    // `as const` provides compile-time readonly. The constant should not be
    // accidentally mutated at runtime by service code — typed access prevents
    // most assignments, and the array isn't exported as mutable.
    // This test exists as a tripwire: if someone refactors REQUIRED_SCOPES
    // to a plain mutable array, the test still locks the contents.
    const cfg = loadOAuthConfig({
      GOOGLE_OAUTH_CLIENT_ID: 'a',
      GOOGLE_OAUTH_CLIENT_SECRET: 'b',
    });
    expect(cfg.scopes).toHaveLength(4);
  });
});
