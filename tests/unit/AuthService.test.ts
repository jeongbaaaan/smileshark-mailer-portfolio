import { describe, it, expect, beforeEach } from 'vitest';
import { AuthFlow } from '@server/infra/oauth/AuthFlow';
import { AuthStateStore } from '@server/infra/oauth/AuthStateStore';
import { AuthService } from '@server/services/AuthService';
import { InMemoryTokenStore } from '@server/infra/token-store/InMemoryTokenStore';
import { ValidationError } from '@server/errors';
import type { OAuthConfig } from '@server/infra/oauth/OAuthConfig';

const TEST_CONFIG: OAuthConfig = {
  clientId: 'test-client-id',
  clientSecret: 'test-client-secret',
  redirectUri: 'http://127.0.0.1:3000/auth/google/callback',
  scopes: [
    'openid',
    'email',
    'https://www.googleapis.com/auth/gmail.send',
    'https://www.googleapis.com/auth/gmail.readonly',
  ],
};

/**
 * Build an ID token payload as a "JWT-ish" string (header.payload.signature).
 * We never validate the signature — the AuthFlow only decodes the payload
 * because the token came from a trusted TLS exchange.
 */
function fakeIdToken(payload: object): string {
  const header = Buffer.from(JSON.stringify({ alg: 'RS256' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${header}.${body}.sig`;
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('AuthService', () => {
  let tokens: InMemoryTokenStore;
  let stateStore: AuthStateStore;
  let svc: AuthService;
  let fetchCalls: { url: string; body: string }[];

  function buildSvc(opts: { fetchImpl?: typeof fetch; now?: () => number } = {}) {
    stateStore = new AuthStateStore();
    tokens = new InMemoryTokenStore();
    const flow = new AuthFlow({
      config: TEST_CONFIG,
      stateStore,
      fetchImpl: opts.fetchImpl,
    });
    svc = new AuthService(flow, tokens, opts.now ?? (() => 1_700_000_000_000));
  }

  beforeEach(() => {
    fetchCalls = [];
  });

  describe('startConnection', () => {
    it('returns a Google consent URL with all required params', () => {
      buildSvc();
      const { authUrl } = svc.startConnection();
      const url = new URL(authUrl);
      expect(url.origin + url.pathname).toBe(
        'https://accounts.google.com/o/oauth2/v2/auth',
      );
      expect(url.searchParams.get('client_id')).toBe('test-client-id');
      expect(url.searchParams.get('redirect_uri')).toBe(
        'http://127.0.0.1:3000/auth/google/callback',
      );
      expect(url.searchParams.get('response_type')).toBe('code');
      expect(url.searchParams.get('code_challenge_method')).toBe('S256');
      expect(url.searchParams.get('code_challenge')).toMatch(/^[A-Za-z0-9_-]+$/);
      expect(url.searchParams.get('state')).toMatch(/^[A-Za-z0-9_-]+$/);
      expect(url.searchParams.get('access_type')).toBe('offline');
      expect(url.searchParams.get('prompt')).toBe('consent');
      const scopes = url.searchParams.get('scope')!.split(' ');
      expect(scopes).toContain('openid');
      expect(scopes).toContain('email');
      expect(scopes).toContain('https://www.googleapis.com/auth/gmail.send');
      expect(scopes).toContain('https://www.googleapis.com/auth/gmail.readonly');
    });

    it('uses a fresh state on each call', () => {
      buildSvc();
      const u1 = new URL(svc.startConnection().authUrl);
      const u2 = new URL(svc.startConnection().authUrl);
      expect(u1.searchParams.get('state')).not.toBe(u2.searchParams.get('state'));
    });
  });

  describe('handleCallback', () => {
    it('exchanges the code, decodes email, and stores the token', async () => {
      const fakeFetch: typeof fetch = async (url, init) => {
        fetchCalls.push({
          url: String(url),
          body: String((init as RequestInit | undefined)?.body ?? ''),
        });
        return jsonResponse(200, {
          access_token: 'access-1',
          refresh_token: 'refresh-1',
          expires_in: 3600,
          scope:
            'openid email https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/gmail.readonly',
          token_type: 'Bearer',
          id_token: fakeIdToken({ email: 'jb.jang@smileshark.kr', sub: '123' }),
        });
      };
      buildSvc({ fetchImpl: fakeFetch });

      const { authUrl } = svc.startConnection();
      const state = new URL(authUrl).searchParams.get('state')!;
      const result = await svc.handleCallback({ code: 'auth-code', state });

      expect(result.email).toBe('jb.jang@smileshark.kr');
      expect(result.accessToken).toBe('access-1');
      expect(result.refreshToken).toBe('refresh-1');
      expect(result.expiresAt).toBe(1_700_000_000_000 + 3600_000);
      expect(result.scopes).toContain('https://www.googleapis.com/auth/gmail.send');

      // Token exchange request shape:
      expect(fetchCalls).toHaveLength(1);
      expect(fetchCalls[0]!.url).toBe('https://oauth2.googleapis.com/token');
      expect(fetchCalls[0]!.body).toContain('grant_type=authorization_code');
      expect(fetchCalls[0]!.body).toContain('code=auth-code');
      expect(fetchCalls[0]!.body).toContain('code_verifier=');
      expect(fetchCalls[0]!.body).toContain('client_secret=test-client-secret');

      // Persisted via TokenStore.
      const stored = await tokens.load();
      expect(stored?.email).toBe('jb.jang@smileshark.kr');
    });

    it('rejects when state is unknown (CSRF guard)', async () => {
      buildSvc({
        fetchImpl: async () => {
          throw new Error('should not be called');
        },
      });
      await expect(
        svc.handleCallback({ code: 'c', state: 'never-issued' }),
      ).rejects.toBeInstanceOf(ValidationError);
    });

    it('rejects when the user denied consent', async () => {
      buildSvc();
      await expect(
        svc.handleCallback({ error: 'access_denied' }),
      ).rejects.toThrow(/Authorization denied/);
    });

    it('rejects when Google returns an error response', async () => {
      const fakeFetch: typeof fetch = async () =>
        jsonResponse(400, { error: 'invalid_grant', error_description: 'bad code' });
      buildSvc({ fetchImpl: fakeFetch });

      const { authUrl } = svc.startConnection();
      const state = new URL(authUrl).searchParams.get('state')!;
      await expect(
        svc.handleCallback({ code: 'wrong', state }),
      ).rejects.toThrow(/invalid_grant.*bad code/);
    });

    it('rejects when token response is missing required fields', async () => {
      const fakeFetch: typeof fetch = async () =>
        jsonResponse(200, { access_token: 'a' /* no id_token */ });
      buildSvc({ fetchImpl: fakeFetch });

      const { authUrl } = svc.startConnection();
      const state = new URL(authUrl).searchParams.get('state')!;
      await expect(
        svc.handleCallback({ code: 'c', state }),
      ).rejects.toThrow(/unexpected payload/);
    });

    it('rejects when ID token has no email claim', async () => {
      const fakeFetch: typeof fetch = async () =>
        jsonResponse(200, {
          access_token: 'a',
          expires_in: 3600,
          scope: 'openid',
          token_type: 'Bearer',
          id_token: fakeIdToken({ sub: '123' /* no email */ }),
        });
      buildSvc({ fetchImpl: fakeFetch });

      const { authUrl } = svc.startConnection();
      const state = new URL(authUrl).searchParams.get('state')!;
      await expect(
        svc.handleCallback({ code: 'c', state }),
      ).rejects.toThrow(/email claim/);
    });

    it('tolerates missing refresh_token (treats as null)', async () => {
      const fakeFetch: typeof fetch = async () =>
        jsonResponse(200, {
          access_token: 'a',
          expires_in: 3600,
          scope:
            'openid email https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/gmail.readonly',
          token_type: 'Bearer',
          id_token: fakeIdToken({ email: 'a@b.com' }),
        });
      buildSvc({ fetchImpl: fakeFetch });

      const { authUrl } = svc.startConnection();
      const state = new URL(authUrl).searchParams.get('state')!;
      const result = await svc.handleCallback({ code: 'c', state });
      expect(result.refreshToken).toBeNull();
    });

    it('rejects when the user declined a required scope (partial grant)', async () => {
      // Simulate the consent screen letting the user uncheck gmail.readonly.
      const fakeFetch: typeof fetch = async () =>
        jsonResponse(200, {
          access_token: 'a',
          refresh_token: 'r',
          expires_in: 3600,
          scope: 'openid email https://www.googleapis.com/auth/gmail.send',
          token_type: 'Bearer',
          id_token: fakeIdToken({ email: 'a@b.com' }),
        });
      buildSvc({ fetchImpl: fakeFetch });

      const { authUrl } = svc.startConnection();
      const state = new URL(authUrl).searchParams.get('state')!;
      await expect(
        svc.handleCallback({ code: 'c', state }),
      ).rejects.toThrow(/gmail\.readonly/);
      // And nothing should have been persisted — we don't want a half-good token sitting around.
      expect(await tokens.load()).toBeNull();
    });

    it('treats id_token presence as proof of openid grant', async () => {
      // Google sometimes elides `openid` from the response `scope` field even
      // when an ID token was issued. The check should still pass.
      const fakeFetch: typeof fetch = async () =>
        jsonResponse(200, {
          access_token: 'a',
          refresh_token: 'r',
          expires_in: 3600,
          // No literal "openid" in the string.
          scope:
            'email https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/gmail.readonly',
          token_type: 'Bearer',
          id_token: fakeIdToken({ email: 'a@b.com' }),
        });
      buildSvc({ fetchImpl: fakeFetch });

      const { authUrl } = svc.startConnection();
      const state = new URL(authUrl).searchParams.get('state')!;
      const result = await svc.handleCallback({ code: 'c', state });
      expect(result.email).toBe('a@b.com');
      expect(result.scopes).toContain('openid');
    });
  });

  describe('getStatus', () => {
    it('reports disconnected initially', async () => {
      buildSvc();
      expect(await svc.getStatus()).toEqual({ connected: false });
    });

    it('reports connected with email + scopes + expiry after save', async () => {
      buildSvc();
      await tokens.save({
        email: 'a@b.com',
        accessToken: 'x',
        refreshToken: 'y',
        expiresAt: 9999,
        scopes: ['openid'],
        obtainedAt: 1,
      });
      const s = await svc.getStatus();
      expect(s).toEqual({
        connected: true,
        email: 'a@b.com',
        scopes: ['openid'],
        expiresAt: 9999,
      });
    });
  });

  describe('disconnect', () => {
    it('clears the stored token', async () => {
      buildSvc();
      await tokens.save({
        email: 'a@b.com',
        accessToken: 'x',
        refreshToken: 'y',
        expiresAt: 9999,
        scopes: [],
        obtainedAt: 1,
      });
      await svc.disconnect();
      expect(await tokens.load()).toBeNull();
    });
  });
});
