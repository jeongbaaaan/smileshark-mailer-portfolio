import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildServer } from '@web/index';
import { createTestDb } from '../helpers/db';
import type { Db } from '@server/infra/db';
import { AuthFlow } from '@server/infra/oauth/AuthFlow';
import { AuthStateStore } from '@server/infra/oauth/AuthStateStore';
import { AuthService } from '@server/services/AuthService';
import { InMemoryTokenStore } from '@server/infra/token-store/InMemoryTokenStore';
import type { OAuthConfig } from '@server/infra/oauth/OAuthConfig';

const TEST_CONFIG: OAuthConfig = {
  clientId: 'integration-client',
  clientSecret: 'integration-secret',
  redirectUri: 'http://127.0.0.1:3000/auth/google/callback',
  scopes: [
    'openid',
    'email',
    'https://www.googleapis.com/auth/gmail.send',
    'https://www.googleapis.com/auth/gmail.readonly',
  ],
};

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

describe('Auth routes', () => {
  let app: FastifyInstance;
  let db: Db;
  let tokens: InMemoryTokenStore;
  let stateStore: AuthStateStore;
  let nextFetchResponse: (() => Promise<Response>) | null = null;

  beforeEach(async () => {
    db = await createTestDb();
    tokens = new InMemoryTokenStore();
    stateStore = new AuthStateStore();
    const flow = new AuthFlow({
      config: TEST_CONFIG,
      stateStore,
      fetchImpl: async () => {
        if (!nextFetchResponse) {
          throw new Error('unexpected fetch — no test response queued');
        }
        return nextFetchResponse();
      },
    });
    const authService = new AuthService(flow, tokens);
    app = await buildServer({ db, loggerLevel: 'silent', authService });
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
    await db.close();
    nextFetchResponse = null;
  });

  describe('POST /api/auth/google/start', () => {
    it('returns a Google consent URL', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/auth/google/start',
      });
      expect(res.statusCode).toBe(200);
      const body = res.json() as { authUrl: string };
      expect(body.authUrl).toMatch(/^https:\/\/accounts\.google\.com\/o\/oauth2\/v2\/auth\?/);
      const url = new URL(body.authUrl);
      expect(url.searchParams.get('client_id')).toBe('integration-client');
      expect(url.searchParams.get('code_challenge_method')).toBe('S256');
      // The state should now be queued in the in-memory store.
      expect(stateStore.size()).toBe(1);
    });
  });

  describe('GET /auth/google/callback', () => {
    it('exchanges code, stores token, and returns success HTML', async () => {
      // First, start to seed a known state + verifier.
      const start = await app.inject({
        method: 'POST',
        url: '/api/auth/google/start',
      });
      const state = new URL(start.json().authUrl).searchParams.get('state')!;

      nextFetchResponse = async () =>
        jsonResponse(200, {
          access_token: 'access-int',
          refresh_token: 'refresh-int',
          expires_in: 3600,
          scope:
            'openid email https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/gmail.readonly',
          token_type: 'Bearer',
          id_token: fakeIdToken({ email: 'integration@smileshark.kr' }),
        });

      const res = await app.inject({
        method: 'GET',
        url: `/auth/google/callback?code=int-code&state=${encodeURIComponent(state)}`,
      });
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toMatch(/text\/html/);
      expect(res.body).toContain('integration@smileshark.kr');

      // Token persisted.
      const stored = await tokens.load();
      expect(stored?.email).toBe('integration@smileshark.kr');
      expect(stored?.accessToken).toBe('access-int');
    });

    it('returns 400 HTML when state is unknown', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/auth/google/callback?code=any&state=never-seen',
      });
      expect(res.statusCode).toBe(400);
      expect(res.body).toContain('Connection failed');
      expect(await tokens.load()).toBeNull();
    });

    it('returns 400 HTML when user denied consent (error param present)', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/auth/google/callback?error=access_denied',
      });
      expect(res.statusCode).toBe(400);
      expect(res.body).toContain('Authorization denied');
    });

    it('returns 400 HTML when Google rejects the code', async () => {
      const start = await app.inject({
        method: 'POST',
        url: '/api/auth/google/start',
      });
      const state = new URL(start.json().authUrl).searchParams.get('state')!;

      nextFetchResponse = async () =>
        jsonResponse(400, {
          error: 'invalid_grant',
          error_description: 'Bad Request',
        });

      const res = await app.inject({
        method: 'GET',
        url: `/auth/google/callback?code=bad&state=${encodeURIComponent(state)}`,
      });
      expect(res.statusCode).toBe(400);
      expect(res.body).toContain('invalid_grant');
      expect(await tokens.load()).toBeNull();
    });
  });

  describe('GET /api/auth/google/status', () => {
    it('reports disconnected before any token is saved', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/api/auth/google/status',
      });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ connected: false });
    });

    it('reports connected after a successful callback', async () => {
      const start = await app.inject({
        method: 'POST',
        url: '/api/auth/google/start',
      });
      const state = new URL(start.json().authUrl).searchParams.get('state')!;
      nextFetchResponse = async () =>
        jsonResponse(200, {
          access_token: 'a',
          refresh_token: 'r',
          expires_in: 3600,
          scope:
            'openid email https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/gmail.readonly',
          token_type: 'Bearer',
          id_token: fakeIdToken({ email: 'me@smileshark.kr' }),
        });
      await app.inject({
        method: 'GET',
        url: `/auth/google/callback?code=ok&state=${encodeURIComponent(state)}`,
      });

      const res = await app.inject({
        method: 'GET',
        url: '/api/auth/google/status',
      });
      expect(res.statusCode).toBe(200);
      const body = res.json() as { connected: boolean; email: string };
      expect(body.connected).toBe(true);
      expect(body.email).toBe('me@smileshark.kr');
    });
  });

  describe('POST /api/auth/google/disconnect', () => {
    it('returns 204 and clears the token', async () => {
      await tokens.save({
        email: 'x@y.com',
        accessToken: 'a',
        refreshToken: 'r',
        expiresAt: 1,
        scopes: [],
        obtainedAt: 0,
      });
      const res = await app.inject({
        method: 'POST',
        url: '/api/auth/google/disconnect',
      });
      expect(res.statusCode).toBe(204);
      expect(await tokens.load()).toBeNull();
    });
  });

  describe('Regression: Slice 0/1 routes still work alongside auth', () => {
    it('health still responds', async () => {
      const res = await app.inject({ method: 'GET', url: '/api/health' });
      expect(res.statusCode).toBe(200);
      expect(res.json().ok).toBe(true);
    });

    it('customer creation still works', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/customers',
        payload: { company_name: 'Acme' },
      });
      expect(res.statusCode).toBe(201);
    });
  });
});

/**
 * Regression: when neither OAuth env nor an injected authService is provided,
 * the server boots successfully and the rest of the API still works. Slice 1
 * tests already cover this implicitly, but pinning the behavior explicitly
 * here protects against future refactors that might require env vars at boot.
 */
describe('Auth routes — disabled when OAuth not configured', () => {
  let app: FastifyInstance;
  let db: Db;
  let savedEnv: Record<string, string | undefined>;

  beforeEach(async () => {
    // Scrub OAuth env so loadOAuthConfig() throws inside tryBuildAuthService.
    savedEnv = {
      GOOGLE_OAUTH_CLIENT_ID: process.env.GOOGLE_OAUTH_CLIENT_ID,
      GOOGLE_OAUTH_CLIENT_SECRET: process.env.GOOGLE_OAUTH_CLIENT_SECRET,
    };
    delete process.env.GOOGLE_OAUTH_CLIENT_ID;
    delete process.env.GOOGLE_OAUTH_CLIENT_SECRET;

    db = await createTestDb();
    app = await buildServer({ db, loggerLevel: 'silent' });
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
    await db.close();
    if (savedEnv.GOOGLE_OAUTH_CLIENT_ID !== undefined) {
      process.env.GOOGLE_OAUTH_CLIENT_ID = savedEnv.GOOGLE_OAUTH_CLIENT_ID;
    }
    if (savedEnv.GOOGLE_OAUTH_CLIENT_SECRET !== undefined) {
      process.env.GOOGLE_OAUTH_CLIENT_SECRET = savedEnv.GOOGLE_OAUTH_CLIENT_SECRET;
    }
  });

  it('auth routes are not registered (404)', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/auth/google/status',
    });
    expect(res.statusCode).toBe(404);
  });

  it('callback route is not registered either', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/auth/google/callback',
    });
    expect(res.statusCode).toBe(404);
  });

  it('non-auth routes still work', async () => {
    const health = await app.inject({ method: 'GET', url: '/api/health' });
    expect(health.statusCode).toBe(200);
    const customers = await app.inject({ method: 'GET', url: '/api/customers' });
    expect(customers.statusCode).toBe(200);
  });
});
