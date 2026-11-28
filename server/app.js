import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { createSecurity, createStore } from './storage.js';
import { scenarios, validateCatalog } from './catalog.js';
import { shouldShowSupport, template } from './empathy.js';

const PREFIX = '/api/v1';
const BODY_LIMIT = 8192;
const TEXT_LIMIT = 800;
const REFLECTION_LIMIT = 160;
const SESSION_SECONDS = 60 * 60 * 24 * 365;
const TOKEN_SECONDS = 60 * 60 * 2;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OUTCOMES = new Set(['completed', 'partial', 'deferred']);
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);
const REQUEST_FIELDS = {
  browse: ['mode'],
  topic: ['mode', 'topicId'],
  text: ['mode', 'text'],
  reroll: ['mode', 'recommendationToken'],
  demo: ['mode', 'scenarioId', 'syntheticText', 'synthetic'],
};

class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function invalid(message) {
  throw new HttpError(400, 'INVALID_INPUT', message);
}

function notFound() {
  throw new HttpError(404, 'NOT_FOUND', '요청한 항목을 찾을 수 없어요.');
}

function textField(value, limit, label) {
  if (typeof value !== 'string') invalid(`${label}을 입력해 주세요.`);
  const trimmed = value.trim();
  if (!trimmed || [...trimmed].length > limit) invalid(`${label}은 1~${limit}자로 입력해 주세요.`);
  return trimmed;
}

async function jsonBody(req) {
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new HttpError(415, 'UNSUPPORTED_MEDIA_TYPE', 'application/json 형식이 필요해요.');
  }
  const sizeError = () => new HttpError(413, 'BODY_TOO_LARGE', '요청 크기가 너무 커요.');
  if (Number(req.headers['content-length']) > BODY_LIMIT) throw sizeError();
  const chunks = [];
  let length = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    length += chunk.length;
    if (length > BODY_LIMIT) {
      req.resume();
      throw sizeError();
    }
    chunks.push(chunk);
  }
  let body;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    invalid('올바른 JSON 형식이 필요해요.');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) invalid('JSON 객체가 필요해요.');
  return body;
}

function allowedFields(body, names) {
  if (Object.keys(body).some(key => !names.includes(key))) invalid('지원하지 않는 요청 필드가 있어요.');
}

function json(res, status, data) {
  res.statusCode = status;
  if (data === undefined) {
    res.end();
    return;
  }
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(data));
}

function sameOrigin(req, publicOrigin) {
  if (req.headers['sec-fetch-site'] === 'cross-site') return false;
  const origin = req.headers.origin;
  return !origin || origin === publicOrigin ||
    (!publicOrigin && origin === `http://${req.headers.host}`);
}

function requireLocalDemo(req) {
  const address = req.socket.remoteAddress;
  const host = URL.parse(`http://${req.headers.host}`)?.hostname;
  if ((address !== '127.0.0.1' && address !== '::1') || !LOCAL_HOSTS.has(host)) notFound();
}

const publicCard = ({ id, title, category, categoryLabel, minutes, location, description, easierAlternative, stopInstruction }) =>
  ({ id, title, category, categoryLabel, minutes, location, description, easierAlternative, stopInstruction });

function explainedContext(text) {
  const normalized = text.normalize('NFKC');
  const topicMatches = [
    ['friends', /친구|교우/], ['school', /학교|시험|공부|수업|과제/], ['family', /가족|부모님|동생/],
  ].filter(([, terms]) => terms.test(normalized));
  const timeLimits = [...normalized.matchAll(/(\d{1,3})\s*분\s*(?:이내|이하|미만|밖에|정도만|만\s*있)/g)]
    .map(match => Math.max(0, Number(match[1]) - Number(match[0].endsWith('미만'))));
  return {
    topicId: topicMatches.length === 1 ? topicMatches[0][0] : null,
    maxMinutes: timeLimits.length ? Math.min(...timeLimits) : null,
    indoorsOnly: /실내에서만|밖에\s*나갈\s*수\s*없|실외는\s*어려/.test(normalized),
  };
}

function selectCards(cards, { topicId, maxMinutes, indoorsOnly }, excluded) {
  const categories = new Set();
  const choices = [];
  for (const card of cards) {
    if (excluded.includes(card.id) || categories.has(card.category) ||
        (topicId && !card.topicIds.includes(topicId)) ||
        (maxMinutes !== null && card.minutes > maxMinutes) ||
        (indoorsOnly && !['실내', '어디서나'].includes(card.location))) continue;
    categories.add(card.category);
    choices.push(publicCard(card));
    if (choices.length === 3) return choices;
  }
  return [];
}

function safeSyntheticText(text) {
  if (/https?:\/\/|[\w.+-]+@[\w.-]+|(?:\d[ .-]?){7}/i.test(text)) {
    invalid('개인을 식별할 수 있는 정보 없이 가상 문장을 입력해 주세요.');
  }
  return text;
}

export function createOngiServer({ secret, database, catalog, demo = false, geminiDemo, publicOrigin,
  geminiConcurrency = 3, geminiRequestsPerMinute = 15 }) {
  if (typeof secret !== 'string' || Buffer.byteLength(secret) < 32) throw new Error('ONGI_SECRET must be at least 32 bytes');
  if (!demo && geminiDemo) throw new Error('Gemini demo cannot run in service mode');
  if (![geminiConcurrency, geminiRequestsPerMinute].every(value => Number.isSafeInteger(value) && value > 0)) {
    throw new Error('Gemini limits must be positive integers');
  }
  const data = validateCatalog(catalog, demo);
  const topics = new Map(data.topics.map(topic => [topic.id, topic]));
  const cards = new Map(data.cards.map(card => [card.id, card]));
  const approvedQuote = data.quotes.find(quote => quote?.approved === true);
  const quote = approvedQuote ? {
    text: approvedQuote.text, sourceLabel: approvedQuote.sourceLabel, sourceUrl: approvedQuote.sourceUrl,
  } : null;
  const security = createSecurity(secret);
  const storage = createStore(database, security);
  const cookieName = demo ? 'ongi_demo_session' : '__Host-ongi_session';
  const geminiCallTimes = [];
  let geminiInFlight = 0;
  let geminiRetryAt = 0;

  async function demoEmpathy(input, topicId) {
    const fallback = { kind: 'template', text: topics.get(topicId)?.empathy ?? template };
    const now = Date.now();
    while (geminiCallTimes.length && geminiCallTimes[0] <= now - 60_000) geminiCallTimes.shift();
    if (now < geminiRetryAt || geminiInFlight >= geminiConcurrency ||
        geminiCallTimes.length >= geminiRequestsPerMinute) return fallback;

    geminiInFlight++;
    geminiCallTimes.push(now);
    try {
      return { kind: 'generated', text: await geminiDemo(input) };
    } catch (error) {
      if (error?.status === 429) geminiRetryAt = Math.max(geminiRetryAt, Date.now() + (error.retryMs ?? 60_000));
      return fallback;
    } finally {
      geminiInFlight--;
    }
  }

  function readOwner(req) {
    const cookie = (req.headers.cookie ?? '').split(';').map(part => part.trim())
      .find(part => part.startsWith(`${cookieName}=`));
    const session = security.unpack('cookie', cookie?.slice(cookieName.length + 1));
    return session ? security.sign('owner', session.id) : null;
  }

  function requireOwner(req) {
    const owner = readOwner(req);
    if (!owner) throw new HttpError(401, 'SESSION_REQUIRED', '홈 정보를 다시 불러온 뒤 시도해 주세요.');
    return owner;
  }

  function bootstrap(req, res) {
    if (!readOwner(req)) {
      const token = security.pack('cookie', { id: randomBytes(32).toString('base64url') }, SESSION_SECONDS);
      res.setHeader('Set-Cookie', `${cookieName}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${SESSION_SECONDS}${demo ? '' : '; Secure'}`);
    }
    json(res, 200, {
      topics: data.topics.map(({ id, label }) => ({ id, label })),
      limits: { text: TEXT_LIMIT, reflection: REFLECTION_LIMIT },
      privacy: { storesConcern: false, storesReflectionOnlyWhenSubmitted: true },
      demo: demo ? { geminiEnabled: Boolean(geminiDemo), scenarios: scenarios.filter(s => topics.has(s.topicId)) } : null,
    });
  }

  function readRecommendation(token, owner) {
    const value = security.unpack('recommendation', token);
    if (!value || value.owner !== owner) {
      throw new HttpError(400, 'INVALID_RECOMMENDATION', '추천 정보가 만료되었어요. 행동카드를 다시 불러와 주세요.');
    }
    return value;
  }

  async function recommend(req, res, owner) {
    const body = await jsonBody(req);
    const mode = body.mode;
    if (typeof mode !== 'string' || !Object.hasOwn(REQUEST_FIELDS, mode)) invalid('추천 방식을 선택해 주세요.');
    allowedFields(body, REQUEST_FIELDS[mode]);
    let topicId = null;
    let empathy = null;
    let rawText = null;
    let excluded = [];
    let maxMinutes = null;
    let indoorsOnly = false;
    if (mode === 'text') {
      rawText = textField(body.text, TEXT_LIMIT, '고민');
      empathy = { kind: 'template', text: template };
    }
    if (mode === 'topic') {
      const topic = topics.get(body.topicId);
      if (!topic) invalid('지원하는 주제를 선택해 주세요.');
      topicId = topic.id;
      empathy = { kind: 'template', text: topic.empathy };
    }
    if (mode === 'reroll') {
      const prev = readRecommendation(body.recommendationToken, owner);
      topicId = prev.topicId;
      excluded = prev.cardIds;
      maxMinutes = prev.maxMinutes ?? null;
      indoorsOnly = prev.indoorsOnly === true;
    }
    if (mode === 'demo') {
      if (!demo) notFound();
      requireLocalDemo(req);
      if (body.synthetic !== true || (Object.hasOwn(body, 'scenarioId') === Object.hasOwn(body, 'syntheticText'))) {
        invalid('가상 입력임을 확인하고 예시 또는 가상 문장 하나를 보내 주세요.');
      }
      if (Object.hasOwn(body, 'scenarioId')) {
        const scenario = scenarios.find(item => item.id === body.scenarioId && topics.has(item.topicId));
        if (!scenario) invalid('지원하는 가상 사례를 선택해 주세요.');
        topicId = scenario.topicId;
        rawText = scenario.text;
      } else {
        rawText = textField(body.syntheticText, TEXT_LIMIT, '가상 고민');
      }
    }
    if (rawText && shouldShowSupport(rawText)) {
      return json(res, 200, { state: 'support', helpPath: `${PREFIX}/help` });
    }
    if (rawText) {
      const context = explainedContext(rawText);
      topicId ??= topics.has(context.topicId) ? context.topicId : null;
      ({ maxMinutes, indoorsOnly } = context);
      if (mode === 'text' && topicId) empathy.text = topics.get(topicId).empathy;
    }
    const choices = selectCards(data.cards, { topicId, maxMinutes, indoorsOnly }, excluded);
    if (!choices.length) {
      return json(res, 200, { state: 'no_cards', message: '지금 맞는 카드를 찾지 못했어요. 다른 주제를 골라볼까요?' });
    }
    if (mode === 'demo') {
      const input = safeSyntheticText(rawText);
      if (!geminiDemo) throw new HttpError(503, 'GEMINI_UNAVAILABLE', 'Gemini가 켜져 있는 시연 서버에서 다시 시도해 주세요.');
      empathy = await demoEmpathy(input, topicId);
    }
    return json(res, 200, {
      state: 'ready',
      empathy,
      quote: empathy ? quote : null,
      cards: choices,
      recommendationToken: security.pack('recommendation', {
        owner, topicId, maxMinutes, indoorsOnly, cardIds: choices.map(card => card.id),
      }, TOKEN_SECONDS),
    });
  }

  async function save(req, res, owner) {
    const body = await jsonBody(req);
    allowedFields(body, ['requestId', 'cardId', 'outcome', 'reflection', 'recommendationToken']);
    if (typeof body.requestId !== 'string' || !UUID.test(body.requestId)) invalid('요청 ID가 필요해요.');
    if (typeof body.cardId !== 'string' || !OUTCOMES.has(body.outcome)) invalid('행동과 시도 결과를 선택해 주세요.');
    if (typeof body.recommendationToken !== 'string' || !body.recommendationToken || body.recommendationToken.length > 2048) {
      invalid('행동카드 추천 정보가 필요해요.');
    }
    const reflection = Object.hasOwn(body, 'reflection') ? textField(body.reflection, REFLECTION_LIMIT, '회고') : null;
    const requestId = body.requestId.toLowerCase();
    const fingerprint = security.sign('request', JSON.stringify([body.cardId, body.outcome, reflection]));
    const prior = storage.prior(owner, requestId, fingerprint);
    const conflict = () => new HttpError(409, 'REQUEST_CONFLICT', '이미 사용된 저장 요청이에요.');
    if (prior?.conflict) throw conflict();
    if (prior) return json(res, 200, prior.record);
    const recommendation = readRecommendation(body.recommendationToken, owner);
    const card = cards.get(body.cardId);
    if (!card || !recommendation.cardIds.includes(card.id)) invalid('추천에 포함된 행동카드를 선택해 주세요.');
    const result = storage.create(owner, requestId, fingerprint, {
      cardId: card.id, cardTitle: card.title, outcome: body.outcome, reflection,
    });
    if (result.conflict) throw conflict();
    return json(res, result.created ? 201 : 200, result.record);
  }

  const server = createServer({ requestTimeout: 15000, headersTimeout: 10000 }, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    try {
      const path = new URL(req.url, 'http://localhost').pathname;
      const method = req.method;
      if ((method === 'POST' || method === 'DELETE') && !sameOrigin(req, publicOrigin)) {
        throw new HttpError(403, 'INVALID_ORIGIN', '허용되지 않은 출처의 요청이에요.');
      }
      if (method === 'GET' && path === '/healthz') return json(res, 200, { status: 'ok' });
      if (method === 'GET' && path === `${PREFIX}/bootstrap`) return bootstrap(req, res);
      if (method === 'GET' && path === `${PREFIX}/help`) return json(res, 200, data.help);
      if (method === 'POST' && path === `${PREFIX}/recommendations`) return await recommend(req, res, requireOwner(req));
      const cardMatch = /^\/api\/v1\/cards\/([a-z][a-z0-9-]{0,39})$/.exec(path);
      if (method === 'GET' && cardMatch) {
        const card = cards.get(cardMatch[1]);
        if (!card) notFound();
        return json(res, 200, publicCard(card));
      }
      if (path === `${PREFIX}/records`) {
        if (method === 'GET') return json(res, 200, { items: storage.list(requireOwner(req)) });
        if (method === 'POST') return await save(req, res, requireOwner(req));
      }
      const recordMatch = /^\/api\/v1\/records\/([a-f0-9-]{36})$/i.exec(path);
      if (recordMatch && UUID.test(recordMatch[1]) && (method === 'GET' || method === 'DELETE')) {
        const owner = requireOwner(req);
        const id = recordMatch[1].toLowerCase();
        if (method === 'DELETE') {
          storage.remove(owner, id);
          return json(res, 204);
        }
        const record = storage.get(owner, id);
        if (!record) notFound();
        return json(res, 200, record);
      }
      return notFound();
    } catch (error) {
      if (res.destroyed) return;
      if (error instanceof HttpError) return json(res, error.status, { error: { code: error.code, message: error.message } });
      console.error('Unexpected 온기 request error');
      return json(res, 500, { error: { code: 'INTERNAL_ERROR', message: '잠시 뒤 다시 시도해 주세요.' } });
    }
  });
  server.on('close', storage.close);
  return server;
}
