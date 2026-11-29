import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { createSecurity } from './security.js';
import { createStore } from './storage.js';
import { createGeminiQueue } from './gemini-queue.js';
import { publicHelp, scenarios, validateCatalog, validateManagedCatalog } from './catalog.js';
import { template } from './empathy.js';
import { quoteKey } from './recommendation-content.js';
import { replyToConversation } from './conversation.js';
import { safetyEmpathy, shouldShowSupport } from './safety.js';
import { koreanDate, summarizeRecords } from './record-summary.js';

const PREFIX = '/api/v1';
const BODY_LIMIT = 8192;
const TEXT_LIMIT = 800;
const REFLECTION_LIMIT = 160;
const SESSION_SECONDS = 60 * 60 * 24 * 365;
const CONVERSATION_SECONDS = 30 * 60;
const TOKEN_SECONDS = 60 * 60 * 2;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PERIODS = new Set(['day', 'week', 'month', 'quarter', 'year']);
const OUTCOMES = new Set(['completed', 'partial', 'deferred']);
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);
const REQUEST_FIELDS = {
  browse: ['mode', 'constraints'],
  topic: ['mode', 'topicId', 'constraints'],
  text: ['mode', 'text', 'constraints'],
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

async function jsonBody(req, limit = BODY_LIMIT) {
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new HttpError(415, 'UNSUPPORTED_MEDIA_TYPE', 'application/json 형식이 필요해요.');
  }
  const sizeError = () => new HttpError(413, 'BODY_TOO_LARGE', '요청 크기가 너무 커요.');
  if (Number(req.headers['content-length']) > limit) throw sizeError();
  let input;
  try {
    input = req.body;
  } catch {
    invalid('올바른 JSON 형식이 필요해요.');
  }
  if (input === undefined) {
    const chunks = [];
    let length = 0;
    for await (const chunk of req.iterator({ destroyOnReturn: false })) {
      length += chunk.length;
      if (length > limit) {
        req.resume();
        throw sizeError();
      }
      chunks.push(chunk);
    }
    input = Buffer.concat(chunks);
  }
  let body;
  try {
    if (Buffer.isBuffer(input) || typeof input === 'string') {
      if (Buffer.byteLength(input) > limit) throw sizeError();
      body = JSON.parse(input.toString('utf8'));
    } else {
      if (Buffer.byteLength(JSON.stringify(input)) > limit) throw sizeError();
      body = input;
    }
  } catch (error) {
    if (error instanceof HttpError) throw error;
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

const situationPatterns = [
  ['friends', 'exclusion', /따돌|왕따|친구.{0,15}(?:빼고|제외|끼워\s*주지)|단톡방.{0,12}(?:쫓겨|내보냈)/],
  ['family', 'comparison', /(?:부모님|엄마|아빠|가족|형제|동생).{0,35}비교|비교.{0,20}(?:엄마|아빠|부모님)/],
  ['family', 'boundaries', /(?:부모님|엄마|아빠|가족).{0,30}(?:사생활|몰래\s*(?:봐|읽)|혼자\s*있|결정을\s*강요|자꾸\s*정해)/],
  ['family', 'argument', /(?:부모님|엄마|아빠|가족|동생).{0,25}(?:다퉜|싸웠|말다툼|언쟁)/],
  ['school', 'presentation', /발표|발표문/],
  ['school', 'results', /시험\s*결과|성적표|시험\s*점수|성적이\s*(?:떨어|내려|나왔)|등수/],
  ['school', 'workload', /과제.{0,18}(?:겹쳐|쌓여|몰려|너무\s*많)|숙제.{0,18}(?:겹쳐|쌓여|몰려|너무\s*많)/],
  ['friends', 'messages', /(?:친구|단톡방).{0,30}(?:답장|읽씹|읽고.{0,12}(?:아무\s*말|말이\s*없))|(?:톡|메시지|문자).{0,15}(?:답장|읽씹)/],
  ['friends', 'distance', /친구.{0,25}(?:멀어졌|전학|보고\s*싶|멀리\s*이사)/],
  ['school', 'focus', /집중(?:이|을)?\s*(?:안\s*돼|못\s*하|잘\s*안|흐트러)|읽어도.{0,14}(?:눈에\s*안|머리에\s*안)/],
  ['friends', 'pressure', /(?:친구|애들).{0,25}(?:억지로|따라하라고|같이\s*하라고|나만\s*안\s*하면|싫은데.{0,8}하래)/],
  ['family', 'unheard', /(?:부모님|엄마|아빠|가족).{0,34}(?:안\s*들어\s*(?:줘|주)|말을\s*끊|말할\s*틈|말을\s*못\s*꺼내)/],
  ['feelings', 'sleep', /잠이\s*(?:잘\s*)?안\s*와|잠들기\s*(?:어려|힘들)|누우면.{0,18}(?:생각|걱정)/],
  ['feelings', 'noise', /시끄러|소음|소리가\s*너무\s*커|사람이\s*많아서.{0,15}힘들/],
  ['feelings', 'energy', /아무것도\s*하기\s*싫|움직일\s*힘이\s*없|기운이\s*하나도\s*없|몸이\s*축\s*처져/],
  ['feelings', 'lonely', /외로|아무도\s*나랑\s*(?:안\s*놀|말\s*안)|혼자라서.{0,12}(?:심심|허전|쓸쓸)|쉬는\s*시간.{0,12}(?:나만|저만)\s*혼자/],
];

function explainedContext(text) {
  const normalized = text.normalize('NFKC');
  const topicMatches = [
    ['friends', /친구|교우/], ['school', /학교|시험|공부|수업|과제/], ['family', /가족|부모님|엄마|아빠|동생/],
  ].filter(([, terms]) => terms.test(normalized));
  const situations = situationPatterns.filter(([, , terms]) => terms.test(normalized));
  const [situationTopic, situation] = situations[0] ?? [];
  const singleSituation = situations.length === 1;
  const mixed = situations.length > 1 || (topicMatches.length > 1 && !singleSituation);
  const timeLimits = [...normalized.matchAll(/(\d{1,3})\s*분\s*(?:이내|이하|미만|밖에|정도만|만\s*(?:있|쓸|가능|할\s*수))/g)]
    .map(match => Math.max(0, Number(match[1]) - Number(match[0].endsWith('미만'))));
  return {
    mixed,
    situationTopic: singleSituation ? situationTopic : null,
    contextTag: singleSituation ? `${situationTopic}-${situation}` : null,
    skipQuote: situations.some(([, kind]) => kind === 'exclusion' || kind === 'comparison'),
    topicId: mixed ? null : situationTopic && (situationTopic === 'feelings' || topicMatches.length === 0 || topicMatches.some(([topic]) => topic === situationTopic))
      ? situationTopic : topicMatches.length === 1 ? topicMatches[0][0] :
      topicMatches.length === 0 && /(?:마음|기분)이\s*(?:(?:좀|조금|너무)\s*)?복잡|기운이\s*없/.test(normalized) ? 'feelings' : null,
    maxMinutes: timeLimits.length ? Math.min(...timeLimits) : null,
    indoorsOnly: /실내에서|밖에\s*나갈\s*수\s*없|실외는\s*어려/.test(normalized),
    restOnly: /쉬고\s*싶|잠깐\s*쉬고자|휴식만/.test(normalized),
    easyOnly: /쉬운\s*(?:것|걸|행동)|(?:간단한|가벼운)\s*(?:것|걸|행동|게)|쉬운\s*게|어려운\s*(?:건|것은)\s*못/.test(normalized),
  };
}

function safeSyntheticText(text) {
  if (/https?:\/\/|[\p{L}\p{N}_.+%-]+@[\p{L}\p{N}.-]+|(?:\d[ .-]?){7}/iu.test(text)) {
    invalid('개인을 식별할 수 있는 정보 없이 가상 문장을 입력해 주세요.');
  }
  return text;
}

export function createOngiBackend({ secret, database, catalog, demo = false, geminiDemo, publicOrigin, adminToken,
  externalStorage, queueFactory, identity, requireGoogleLogin = false, allowDemoLogin = demo, allowDemoRequest = requireLocalDemo, secureCookies = !demo,
  geminiConcurrency = 3, geminiRequestsPerMinute = 15, geminiQueueSize = 50, geminiInlineMs = 850, geminiDeadlineMs = 300000 }) {
  if (typeof secret !== 'string' || Buffer.byteLength(secret) < 32) throw new Error('ONGI_SECRET must be at least 32 bytes');
  if (!demo && geminiDemo) throw new Error('Gemini demo cannot run in service mode');
  if (![geminiConcurrency, geminiRequestsPerMinute].every(value => Number.isSafeInteger(value) && value > 0) ||
      !Number.isInteger(geminiQueueSize) || geminiQueueSize < 1 || geminiQueueSize > 100 ||
      !Number.isInteger(geminiInlineMs) || geminiInlineMs < 1 || geminiInlineMs > 2000 ||
      !Number.isInteger(geminiDeadlineMs) || geminiDeadlineMs < geminiInlineMs || geminiDeadlineMs > 600000) {
    throw new Error('Invalid Gemini concurrency, quota, queue capacity or timing settings');
  }
  if (adminToken !== undefined && (typeof adminToken !== 'string' || !/^[a-zA-Z0-9_-]{43,}$/.test(adminToken))) {
    throw new Error('ONGI_ADMIN_TOKEN must be at least 43 base64url characters');
  }
  if (!externalStorage) {
    if (demo) validateCatalog(catalog, true);
    else validateManagedCatalog(catalog, true);
  }
  const security = createSecurity(secret);
  const storage = externalStorage ?? createStore(database, security, catalog, demo);
  const adminDigest = adminToken === undefined ? null : Buffer.from(security.sign('admin', adminToken));
  let cached;
  async function catalogSnapshot() {
    const revision = await storage.content.publishedID();
    if (revision === cached?.revision && cached) return cached;
    const snapshot = await storage.content.published();
    const data = validateCatalog(snapshot.catalog, demo);
    const next = { revision: snapshot.revision, data, topics: new Map(data.topics.map(topic => [topic.id, topic])) };
    if (!cached || next.revision >= cached.revision) cached = next;
    return next;
  }

  const recommendationContent = storage.content.recommendation;
  const cookieName = demo ? 'ongi_demo_session' : '__Host-ongi_session';
  const queueOptions = {
    generate: geminiDemo, concurrency: geminiConcurrency, requestsPerMinute: geminiRequestsPerMinute,
    queueSize: geminiQueueSize, inlineMs: geminiInlineMs, deadlineMs: geminiDeadlineMs,
  };
  const geminiQueue = geminiDemo && (queueFactory ? queueFactory(queueOptions) : createLocalQueue(queueOptions));

  function readSession(req) {
    const cookie = (req.headers.cookie ?? '').split(';').map(part => part.trim())
      .find(part => part.startsWith(`${cookieName}=`));
    return security.unpack('cookie', cookie?.slice(cookieName.length + 1));
  }

  function writeSession(res, session, ttl = SESSION_SECONDS) {
    const token = session ? security.pack('cookie', session, ttl) : '';
    res.setHeader('Set-Cookie', `${cookieName}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${session ? ttl : 0}${secureCookies ? '; Secure' : ''}`);
  }

  async function googleLogin(req, res) {
    if (!identity) notFound();
    const body = await jsonBody(req);
    allowedFields(body, ['credential']);
    const credential = textField(body.credential, 6000, 'Google 인증 정보');
    let subject;
    try {
      subject = await identity.verify(credential);
    } catch {
      throw new HttpError(401, 'INVALID_GOOGLE_CREDENTIAL', 'Google 로그인을 확인하지 못했어요. 다시 시도해 주세요.');
    }
    if (typeof subject !== 'string' || !subject || subject.length > 255) {
      throw new HttpError(401, 'INVALID_GOOGLE_CREDENTIAL', 'Google 로그인을 확인하지 못했어요. 다시 시도해 주세요.');
    }
    writeSession(res, { id: 'google:' + security.sign('google-subject', subject), signedIn: true }, 7 * 86400);
    return json(res, 204);
  }

  function requireOwner(req) {
    const session = readSession(req);
    if (!session) throw new HttpError(401, 'SESSION_REQUIRED', '홈 정보를 다시 불러온 뒤 시도해 주세요.');
    if ((requireGoogleLogin || (!demo && identity)) && !session.signedIn) {
      throw new HttpError(401, 'SIGN_IN_REQUIRED', 'Google로 로그인한 뒤 다시 시도해 주세요.');
    }
    return security.sign('owner', session.id);
  }

  async function bootstrap(req, res) {
    const { revision, data, topics } = await catalogSnapshot();
    const session = readSession(req);
    if (!session) writeSession(res, { id: randomBytes(32).toString('base64url') });
    json(res, 200, {
      topics: data.topics.map(({ id, label }) => ({ id, label })),
      limits: { text: TEXT_LIMIT, reflection: REFLECTION_LIMIT },
      auth: { googleClientId: identity?.clientId ?? null, signedIn: session?.signedIn === true },
      privacy: { storesConcern: false, storesReflectionOnlyWhenSubmitted: true },
      demo: demo ? { developerLogin: allowDemoLogin, geminiEnabled: Boolean(geminiDemo), scenarios: await Promise.all(scenarios.filter(s => topics.has(s.topicId)).map(async scenario => ({
        ...scenario, exampleCardId: (await recommendationContent.findCard(revision, scenario.exampleCardId))?.id ?? null,
      }))) } : null,
    });
  }

  function readRecommendation(token, owner) {
    const value = security.unpack('recommendation', token);
    if (!value || value.owner !== owner) {
      throw new HttpError(400, 'INVALID_RECOMMENDATION', '추천 정보가 만료되었어요. 행동카드를 다시 불러와 주세요.');
    }
    return value;
  }

  async function conversation(req, res, owner) {
    const body = await jsonBody(req);
    const actions = {
      topic: ['action', 'topicId'],
      message: ['action', 'text', 'conversationToken', 'synthetic'],
      reflect: ['action', 'conversationToken'],
      recommend: ['action', 'conversationToken'],
    };
    const { action } = body;
    if (typeof action !== 'string' || !Object.hasOwn(actions, action)) invalid('대화 방식을 선택해 주세요.');
    allowedFields(body, actions[action]);
    if (body.synthetic !== undefined && (body.synthetic !== true || !demo)) invalid('가상 입력은 시연에서만 사용할 수 있어요.');
    let previous = null;
    if (body.conversationToken !== undefined || action === 'reflect' || action === 'recommend') {
      previous = security.unpack('conversation', body.conversationToken);
      if (previous?.owner !== owner) {
        throw new HttpError(400, 'INVALID_CONVERSATION', '대화가 만료되었어요. 새로 이야기를 시작해 주세요.');
      }
    }
    const { revision, topics, data } = await catalogSnapshot();
    if (action === 'reflect') return json(res, 200, { state: 'reflection', draft: previous.draft });
    if (action === 'recommend') {
      const context = await prepareRecommendation({
        mode: 'conversation', revision, constraints: previous.context, includeQuote: !previous.skipQuote && !previous.mixed, quotes: data.quotes,
      });
      return json(res, 200, await ready(context, null, owner));
    }

    const text = action === 'message' ? textField(body.text, TEXT_LIMIT, '메시지') : null;
    if (text && shouldShowSupport(text)) {
      return json(res, 200, { state: 'support', message: data.help.message, helpPath: `${PREFIX}/help` });
    }
    const current = text ? explainedContext(text) : {};
    const topicId = action === 'topic' ? body.topicId : current.topicId ?? previous?.context.topicId;
    const topic = topics.get(topicId);
    if (action === 'topic' && !topic) invalid('지원하는 주제를 선택해 주세요.');
    const priorContext = previous?.context;
    const sameTopic = (topic?.id ?? null) === priorContext?.topicId;
    const contextTag = topic?.id === current.situationTopic && current.contextTag
      ? current.contextTag : sameTopic ? priorContext.contextTag : null;
    const context = {
      topicId: topic?.id ?? null,
      contextTag,
      maxMinutes: current.maxMinutes ?? priorContext?.maxMinutes ?? null,
      indoorsOnly: current.indoorsOnly || priorContext?.indoorsOnly === true,
      easyOnly: current.easyOnly || priorContext?.easyOnly === true,
      restOnly: current.restOnly || priorContext?.restOnly === true,
    };
    const skipQuote = current.skipQuote || (sameTopic && previous.skipQuote) || false;
    const mixed = Boolean(current.mixed || previous?.mixed ||
      (priorContext?.topicId && current.topicId && priorContext.topicId !== current.topicId) ||
      (priorContext?.contextTag && current.contextTag && priorContext.contextTag !== current.contextTag));
    const { reply, question, emotion, draft } = replyToConversation({ text, topic, context, previous });
    const conversationToken = security.pack('conversation', {
      owner, context, skipQuote, mixed, emotion, draft, turn: Math.min((previous?.turn ?? 0) + 1, 3),
    }, CONVERSATION_SECONDS);
    const onlyTime = text && /^\s*(?:지금은?\s*)?\d{1,3}\s*분\s*(?:만|밖에)\s*(?:쓸\s*수\s*)?있어(?:요)?[.!]?$/u.test(text);
    const response = { state: 'message', reply: { kind: 'template', text: reply }, question, conversationToken };
    if (onlyTime) return json(res, 200, { ...response, reply: { kind: 'template', text: '쓸 수 있는 시간에 맞춰 볼게요.' }, question: null });
    if (!text || body.synthetic !== true || !geminiQueue) return json(res, 200, response);

    await allowDemoRequest(req);
    const testText = safeSyntheticText(text);
    const previousDraft = previous?.draft;
    const input = previousDraft ? `앞선 가상 상황: ${previousDraft}\n현재 가상 메시지: ${testText}` : testText;
    const job = await geminiQueue.submit(owner, input, { conversation: response });
    if (!job) return json(res, 200, response);
    const waited = await geminiQueue.waitInline(job, res);
    if (!res.destroyed) return await respondToJob(res, waited, owner);
  }

  async function prepareRecommendation({ mode, revision, constraints, includeQuote, quotes, vary = true, initialExcluded = [], round = 0 }) {
    const { contextTag } = constraints;
    const allowedQuotes = includeQuote && contextTag ? new Set(quotes
      .filter(entry => entry.contextTags?.includes(contextTag)).map(quoteKey)) : undefined;
    const [cards, quote] = await Promise.all([
      recommendationContent.findCards(revision, constraints, initialExcluded, round),
      includeQuote ? recommendationContent.findQuote(revision, constraints.topicId, vary, allowedQuotes) : null,
    ]);
    return { mode, revision, round, initialExcluded, constraints, choices: cards.map(publicCard), quote };
  }

  async function recommend(req, res, owner) {
    const body = await jsonBody(req);
    const mode = body.mode;
    if (typeof mode !== 'string' || !Object.hasOwn(REQUEST_FIELDS, mode)) invalid('추천 방식을 선택해 주세요.');
    allowedFields(body, REQUEST_FIELDS[mode]);
    const { revision, topics, data } = await catalogSnapshot();
    let topicId = null;
    let empathy = null;
    let rawText = null;
    let initialExcluded = [];
    let round = 0;
    let contextTag = null;
    let skipQuote = false;
    let maxMinutes = null;
    let indoorsOnly = false;
    let easyOnly = false;
    let restOnly = false;
    if (Object.hasOwn(body, 'constraints')) {
      const constraints = body.constraints;
      if (!constraints || typeof constraints !== 'object' || Array.isArray(constraints)) invalid('추천 조건을 확인해 주세요.');
      allowedFields(constraints, ['maxMinutes', 'indoorsOnly', 'easyOnly']);
      if (constraints.maxMinutes !== undefined &&
          (!Number.isInteger(constraints.maxMinutes) || constraints.maxMinutes < 0 || constraints.maxMinutes > 999)) {
        invalid('가능한 시간을 0~999분으로 입력해 주세요.');
      }
      for (const key of ['indoorsOnly', 'easyOnly']) {
        if (constraints[key] !== undefined && typeof constraints[key] !== 'boolean') invalid('추천 조건을 확인해 주세요.');
      }
      maxMinutes = constraints.maxMinutes ?? null;
      indoorsOnly = constraints.indoorsOnly === true;
      easyOnly = constraints.easyOnly === true;
    }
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
      contextTag = prev.contextTag ?? null;
      if (prev.revision === revision && Number.isInteger(prev.round)) {
        round = prev.round + 1;
        initialExcluded = prev.initialExcluded ?? [];
      } else {
        initialExcluded = prev.cardIds;
      }
      maxMinutes = prev.maxMinutes ?? null;
      indoorsOnly = prev.indoorsOnly === true;
      easyOnly = prev.easyOnly === true;
      restOnly = prev.restOnly === true;
    }
    if (mode === 'demo') {
      if (!demo) notFound();
      await allowDemoRequest(req);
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
      return json(res, 200, { state: 'support', message: data.help.message, helpPath: `${PREFIX}/help` });
    }
    if (rawText) {
      const context = explainedContext(rawText);
      topicId ??= topics.has(context.topicId) ? context.topicId : null;
      if (topicId === context.situationTopic) contextTag = context.contextTag;
      skipQuote = context.skipQuote || context.mixed;
      if (context.maxMinutes !== null) maxMinutes = Math.min(maxMinutes ?? Infinity, context.maxMinutes);
      indoorsOnly ||= context.indoorsOnly;
      easyOnly ||= context.easyOnly;
      restOnly ||= context.restOnly;
      if (mode === 'text' && topicId) empathy.text = topics.get(topicId).empathy;
    }
    const constraints = { topicId, maxMinutes, indoorsOnly, easyOnly, restOnly, contextTag };
    const context = await prepareRecommendation({
      mode, revision, constraints, initialExcluded, round,
      includeQuote: !skipQuote && ['text', 'topic', 'demo'].includes(mode), quotes: data.quotes, vary: !body.scenarioId,
    });
    if (mode !== 'demo') return json(res, 200, await ready(context, empathy, owner));

    const input = safeSyntheticText(rawText);
    if (!geminiQueue) unavailable();
    let job = await geminiQueue.submit(owner, input, context);
    if (!job) {
      res.setHeader('Retry-After', '3');
      throw new HttpError(429, 'GEMINI_QUEUE_FULL', '대기 중인 요청이 많아요. 잠시 뒤 다시 시도해 주세요.');
    }
    job = await geminiQueue.waitInline(job, res);
    if (!res.destroyed) return await respondToJob(res, job, owner);
  }

  async function ready(context, empathy, owner, auditId = randomUUID(), finishedAt) {
    const { mode, revision, round, initialExcluded, constraints, choices, quote } = context;
    const { topicId, maxMinutes, indoorsOnly, easyOnly } = constraints;
    if (!choices.length) {
      const result = { state: 'no_cards', message: '지금 맞는 카드를 찾지 못했어요. 다른 주제를 골라볼까요?' };
      return empathy || quote ? { ...result, empathy, quote } : result;
    }
    const cardIds = choices.map(card => card.id);
    await storage.content.addAudit({ id: auditId, mode, topicId, catalogRevision: revision, cardIds, maxMinutes, indoorsOnly, easyOnly });
    return {
      state: 'ready', empathy, quote, cards: choices,
      recommendationToken: security.pack('recommendation', { owner, ...constraints, cardIds, revision, auditId, round, initialExcluded },
        TOKEN_SECONDS, finishedAt),
    };
  }

  function unavailable() {
    throw new HttpError(503, 'GEMINI_UNAVAILABLE', '공감 응답을 받지 못했어요. 잠시 뒤 다시 시도해 주세요.');
  }

  async function respondToJob(res, job, owner) {
    if (job.state === 'ready') {
      const { context, empathy } = job.result;
      if (context.conversation) {
        const result = context.conversation;
        return json(res, 200, { ...result, reply: empathy.kind === 'generated' ? empathy : result.reply });
      }
      return json(res, 200, await ready(context, empathy, owner, job.id, job.finishedAt));
    }
    if (job.state === 'failed') unavailable();
    if (job.state === 'cancelled') notFound();
    const statusPath = `${PREFIX}/recommendation-jobs/${job.id}`;
    res.setHeader('Location', statusPath);
    res.setHeader('Retry-After', '2');
    return json(res, 202, { state: 'pending', statusPath, retryAfterSeconds: 2 });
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
    const prior = await storage.prior(owner, requestId, fingerprint);
    const conflict = () => new HttpError(409, 'REQUEST_CONFLICT', '이미 사용된 저장 요청이에요.');
    if (prior?.conflict) throw conflict();
    if (prior) return json(res, 200, prior.record);
    const recommendation = readRecommendation(body.recommendationToken, owner);
    const card = await recommendationContent.findCard(recommendation.revision ?? (await catalogSnapshot()).revision, body.cardId);
    if (!card || !recommendation.cardIds.includes(card.id)) invalid('추천에 포함된 행동카드를 선택해 주세요.');
    const result = await storage.create(owner, requestId, fingerprint, {
      cardId: card.id, cardTitle: card.title, outcome: body.outcome, reflection,
    }, recommendation.auditId);
    if (result.conflict) throw conflict();
    return json(res, result.created ? 201 : 200, result.record);
  }

  async function admin(req, res, path, query) {
    if (demo || !adminDigest) notFound();
    const header = req.headers.authorization;
    const token = typeof header === 'string' && /^Bearer ([a-zA-Z0-9_-]{43,})$/i.exec(header)?.[1];
    if (!token || !timingSafeEqual(adminDigest, Buffer.from(security.sign('admin', token)))) {
      res.setHeader('WWW-Authenticate', 'Bearer');
      throw new HttpError(401, 'ADMIN_AUTH_REQUIRED', '운영자 인증이 필요해요.');
    }
    const { method } = req;
    if (path === `${PREFIX}/admin/catalog`) {
      if (method === 'GET') return json(res, 200, await storage.content.latest());
      if (method === 'PUT') {
        const body = await jsonBody(req, 524_288);
        allowedFields(body, ['baseRevision', 'publish', 'note', 'catalog']);
        if (!Number.isSafeInteger(body.baseRevision) || body.baseRevision < 1 || typeof body.publish !== 'boolean') {
          invalid('기준 버전과 게시 여부를 확인해 주세요.');
        }
        const note = textField(body.note, 240, '수정 사유');
        try {
          validateManagedCatalog(body.catalog, body.publish);
        } catch {
          invalid('카탈로그 형식, 출처, 이용 조건과 검토 정보를 확인해 주세요.');
        }
        const revision = await storage.content.write({ ...body, note });
        if (!revision) throw new HttpError(409, 'CATALOG_CONFLICT', '새 수정본이 있어요. 최신 버전을 다시 확인해 주세요.');
        return json(res, 201, revision);
      }
    }
    if (method === 'GET' && path === `${PREFIX}/admin/catalog/revisions`) {
      const before = Number(query.get('before') ?? Number.MAX_SAFE_INTEGER);
      if (!Number.isSafeInteger(before) || before < 1) invalid('조회 버전을 확인해 주세요.');
      return json(res, 200, { items: await storage.content.history(before) });
    }
    if (method === 'GET' && path.startsWith(`${PREFIX}/admin/catalog/revisions/`)) {
      const id = Number(path.split('/').at(-1));
      const revision = Number.isSafeInteger(id) && id > 0 && await storage.content.revision(id);
      if (revision) return json(res, 200, revision);
    }
    if (method === 'GET' && path === `${PREFIX}/admin/recommendation-audit`) {
      return json(res, 200, { items: await storage.content.audit() });
    }
    notFound();
  }

  const handler = async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    try {
      const { pathname: path, searchParams } = new URL(req.url, 'http://localhost');
      const method = req.method;
      if (['POST', 'PUT', 'DELETE'].includes(method) && !sameOrigin(req, publicOrigin)) {
        throw new HttpError(403, 'INVALID_ORIGIN', '허용되지 않은 출처의 요청이에요.');
      }
      if (method === 'GET' && path === '/healthz') return json(res, 200, { status: 'ok' });
      if (method === 'POST' && path === `${PREFIX}/auth/google`) return await googleLogin(req, res);
      if (method === 'POST' && path === `${PREFIX}/auth/logout`) {
        writeSession(res, null);
        return json(res, 204);
      }
      if (method === 'GET' && path === `${PREFIX}/bootstrap`) return await bootstrap(req, res);
      if (method === 'GET' && path === `${PREFIX}/help`) return json(res, 200, publicHelp((await catalogSnapshot()).data.help));
      if (path.startsWith(`${PREFIX}/admin/`)) return await admin(req, res, path, searchParams);
      if (method === 'POST' && path === `${PREFIX}/selections`) {
        const owner = requireOwner(req);
        const body = await jsonBody(req);
        allowedFields(body, ['cardId', 'recommendationToken']);
        const recommendation = readRecommendation(body.recommendationToken, owner);
        if (!recommendation.cardIds.includes(body.cardId)) invalid('추천에 포함된 행동카드를 선택해 주세요.');
        if (recommendation.auditId) await storage.content.choose(recommendation.auditId, body.cardId);
        return json(res, 204);
      }
      if (method === 'GET' && path === `${PREFIX}/records/summary`) {
        const owner = requireOwner(req);
        const period = searchParams.get('period') ?? 'week';
        const day = searchParams.get('date') ?? koreanDate();
        if (!PERIODS.has(period) || !/^[12]\d{3}-\d{2}-\d{2}$/.test(day) ||
            !Number.isFinite(Date.parse(day)) || new Date(day).toISOString().slice(0, 10) !== day) {
          invalid('조회 기간과 날짜를 확인해 주세요.');
        }
        return json(res, 200, await summarizeRecords(period, day, (start, end) => storage.listWindow(owner, start, end)));
      }
      if (method === 'POST' && path === `${PREFIX}/conversation`) return await conversation(req, res, requireOwner(req));
      if (method === 'POST' && path === `${PREFIX}/recommendations`) return await recommend(req, res, requireOwner(req));
      const jobMatch = /^\/api\/v1\/recommendation-jobs\/([a-f0-9-]{36})$/i.exec(path);
      if (jobMatch && (method === 'GET' || method === 'DELETE')) {
        if (!geminiQueue || !UUID.test(jobMatch[1])) notFound();
        await allowDemoRequest(req);
        const owner = requireOwner(req);
        const id = jobMatch[1].toLowerCase();
        if (method === 'DELETE') {
          await geminiQueue.cancel(id, owner);
          return json(res, 204);
        }
        const job = await geminiQueue.get(id, owner);
        if (!job) notFound();
        return await respondToJob(res, job, owner);
      }
      const cardMatch = /^\/api\/v1\/cards\/([a-z][a-z0-9-]{0,39})$/.exec(path);
      if (method === 'GET' && cardMatch) {
        const card = await recommendationContent.findCard((await catalogSnapshot()).revision, cardMatch[1]);
        if (!card) notFound();
        return json(res, 200, publicCard(card));
      }
      if (path === `${PREFIX}/records`) {
        if (method === 'GET') return json(res, 200, { items: await storage.list(requireOwner(req)) });
        if (method === 'POST') return await save(req, res, requireOwner(req));
      }
      const recordMatch = /^\/api\/v1\/records\/([a-f0-9-]{36})$/i.exec(path);
      if (recordMatch && UUID.test(recordMatch[1]) && (method === 'GET' || method === 'DELETE')) {
        const owner = requireOwner(req);
        const id = recordMatch[1].toLowerCase();
        if (method === 'DELETE') {
          await storage.remove(owner, id);
          return json(res, 204);
        }
        const record = await storage.get(owner, id);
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
  };
  return { handler, close() { geminiQueue?.close(); return storage.close(); } };
}

function createLocalQueue(options) {
  const queue = createGeminiQueue(options);
  return {
    ...queue,
    submit(owner, input, context) {
      return queue.submit(owner, input,
        text => ({ context, empathy: { kind: 'generated', text } }),
        () => ({ context, empathy: { kind: 'template', text: safetyEmpathy } }), Boolean(context.conversation));
    },
    async waitInline(job, res) {
      const cancel = () => queue.cancel(job.id, job.owner);
      res.once('close', cancel);
      try {
        await queue.waitInline(job, res);
        return job;
      } finally {
        res.off('close', cancel);
      }
    },
  };
}

export function createOngiServer(options) {
  const backend = createOngiBackend(options);
  const server = createServer({ requestTimeout: 15000, headersTimeout: 10000 }, (req, res) => {
    if (!options.staticHandler?.(req, res)) return backend.handler(req, res);
  });
  server.on('close', () => backend.close());
  return server;
}
