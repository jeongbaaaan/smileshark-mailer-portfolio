import type { AuthStatus } from '@shared/types';
import { AuthFlow, decodeIdTokenPayload, TokenExchangeError } from '@server/infra/oauth/AuthFlow';
import { REQUIRED_SCOPES } from '@server/infra/oauth/OAuthConfig';
import type { TokenStore, StoredToken } from '@server/infra/token-store/TokenStore';
import { ValidationError } from '@server/errors';

/**
 * Orchestrates the OAuth flow + token persistence.
 *
 * The HTTP routes are intentionally thin — they parse the request, call one
 * method here, and translate exceptions. All the OAuth + storage logic lives
 * here so it's testable without Fastify and reusable in Electron IPC later.
 */
export class AuthService {
  constructor(
    private readonly flow: AuthFlow,
    private readonly tokens: TokenStore,
    /** Injectable clock for tests. */
    private readonly now: () => number = Date.now,
  ) {}

  /** Begin connection — returns the consent URL to open. */
  startConnection(): { authUrl: string } {
    const { authUrl } = this.flow.start();
    return { authUrl };
  }

  /**
   * Process the OAuth callback. Throws ValidationError on malformed input or
   * recoverable failures (caller renders a user-friendly HTML page from this).
   */
  async handleCallback(params: {
    code?: string | null;
    state?: string | null;
    error?: string | null;
  }): Promise<StoredToken> {
    if (params.error) {
      // User clicked "Cancel" on the consent screen, or scope was denied.
      throw new ValidationError(`Authorization denied by Google: ${params.error}`);
    }
    if (!params.code || typeof params.code !== 'string') {
      throw new ValidationError('Missing authorization code in callback.');
    }
    if (!params.state || typeof params.state !== 'string') {
      throw new ValidationError('Missing state in callback.');
    }

    let tokenResponse;
    try {
      tokenResponse = await this.flow.exchange(params.code, params.state);
    } catch (err) {
      if (err instanceof TokenExchangeError) {
        throw new ValidationError(err.message);
      }
      throw err;
    }

    const idPayload = decodeIdTokenPayload(tokenResponse.id_token);
    const email = idPayload?.email;
    if (!email) {
      throw new ValidationError(
        'ID token did not contain an email claim. Reconnect and ensure the `email` scope is granted.',
      );
    }

    // Granted-scope check: the consent screen lets the user uncheck individual
    // scopes. If we accept a partial grant we'd happily render "Connected" and
    // fail mysteriously at first Gmail call. Refuse early.
    //
    // Note on the openid normalization quirk: Google sometimes returns the
    // OIDC scope as the literal string `openid` and sometimes omits it from
    // the response when other Google-account scopes are present. We treat
    // it as granted if either `openid` is in the list or an `id_token`
    // was returned (which it always is when openid was effectively granted).
    const grantedScopes = new Set(tokenResponse.scope.split(/\s+/).filter(Boolean));
    if (tokenResponse.id_token) grantedScopes.add('openid');
    const missing = REQUIRED_SCOPES.filter((s) => !grantedScopes.has(s));
    if (missing.length > 0) {
      throw new ValidationError(
        `Required scopes were not granted: ${missing.join(', ')}. ` +
          'Please reconnect and accept all requested permissions.',
      );
    }

    const obtainedAt = this.now();
    const token: StoredToken = {
      email,
      accessToken: tokenResponse.access_token,
      refreshToken: tokenResponse.refresh_token ?? null,
      // Google returns expires_in in seconds.
      expiresAt: obtainedAt + tokenResponse.expires_in * 1000,
      scopes: [...grantedScopes],
      obtainedAt,
    };
    await this.tokens.save(token);
    return token;
  }

  /** Current connection state for the UI. Never returns the token itself. */
  async getStatus(): Promise<AuthStatus> {
    const token = await this.tokens.load();
    if (!token) return { connected: false };
    return {
      connected: true,
      email: token.email,
      scopes: token.scopes,
      expiresAt: token.expiresAt,
    };
  }

  async disconnect(): Promise<void> {
    await this.tokens.clear();
  }
}
