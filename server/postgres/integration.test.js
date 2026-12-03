import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { OAuth2Client } from 'google-auth-library';
import { createOngiServer } from '../app.js';
import { demoCatalog } from '../catalog.js';
import { createSecurity } from '../security.js';
import { createStore } from '../storage.js';
import { openVercelBackend } from '../vercel-backend.js';
import { openPostgres } from './db.js';
import { importSqlite, installSchema } from './migrate.js';
import { createPostgresQueue } from './queue.js';
import { createPostgresStore, seedCatalog } from './store.js';

const databaseUrl = process.env.ONGI_TEST_DATABASE_URL;
const secret = 'test-record-and-session-secret-for-postgres';
const security = createSecurity(secret);
const origin = 'https://ongi.example.test';
const newScope = mode => `test-${randomUUID()}:${mode}`;

async function clean(pool, scopes) {
  for (const table of ['ongi_gemini_cooldowns', 'ongi_gemini_attempts', 'ongi_jobs', 'ongi_records', 'ongi_audit',
    'ongi_quotes', 'ongi_cards', 'ongi_catalog_revisions']) {
    await pool.query(`DELETE FROM ${table} WHERE scope = ANY($1::text[])`, [scopes]);
  }
}

async function client(t, options) {
  const server = options.handler ? createServer(options.handler) : createOngiServer(options);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}`;
  return (path, cookie, method = 'GET', body, extra = {}) => fetch(url + path, {
    method, headers: { ...(cookie ? { cookie } : {}), ...(body ? { 'content-type': 'application/json', origin } : {}), ...extra },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

test('separate PostgreSQL instances share queued jobs, quota, results, and session records', { skip: !databaseUrl }, async t => {
  const first = openPostgres(databaseUrl), second = openPostgres(databaseUrl);
  const scope = newScope('demo');
  const background = [];
  let attempts = 0;
  t.after(async () => {
    await Promise.allSettled(background);
    await clean(first, [scope]);
    await Promise.all([first.end(), second.end()]);
  });
  await installSchema(first);
  await Promise.all([seedCatalog(first, scope, demoCatalog, true), seedCatalog(second, scope, demoCatalog, true)]);
  const create = pool => ({
    secret, demo: true, publicOrigin: origin,
    geminiInlineMs: 10, geminiConcurrency: 1, geminiRequestsPerMinute: 5, geminiDeadlineMs: 3000,
    externalStorage: createPostgresStore(pool, scope, security),
    geminiDemo: async input => {
      if (input.includes('연동 오류')) throw Object.assign(new Error('unavailable'), { status: 403 });
      attempts++;
      await delay(40);
      if (attempts === 1) throw Object.assign(new Error('temporary failure'), { status: 503 });
      return '시험과 과제가 겹쳐 막막하군요.';
    },
    queueFactory: options => createPostgresQueue(pool, scope, security, options, promise => background.push(promise)),
  });
  const a = await client(t, create(first));
  const b = await client(t, create(second));
  const session = await a('/api/v1/bootstrap');
  const cookie = session.headers.get('set-cookie').split(';')[0];
  const outsider = (await b('/api/v1/bootstrap')).headers.get('set-cookie').split(';')[0];
  const queued = await a('/api/v1/recommendations', cookie, 'POST', { mode: 'demo', synthetic: true, scenarioId: 'school-focus' });
  assert.equal(queued.status, 202);
  const path = (await queued.json()).statusPath;
  assert.equal((await b(path, outsider)).status, 404);
  let completed;
  for (let i = 0; i < 30; i++) {
    const result = await Promise.all([a(path, cookie), b(path, cookie)]);
    if (result.every(item => item.status === 200)) {
      const ready = await Promise.all(result.map(item => item.json()));
      assert.deepEqual(ready[0], ready[1]);
      completed = ready[0];
      break;
    }
    assert.ok(result.every(item => [200, 202].includes(item.status)));
    await delay(35);
  }
  assert.equal(completed?.empathy.kind, 'generated');
  assert.equal(attempts, 2);
  assert.equal((await first.query('SELECT count(*)::int AS total FROM ongi_gemini_attempts WHERE scope=$1', [scope])).rows[0].total, 2);
  const job = (await first.query('SELECT payload,result FROM ongi_jobs WHERE scope=$1', [scope])).rows[0];
  assert.equal(job.payload, null);
  assert.ok(!job.result.includes('시험'));
  const recordRequest = { requestId: randomUUID(), cardId: completed.cards[0].id, recommendationToken: completed.recommendationToken,
    outcome: 'partial', reflection: '가상 회고' };
  const records = await Promise.all([a('/api/v1/records', cookie, 'POST', recordRequest), b('/api/v1/records', cookie, 'POST', recordRequest)]);
  assert.deepEqual(records.map(result => result.status).sort(), [200, 201]);
  const record = await records[0].json();
  assert.deepEqual(await records[1].json(), record);
  assert.equal((await (await b('/api/v1/records/summary', cookie)).json()).totals.partial, 1);
  assert.equal((await b('/api/v1/records/' + record.id, outsider)).status, 404);
  const auditRows = (await first.query('SELECT selection FROM ongi_audit WHERE scope=$1', [scope])).rows;
  assert.deepEqual(auditRows, [{ selection: recordRequest.cardId }]);
  const cancelled = await a('/api/v1/recommendations', cookie, 'POST', { mode: 'demo', synthetic: true, scenarioId: 'school-focus' });
  assert.equal(cancelled.status, 202);
  const cancelledPath = (await cancelled.json()).statusPath;
  assert.equal((await b(cancelledPath, cookie, 'DELETE')).status, 204);
  assert.equal((await a(cancelledPath, cookie)).status, 404);
  const focused = await (await b('/api/v1/recommendations', cookie, 'POST', {
    mode: 'text', text: '누우면 생각이 많고 잠이 안 와요.',
  })).json();
  assert.equal(focused.state, 'ready');
  assert.ok(focused.cards.every(card => card.id.startsWith('feelings-sleep-')));
  assert.ok(demoCatalog.quotes.some(quote => quote.text === focused.quote.text && quote.contextTags?.includes('feelings-sleep')));
  const unmatched = await (await b('/api/v1/recommendations', cookie, 'POST', {
    mode: 'text', text: '친구가 톡을 읽고 아무 말이 없어요.',
  })).json();
  assert.equal(unmatched.quote, null);
  assert.ok(unmatched.cards.every(card => card.id.startsWith('friends-messages-')));
  const fallback = await (await a('/api/v1/conversation', cookie, 'POST', {
    action: 'message', synthetic: true, text: '연동 오류를 재현하는 가상 발표 사례예요.',
  })).json();
  let reply = fallback;
  for (let attempt = 0; reply.state === 'pending' && attempt < 30; attempt++) {
    await delay(25);
    reply = await (await b(fallback.statusPath, cookie)).json();
  }
  assert.equal(reply.state, 'message');
  assert.equal(reply.reply.kind, 'template');
  const suggested = await (await b('/api/v1/conversation', cookie, 'POST', {
    action: 'recommend', conversationToken: reply.conversationToken,
  })).json();
  assert.ok(suggested.cards.every(card => card.id.startsWith('school-presentation-')));


});

test('SQLite migration preserves encrypted record identity and catalog order', { skip: !databaseUrl }, async t => {
  const pool = openPostgres(databaseUrl);
  const scope = newScope('demo');
  const dir = await mkdtemp(join(tmpdir(), 'ongi-sqlite-import-'));
  t.after(async () => { await clean(pool, [scope]); await pool.end(); await rm(dir, { recursive: true, force: true }); });
  await installSchema(pool);
  const path = join(dir, 'source.sqlite');
  const source = createStore(path, security, demoCatalog, true);
  const original = source.create('test-owner', 'test-request', 'test-fingerprint', {
    cardId: 'window', cardTitle: '창밖을 잠깐 바라보기', outcome: 'partial', reflection: '가상 회고',
  }).record;
  source.close();
  await importSqlite(pool, scope, true, path);
  await assert.rejects(importSqlite(pool, scope, true, path), /fresh ONGI_DATABASE_NAMESPACE/);
  const destination = createPostgresStore(pool, scope, security);
  assert.deepEqual(await destination.get('test-owner', original.id), original);
  assert.equal(await destination.content.publishedID(), 1);
  assert.equal((await destination.content.recommendation.findCard(1, 'window')).title, original.cardTitle);
  assert.match((await destination.content.recommendation.findQuote(1, 'school')).sourceLabel, /도덕경/);
});

test('Vercel backend runs the public contract and protects deployed demo routes', { skip: !databaseUrl }, async t => {
  const pool = openPostgres(databaseUrl);
  const namespace = 'test-' + randomUUID().replaceAll('-', '');
  const scope = namespace + ':service';
  const review = { status: 'approved', reviewedBy: '테스트 담당자', reviewedOn: '2026-11-29' };
  const metadata = { approved: true, review, sourceLabel: '테스트 출처', sourceUrl: origin, usageTerms: '테스트 데이터' };
  const catalog = {
    ...demoCatalog, help: { ...demoCatalog.help, review },
    cards: demoCatalog.cards.filter(card => card.topicIds.includes('school')).slice(0, 3).map(card => ({ ...card, ...metadata })),
    quotes: [],
  };
  const env = {
    DATABASE_URL: databaseUrl, ONGI_DATABASE_NAMESPACE: namespace,
    ONGI_SECRET: secret, ONGI_PUBLIC_ORIGIN: origin,
    ONGI_ADMIN_TOKEN: randomUUID().replaceAll('-', '') + 'test-administrator',
  };
  env.ONGI_GOOGLE_CLIENT_ID = 'integration-only.apps.googleusercontent.com';
  const credentials = Array.from({ length: 50 }, () => randomUUID());
  t.mock.method(OAuth2Client.prototype, 'verifyIdToken', async ({ idToken, audience }) => {
    assert.equal(audience, env.ONGI_GOOGLE_CLIENT_ID);
    const index = credentials.indexOf(idToken);
    assert.ok(index >= 0, 'only accept credentials issued for this test');
    return { getPayload: () => ({ sub: 'test-account-' + index }) };
  });
  const publicBackends = [openVercelBackend(env), openVercelBackend(env)];
  const demoBackend = openVercelBackend({ ...env, ONGI_DEPLOYMENT_MODE: 'demo' });
  t.after(async () => {
    await Promise.all([...publicBackends, demoBackend].map(backend => backend.close()));
    await clean(pool, [scope, namespace + ':demo']);
    await pool.end();
  });
  await installSchema(pool);
  await seedCatalog(pool, scope, catalog, false);
  await seedCatalog(pool, namespace + ':demo', demoCatalog, true);
  const backends = await Promise.all(publicBackends.map(backend => client(t, backend)));
  const demo = await client(t, demoBackend);
  const unauthenticated = await demo('/api/v1/bootstrap');
  assert.equal(unauthenticated.status, 200);
  assert.match(unauthenticated.headers.get('set-cookie'), /; Secure/);
  const anonymousCookie = unauthenticated.headers.get('set-cookie').split(';')[0];
  const restricted = await demo('/api/v1/conversation', anonymousCookie, 'POST',
    { action: 'message', text: '오늘 좀 답답해요.' });
  assert.equal(restricted.status, 401);
  assert.equal((await restricted.json()).error.code, 'SIGN_IN_REQUIRED');

  const admin = { authorization: 'Bearer ' + env.ONGI_ADMIN_TOKEN };
  const history = await backends[0]('/api/v1/admin/catalog/revisions', null, 'GET', undefined, admin);
  assert.equal(history.status, 200);
  assert.equal((await history.json()).items[0].revision, 1);

  const sessions = await Promise.all(Array.from({ length: 50 }, async (_, i) => {
    const request = backends[i % backends.length];
    const peer = backends[(i + 1) % backends.length];
    const bootstrap = await request('/api/v1/bootstrap');
    assert.equal(bootstrap.status, 200);
    assert.equal((await bootstrap.json()).demo, null);
    const guest = bootstrap.headers.get('set-cookie').split(';')[0];
    if (i === 0) {
      const restricted = await request('/api/v1/recommendations', guest, 'POST', { mode: 'topic', topicId: 'school' });
      assert.equal(restricted.status, 401);
    }
    const signIn = await request('/api/v1/auth/google', guest, 'POST', { credential: credentials[i] });
    assert.equal(signIn.status, 204);
    const cookie = signIn.headers.get('set-cookie').split(';')[0];
    const recommendation = await request('/api/v1/recommendations', cookie, 'POST', { mode: 'topic', topicId: 'school' });
    assert.equal(recommendation.status, 200);
    const result = await recommendation.json();
    assert.equal(result.cards.length, 3);
    const save = await peer('/api/v1/records', cookie, 'POST', {
      cardId: result.cards[0].id, outcome: 'partial', requestId: randomUUID(), recommendationToken: result.recommendationToken,
    });
    assert.equal(save.status, 201);
    const row = await save.json();
    const list = await (await request('/api/v1/records', cookie)).json();
    assert.deepEqual(list.items, [row]);
    return cookie;
  }));
  assert.equal(new Set(sessions).size, 50);
});

test('PostgreSQL conversation returns a template when the shared quota cannot reopen in time', { skip: !databaseUrl }, async t => {
  const pool = openPostgres(databaseUrl);
  const scope = newScope('demo');
  const background = [];
  let providerCalls = 0;
  t.after(async () => {
    await Promise.allSettled(background);
    await clean(pool, [scope]);
    await pool.end();
  });
  await installSchema(pool);
  await seedCatalog(pool, scope, demoCatalog, true);
  const backend = await client(t, {
    secret, demo: true, publicOrigin: origin,
    geminiInlineMs: 100, geminiDeadlineMs: 3000, geminiRequestsPerMinute: 1,
    externalStorage: createPostgresStore(pool, scope, security),
    geminiDemo: async () => { providerCalls++; return '발표가 마음에 걸리는군요.'; },
    queueFactory: options => createPostgresQueue(pool, scope, security, options, promise => background.push(promise)),
  });
  const cookie = (await backend('/api/v1/bootstrap')).headers.get('set-cookie').split(';')[0];
  const body = { action: 'message', text: '발표 생각하면 떨려요.', synthetic: true };
  const finish = async request => {
    let result = await (await request).json();
    for (let attempt = 0; attempt < 30 && result.state === 'pending'; attempt++) {
      await delay(10);
      result = await (await backend(result.statusPath, cookie)).json();
    }
    return result;
  };
  const first = await finish(backend('/api/v1/conversation', cookie, 'POST', body));
  assert.equal(first.reply.kind, 'generated');
  const second = await finish(backend('/api/v1/conversation', cookie, 'POST', {
    ...body, conversationToken: first.conversationToken,
  }));
  assert.equal(second.state, 'message');
  assert.equal(second.reply.kind, 'template');
  assert.equal(providerCalls, 1);
});
