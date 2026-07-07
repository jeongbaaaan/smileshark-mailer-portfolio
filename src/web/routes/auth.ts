import type { FastifyInstance, FastifyPluginAsync } from 'fastify';
import type { AuthService } from '@server/services/AuthService';

/**
 * Auth routes.
 *
 * Two URL groups:
 * - `/api/auth/google/...` — JSON endpoints the SPA calls
 * - `/auth/google/callback` — HTML endpoint Google redirects to.
 *   Note: kept outside `/api` so it can be registered under the bare server
 *   prefix (or none). The route group below makes that explicit.
 */

export interface AuthRoutesDeps {
  authService: AuthService;
}

/**
 * Returns two plugins. The caller registers them under their natural prefixes:
 *   register(apiAuthRoutes, { prefix: '/api' })
 *   register(callbackRoute)
 */
export function authRoutes(deps: AuthRoutesDeps): {
  apiRoutes: FastifyPluginAsync;
  callbackRoute: FastifyPluginAsync;
} {
  const apiRoutes: FastifyPluginAsync = async (app: FastifyInstance) => {
    app.post('/auth/google/start', async () => {
      const { authUrl } = deps.authService.startConnection();
      return { authUrl };
    });

    app.get('/auth/google/status', async () => {
      return await deps.authService.getStatus();
    });

    app.post('/auth/google/disconnect', async (_req, reply) => {
      await deps.authService.disconnect();
      reply.status(204).send();
    });
  };

  const callbackRoute: FastifyPluginAsync = async (app: FastifyInstance) => {
    app.get('/auth/google/callback', async (req, reply) => {
      const query = req.query as {
        code?: string;
        state?: string;
        error?: string;
      };

      try {
        const token = await deps.authService.handleCallback(query);
        reply.type('text/html; charset=utf-8');
        return successPage(token.email);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unknown error';
        req.log.warn({ err }, 'oauth callback failed');
        reply.status(400).type('text/html; charset=utf-8');
        return errorPage(message);
      }
    });
  };

  return { apiRoutes, callbackRoute };
}

/**
 * The HTML below is intentionally inline + minimal. It runs in an external
 * browser, not the SPA, so we don't need Tailwind or React here. The script
 * tries to close the window — works only if the window was opened via
 * window.open() with `noopener` not set. Otherwise the user closes manually.
 */
function successPage(email: string): string {
  const safeEmail = escapeHtml(email);
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>SmileShark Mailer — Connected</title>
  <style>
    body { font-family: -apple-system, system-ui, sans-serif; max-width: 480px; margin: 4rem auto; padding: 0 1rem; color: #111; }
    h1 { font-size: 1.25rem; }
    p { line-height: 1.5; color: #444; }
    code { background: #f3f4f6; padding: 2px 6px; border-radius: 4px; }
  </style>
</head>
<body>
  <h1>✅ Connected as ${safeEmail}</h1>
  <p>You can close this tab and return to SmileShark Mailer.</p>
  <script>
    setTimeout(() => { try { window.close(); } catch (_) {} }, 1500);
  </script>
</body>
</html>`;
}

function errorPage(message: string): string {
  const safe = escapeHtml(message);
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>SmileShark Mailer — Connection failed</title>
  <style>
    body { font-family: -apple-system, system-ui, sans-serif; max-width: 520px; margin: 4rem auto; padding: 0 1rem; color: #111; }
    h1 { font-size: 1.25rem; color: #b91c1c; }
    p { line-height: 1.5; color: #444; }
    pre { background: #fef2f2; color: #7f1d1d; padding: 0.75rem; border-radius: 6px; white-space: pre-wrap; }
  </style>
</head>
<body>
  <h1>⚠️ Connection failed</h1>
  <pre>${safe}</pre>
  <p>Close this tab and click <strong>Connect Gmail</strong> again from the app.</p>
</body>
</html>`;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
