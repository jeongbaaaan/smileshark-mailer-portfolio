import { randomBytes } from 'node:crypto';
import { newPkcePair } from './PkceCodec';
import type { AuthStateStore } from './AuthStateStore';
import type { OAuthConfig } from './OAuthConfig';

/**
 * Builds the consent URL and exchanges the authorization code for tokens.
 *
 * The flow is split here so routing code (`web/routes/auth.ts`) stays a thin
 * HTTP adapter and the moving parts (URL building, token exchange) can be
 * unit-tested without Fastify.
 */

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';

export interface TokenExchangeResponse {
  access_token: string;
  /** Only returned on the first consent unless we pass prompt=consent. */
  refresh_token?: string;
  expires_in: number;
  scope: string;
  token_type: 'Bearer';
  /** OIDC ID token — JWT we can decode for the user's email. */
  id_token: string;
}

export interface StartResult {
  authUrl: string;
  state: string;
}

export class TokenExchangeError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
    this.name = 'TokenExchangeError';
  }
}

export interface AuthFlowDeps {
  config: OAuthConfig;
  stateStore: AuthStateStore;
  /** Injectable for tests (vi.fn or msw etc). Defaults to globalThis.fetch. */
  fetchImpl?: typeof fetch;
}

export class AuthFlow {
  constructor(private readonly deps: AuthFlowDeps) {}

  /**
   * Build the consent URL. Persist the PKCE verifier under `state` so the
   * callback can later prove it owns the authorization code.
   *
   * We force `prompt=consent` to guarantee Google returns a refresh_token
   * even if the user has consented before — without it, repeat connects
   * leave us with only an access_token and we can't survive expiry.
   */
  start(): StartResult {
    const state = randomBytes(32).toString('base64url');
    const { verifier, challenge } = newPkcePair();
    this.deps.stateStore.put(state, verifier);

    const params = new URLSearchParams({
      client_id: this.deps.config.clientId,
      redirect_uri: this.deps.config.redirectUri,
      response_type: 'code',
      scope: this.deps.config.scopes.join(' '),
      state,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      access_type: 'offline',
      prompt: 'consent',
      include_granted_scopes: 'true',
    });

    return {
      authUrl: `${GOOGLE_AUTH_URL}?${params.toString()}`,
      state,
    };
  }

  /**
   * Exchange `code` + the verifier we stored under `state` for tokens.
   *
   * Throws TokenExchangeError if state is missing/expired, Google rejects the
   * code, or the response shape is unexpected. Caller (the callback route)
   * converts that into a user-visible error page.
   */
  async exchange(code: string, state: string): Promise<TokenExchangeResponse> {
    const entry = this.deps.stateStore.take(state);
    if (!entry) {
      throw new TokenExchangeError(
        'OAuth state is unknown or expired. Please start the connection again.',
      );
    }

    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      client_id: this.deps.config.clientId,
      client_secret: this.deps.config.clientSecret,
      redirect_uri: this.deps.config.redirectUri,
      code_verifier: entry.verifier,
    });

    const fetchImpl = this.deps.fetchImpl ?? globalThis.fetch;
    // 10s timeout: Google's token endpoint is normally <1s. Anything longer is
    // almost certainly a network problem; the user is better served by a clear
    // failure than an indefinite hang on the callback page.
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 10_000);
    let res: Response;
    try {
      res = await fetchImpl(GOOGLE_TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
        signal: ac.signal,
      });
    } catch (err) {
      if ((err as { name?: string }).name === 'AbortError') {
        throw new TokenExchangeError(
          'Token exchange timed out after 10s. Check your network and retry.',
        );
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }

    if (!res.ok) {
      // Google returns JSON like { error, error_description } on failure.
      let detail = '';
      try {
        const errJson = (await res.json()) as { error?: string; error_description?: string };
        detail = `${errJson.error ?? 'unknown'}${errJson.error_description ? `: ${errJson.error_description}` : ''}`;
      } catch {
        detail = `HTTP ${res.status}`;
      }
      throw new TokenExchangeError(`Token exchange failed (${detail})`, res.status);
    }

    const json = (await res.json()) as Partial<TokenExchangeResponse>;
    if (
      !json.access_token ||
      typeof json.expires_in !== 'number' ||
      !json.id_token ||
      !json.scope
    ) {
      throw new TokenExchangeError(
        'Token endpoint returned an unexpected payload (missing access_token/expires_in/id_token/scope).',
      );
    }
    return json as TokenExchangeResponse;
  }
}

/**
 * Decode the payload of a JWT without verifying its signature.
 *
 * Safety: we accept this only because the ID token was received over TLS
 * directly from Google's token endpoint in response to our authenticated
 * exchange — there is no untrusted intermediary. For tokens received via the
 * front-channel (e.g., implicit flow) we MUST verify; that path doesn't apply here.
 *
 * Returns null on malformed input.
 */
export function decodeIdTokenPayload(idToken: string): { email?: string; sub?: string } | null {
  const parts = idToken.split('.');
  if (parts.length !== 3) return null;
  const payloadB64 = parts[1];
  if (!payloadB64) return null;
  try {
    const json = Buffer.from(payloadB64, 'base64url').toString('utf8');
    return JSON.parse(json);
  } catch {
    return null;
  }
}
