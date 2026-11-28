import { demoQuotes, demoTopicCards } from './data/demo-content.js';

export const scenarios = [
  { id: 'school-focus', topicId: 'school', persona: '고등학교 1학년 · 시험과 과제',
    text: '시험 준비도 해야 하는데 과제가 여러 개라서 뭐부터 할지 막막해요. 지금은 실내에서 2분만 쓸 수 있는데 뭐부터 하면 좋을까요?',
    exampleCardId: 'school-first-step' },
  { id: 'friend-misunderstanding', topicId: 'friends', persona: '중학교 2학년 · 친구와 오해',
    text: '친구가 내 말을 다르게 이해한 것 같아요. 지금 연락하고 싶지는 않은데 계속 생각나요. 1분만 쓸 수 있어요.',
    exampleCardId: 'friends-draft' },
  { id: 'family-disagreement', topicId: 'family', persona: '고등학교 2학년 · 가족과 다른 의견',
    text: '가족하고 진로 얘기를 했는데 내 생각을 다 말하지 못해 답답해요. 방에서 2분 정도 혼자 있고 싶어요.',
    exampleCardId: 'family-own-words' },
  { id: 'feelings-low-energy', topicId: 'feelings', persona: '중학교 1학년 · 복잡한 기분',
    text: '딱히 큰일은 없었는데 기분이 복잡하고 기운이 없어요. 지금 1분 이내로 할 수 있는 쉬운 게 있을까요?',
    exampleCardId: 'feelings-word' },
];

const topics = [
  { id: 'friends', label: '친구와의 관계', empathy: '친구와의 일이 마음에 걸리는군요.' },
  { id: 'school', label: '학교나 공부', empathy: '학교나 공부 이야기가 마음에 남아 있군요.' },
  { id: 'family', label: '가족과의 일', empathy: '가족과 관련된 일이 마음에 걸리는군요.' },
  { id: 'feelings', label: '그냥 마음이 복잡해요', empathy: '마음이 복잡하게 느껴지는 때군요.' },
];

const topicIds = topics.map(({ id }) => id);
const definitions = [
  ['window', '창밖을 잠깐 바라보기', 'rest', '휴식', 1, '실내', '하던 일을 잠깐 내려놓고 창밖에서 눈에 들어오는 풍경 하나를 바라봐요.', '창가로 가기 어렵다면 앉은 자리에서 조금 먼 곳을 바라봐요.'],
  ['tidy', '책상 위 물건 하나 제자리로', 'space', '생활 공간', 2, '실내', '가까운 물건 하나를 골라 평소 보관하던 자리에 놓아요.', '물건 하나를 옆으로 살짝 옮겨도 돼요.'],
  ['note', '할 일 한 줄 적어두기', 'start', '시작하기', 1, '어디서나', '떠오르는 일을 종이나 메모 앱에 한 줄 적어봐요.', '문장 대신 단어 하나만 적어도 돼요.'],
  ['water', '물 한 모금 마시기', 'sense', '감각 전환', 1, '어디서나', '마실 물이 가까이에 있다면 한 모금 천천히 마셔봐요.', '물이 없다면 편한 자세로 잠깐 쉬어도 돼요.'],
  ['favorite', '좋아했던 노래 떠올리기', 'interest', '관심사', 1, '어디서나', '좋아했던 노래 한 곡을 떠올려 봐요.', '노래의 제목이나 멜로디만 떠올려도 돼요.'],
  ['greeting', '편한 사람에게 인사 한 줄 생각하기', 'connection', '가벼운 연결', 1, '어디서나', '부담 없이 건넬 짧은 인사 한 줄을 생각해 봐요.', '지금 보내지 않아도 돼요.'],
  ['sound-nearby', '주변 소리 하나 듣기', 'sense', '감각 전환', 1, '어디서나', '지금 들리는 소리 하나에 잠깐 귀를 기울여요. 조용하면 그냥 있어도 돼요.', '소리를 애써 찾지 않아도 돼요.'],
  ['pick-color', '눈에 들어오는 색 하나 보기', 'interest', '관심사', 1, '어디서나', '눈에 들어오는 색 하나를 잠깐 바라봐요.', '시선을 그대로 둔 채 눈앞에 보이는 색을 떠올려도 돼요.'],
  ['sit-comfort', '지금 자세를 편하게 바꾸기', 'rest', '휴식', 1, '어디서나', '편하다면 어깨나 손을 지금보다 편한 위치에 두고 잠깐 쉬어요.', '자세를 그대로 두고 잠깐 쉬어도 돼요.'],
  ['name-one-feeling', '마음 상태를 한 단어로 떠올리기', 'notice', '마음 알아차리기', 1, '어디서나', '지금 상태에 가까운 단어를 하나만 속으로 떠올려요.', '잘 모르겠다고 생각하고 넘어가도 돼요.'],
  ['imagine-comfort', '편했던 장면 하나 생각하기', 'interest', '관심사', 1, '어디서나', '마음이 조금 편했던 장면이 있다면 하나만 잠깐 떠올려요.', '떠오르는 장면이 없으면 멈춰도 돼요.'],
];

export const demoCatalog = {
  topics,
  cards: [...demoTopicCards, ...definitions.map(([id, title, category, categoryLabel, minutes, location, description, easierAlternative]) => ({
    id, title, category, categoryLabel, minutes, location, description, easierAlternative,
    stopInstruction: '그만두고 싶으면 언제든 멈춰도 괜찮아요.',
    topicIds,
    difficulty: 'easy',
    approved: false,
  }))],
  quotes: demoQuotes,
  help: {
    title: '지금 도움이 필요한가요?',
    message: '말을 어떻게 꺼낼지 몰라도 괜찮아요.',
    steps: [
      { title: '믿을 수 있는 어른에게 말하기', body: '곁에 있어 줄 보호자나 선생님에게 지금 도움이 필요하다고 알려보세요.' },
      { title: '말하기가 어렵다면 메시지 보내기', body: '“지금 혼자 있기가 힘들어요. 곁에 있어 줄 수 있나요?”라고 먼저 보내도 돼요.' },
    ],
  },
};

export function validateCatalog(catalog, demo) {
  const id = value => typeof value === 'string' && /^[a-z][a-z0-9-]{0,39}$/.test(value);
  const label = value => typeof value === 'string' && value.trim().length > 0;
  if (!catalog || !Array.isArray(catalog.topics) || !Array.isArray(catalog.cards) || !Array.isArray(catalog.quotes)) {
    throw new Error('Invalid catalog collections');
  }
  const validTopics = new Set(catalog.topics.map(topic => topic?.id));
  if (validTopics.size !== catalog.topics.length ||
      catalog.topics.some(topic => !id(topic?.id) || !label(topic.label) || !label(topic.empathy))) {
    throw new Error('Invalid catalog topics');
  }
  if (new Set(catalog.cards.map(card => card?.id)).size !== catalog.cards.length ||
      catalog.cards.some(card => !id(card?.id) || !id(card.category) ||
        !['title','categoryLabel','location','description','easierAlternative','stopInstruction'].every(key => label(card[key])) ||
        !Number.isInteger(card.minutes) || card.minutes < 1 || !Array.isArray(card.topicIds) ||
        card.topicIds.some(topicId => !validTopics.has(topicId)) ||
        (card.contextTags !== undefined && (!Array.isArray(card.contextTags) ||
          new Set(card.contextTags).size !== card.contextTags.length || !card.contextTags.every(id))))) {
    throw new Error('Invalid catalog cards');
  }
  if (catalog.quotes.some(quote => quote?.contextTags !== undefined &&
    (!Array.isArray(quote.contextTags) || !quote.contextTags.every(id) ||
      new Set(quote.contextTags).size !== quote.contextTags.length))) {
    throw new Error('Invalid quote contexts');
  }
  for (const quote of catalog.quotes.filter(item => item?.approved === true)) {
    const url = URL.parse(String(quote.sourceUrl));
    if (!label(quote.text) || !label(quote.sourceLabel) || url?.protocol !== 'https:') {
      throw new Error('Approved quotes require text and an HTTPS source');
    }
  }
  if (!label(catalog.help?.title) || !label(catalog.help.message) ||
      !Array.isArray(catalog.help.steps) || catalog.help.steps.length === 0 ||
      catalog.help.steps.some(step => !label(step?.title) || !label(step.body))) {
    throw new Error('Invalid catalog help');
  }
  return { ...catalog, cards: catalog.cards.filter(card => demo || card.approved === true) };
}

const httpsSource = value => {
  const url = typeof value === 'string' && URL.parse(value);
  return url?.protocol === 'https:' && !url.username && !url.password;
};

const nonBlank = value => typeof value === 'string' && value.trim().length > 0;
const only = (value, keys) =>
  value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).every(key => keys.includes(key));

function reviewShape(review) {
  if (!only(review, ['status', 'reviewedBy', 'reviewedOn']) || !['draft', 'approved'].includes(review.status)) return false;
  if (review.reviewedBy !== undefined && !nonBlank(review.reviewedBy)) return false;
  if (review.reviewedOn === undefined) return true;
  const time = Date.parse(review.reviewedOn);
  return /^\d{4}-\d{2}-\d{2}$/.test(review.reviewedOn) &&
    Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === review.reviewedOn;
}

function reviewed(item) {
  return item.review?.status === 'approved' && Boolean(item.review.reviewedBy && item.review.reviewedOn);
}

function provenance(item) {
  return typeof item.sourceLabel === 'string' && item.sourceLabel.trim() &&
    httpsSource(item.sourceUrl) && typeof item.usageTerms === 'string' && item.usageTerms.trim();
}

export function validateManagedCatalog(catalog, publish) {
  const live = validateCatalog(catalog, false);
  const sourceFields = ['sourceLabel', 'sourceUrl', 'usageTerms', 'review'];
  if (!only(catalog, ['topics', 'cards', 'quotes', 'help']) ||
      catalog.topics.some(item => !only(item, ['id', 'label', 'empathy'])) ||
      catalog.cards.some(item => !only(item, ['id', 'title', 'category', 'categoryLabel', 'minutes', 'location',
        'description', 'easierAlternative', 'stopInstruction', 'topicIds', 'contextTags', 'difficulty', 'approved', ...sourceFields])) ||
      catalog.quotes.some(item => !only(item, ['text', 'approved', 'topicIds', 'contextTags', ...sourceFields])) ||
      !only(catalog.help, ['title', 'message', 'steps', 'links', 'review']) ||
      catalog.help.steps.some(item => !only(item, ['title', 'body']))) {
    throw new Error('지원하지 않는 카탈로그 필드가 있어요.');
  }
  if ([...catalog.cards, ...catalog.quotes].some(item =>
      (item.sourceLabel !== undefined && !nonBlank(item.sourceLabel)) ||
      (item.usageTerms !== undefined && !nonBlank(item.usageTerms)) ||
      (item.sourceUrl !== undefined && !httpsSource(item.sourceUrl))) ||
      [...catalog.cards, ...catalog.quotes, catalog.help].some(item =>
        item.review !== undefined && !reviewShape(item.review))) {
    throw new Error('출처 또는 검토 정보 형식을 확인해 주세요.');
  }
  if (!catalog.topics.length || catalog.topics.length > 40 || catalog.cards.length > 500 ||
      catalog.quotes.length > 500 || catalog.help.steps.length > 25 ||
      catalog.quotes.some(quote => !quote || typeof quote.text !== 'string' || !quote.text.trim()) ||
      [...catalog.cards, ...catalog.quotes].some(item => typeof item.approved !== 'boolean')) {
    throw new Error('콘텐츠 종류와 승인 상태를 확인해 주세요.');
  }
  const topicIds = new Set(catalog.topics.map(topic => topic.id));
  if (catalog.quotes.some(quote => quote.topicIds !== undefined &&
      (!Array.isArray(quote.topicIds) || quote.topicIds.some(id => !topicIds.has(id))))) {
    throw new Error('명언의 주제를 확인해 주세요.');
  }
  if (catalog.cards.some(card => !['easy', 'moderate'].includes(card.difficulty))) {
    throw new Error('카드마다 난이도를 지정해 주세요.');
  }
  const links = catalog.help.links ?? [];
  if (!Array.isArray(links) || links.length > 20 || links.some(link =>
    !only(link, ['label', 'url']) || !nonBlank(link.label) || !httpsSource(link.url))) {
    throw new Error('도움 안내 링크에는 이름과 HTTPS 주소가 필요해요.');
  }
  if (publish && (!reviewed(catalog.help) ||
      [...live.cards, ...catalog.quotes.filter(quote => quote.approved)].some(item => !reviewed(item) || !provenance(item)))) {
    throw new Error('게시 전에 도움 안내와 승인 콘텐츠의 검토 기록 및 출처·이용 조건을 확인해 주세요.');
  }
  return live;
}

export function publicHelp({ title, message, steps, links }) {
  const result = { title, message, steps: steps.map(({ title, body }) => ({ title, body })) };
  if (links?.length) result.links = links.map(({ label, url }) => ({ label, url }));
  return result;
}
