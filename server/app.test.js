import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createOngiServer } from './app.js';
import { demoCatalog } from './catalog.js';
import { createGeminiDemo } from './empathy.js';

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
  assert.equal(first.quote, null);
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
  assert.equal(limitedExchange.state, 'no_cards');
  const none = await (await start(t, { catalog: { ...demoCatalog, cards: demoCatalog.cards.slice(0, 2) } }))();
  const empty = await (await none.request('/recommendations', 'POST', { mode: 'browse' })).json();
  assert.equal(empty.state, 'no_cards');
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
      return Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '공부에 집중하기 어려워 답답하게 느껴질 수 있겠어요.' }] } }] });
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

test('Gemini rate limits use a local answer and do not repeat upstream requests during cooldown', async t => {
  let upstreamCalls = 0;
  const { request } = await (await start(t, { geminiDemo: async () => {
    upstreamCalls++;
    throw Object.assign(new Error('sensitive upstream body'), { status: 429, retryMs: 2000 });
  } }))();
  const demo = await request('/recommendations','POST',{ mode:'demo',synthetic:true,scenarioId:'school-focus' });
  assert.equal(demo.status, 200);
  const response = await demo.json();
  assert.equal(response.empathy.kind, 'template');
  assert.equal(response.cards.length, 3);
  assert.doesNotMatch(JSON.stringify(response), /sensitive upstream body/i);
  await request('/recommendations','POST',{ mode:'demo',synthetic:true,scenarioId:'school-focus' });
  assert.equal(upstreamCalls, 1);
  const foreign = await request('/recommendations','POST',{mode:'browse'},{origin:'https://elsewhere.example'});
  assert.equal(foreign.status, 403);
  const big = await request('/recommendations','POST',{mode:'text',text:'x'.repeat(9300)});
  assert.equal(big.status, 413);
});

test('50 simultaneous independent sessions can recommend, save and read records under a bounded Gemini load', async t => {
  let active = 0;
  let peak = 0;
  let calls = 0;
  const open = await start(t, { geminiConcurrency: 3, geminiRequestsPerMinute: 4,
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
    const response = await request('/recommendations', 'POST', { mode:'demo', synthetic:true, scenarioId:'school-focus' });
    assert.equal(response.status, 200);
    const result = await response.json();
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
  for (let i = 0; i < 5; i++) {
    const response = await clients[0].request('/recommendations', 'POST', { mode:'demo', synthetic:true, scenarioId:'school-focus' });
    assert.equal(response.status, 200);
  }
  assert.equal(calls, 4);
  assert.ok(peak <= 3);
});

test('service mode uses only approved content and has no Gemini demo route', async t => {
  const catalog = {
    ...demoCatalog,
    cards: demoCatalog.cards.map((card, index) => ({ ...card, approved: index < 3 })),
    quotes: [
      { approved: false, text: '미승인 문구' },
      { approved: true, text: '가상 테스트 인용문', sourceLabel: '테스트 출처', sourceUrl: 'https://example.test/quote' },
    ],
  };
  const { request, bootstrap } = await (await start(t, { demo: false, catalog }))();
  const settings = await bootstrap.json();
  assert.equal(settings.demo, null);
  assert.match(bootstrap.headers.get('set-cookie'), /^__Host-ongi_session=.*; Secure$/);
  const normal = await (await request('/recommendations', 'POST', { mode:'topic', topicId:'school' })).json();
  assert.deepEqual(normal.cards.map(card => card.id), ['window','tidy','note']);
  assert.equal(normal.quote.sourceLabel, '테스트 출처');
  assert.equal((await request('/cards/water')).status, 404);
  assert.equal((await request('/recommendations', 'POST', { mode:'demo', synthetic:true, scenarioId:'school-focus' })).status, 404);
});
