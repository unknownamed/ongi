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
    requireGoogleLogin: true,
    allowDemoLogin: false,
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
    handler: backend.handler,
  };
}
