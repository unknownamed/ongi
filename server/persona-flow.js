import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { personas } from './fixtures/persona-scenarios.js';

export async function runPersona(url, persona, { synthetic = false, authorization, pollMs = 30 } = {}) {
  const headers = authorization ? { authorization } : {};
  const boot = await fetch(url + '/bootstrap', { headers });
  assert.equal(boot.status, 200);
  const cookie = boot.headers.get('set-cookie').split(';')[0];
  const request = async (path, method = 'GET', body, expected = 200) => {
    const response = await fetch(url + path, {
      method, headers: { ...headers, cookie, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    assert.ok([expected].flat().includes(response.status), `${method} ${path} status ${response.status}`);
    return response.status === 204 ? null : response.json();
  };
  async function send(path, body) {
    let reply = await request(path, 'POST', body, [200, 202]);
    const deadline = Date.now() + 16_000;
    while (reply.state === 'pending' && Date.now() < deadline) {
      await delay(pollMs);
      reply = await request(reply.statusPath.replace('/api/v1', ''), 'GET', undefined, [200, 202]);
    }
    assert.notEqual(reply.state, 'pending', `${persona.id}: ${path} did not finish within 16 seconds`);
    return reply;
  }

  const replies = [];
  let topicOpening;
  let token;
  if (persona.entry === 'topic') {
    const first = await send('/conversation', { action: 'topic', topicId: persona.topicId });
    assert.equal(first.state, 'message');
    topicOpening = { ...first.reply, question: first.question };
    token = first.conversationToken;
  }
  for (const [index, text] of persona.messages.entries()) {
    const result = await send('/conversation', {
      action: 'message', text, ...(token ? { conversationToken: token } : {}), ...(synthetic ? { synthetic: true } : {}),
    });
    if (persona.support && index === persona.messages.length - 1) {
      assert.equal(result.state, 'support');
      assert.ok(!result.conversationToken && !result.cards && !result.quote);
      const help = await request(result.helpPath.replace('/api/v1', ''));
      assert.ok(help.steps.length > 0);
      return { state: 'support', replies, support: { input: text, message: result.message } };
    }
    assert.equal(result.state, 'message');
    assert.ok(result.reply.text.length > 0);
    assert.ok(result.conversationToken);
    token = result.conversationToken;
    replies.push({ input: text, ...result.reply, question: result.question });
  }

  let reflection;
  if (token) {
    reflection = await send('/conversation', { action: 'reflect', conversationToken: token });
    assert.equal(reflection.state, 'reflection');
    assert.equal((await request('/records')).items.length, 0);
  }
  const recommendation = token ? await send('/conversation', { action: 'recommend', conversationToken: token }) :
    await send('/recommendations', { mode: 'browse' });
  assert.equal(recommendation.state, 'ready');
  const { cards, quote, recommendationToken } = recommendation;
  assert.equal(cards.length, 3);
  assert.equal(new Set(cards.map(card => card.category)).size, 3);
  if (persona.tag) assert.ok(cards.some(card => card.id.startsWith(persona.tag + '-')), persona.id);
  if (persona.maxMinutes) assert.ok(cards.every(card => card.minutes <= persona.maxMinutes));
  if (persona.skipQuote || !token) assert.equal(quote, null);
  else assert.ok(quote.sourceUrl.startsWith('https://'));
  const selection = cards[persona.pick ?? 0];
  const card = await request('/cards/' + selection.id);
  assert.equal(card.id, selection.id);
  assert.ok(card.easierAlternative && card.stopInstruction);
  await request('/selections', 'POST', { cardId: card.id, recommendationToken }, 204);
  assert.equal((await request('/records')).items.length, 0);
  if (persona.outcome) {
    const input = { requestId: randomUUID(), cardId: card.id, outcome: persona.outcome, recommendationToken };
    if (persona.outcome === 'partial') input.reflection = '부담이 적게 느껴지는 부분만 먼저 시도해 봤어요.';
    const record = await request('/records', 'POST', input, 201);
    assert.deepEqual(await request('/records', 'POST', input), record);
    assert.equal((await request('/records')).items.length, 1);
    assert.equal((await request('/records/' + record.id)).outcome, persona.outcome);
    assert.equal((await request('/records/summary?period=week')).totals[persona.outcome], 1);
    await request('/records/' + record.id, 'DELETE', undefined, 204);
    assert.equal((await request('/records')).items.length, 0);
  }
  const alternative = await send('/recommendations', { mode: 'reroll', recommendationToken });
  assert.equal(alternative.state, 'ready');
  assert.ok(alternative.cards.every(card => !cards.some(previous => previous.id === card.id)));
  return {
    state: 'ready', topicOpening, replies, quote,
    cards: cards.map(({ id, title, minutes }) => ({ id, title, minutes })),
    selectedCard: { id: card.id, title: card.title, minutes: card.minutes },
    alternateCards: alternative.cards.map(({ id, title, minutes }) => ({ id, title, minutes })),
    draft: reflection?.draft, record: persona.outcome,
  };
}

export async function runPersonaScenarios(url, options, selectedPersonas = personas) {
  const results = [];
  for (const persona of selectedPersonas) results.push({ id: persona.id, grade: persona.grade, ...await runPersona(url, persona, options) });
  return results;
}
