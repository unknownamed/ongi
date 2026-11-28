import { contextCards } from './context-cards.js';

const publicDomain = '보호기간이 만료된 고전 한문 원문에서 온기 시연용으로 직접 옮김. 현대 번역본과 주석은 사용하지 않음.';
const quotes = [
  {
    text: '천 리 길도 발밑에서 시작된다.',
    sourceLabel: '《도덕경》 64장 · 온기 옮김',
    sourceUrl: 'https://zh.wikisource.org/wiki/道德真經註疏/6',
    contextTags: ['school-presentation', 'school-workload', 'school-focus'],
    topicIds: ['school'],
  },
  {
    text: '생각이 같지 않아도 조화를 이룬다.',
    sourceLabel: '《논어》 자로 23장 중 일부 · 온기 옮김',
    sourceUrl: 'https://zh.wikisource.org/zh-hant/論語註疏/卷13',
    topicIds: ['friends', 'family'],
  },
  {
    text: '계절이 지나가는 하늘에는\n가을로 가득 차 있습니다.',
    sourceLabel: '윤동주 〈별 헤는 밤〉 첫 두 행',
    sourceUrl: 'https://gongu.copyright.or.kr/gongu/wrt/wrt/view.do?menuNo=200019&wrtSn=9000761',
    usageTerms: '한국저작권위원회 공유마당 만료저작물. 시 원문 첫 두 행만 출처와 함께 표시.',
    contextTags: ['feelings-noise', 'feelings-energy', 'feelings-sleep'],
    topicIds: ['feelings'],
  },
];

const classics = [
  ['서두르면 도리어 이르지 못한다.', '《논어》 자로 17장', '論語註疏/卷13', ['school'], ['school-workload', 'school-focus']],
  ['아는 것은 안다고, 모르는 것은 모른다고 하는 것이 참으로 아는 것이다.', '《논어》 위정 17장', '論語/為政第二', ['school']],
  ['익힌 것을 다시 살피며 새로운 것을 안다.', '《논어》 위정 11장 중 일부', '論語/為政第二', ['school'], ['school-results']],
  ['배우고 때때로 익히면 즐겁지 않은가.', '《논어》 학이 1장', '論語/學而第一', ['school']],
  ['세 사람이 함께 가면 그중에 내 스승이 될 사람이 있다.', '《논어》 술이 중 일부', '論語註疏/卷07', ['school']],
  ['가르침에는 사람을 가르는 구분이 없다.', '《논어》 위령공 중 일부', '論語/衞靈公第十五', ['school']],
  ['벗이 멀리서 찾아오니 즐겁지 않은가.', '《논어》 학이 1장', '論語/學而第一', ['friends']],
  ['마음을 알아주는 벗이 있으면, 멀리 있어도 이웃처럼 가깝다.', '왕발 〈두소부가 촉주로 부임하는 길에〉', '杜少府之任蜀州', ['friends'], ['friends-distance']],
  ['글로 벗을 만나고, 벗과 함께 어짊을 기른다.', '《논어》 안연 24장', '論語註疏/卷12', ['friends']],
  ['어진 사람은 다른 이의 좋은 일이 이루어지도록 돕는다.', '《논어》 안연 16장 중 일부', '論語/顏淵第十二', ['friends', 'family']],
  ['내가 원치 않는 일을 남에게도 강요하지 않는다.', '《논어》 안연 2장 중 일부', '論語/顏淵第十二', ['family', 'friends'], ['family-boundaries', 'family-unheard', 'friends-pressure']],
  ['내가 서고자 할 때, 다른 이도 설 수 있게 돕는다.', '《논어》 옹야 중 일부', '論語/雍也第六', ['family']],
  ['어진 사람은 남을 아끼고, 예를 아는 사람은 남을 존중한다.', '《맹자》 이루 하 중 일부', '孟子/離婁下', ['family', 'friends'], ['family-argument', 'family-unheard']],
  ['두 팔로 안을 만큼 큰 나무도 작은 싹에서 시작된다.', '《도덕경》 64장', '道德真經註疏/6', ['school', 'feelings']],
  ['물길이 끝나는 곳까지 가서, 앉아 구름이 피어나는 모습을 본다.', '왕유 〈종남별업〉', '終南別業', ['feelings'], ['feelings-energy', 'feelings-noise']],
  ['동쪽 울타리 아래 국화를 따다, 느긋이 남산을 바라본다.', '도연명 〈음주〉 제5수', 'https://www.shidianguji.com/zh/book/SBCK117/chapter/SBCK117_51', ['feelings'], ['feelings-noise']],
  ['흐르는 물은 뜻이 있는 듯하고, 저녁 새들은 함께 돌아간다.', '왕유 〈숭산으로 돌아가며〉', '歸嵩山作', ['family', 'feelings']],
  ['달이 뜨자 산새가 깨어 봄 골짜기에서 이따금 운다.', '왕유 〈새 우는 골짜기〉', '御選唐詩_(四庫全書本)/卷26', ['feelings'], ['feelings-sleep']],
  ['들판이 넓어 하늘은 나무보다 낮고, 강물이 맑아 달은 사람 가까이 있다.', '맹호연 〈건덕강에 묵다〉', '宿建德江', ['feelings'], ['feelings-sleep']],
  ['널리 배우고, 자세히 묻고, 곰곰이 생각한다.', '《중용》 20장 중 일부', '禮記/中庸', ['school']],
  ['새가 소리 내어 울며 벗의 소리를 찾는다.', '《시경》 〈벌목〉 중 일부', '詩經/伐木', ['friends', 'feelings'], ['feelings-lonely']],
  ['여럿과 어울리면서 편을 가르지 않는다.', '《논어》 위령공 중 일부', '論語/衞靈公第十五', ['friends']],
  ['형제자매가 한데 어울리니 화목하고 즐겁다.', '《시경》 〈상체〉 중 일부', '詩經/常棣', ['family']],
  ['우리 집 어린이를 아끼는 마음을 다른 집 어린이에게도 넓힌다.', '《맹자》 양혜왕 상 중 일부', '孟子/梁惠王上', ['family']],
  ['다른 이를 안타깝게 여기는 마음은 누구에게나 있다.', '《맹자》 고자 상 중 일부', '孟子/告子上', ['family']],
  ['밝은 달이 와서 나를 비춘다.', '왕유 〈죽리관〉 중 일부', '輞川集_(王維)/竹里館', ['feelings']],
  ['저녁 햇빛이 깊은 숲에 들어와 푸른 이끼 위에 닿는다.', '왕유 〈녹채〉 중 일부', '輞川集_(王維)/鹿柴', ['feelings'], ['feelings-sleep', 'feelings-noise']],
];
quotes.push(...classics.map(([text, sourceLabel, source, topicIds, contextTags]) => ({
  text, sourceLabel: `${sourceLabel} · 온기 옮김`, topicIds, ...(contextTags ? { contextTags } : {}),
  sourceUrl: source.startsWith('https://') ? source : `https://zh.wikisource.org/zh-hant/${source}`,
})));

export const demoQuotes = quotes.map(quote => ({ usageTerms: publicDomain, ...quote, sourceUrl: new URL(quote.sourceUrl).href, approved: true }));

const additions = [
  ['school-first-step', '과제의 첫 단계만 적기', 'start', '시작하기', 2, '실내', '해야 할 과제 중 하나를 골라 가장 작은 첫 단계를 한 줄 적어요. 적는 것만으로 끝내도 돼요.', '과제 이름만 적어도 돼요.', 'school'],
  ['school-clear-desk', '지금 볼 자료 하나만 펼치기', 'space', '생활 공간', 2, '실내', '공책이나 자료를 펼쳐 눈앞에 둘 것 하나를 골라요. 내용을 읽기 시작할 필요는 없어요.', '자료를 꺼내 옆에 두기만 해도 돼요.', 'school'],
  ['school-rest-eyes', '시선을 먼 곳에 두기', 'rest', '휴식', 1, '실내', '화면이나 책에서 시선을 떼고 먼 곳의 물건 하나를 잠깐 바라봐요.', '시선만 잠시 옮겨도 돼요.', 'school'],
  ['friends-draft', '보내지 않을 한 줄 적기', 'connection', '가벼운 연결', 1, '어디서나', '친구에게 하고 싶었던 말을 한 줄만 적어요. 보내지 않아도 되고 지워도 돼요.', '말 대신 단어 하나를 떠올려도 돼요.', 'friends'],
  ['friends-notice', '기억에 남은 장면 하나 적기', 'notice', '마음 알아차리기', 1, '어디서나', '맞고 틀렸는지 따지지 않고 있었던 일에서 기억에 남은 부분 하나만 적어요.', '떠오르는 장면을 적지 않고 생각만 해도 돼요.', 'friends'],
  ['friends-screen-break', '대화창을 잠시 닫기', 'rest', '휴식', 1, '어디서나', '같은 대화를 계속 보고 있다면 창을 잠시 닫고 눈에 들어오는 물건 하나를 살펴봐요.', '대화창에서 잠깐 눈을 떼는 것만 해도 돼요.', 'friends'],
  ['family-own-words', '하고 싶었던 말 짧게 적기', 'notice', '마음 알아차리기', 2, '실내', '나중에 다시 읽을 수 있도록 하고 싶었던 말을 한 줄만 적어요. 지금 말할 필요는 없어요.', '키워드 하나만 적어도 돼요.', 'family'],
  ['family-pause', '편한 자리에 잠깐 앉기', 'rest', '휴식', 2, '실내', '지금 안전하고 편하게 머물 수 있는 자리에서 잠깐 쉬어요. 이동이 불편하면 지금 자리에 있어도 돼요.', '앉아 있던 자세를 편하게 바꾸는 것만 해도 돼요.', 'family'],
  ['family-later-words', '나중에 꺼낼 말의 첫 문장 생각하기', 'connection', '가벼운 연결', 2, '실내', '대화를 하고 싶을 때 꺼낼 첫 문장만 조용히 생각해 봐요. 대화할지 여부는 나중에 정해도 돼요.', '무슨 이야기를 하고 싶은지만 떠올려도 돼요.', 'family'],
  ['feelings-word', '지금 마음에 가까운 말 하나 고르기', 'notice', '마음 알아차리기', 1, '어디서나', '피곤함, 답답함, 복잡함 중 가까운 말이 있는지 잠깐 살펴봐요. 잘 모르겠다는 답도 괜찮아요.', '말을 고르지 않고 잠깐 멈춰 있어도 돼요.', 'feelings'],
  ['feelings-touch', '의자나 바닥에 닿은 감각 알아차리기', 'sense', '감각 전환', 1, '어디서나', '지금 앉거나 서 있는 자리에서 몸이 의자나 바닥에 닿는 곳을 한 군데 알아차려요.', '닿는 감각 대신 주변에서 나는 소리 하나를 들어봐도 돼요.', 'feelings'],
  ['feelings-interest', '편했던 소리 하나 떠올리기', 'interest', '관심사', 1, '어디서나', '잠깐 마음이 편했던 음악이나 주변 소리 하나를 떠올려 봐요.', '생각나는 소리가 없다면 지금 들리는 소리 하나만 알아차려도 돼요.', 'feelings'],
  ['school-lighten', '지금 안 해도 되는 일 하나 고르기', 'notice', '마음 알아차리기', 1, '어디서나', '떠오르는 일 중 지금 바로 손대지 않아도 되는 것 하나를 골라요.', '무엇을 할지 정하지 않고 잠깐 쉬어도 돼요.', 'school'],
  ['friends-perspective', '내가 들은 말과 추측을 나눠 보기', 'start', '시작하기', 1, '어디서나', '실제로 들은 말과 그 말에 대해 든 생각을 한 가지씩만 구분해 봐요. 정답을 내지 않아도 돼요.', '실제로 들은 말만 떠올려도 돼요.', 'friends'],
  ['family-neutral-detail', '대화 뒤 눈앞의 물건 하나 바라보기', 'sense', '감각 전환', 1, '어디서나', '지금 보이는 물건 하나의 색이나 모양을 살펴봐요. 대화를 다시 이어갈 필요는 없어요.', '그냥 가까운 곳으로 시선을 옮겨도 돼요.', 'family'],
  ['feelings-change-view', '시선이 머무는 곳을 바꿔 보기', 'rest', '휴식', 1, '어디서나', '가능하면 눈앞의 다른 곳으로 시선을 천천히 옮겨 잠깐 쉬어요.', '지금 보고 있는 곳에서 눈만 잠깐 쉬어도 돼요.', 'feelings'],
];

const generalTopicCards = additions.map(([id, title, category, categoryLabel, minutes, location,
  description, easierAlternative, topicId]) => ({
  id, title, category, categoryLabel, minutes, location, description, easierAlternative,
  stopInstruction: '불편하면 바로 멈추고 다른 카드를 보거나 그냥 넘어가도 돼요.',
  topicIds: [topicId], difficulty: 'easy', approved: false,
}));

export const demoTopicCards = [...generalTopicCards, ...contextCards];
