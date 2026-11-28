import { timingSafeEqual } from 'node:crypto';
import { createOngiBackend } from './app.js';
import { createGeminiDemo } from './empathy.js';
import { createSecurity } from './security.js';
import { googleIdentity } from './google-auth.js';
import { openPostgres } from './postgres/db.js';
import { postgresSettings } from './postgres/config.js';
import { createPostgresStore } from './postgres/store.js';
import { createPostgresQueue } from './postgres/queue.js';

export function openVercelBackend(env, defer, attachPool) {
  const settings = postgresSettings(env);
  const origin = URL.parse(env.ONGI_PUBLIC_ORIGIN ?? (env.VERCEL_URL ? `https://${env.VERCEL_URL}` : ''));
  if (!origin || origin.protocol !== 'https:' || origin.username || origin.password) {
    throw new Error('An HTTPS ONGI_PUBLIC_ORIGIN is required');
  }

  const security = createSecurity(settings.secret);
  let demoAuthorization;
  if (settings.demo) {
    const password = env.ONGI_DEMO_ACCESS_TOKEN;
    if (!/^[\w-]{43,}$/.test(password ?? '')) throw new Error('Protected demo mode needs ONGI_DEMO_ACCESS_TOKEN');
    demoAuthorization = Buffer.from(security.sign('remote-demo', 'Basic ' + Buffer.from(`ongi:${password}`).toString('base64')));
  }
  const geminiDemo = settings.demo && env.GEMINI_API_KEY
    ? createGeminiDemo({ key: env.GEMINI_API_KEY, model: env.GEMINI_MODEL })
    : undefined;
  const pool = openPostgres(settings.connectionString);
  attachPool?.(pool);
  const backend = createOngiBackend({
    ...settings, publicOrigin: origin.origin, secureCookies: true,
    adminToken: settings.demo ? undefined : env.ONGI_ADMIN_TOKEN,
    externalStorage: createPostgresStore(pool, settings.scope, security, { closePool: true }),
    geminiDemo,
    identity: googleIdentity(env.ONGI_GOOGLE_CLIENT_ID),
    // All deployed demo routes share the credential check below, regardless of URL rewriting.
    allowDemoRequest() {},
    queueFactory: options => createPostgresQueue(pool, settings.scope, security, options, defer),
    geminiConcurrency: Number(env.GEMINI_MAX_CONCURRENT ?? 3),
    geminiRequestsPerMinute: Number(env.GEMINI_REQUESTS_PER_MINUTE ?? 15),
    geminiQueueSize: Number(env.GEMINI_QUEUE_SIZE ?? 50),
    geminiInlineMs: Number(env.GEMINI_INLINE_MS ?? 850),
    geminiDeadlineMs: Number(env.GEMINI_QUEUE_DEADLINE_MS ?? 300000),
  });

  return {
    close: backend.close,
    async handler(req, res) {
      if (demoAuthorization) {
        const authorization = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
        const provided = Buffer.from(security.sign('remote-demo', authorization));
        if (!timingSafeEqual(demoAuthorization, provided)) {
          res.statusCode = 401;
          res.setHeader('WWW-Authenticate', 'Basic realm="Ongi private demo", charset="UTF-8"');
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          return res.end(JSON.stringify({ error: { code: 'DEMO_AUTH_REQUIRED', message: '시연 인증이 필요해요.' } }));
        }
      }
      return backend.handler(req, res);
    },
  };
}
