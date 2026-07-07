/**
 * OAuth client configuration loaded from environment variables.
 *
 * - Validation is eager: missing env vars throw at startup so we never silently
 *   produce broken auth URLs.
 * - Scopes are constants (not env-driven) because they are a security policy
 *   decision recorded in ADR-0007 — accidentally widening them via env would
 *   defeat the point.
 *
 * See ADR-0003 (Gmail API + OAuth), ADR-0007 (scope policy), ADR-0009 (callback host).
 */

export interface OAuthConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  scopes: string[];
}

/**
 * Scopes requested at initial consent. Order matters only for display in the
 * consent screen; Google normalises before storage.
 *
 * Per ADR-0007:
 * - openid + email: identify the signed-in account (no Gmail data access)
 * - gmail.send: send mail on the user's behalf
 * - gmail.readonly: poll threads for replies + preview body in-app
 *
 * NEVER widen this list without a new ADR or supersede of 0007.
 */
export const REQUIRED_SCOPES = [
  'openid',
  'email',
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/gmail.readonly',
] as const;

export class OAuthConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OAuthConfigError';
  }
}

/**
 * Load + validate from `process.env`. Throws OAuthConfigError if anything is
 * missing — surfaced as a plain server startup failure (not an HTTP 500).
 *
 * In tests, prefer building a config object directly rather than mutating env.
 */
export function loadOAuthConfig(env: NodeJS.ProcessEnv = process.env): OAuthConfig {
  const clientId = env.GOOGLE_OAUTH_CLIENT_ID?.trim();
  const clientSecret = env.GOOGLE_OAUTH_CLIENT_SECRET?.trim();
  const redirectUri =
    env.GOOGLE_OAUTH_REDIRECT_URI?.trim() ??
    'http://127.0.0.1:3000/auth/google/callback';

  if (!clientId) {
    throw new OAuthConfigError(
      'GOOGLE_OAUTH_CLIENT_ID is not set. See .env.example and ADR-0003.',
    );
  }
  if (!clientSecret) {
    throw new OAuthConfigError(
      'GOOGLE_OAUTH_CLIENT_SECRET is not set. See .env.example.',
    );
  }
  if (!/^http:\/\/127\.0\.0\.1:\d+\//.test(redirectUri)) {
    // Desktop app OAuth clients only accept http://127.0.0.1:<port>/... paths.
    // Rejecting early prevents a confusing "redirect_uri_mismatch" later from Google.
    throw new OAuthConfigError(
      `GOOGLE_OAUTH_REDIRECT_URI must be a http://127.0.0.1:<port>/... URL (got ${redirectUri}). See ADR-0009.`,
    );
  }

  return {
    clientId,
    clientSecret,
    redirectUri,
    scopes: [...REQUIRED_SCOPES],
  };
}
