export const scenarios = [
  { id: 'school-focus', topicId: 'school', text: '요즘 공부에 집중하기가 어려워요. 자꾸 다른 생각이 나요.' },
  { id: 'friend-misunderstanding', topicId: 'friends', text: '친구와 말이 엇갈린 일이 계속 떠올라요.' },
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
];

export const demoCatalog = {
  topics,
  cards: definitions.map(([id, title, category, categoryLabel, minutes, location, description, easierAlternative]) => ({
    id, title, category, categoryLabel, minutes, location, description, easierAlternative,
    stopInstruction: '그만두고 싶으면 언제든 멈춰도 괜찮아요.',
    topicIds,
    approved: false,
  })),
  quotes: [],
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
        card.topicIds.some(topicId => !validTopics.has(topicId)))) {
    throw new Error('Invalid catalog cards');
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
