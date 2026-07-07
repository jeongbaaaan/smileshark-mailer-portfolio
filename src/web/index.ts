import 'dotenv/config';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import path from 'node:path';
import { healthRoutes } from './routes/health';
import { customerRoutes } from './routes/customers';
import { contactRoutes } from './routes/contacts';
import { authRoutes } from './routes/auth';
import { templateRoutes } from './routes/templates';
import { historyRoutes } from './routes/history';
import { createDatabase, type Db } from '@server/infra/db';
import { initSchema } from '@server/infra/db/migrate';
import { CustomerService } from '@server/services/CustomerService';
import { ContactService } from '@server/services/ContactService';
import { TemplateCrudService } from '@server/services/TemplateCrudService';
import { HistoryService } from '@server/services/HistoryService';
import { AuthService } from '@server/services/AuthService';
import { AuthFlow } from '@server/infra/oauth/AuthFlow';
import { AuthStateStore } from '@server/infra/oauth/AuthStateStore';
import { loadOAuthConfig } from '@server/infra/oauth/OAuthConfig';
import { FileTokenStore } from '@server/infra/token-store/FileTokenStore';
import { InMemoryTokenStore } from '@server/infra/token-store/InMemoryTokenStore';
import type { TokenStore } from '@server/infra/token-store/TokenStore';
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from '@server/errors';

/**
 * Fastify 서버 부트.
 *
 * 개발 모드 한정 (ADR-0006). Slice 8에서 같은 서비스를 Electron IPC 핸들러로 노출 예정.
 *
 * @param opts.db          외부에서 주입한 DB 핸들. 테스트는 in-memory를 주입.
 * @param opts.authService 선택적 주입. 미지정 시 .env 기반으로 자동 구성하되,
 *                         OAuth env가 없으면 auth 라우트를 생략 (Slice 1까지 동작 보존).
 */
export interface BuildServerOpts {
  db: Db;
  loggerLevel?: string;
  authService?: AuthService;
}

export async function buildServer(opts: BuildServerOpts) {
  const app = Fastify({
    logger: {
      level: opts.loggerLevel ?? process.env.LOG_LEVEL ?? 'info',
      // Fastify's default req serializer logs the full URL (including the
      // query string). The OAuth callback at /auth/google/callback receives
      // `?code=<authorization_code>&state=...` — we must never persist the
      // code, even briefly, in a log aggregator. Redact at logger level so
      // it's impossible to forget at the call site.
      redact: {
        paths: [
          'req.query.code',
          'req.query.state',
          'req.headers.authorization',
          'req.headers.cookie',
        ],
        censor: '[Redacted]',
      },
    },
  });

  // 웹앱(관리 콘솔)과 크롬 확장(Gmail 내 실행)이 같은 API를 공유한다(ADR-0012).
  // 확장 origin은 `chrome-extension://<id>` 이며 id는 설치마다 달라 정적 허용이 불가 →
  // 프리픽스로 허용한다. 로컬 개인 도구 전제이므로 임의 확장이 localhost API를
  // 호출할 수 있는 위험은 수용(향후 서버 자동실행 시 재검토 — ADR-0012 Follow-up).
  await app.register(cors, {
    origin: (origin, cb) => {
      if (!origin) return cb(null, true); // same-origin / curl / 서버-서버
      if (
        origin === 'http://localhost:5173' ||
        origin === 'http://127.0.0.1:5173' ||
        origin.startsWith('chrome-extension://')
      ) {
        return cb(null, true);
      }
      return cb(null, false);
    },
    credentials: false,
  });

  // 도메인 → HTTP 매핑.
  app.setErrorHandler((err, req, reply) => {
    if (err instanceof NotFoundError) {
      return reply
        .status(404)
        .send({ error: 'NotFound', message: err.message });
    }
    if (err instanceof ValidationError) {
      return reply
        .status(400)
        .send({ error: 'BadRequest', message: err.message });
    }
    if (err instanceof ConflictError) {
      return reply
        .status(409)
        .send({ error: 'Conflict', message: err.message });
    }
    req.log.error({ err }, 'unexpected error');
    return reply
      .status(500)
      .send({ error: 'InternalError', message: 'Unexpected server error' });
  });

  // 서비스 인스턴스 — 라우트는 클로저로 받는다.
  const customerService = new CustomerService(opts.db);
  const contactService = new ContactService(opts.db);
  const templateService = new TemplateCrudService(opts.db);
  const historyService = new HistoryService(opts.db);

  await app.register(healthRoutes, { prefix: '/api' });
  await app.register(
    customerRoutes({ customerService, contactService }),
    { prefix: '/api' },
  );
  await app.register(contactRoutes({ contactService }), { prefix: '/api' });
  await app.register(templateRoutes({ templateService }), { prefix: '/api' });
  await app.register(historyRoutes({ historyService }), { prefix: '/api' });

  // Auth — only wired if env is configured (or caller injected).
  // This lets Slice 1 integration tests run without setting OAuth env vars.
  const authService = opts.authService ?? tryBuildAuthService(app.log);
  if (authService) {
    const { apiRoutes, callbackRoute } = authRoutes({ authService });
    await app.register(apiRoutes, { prefix: '/api' });
    await app.register(callbackRoute); // /auth/google/callback at root
  } else {
    app.log.warn(
      'OAuth env not configured (GOOGLE_OAUTH_CLIENT_ID/SECRET). /api/auth/* and /auth/google/callback are disabled. Copy .env.example to .env and fill in to enable.',
    );
  }

  return app;
}

function tryBuildAuthService(logger: { warn: (msg: string) => void }): AuthService | null {
  try {
    const config = loadOAuthConfig();
    const stateStore = new AuthStateStore();
    // Periodically discard expired state entries so a user who repeatedly
    // starts the consent flow without finishing it can't grow the Map.
    // `.unref()` keeps this timer from blocking process exit.
    const sweepTimer = setInterval(() => stateStore.sweep(), 5 * 60 * 1000);
    sweepTimer.unref();
    const flow = new AuthFlow({ config, stateStore });
    const tokenStore = buildTokenStore();
    return new AuthService(flow, tokenStore);
  } catch (err) {
    logger.warn(`OAuth setup skipped: ${(err as Error).message}`);
    return null;
  }
}

function buildTokenStore(): TokenStore {
  if (process.env.TOKEN_STORE === 'memory') {
    return new InMemoryTokenStore();
  }
  const tokenPath =
    process.env.TOKEN_STORE_PATH ?? path.resolve(process.cwd(), '.data/google-token.json');
  const keyPath =
    process.env.TOKEN_KEY_PATH ?? path.resolve(process.cwd(), '.data/.token-key');
  return new FileTokenStore({ tokenPath, keyPath });
}

// 직접 실행 시 (npm run dev:web → tsx watch src/web/index.ts)
const isDirectRun = import.meta.url === `file://${process.argv[1]}`;
if (isDirectRun) {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    console.error(
      'DATABASE_URL이 설정되지 않았습니다. .env에 Supabase 연결 문자열(Session pooler)을 넣어주세요 — ADR-0015.',
    );
    process.exit(1);
  }
  const db = createDatabase(connectionString);
  await initSchema(db);

  const app = await buildServer({ db });
  const port = Number(process.env.PORT ?? 3000);

  try {
    await app.listen({ port, host: '127.0.0.1' });
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
}
