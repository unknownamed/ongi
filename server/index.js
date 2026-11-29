import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { createOngiServer } from './app.js';
import { demoCatalog } from './catalog.js';
import { createGeminiDemo } from './empathy.js';
import { googleIdentity } from './google-auth.js';
import { createStaticHandler } from './static.js';

const gemini = process.argv.includes('--gemini-demo');
const demo = gemini || process.argv.includes('--demo');
const env = process.env;
const port = Number(env.PORT ?? 3000);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be between 1 and 65535');

const dbPath = env.ONGI_DB_PATH ?? (demo ? ':memory:' : '.ongi-data/ongi.sqlite');
const origin = env.ONGI_PUBLIC_ORIGIN;
if (!demo && (!env.ONGI_CATALOG_PATH || !env.ONGI_SECRET || URL.parse(origin ?? '')?.protocol !== 'https:')) {
  throw new Error('Service mode requires ONGI_CATALOG_PATH, ONGI_SECRET and an HTTPS ONGI_PUBLIC_ORIGIN');
}
const catalog = demo ? demoCatalog : JSON.parse(readFileSync(env.ONGI_CATALOG_PATH, 'utf8'));
if (dbPath !== ':memory:' && !env.ONGI_SECRET) throw new Error('Persistent storage requires ONGI_SECRET');
if (dbPath !== ':memory:') mkdirSync(dirname(dbPath), { recursive: true, mode: 0o700 });

const server = createOngiServer({
  secret: env.ONGI_SECRET ?? randomBytes(32).toString('base64url'),
  database: dbPath,
  staticHandler: createStaticHandler(),
  identity: googleIdentity(env.ONGI_GOOGLE_CLIENT_ID),
  catalog,
  demo,
  geminiDemo: gemini ? createGeminiDemo({ key: env.GEMINI_API_KEY, model: env.GEMINI_MODEL }) : undefined,
  geminiConcurrency: Number(env.GEMINI_MAX_CONCURRENT ?? 3),
  geminiRequestsPerMinute: Number(env.GEMINI_REQUESTS_PER_MINUTE ?? 15),
  geminiQueueSize: Number(env.GEMINI_QUEUE_SIZE ?? 50),
  geminiInlineMs: Number(env.GEMINI_INLINE_MS ?? 850),
  geminiDeadlineMs: Number(env.GEMINI_QUEUE_DEADLINE_MS ?? 300000),
  adminToken: env.ONGI_ADMIN_TOKEN,
  publicOrigin: origin ? new URL(origin).origin : undefined,
});
server.listen(port, '127.0.0.1', () => {
  console.log(`온기 API listening at http://127.0.0.1:${port}${gemini ? ' (Gemini synthetic demo)' : demo ? ' (demo)' : ''}`);
});
