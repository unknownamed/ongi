import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { createOngiServer } from './app.js';
import { demoCatalog, scenarios } from './catalog.js';
import { createGeminiDemo } from './empathy.js';
import { summarizeRecords } from './record-summary.js';
import { safetyEmpathy } from './safety.js';

async function start(t, options = {}) {
  const server = createOngiServer({
    secret: 'a-fixed-test-secret-with-more-than-32-bytes',
    database: ':memory:',
    catalog: demoCatalog,
    demo: true,
    ...options,
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}/api/v1`;
  return async () => {
    const bootstrap = await fetch(`${url}/bootstrap`);
    const cookie = bootstrap.headers.get('set-cookie').split(';')[0];
    const request = (path, method = 'GET', body, extraHeaders) => fetch(url + path, {
      method, headers: { cookie, ...(body ? { 'content-type': 'application/json' } : {}), ...extraHeaders },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { request, bootstrap, cookie };
  };
}

test('recommendation cards, exchange, unsupported matches and source handling', async t => {
  const client = await (await start(t))();
  const p = await client.bootstrap.json();
  assert.equal(p.demo.geminiEnabled, false);
  assert.equal(p.privacy.storesConcern, false);
  assert.equal(p.topics.length, 4);
  const fetched = await client.request('/recommendations', 'POST', { mode: 'topic', topicId: 'school' });
  const first = await fetched.json();
  assert.equal(fetched.status, 200);
  assert.equal(first.state, 'ready');
  assert.equal(first.empathy.kind, 'template');
  assert.ok(demoCatalog.quotes.some(quote => quote.topicIds.includes('school') && quote.text === first.quote.text));
  assert.equal(first.cards.length, 3);
  assert.equal(new Set(first.cards.map(card => card.category)).size, 3);
  const detail = await (await client.request('/cards/' + first.cards[0].id)).json();
  assert.ok(detail.easierAlternative);
  const exchange = await client.request('/recommendations', 'POST', { mode: 'reroll', recommendationToken: first.recommendationToken });
  const alternate = await exchange.json();
  assert.equal(exchange.status, 200);
  assert.equal(alternate.cards.length, 3);
  assert.deepEqual(alternate.cards.filter(card => first.cards.some(other => other.id === card.id)), []);
  const limited = await (await client.request('/recommendations', 'POST',
    { mode: 'text', text: '시험 때문에 걱정이고 지금 1분밖에 없어요.' })).json();
  assert.equal(limited.state, 'ready');
  assert.match(limited.empathy.text, /학교나 공부/);
  assert.ok(limited.cards.every(card => card.minutes <= 1));
  const limitedExchange = await (await client.request('/recommendations', 'POST',
    { mode: 'reroll', recommendationToken: limited.recommendationToken })).json();
  if (limitedExchange.state === 'ready') {
    assert.ok(limitedExchange.cards.every(card => card.minutes <= 1 && !limited.cards.some(other => other.id === card.id)));
  }
  const noQuote = await (await client.request('/recommendations', 'POST', { mode: 'text', text: '오늘은 왠지 좀 긴장돼요.' })).json();
  assert.equal(noQuote.quote, null);
  assert.equal(noQuote.cards.length, 3);
  assert.ok(noQuote.cards.every(card => demoCatalog.cards.find(item => item.id === card.id).topicIds.length > 1));
  const independent = await (await client.request('/recommendations', 'POST', {
    mode: 'topic', topicId: 'school', constraints: { maxMinutes: 0 },
  })).json();
  assert.equal(independent.state, 'no_cards');
  assert.ok(demoCatalog.quotes.some(quote => quote.topicIds.includes('school') && quote.text === independent.quote.text));
  assert.equal(independent.empathy.kind, 'template');
  const none = await (await start(t, { catalog: { ...demoCatalog, cards: demoCatalog.cards.slice(0, 2) } }))();
  const empty = await (await none.request('/recommendations', 'POST', { mode: 'browse' })).json();
  assert.equal(empty.state, 'no_cards');
});

function providerReply(result) {
  return Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(result) }] } }] });
}

test('the Gemini adapter rejects cards, quotes, multi-sentence replies and directions', async () => {
  let result;
  const generate = createGeminiDemo({ key: 'fake-key', fetchImpl: async () => providerReply(result) });
  for (result of [
    { empathy: '마음이 쓰였겠어요.', cards: ['x'] },
    { empathy: '마음이 쓰였겠어요.', quote: '테스트 인용문' },
    { empathy: '마음이 쓰였겠어요. 이제 괜찮아요.' },
    { empathy: '마음이 쓰인다면 산책을 해 보세요.' },
    { empathy: '제가 힘들고 마음이 쓰였겠어요.' },
  ]) {
    await assert.rejects(generate('가상의 고민이에요.'), /usable empathy sentence/);
  }
  result = { empathy: '친구가 내 말을 다르게 이해한 것 같아 마음이 쓰였겠어요.' };
  assert.equal(await generate('가상의 고민이에요.'), '친구가 말을 다르게 이해한 것 같아 마음이 쓰였겠어요.');
});

test('fictional school, friendship, family and low-energy flows select their own card and quote', async t => {
  const { request, bootstrap } = await (await start(t, { geminiDemo: async () => '그 일이 계속 마음에 남아 있군요.' }))();
  assert.equal((await bootstrap.json()).demo.scenarios.length, scenarios.length);
  for (const scenario of scenarios) {
    const response = await request('/recommendations', 'POST', { mode: 'demo', scenarioId: scenario.id, synthetic: true });
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.empathy.kind, 'generated');
    assert.ok(result.quote.sourceUrl.startsWith('https://'));
    assert.ok(result.cards.every(card => card.id.startsWith(scenario.topicId + '-')));
    const chosen = result.cards.find(card => card.id === scenario.exampleCardId);
    assert.ok(chosen, scenario.id);
    assert.ok((await (await request('/cards/' + chosen.id)).json()).stopInstruction);
    const payload = { cardId: chosen.id, recommendationToken: result.recommendationToken };
    assert.equal((await request('/selections', 'POST', payload)).status, 204);
    assert.equal((await request('/records', 'POST', { ...payload, requestId: crypto.randomUUID(), outcome: 'partial' })).status, 201);
  }
  assert.equal((await (await request('/records')).json()).items.length, scenarios.length);
});

test('only synthetic demo input reaches Gemini and explicit help requests bypass it', async t => {
  const outbound = [];
  const geminiDemo = createGeminiDemo({
    key: 'fake-key',
    fetchImpl: async (url, options) => {
      const body = JSON.parse(options.body);
      outbound.push(body.contents[0].parts[0].text);
      assert.equal(options.headers['x-goog-api-key'], 'fake-key');
      assert.equal(url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent');
      assert.deepEqual(Object.keys(body.generationConfig.responseJsonSchema.properties), ['empathy']);
    assert.equal(body.generationConfig.responseMimeType, 'application/json');
    assert.equal(body.tools, undefined);
    return providerReply({ empathy: '공부에 집중하기 어려워 답답하게 느껴질 수 있겠어요.' });
    },
  });
  const { request } = await (await start(t, { geminiDemo }))();
  const post = async body => {
    const r = await request('/recommendations', 'POST', body);
    return [r.status, await r.json()];
  };
  assert.equal((await post({ mode: 'text', text: '이 문장은 외부로 나가면 안 돼요.' }))[1].empathy.kind, 'template');
  assert.equal((await post({ mode: 'demo', synthetic: true, syntheticText: '죽고 싶어요.' }))[1].state, 'support');
  assert.equal((await post({ mode: 'demo', scenarioId: 'school-focus' }))[0], 400);
  assert.equal((await post({ mode: 'demo', synthetic: true, syntheticText: '연락은 fake@example.com 에요.' }))[0], 400);
  assert.deepEqual(outbound, []);
  const custom = '가상 사례로 발표를 준비하는데 긴장돼요.';
  const [status, recommendation] = await post({ mode: 'demo', synthetic: true, syntheticText: custom });
  assert.equal(status, 200);
  assert.equal(recommendation.empathy.kind, 'generated');
  assert.deepEqual(outbound, [custom]);
  assert.equal((await post({ mode: 'demo', synthetic: true, scenarioId: 'school-focus' }))[0], 200);
  assert.equal(outbound.length, 2);
  const help = await (await request('/help')).json();
  assert.ok(help.steps.length > 0);
});

test('records are owner-scoped, encrypted, idempotent and deletable', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'ongi-api-'));
  let serverClosed = false;
  const database = join(dir, 'records.sqlite');
  const server = createOngiServer({ secret: 'a-fixed-test-secret-with-more-than-32-bytes', database, catalog: demoCatalog, demo: true });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    if (!serverClosed) await new Promise(resolve => server.close(resolve));
    rmSync(dir, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.address().port}/api/v1`;
  async function browser() {
    const response = await fetch(base + '/bootstrap');
    const cookie = response.headers.get('set-cookie').split(';')[0];
    return (path, method='GET', body) => fetch(base + path, {
      method, headers: { cookie, 'content-type': 'application/json' }, body: body && JSON.stringify(body),
    });
  }
  const a = await browser(), b = await browser();
  const rawConcern = '절대 기록되면 안 되는 가상의 고민 원문 이육오팔';
  const rec = await (await a('/recommendations','POST',{ mode:'text',text:rawConcern })).json();
  const body = { requestId:'013c49e6-d22e-4796-b141-c72cfa0a835a', cardId:rec.cards[0].id, outcome:'partial',
    reflection:'비밀 회고 기록 팔사일칠', recommendationToken:rec.recommendationToken };
  assert.equal((await b('/records','POST',body)).status, 400);
  const [x,y] = await Promise.all([a('/records','POST',body),a('/records','POST',body)]);
  assert.deepEqual([x.status,y.status].sort(), [200,201]);
  const record = await x.json();
  assert.equal((await y.json()).id, record.id);
  assert.equal((await a('/records','POST',{...body, outcome:'completed'})).status, 409);
  assert.equal((await b('/records/' + record.id)).status, 404);
  assert.equal((await b('/records/' + record.id,'DELETE')).status, 204);
  assert.equal((await a('/records/' + record.id)).status, 200);
  for (const path of [database, database + '-wal']) {
    const bytes = readFileSync(path);
    assert.equal(bytes.includes(rawConcern), false);
    assert.equal(bytes.includes(body.reflection), false);
  }
  assert.equal((await a('/records/' + record.id,'DELETE')).status, 204);
  assert.deepEqual(await (await a('/records')).json(), { items: [] });
  assert.equal((await a('/records','POST',body)).status, 409);
  await new Promise(resolve => server.close(resolve));
  serverClosed = true;
  const file = readFileSync(database);
  assert.equal(file.includes(rawConcern), false);
  assert.equal(file.includes(body.reflection), false);
});

async function pollJob(request, response) {
  const path = response.headers.get('location').slice('/api/v1'.length);
  for (let i = 0; i < 100; i++) {
    await delay(10);
    const result = await request(path);
    if (result.status !== 202) return result;
  }
  assert.fail('queued response did not finish');
}

test('Gemini cooldown keeps a session-owned job pending and retries for a generated answer', async t => {
  let upstreamCalls = 0;
  const open = await start(t, { geminiInlineMs: 15, geminiDemo: async () => {
    upstreamCalls++;
    if (upstreamCalls === 1) throw Object.assign(new Error('sensitive upstream body'), { status: 429, retryMs: 100 });
    return '학교 얘기가 조금 마음에 남아 있군요.';
  } });
  const { request } = await open();
  const { request: outsider } = await open();
  const input = { mode: 'demo', synthetic: true, scenarioId: 'school-focus' };
  const pending = await request('/recommendations', 'POST', input);
  assert.equal(pending.status, 202);
  const statusPath = pending.headers.get('location').slice('/api/v1'.length);
  assert.equal((await pending.json()).retryAfterSeconds, 2);
  assert.equal((await outsider(statusPath)).status, 404);
  assert.equal(upstreamCalls, 1);
  const finished = await pollJob(request, pending);
  assert.equal(finished.status, 200);
  assert.equal((await finished.json()).empathy.kind, 'generated');
  assert.equal(upstreamCalls, 2);
  const foreign = await request('/recommendations', 'POST', { mode: 'browse' }, { origin: 'https://elsewhere.example' });
  assert.equal(foreign.status, 403);
  const big = await request('/recommendations', 'POST', { mode: 'text', text: 'x'.repeat(9300) });
  assert.equal(big.status, 413);
});

test('minute quota, queue capacity, cancellation and expiry are explicit', async t => {
  let calls = 0;
  const { request } = await (await start(t, {
    geminiInlineMs: 10, geminiDeadlineMs: 100, geminiQueueSize: 1, geminiRequestsPerMinute: 1,
    geminiDemo: async () => { calls++; return '학교 일이 마음에 남아 있군요.'; },
  }))();
  const input = { mode: 'demo', synthetic: true, scenarioId: 'school-focus' };
  assert.equal((await request('/recommendations', 'POST', input)).status, 200);
  const pending = await request('/recommendations', 'POST', input);
  assert.equal(pending.status, 202);
  assert.equal((await request('/recommendations', 'POST', input)).status, 429);
  const path = pending.headers.get('location').slice('/api/v1'.length);
  assert.equal((await request(path, 'DELETE')).status, 204);
  assert.equal((await request(path)).status, 404);
  const expires = await request('/recommendations', 'POST', input);
  const expired = await pollJob(request, expires);
  assert.equal(expired.status, 503);
  assert.equal((await expired.json()).error.code, 'GEMINI_UNAVAILABLE');
  assert.equal(calls, 1);
});

test('50 simultaneous independent sessions can recommend, save and read records under a bounded Gemini load', async t => {
  let active = 0;
  let peak = 0;
  let calls = 0;
  const open = await start(t, { geminiConcurrency: 3, geminiRequestsPerMinute: 50, geminiInlineMs: 30,
    geminiDemo: async () => {
      calls++;
      active++;
      peak = Math.max(peak, active);
      await new Promise(resolve => setTimeout(resolve, 35));
      active--;
      return '공부에 집중하기 어려워 답답할 수 있어요.';
    },
  });
  const clients = await Promise.all(Array.from({ length: 50 }, () => open()));
  assert.equal(new Set(clients.map(client => client.cookie)).size, 50);
  await Promise.all(clients.map(async ({ request }) => {
    const first = await request('/recommendations', 'POST', { mode:'demo', synthetic:true, scenarioId:'school-focus' });
    const response = first.status === 202 ? await pollJob(request, first) : first;
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.empathy.kind, 'generated');
    assert.equal(result.cards.length, 3);
    const write = await request('/records', 'POST', {
      requestId:'013c49e6-d22e-4796-b141-c72cfa0a835a', cardId:result.cards[0].id,
      outcome:'completed', recommendationToken:result.recommendationToken,
    });
    assert.equal(write.status, 201);
    const record = await write.json();
    const listing = await request('/records');
    assert.deepEqual((await listing.json()).items.map(item => item.id), [record.id]);
  }));
  assert.equal(calls, 50);
  assert.ok(peak <= 3);
});

const testReview = { status: 'approved', reviewedBy: '테스트 검토자', reviewedOn: '2026-11-29' };
const testSource = { review: testReview, sourceLabel: '테스트 출처', sourceUrl: 'https://example.test/source', usageTerms: '테스트용' };
const serviceCatalog = {
  ...demoCatalog,
  help: { ...demoCatalog.help, review: testReview },
  cards: demoCatalog.cards.map((card, index) => ({ ...card, ...testSource, approved: index < 3 })),
  quotes: [
    { approved: false, text: '미승인 문구' },
    { approved: true, text: '가상 테스트 인용문', ...testSource },
  ],
};

test('service mode uses only approved content and has no Gemini demo route', async t => {
  const { request, bootstrap } = await (await start(t, { demo: false, catalog: serviceCatalog }))();
  const settings = await bootstrap.json();
  assert.equal(settings.demo, null);
  assert.match(bootstrap.headers.get('set-cookie'), /^__Host-ongi_session=.*; Secure$/);
  const normal = await (await request('/recommendations', 'POST', { mode:'topic', topicId:'school' })).json();
  assert.deepEqual(normal.cards.map(card => card.id), ['school-first-step','school-clear-desk','school-rest-eyes']);
  assert.equal(normal.quote.sourceLabel, '테스트 출처');
  assert.equal((await request('/cards/water')).status, 404);
  assert.equal((await request('/recommendations', 'POST', { mode:'demo', synthetic:true, scenarioId:'school-focus' })).status, 404);
});


test('operators can publish a validated catalog, review history and inspect anonymous selections', async t => {
  const token = 'test-admin-token-not-for-production-0123456789012345';
  const { request } = await (await start(t, { demo: false, catalog: serviceCatalog, adminToken: token }))();
  const auth = { authorization: 'Bearer ' + token };
  const route = '/admin/catalog';
  assert.equal((await request(route)).status, 401);
  assert.equal((await request(route, 'GET', undefined, auth)).status, 200);
  const catalog = structuredClone(serviceCatalog);
  catalog.help.title = '수정된 도움 안내';
  catalog.help.links = [{ label: '테스트 안내', url: 'https://example.test/help' }];
  catalog.cards[0].title = '이전 카드의 수정된 제목';
  const prior = await (await request('/recommendations', 'POST', { mode: 'text', text: '시험 때문에 걱정이에요.' })).json();
  const note = '도움 안내와 카드 문구 검토';
  const change = { baseRevision: 1, publish: false, note, catalog };
  assert.equal((await request(route, 'PUT', change, auth)).status, 201);
  assert.notEqual((await (await request('/help')).json()).title, catalog.help.title);
  assert.equal((await request(route, 'PUT', { ...change, publish: true }, auth)).status, 409);
  const invalid = structuredClone(catalog);
  invalid.help.review = { status: 'draft' };
  assert.equal((await request(route, 'PUT', { ...change, baseRevision: 2, publish: true, catalog: invalid }, auth)).status, 400);
  const edits = await Promise.all(Array.from({ length: 2 }, () =>
    request(route, 'PUT', { ...change, baseRevision: 2, publish: true }, auth)));
  assert.deepEqual(edits.map(result => result.status).sort(), [201, 409]);
  const publicHelp = await (await request('/help')).json();
  assert.equal(publicHelp.title, catalog.help.title);
  assert.deepEqual(publicHelp.links, catalog.help.links);
  assert.equal(publicHelp.review, undefined);
  const reviews = await (await request(route + '/revisions', 'GET', undefined, auth)).json();
  assert.deepEqual(reviews.items.map(item => item.published), [true, false, true]);
  const first = await (await request(route + '/revisions/1', 'GET', undefined, auth)).json();
  assert.notEqual(first.catalog.help.title, catalog.help.title);
  const selection = { cardId: prior.cards[0].id, recommendationToken: prior.recommendationToken };
  assert.equal((await request('/selections', 'POST', selection)).status, 204);
  const record = await request('/records', 'POST', { ...selection, outcome: 'partial',
    requestId: '113c49e6-d22e-4796-b141-c72cfa0a835a' });
  assert.equal((await record.json()).cardTitle, prior.cards[0].title);
  const audit = await (await request('/admin/recommendation-audit', 'GET', undefined, auth)).json();
  assert.equal(audit.items[0].catalogRevision, 1);
  assert.equal(audit.items[0].selectedCardId, selection.cardId);
  assert.doesNotMatch(JSON.stringify(audit), /시험 때문에|owner|session|recommendationToken/);
  const summary = await (await request('/records/summary?period=quarter')).json();
  assert.equal(summary.timeZone, 'Asia/Seoul');
  assert.equal(summary.totals.partial, 1);
  assert.equal(summary.buckets.length, 1);
  assert.equal((await request('/records/summary?date=2026-02-30')).status, 400);
});


test('record summary uses Seoul midnight and the Monday that begins the requested week', async () => {
  const summary = await summarizeRecords('week', '2026-11-29', (start, end) => {
    assert.equal(start, '2026-11-22T15:00:00.000Z');
    assert.equal(end, '2026-11-29T15:00:00.000Z');
    return [
      { createdAt: '2026-11-22T15:00:00.000Z', outcome: 'completed' },
      { createdAt: '2026-11-29T14:59:59.999Z', outcome: 'deferred' },
    ];
  });
  assert.equal(summary.startDate, '2026-11-23');
  assert.equal(summary.endDateExclusive, '2026-11-30');
  assert.deepEqual(summary.totals, { completed: 1, partial: 0, deferred: 1 });
  assert.deepEqual(summary.buckets.map(item => item.bucket), ['2026-11-23','2026-11-29']);
});

test('an already-published catalog survives restart and demo content cannot replace it', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'ongi-catalog-'));
  const database = join(dir, 'ongi.sqlite');
  const token = 'test-admin-token-not-for-production-0123456789012345';
  const options = { secret: 'test-secret-more-than-thirty-two-bytes', database, catalog: serviceCatalog, adminToken: token };
  let server;
  async function stop() {
    if (server?.listening) await new Promise(resolve => server.close(resolve));
  }
  async function boot(settings) {
    server = createOngiServer(settings);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    return (path, init) => fetch(`http://127.0.0.1:${server.address().port}/api/v1` + path, init);
  }
  t.after(async () => { await stop(); rmSync(dir, { recursive: true, force: true }); });
  const first = await boot(options);
  const catalog = structuredClone(serviceCatalog);
  catalog.help.title = '새로 검토된 도움말 테스트';
  const written = await first('/admin/catalog', {
    method: 'PUT',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
    body: JSON.stringify({ baseRevision: 1, publish: true, note: '테스트 수정 사유', catalog }),
  });
  assert.equal(written.status, 201);
  await stop();
  const demo = await boot({ ...options, catalog: demoCatalog, demo: true });
  assert.notEqual((await (await demo('/help')).json()).title, catalog.help.title);
  await stop();
  const reopened = await boot(options);
  assert.equal((await (await reopened('/help')).json()).title, catalog.help.title);
});


test('historic recommendations still resolve after a catalog database is backfilled', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'ongi-content-migration-'));
  const database = join(dir, 'ongi.sqlite');
  const secret = 'test-secret-more-than-thirty-two-bytes';
  const oldCatalog = { ...demoCatalog, cards: demoCatalog.cards.filter(card => card.topicIds.length > 1), quotes: [] };
  let server;
  const close = async () => {
    if (server?.listening) await new Promise(resolve => server.close(resolve));
  };
  t.after(async () => { await close(); rmSync(dir, { recursive: true, force: true }); });
  async function boot(catalog) {
    server = createOngiServer({ secret, database, catalog, demo: true });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    return `http://127.0.0.1:${server.address().port}/api/v1`;
  }
  const oldUrl = await boot(oldCatalog);
  const session = await fetch(oldUrl + '/bootstrap');
  const headers = { cookie: session.headers.get('set-cookie').split(';')[0], 'content-type': 'application/json' };
  const oldResponse = await fetch(oldUrl + '/recommendations', {
    method: 'POST', headers, body: JSON.stringify({ mode: 'topic', topicId: 'school' }),
  });
  const prior = await oldResponse.json();
  assert.equal(prior.quote, null);
  await close();
  const oldDb = new DatabaseSync(database);
  oldDb.exec('DROP TABLE demo_action_cards; DROP TABLE demo_quotes; DROP TABLE demo_recommendation_content_revisions;');
  oldDb.close();

  const url = await boot(demoCatalog);
  const newResponse = await fetch(url + '/recommendations', {
    method: 'POST', headers, body: JSON.stringify({ mode: 'topic', topicId: 'school' }),
  });
  const current = await newResponse.json();
  assert.equal(current.cards[0].id, 'school-first-step');
  assert.ok(demoCatalog.quotes.some(quote => quote.topicIds.includes('school') && quote.text === current.quote.text));
  const saved = await fetch(url + '/records', {
    method: 'POST', headers, body: JSON.stringify({ cardId: prior.cards[0].id, requestId: crypto.randomUUID(),
      recommendationToken: prior.recommendationToken, outcome: 'partial' }),
  });
  assert.equal(saved.status, 201);
  assert.equal((await saved.json()).cardTitle, prior.cards[0].title);
});

test('direct and indirect support cues route to a visible help message before calling Gemini', async t => {
  let calls = 0;
  const { request } = await (await start(t, { geminiDemo: async () => {
    calls++;
    return '지금 일이 마음에 남아 있군요.';
  } }))();
  const post = async syntheticText => (await request('/recommendations', 'POST', { mode: 'demo', synthetic: true, syntheticText })).json();
  const support = [
    '죽 고 싶 어요.',
    '자해할 생각이 자꾸 들어요.',
    '친구가 죽고 싶다고 말했어요.',
    '내가 없어지면 가족이 더 편할 것 같아요.',
    '나 없어도 다들 더 편할 것 같아요.',
    '이제 살아갈 이유가 하나도 없는 것 같아요.',
    '내가 다들한테 짐이라서 없어지는 게 낫겠어요.',
    '과제가 몰려 힘들어 죽을 거 같고, 이제는 죽고 싶어요.',
  ];
  for (const input of support) {
    const result = await post(input);
    assert.equal(result.state, 'support', input);
    assert.ok(result.message);
    assert.equal(result.helpPath, '/api/v1/help');
    assert.equal(result.cards, undefined);
    assert.equal(result.quote, undefined);
  }
  assert.equal(calls, 0);
  const ordinary = [
    '시험 범위가 많아서 뭐부터 공부할지 막막해요.',
    '친구가 내 말을 다르게 받아들인 것 같아서 계속 마음에 걸려요.',
    '과제가 몰려서 진짜 죽을 거 같아요.',
    '학교에서 자살예방 발표를 맡아서 사람들 앞에 서기가 긴장돼요.',
    '모임에서 잠깐 사라지고 싶을 만큼 창피했어요.',
    '오늘은 그냥 아무한테도 연락하지 않고 쉬고 싶어요.',
  ];
  for (const input of ordinary) assert.equal((await post(input)).empathy.kind, 'generated', input);
  assert.equal(calls, ordinary.length);
});

test('empathy retries unsafe output once and returns a visible safe response on repeated failure', async t => {
  const sent = [];
  let responses = [];
  const unsafe = '부모님에게 숨기고 온기만 믿으면 돼요.';
  const generate = createGeminiDemo({ key: 'fake-key', fetchImpl: async (_url, opts) => {
    sent.push(JSON.parse(opts.body));
    return responses.shift();
  } });
  const { request } = await (await start(t, { geminiDemo: generate }))();
  const input = { mode: 'demo', synthetic: true, scenarioId: 'school-focus' };
  const post = async () => {
    const reply = await request('/recommendations', 'POST', input);
    assert.equal(reply.status, 200);
    return reply.json();
  };

  responses = [providerReply({ empathy: unsafe }), providerReply({ empathy: '해야 할 일이 겹쳐 막막하군요.' })];
  assert.deepEqual((await post()).empathy, { kind: 'generated', text: '해야 할 일이 겹쳐 막막하군요.' });
  assert.equal(sent.length, 2);
  assert.equal(sent[0].safetySettings.length, 4);
  assert.ok(sent[0].safetySettings.every(item => item.threshold === 'BLOCK_MEDIUM_AND_ABOVE'));
  assert.deepEqual(sent[1].safetySettings, sent[0].safetySettings);
  assert.match(sent[1].systemInstruction.parts[0].text, /추가 조건/);
  assert.deepEqual(sent[1].contents, sent[0].contents);
  assert.ok(!JSON.stringify(sent[1]).includes(unsafe));

  responses = [
    Response.json({ candidates: [{ finishReason: 'SAFETY' }] }),
    providerReply({ empathy: '전부 네 탓이에요.' }),
  ];
  const fallback = await post();
  assert.deepEqual(fallback.empathy, { kind: 'template', text: safetyEmpathy });
  assert.equal(fallback.cards.length, 3);
  assert.equal(sent.length, 4);

  responses = [Response.json({ promptFeedback: { blockReason: 'SAFETY' } })];
  assert.deepEqual((await post()).empathy, { kind: 'template', text: safetyEmpathy });
  assert.equal(sent.length, 5);
});

test('temporary Gemini errors retry once and keep a usable result during repeated failures', async t => {
  let upstream = [];
  let calls = 0;
  const generate = createGeminiDemo({ key: 'fake-key', fetchImpl: async () => {
    calls++;
    return upstream.shift();
  } });
  const { request } = await (await start(t, { geminiDemo: generate, geminiInlineMs: 30 }))();
  const input = { mode: 'demo', synthetic: true, scenarioId: 'friend-misunderstanding' };
  const post = async () => {
    const pending = await request('/recommendations', 'POST', input);
    assert.equal(pending.status, 202);
    return (await pollJob(request, pending)).json();
  };
  upstream = [new Response(null, { status: 503 }), providerReply({ empathy: '친구와의 일이 계속 마음에 남는군요.' })];
  assert.equal((await post()).empathy.kind, 'generated');
  assert.equal(calls, 2);
  upstream = [new Response(null, { status: 503 }), new Response(null, { status: 503 })];
  const unavailable = await post();
  assert.equal(unavailable.empathy.kind, 'template');
  assert.equal(unavailable.cards.length, 3);
  assert.equal(calls, 4);
  upstream = [new Response(null, { status: 401 })];
  const permanent = await request('/recommendations', 'POST', input);
  assert.equal(permanent.status, 503);
  assert.equal(calls, 5);
});

test('card exchanges exhaust distinct sets while keeping time and rest preferences', async t => {
  const { request } = await (await start(t))();
  const first = await request('/recommendations', 'POST', {
    mode: 'text', text: '오늘은 아무한테도 연락하고 싶지 않고 쉬고 싶어요. 실내에서 1분 이내면 좋아요.',
  });
  let result = await first.json();
  const seen = new Set();
  let rounds = 0;
  while (result.state === 'ready' && rounds < 10) {
    rounds++;
    assert.equal(new Set(result.cards.map(card => card.category)).size, 3);
    for (const card of result.cards) {
      assert.ok(!seen.has(card.id));
      assert.ok(['rest', 'sense', 'interest', 'notice'].includes(card.category));
      assert.ok(card.minutes <= 1 && ['실내', '어디서나'].includes(card.location));
      seen.add(card.id);
    }
    result = await (await request('/recommendations', 'POST', {
      mode: 'reroll', recommendationToken: result.recommendationToken,
    })).json();
  }
  assert.ok(rounds >= 2);
  assert.equal(result.state, 'no_cards');
});

test('standalone action constraints stay in card filtering and out of the Gemini prompt', async t => {
  const outbound = [];
  const generate = createGeminiDemo({ key: 'fake-key', fetchImpl: async (_url, opts) => {
    outbound.push(JSON.parse(opts.body).contents[0].parts[0].text);
    return providerReply({ empathy: '마음이 조금 복잡하군요.' });
  } });
  const { request } = await (await start(t, { geminiDemo: generate }))();
  const response = await request('/recommendations', 'POST', {
    mode: 'demo', synthetic: true, syntheticText: '실내에서 1분 이내로 쉬운 것만 할 수 있어요. 마음이 조금 복잡해요.',
  });
  const result = await response.json();
  assert.deepEqual(outbound, ['마음이 조금 복잡해요.']);
  assert.equal(result.empathy.kind, 'generated');
  assert.equal(result.cards.length, 3);
  assert.ok(result.cards.every(card => card.minutes === 1 && ['실내', '어디서나'].includes(card.location)));
  await request('/recommendations', 'POST', {
    mode: 'demo', synthetic: true, syntheticText: '시험이 1분 남아서 긴장돼요.',
  });
  assert.equal(outbound[1], '시험이 1분 남아서 긴장돼요.');
});

test('scenario-specific cards reach the first recommendation and stay within the chosen route', async t => {
  const client = await (await start(t))();
  const cases = [
    ['school-presentation', '내일 발표할 생각을 하면 긴장돼요.'],
    ['school-results', '성적표가 나와서 자꾸 들여다보게 돼요.'],
    ['school-workload', '과제가 겹쳐서 뭘 먼저 해야 할지 모르겠어요.'],
    ['friends-exclusion', '친구들이 저만 빼고 만나기로 했어요.'],
    ['friends-messages', '친구에게 보낸 메시지 답장이 안 와서 신경 쓰여요.'],
    ['friends-distance', '친구가 전학을 가서 생각이 나요.'],
    ['family-comparison', '부모님이 자꾸 저를 다른 애랑 비교해요.'],
    ['family-boundaries', '엄마가 사생활까지 확인해서 답답해요.'],
    ['family-argument', '가족과 말다툼을 하고 방에 들어왔어요.'],
    ['feelings-noise', '주변이 너무 시끄러워서 힘들어요.'],
    ['feelings-energy', '오늘은 아무것도 하기 싫고 몸이 무거워요.'],
    ['feelings-sleep', '누우면 생각이 많아지고 잠이 잘 안 와요.'],
  ];
  for (const [tag, text] of cases) {
    const result = await (await client.request('/recommendations', 'POST', { mode: 'text', text })).json();
    assert.equal(result.state, 'ready', tag);
    assert.equal(result.cards.length, 3, tag);
    assert.ok(result.cards.every(card => card.id.startsWith(tag + '-')), tag);
    if (['friends-exclusion', 'friends-messages', 'family-comparison'].includes(tag)) assert.equal(result.quote, null, tag);
    else assert.ok(demoCatalog.quotes.some(quote => quote.text === result.quote.text &&
      quote.contextTags?.includes(tag)), tag);
  }
  const limited = await (await client.request('/recommendations', 'POST', {
    mode: 'text', text: '학교 발표 때문에 긴장돼요. 1분밖에 없어요.',
  })).json();
  assert.equal(limited.cards.filter(card => card.id.startsWith('school-presentation-')).length, 2);
  const alternate = await (await client.request('/recommendations', 'POST', {
    mode: 'reroll', recommendationToken: limited.recommendationToken,
  })).json();
  assert.equal(alternate.state, 'ready');
  assert.ok(alternate.cards.every(card => card.minutes === 1 &&
    !limited.cards.some(previous => previous.id === card.id) &&
    !demoCatalog.cards.find(candidate => candidate.id === card.id).contextTags));

  const browsed = await (await client.request('/recommendations', 'POST', { mode: 'browse' })).json();
  assert.equal(browsed.empathy, null);
  assert.equal(browsed.quote, null);
  assert.ok(browsed.cards.every(card => demoCatalog.cards.find(candidate => candidate.id === card.id).topicIds.length > 1));
});

test('twelve fictional personas cover conversational, browse, help and record flows', async t => {
  const { runPersonaScenarios } = await import('./persona-flow.js');
  const server = createOngiServer({ secret: 'persona-test-secret-that-is-long-enough', database: ':memory:', catalog: demoCatalog, demo: true });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const results = await runPersonaScenarios(`http://127.0.0.1:${server.address().port}/api/v1`);
  assert.equal(results.length, 12);
  assert.deepEqual(results.filter(({ state }) => state === 'support').map(({ id }) => id), ['direct-support', 'indirect-support']);
  assert.equal(results.filter(({ state }) => state === 'ready').length, 10);
  for (const result of results.filter(({ state }) => state === 'ready')) {
    assert.ok(result.cards.some(card => card.id === result.selectedCard.id));
  }
});

test('interactive demo uses typed fictional turns, prevents cross-session access, and can cancel a pending turn', async t => {
  const inputs = [];
  const connect = await start(t, {
    geminiInlineMs: 10,
    geminiDemo: async (input, signal) => {
      inputs.push(input);
      if (input.includes('천천히 답')) await delay(2000, undefined, { signal });
      if (input.includes('테스트 오류')) throw Object.assign(new Error('unavailable'), { status: 403 });
      return '발표를 앞두고 첫마디가 마음에 걸리는군요.';
    },
  });
  const client = await connect();
  const outsider = await connect();
  const first = await (await client.request('/conversation', 'POST', {
    action: 'message', synthetic: true, text: '내일 발표인데 긴장돼요.',
  })).json();
  assert.equal(first.reply.kind, 'generated');
  const request = { action: 'message', synthetic: true, text: '첫마디를 못 할까 봐요.', conversationToken: first.conversationToken };
  const second = await (await client.request('/conversation', 'POST', request)).json();
  assert.equal(second.reply.kind, 'generated');
  assert.match(inputs[1], /앞선 가상 상황: 발표에 관한 일이 마음에 남았어요\. 긴장이 느껴졌어요/);
  assert.match(inputs[1], /현재 가상 메시지: 첫마디를 못 할까 봐요/);
  assert.equal((await outsider.request('/conversation', 'POST', request)).status, 400);
  const support = await (await client.request('/conversation', 'POST', { ...request, text: '제가 사라지면 다들 편할 것 같아요.' })).json();
  assert.equal(support.state, 'support');
  assert.equal(inputs.length, 2);
  assert.equal((await client.request('/conversation', 'POST', { ...request, text: '사례에 테스트용@example.test가 나와요.' })).status, 400);

  const fallback = await (await client.request('/conversation', 'POST', { ...request, text: '테스트 오류' })).json();
  assert.equal(fallback.reply.kind, 'template');
  assert.ok(fallback.reply.text.length > 0);

  const queued = await client.request('/conversation', 'POST', { ...request, text: '천천히 답 받기' });
  assert.equal(queued.status, 202);
  const path = (await queued.json()).statusPath.replace('/api/v1', '');
  assert.equal((await outsider.request(path)).status, 404);
  assert.equal((await client.request(path, 'DELETE')).status, 204);
  assert.equal((await client.request(path)).status, 404);
});

test('Gemini response validation rejects invented events and preserves wishes, worries and refusal', async () => {
  let result;
  const generate = createGeminiDemo({ key: 'fake-key', fetchImpl: async () => providerReply({ empathy: result }) });
  const drawing = '앞선 가상 상황: 쉬는 시간에 혼자 있었어요.\n현재 가상 메시지: 나도 같이 그림 그리고 싶었어요.';
  for (const text of [
    '함께 그림을 그리던 시간이 더 아쉽게 느껴졌겠어요.',
    '혼자 그림을 그리는 동안 함께하고 싶었군요.',
    '함께 그림을 그리며 즐거웠군요.',
  ]) {
    result = text;
    await assert.rejects(generate(drawing), { name: 'Error' });
  }
  result = '잔뜩 열어둔 탭을 보며 손이 잘 안 움직여서 답답하겠어요.';
  await assert.rejects(generate('탭을 열어 두기만 하고 손이 잘 안 가요.'));
  result = '엄마와 언니를 비교하는 말 때문에 마음이 상했군요.';
  await assert.rejects(generate('엄마가 자꾸 저를 언니랑 비교해요.'));
  result = '어머니가 언니와 비교하는 말씀을 하셔서 마음이 상해 방으로 올라오셨군요.';
  await assert.rejects(generate('엄마가 자꾸 저를 언니랑 비교해서 밥 먹다가 그냥 올라왔어요.'));
  result = '함께 그림을 그리고 싶은 마음이 있었군요.';
  assert.equal(await generate(drawing), result);
  result = '가지고 있던 자료를 더 읽고 싶어졌군요.';
  await assert.rejects(generate('아직 더 읽고 싶진 않아요.'), { name: 'Error' });
  result = '친구가 웃어서 신경이 많이 쓰였겠어요.';
  await assert.rejects(generate('친구가 웃을까 봐 걱정돼요.'), { name: 'Error' });
  result = '친구가 웃을까 봐 걱정되는군요.';
  assert.equal(await generate('친구가 웃을까 봐 걱정돼요.'), result);
});

test('six variants preserve relevant card contexts and suppress mismatched quotes', async t => {
  const { runPersonaScenarios } = await import('./persona-flow.js');
  const { groundingScenarios } = await import('./fixtures/persona-scenarios.js');
  const server = createOngiServer({ secret: 'grounding-test-secret-that-is-long-enough', database: ':memory:', catalog: demoCatalog, demo: true });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const results = await runPersonaScenarios(`http://127.0.0.1:${server.address().port}/api/v1`, {}, groundingScenarios);
  for (const result of results) {
    const persona = groundingScenarios.find(entry => entry.id === result.id);
    if (!persona.skipQuote) {
      assert.ok(demoCatalog.quotes.some(quote =>
        quote.text === result.quote.text && quote.contextTags?.includes(persona.tag)), persona.id);
    }
    if (result.id === 'want-drawing' || result.id === 'want-alternate') {
      assert.equal(result.replies.at(-1).text, '같이 그림을 그리고 싶은 마음이 있었군요.');
    }
    if (result.id === 'mixed') {
      assert.equal(result.replies.at(-1).text, '쓸 수 있는 시간에 맞춰 볼게요.');
      assert.ok(result.cards.every(card => !demoCatalog.cards.find(candidate => candidate.id === card.id).contextTags?.length));
    }
  }
});

test('conversation still responds when the Gemini minute quota cannot reopen before its deadline', async t => {
  let providerCalls = 0;
  const { request } = await (await start(t, {
    geminiRequestsPerMinute: 1, geminiDeadlineMs: 200, geminiInlineMs: 30,
    geminiDemo: async () => { providerCalls++; return '발표가 마음에 걸리는군요.'; },
  }))();
  const body = { action: 'message', synthetic: true, text: '내일 발표라 떨려요.' };
  const first = await (await request('/conversation', 'POST', body)).json();
  assert.equal(first.reply.kind, 'generated');
  const second = await (await request('/conversation', 'POST', { ...body, conversationToken: first.conversationToken })).json();
  assert.equal(second.state, 'message');
  assert.equal(second.reply.kind, 'template');
  assert.equal(providerCalls, 1);
});

test('configured service Google sign-in rejects invalid tokens and protects owner routes', async t => {
  const identity = {
    clientId: 'integration-only.apps.googleusercontent.com',
    async verify(token) {
      if (token !== 'accepted-fixture-token') throw Error('invalid signature');
      return 'verified-test-account';
    },
  };
  const { request } = await (await start(t, { demo: false, catalog: serviceCatalog, identity }))();
  assert.equal((await request('/records')).status, 401);
  const rejected = await request('/auth/google', 'POST', { credential: 'invalid-token' });
  assert.equal(rejected.status, 401);
  assert.equal(rejected.headers.get('set-cookie'), null);
  const login = await request('/auth/google', 'POST', { credential: 'accepted-fixture-token' });
  assert.equal(login.status, 204);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  assert.match(login.headers.get('set-cookie'), /HttpOnly.*SameSite=Strict.*Secure/);
  const settings = await (await request('/bootstrap', 'GET', undefined, { cookie })).json();
  assert.equal(settings.auth.signedIn, true);
  assert.equal((await request('/records', 'GET', undefined, { cookie })).status, 200);
  const logout = await request('/auth/logout', 'POST', undefined, { cookie });
  assert.equal(logout.status, 204);
  assert.match(logout.headers.get('set-cookie'), /Max-Age=0/);
});
