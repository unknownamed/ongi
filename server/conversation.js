import { template } from './empathy.js';

const situations = {
  'school-presentation': ['발표를 앞두고 신경이 쓰이는 부분이 있군요.', '발표를 생각할 때 어느 순간이 제일 마음에 걸려요?', '발표에 관한 일이 마음에 남았어요.'],
  'school-results': ['성적을 확인한 뒤 생각이 이어지는군요.', '결과를 보고 가장 먼저 어떤 생각이 들었어요?', '성적을 확인한 뒤 여러 생각이 들었어요.'],
  'school-workload': ['여러 과제가 한꺼번에 떠올라 부담이 될 수 있어요.', '지금 가장 먼저 떠오르는 과제가 있어요?', '과제가 겹치면서 부담을 느꼈어요.'],
  'friends-exclusion': ['나만 빠진 것처럼 느껴지면 서운할 수 있어요.', '그 일을 알게 된 뒤 어떤 부분이 마음에 남았어요?', '친구들과 있었던 일이 마음에 남았어요.'],
  'friends-messages': ['답장을 기다리는 일이 계속 신경 쓰이는군요.', '기다리는 동안 어떤 생각이 가장 많이 들었어요?', '친구의 답장을 기다리며 여러 생각이 들었어요.'],
  'friends-distance': ['친구와 거리가 생긴 일이 마음에 남아 있군요.', '친구를 떠올리면 어떤 순간이 생각나요?', '친구와 멀어진 일이 마음에 남았어요.'],
  'family-comparison': ['비교하는 말이 마음에 오래 남을 수 있어요.', '그 말을 듣고 마음에 남은 부분이 있어요?', '비교하는 말을 듣고 마음이 불편했어요.'],
  'family-boundaries': ['내 공간이나 생각을 존중받고 싶은 마음은 자연스러워요.', '지금은 어떤 거리가 조금 더 편할 것 같아요?', '내가 편하게 느끼는 거리나 시간이 필요했어요.'],
  'family-argument': ['가족과 말다툼한 뒤에는 마음이 바로 가라앉지 않을 수 있어요.', '대화가 끝난 뒤 어떤 마음이 남았어요?', '가족과 나눈 말이 마음에 남았어요.'],
  'feelings-noise': ['주변의 소리가 계속 신경 쓰이는군요.', '어떤 때에 특히 소리가 버겁게 느껴져요?', '주변 소리가 유난히 버겁게 느껴졌어요.'],
  'feelings-energy': ['몸을 움직이는 일도 버겁게 느껴지는 때가 있어요.', '몸이 무거운 것과 마음이 무거운 것 중 어느 쪽에 가까워요?', '몸이나 마음에 기운이 부족하게 느껴졌어요.'],
  'feelings-sleep': ['누운 뒤에도 생각이 이어지는군요.', '잠자리에 들면 자주 떠오르는 생각이 있어요?', '잠들기 전에 생각이 많아졌어요.'],
  'school-focus': ['읽는 데 집중하기 어려운 때가 있군요.', '읽다가 어느 때에 가장 다른 생각이 들어요?', '읽거나 공부할 때 집중하기 어려웠어요.'],
  'friends-pressure': ['친구들과 같이 있을 때 하고 싶지 않은 걸 말하기 어려울 수 있어요.', '그 상황에서 어느 쪽이 조금 더 편하게 느껴져요?', '친구들 앞에서 내 선택을 말하기 어려웠어요.'],
  'family-unheard': ['가족에게 내 말을 끝까지 전하기가 어려울 수 있어요.', '아직 못 한 말 중에서 마음에 남는 말이 있어요?', '가족에게 하고 싶은 말을 전하기 어려웠어요.'],
  'feelings-lonely': ['같이 있고 싶은 날 혼자 있으면 허전할 수 있어요.', '오늘 어떤 때에 가장 혼자인 것 같았어요?', '혼자 있는 시간이 외롭게 느껴졌어요.'],
};

const emotions = [
  ['nervous', /긴장|떨려|떨렸|떨릴|불안/, '마음이 긴장되는군요.', '긴장이 느껴졌어요.'],
  ['upset', /서운|속상/, '그 일로 마음이 상했군요.', '속상한 마음이 들었어요.'],
  ['frustrated', /답답|막막/, '어디서부터 생각해야 할지 답답할 수 있어요.', '답답한 마음이 들었어요.'],
  ['tired', /피곤|지쳤|지쳐|버겁/, '많이 지치고 버겁게 느껴지는군요.', '지친 느낌이 들었어요.'],
  ['angry', /화가\s*나|화나|짜증/, '화가 나는 마음도 말해도 괜찮아요.', '화가 나는 마음이 들었어요.'],
  ['relieved', /조금\s*(?:나아|편해|괜찮아)|안심/, '조금 편해진 느낌이 드는군요.', '조금 편해지는 느낌이 있었어요.'],
];
const topicDrafts = {
  school: '학교나 공부에 관해 마음에 남은 일이 있었어요.',
  friends: '친구와의 관계에서 마음에 걸리는 일이 있었어요.',
  family: '가족과 관련된 이야기가 마음에 남았어요.',
  feelings: '어떤 마음인지 천천히 살펴보고 싶었어요.',
};
const partial = /모르겠|말하고\s*싶지\s*않|더\s*얘기하고\s*싶지/;

export function replyToConversation({ text, topic, context, previous }) {
  const situation = situations[context.contextTag];
  const [emotion, , feelingText, feelingDraft] = emotions.find(([, pattern]) => pattern.test(text ?? '')) ?? [];
  const priorEmotion = previous?.context.topicId === context.topicId &&
    emotions.find(([id]) => id === previous?.emotion);
  const newSituation = situation && context.contextTag !== previous?.context.contextTag;
  const decliningContact = context.contextTag === 'friends-messages' &&
    /(?:톡|연락|답장|보내).{0,14}싶(?:지(?:는)?|진)\s*않/.test(text ?? '');
  const drawingWish = context.contextTag === 'feelings-lonely' &&
    /(?:같이|함께|랑|와).{0,16}그림.{0,17}(?:그리(?:고|면)\s*싶|그려\s*보면\s*좋)/.test(text ?? '') &&
    !/싶(?:지(?:는)?|진)\s*않|싫/.test(text ?? '');
  const reply = drawingWish ? '같이 그림을 그리고 싶은 마음이 있었군요.' :
    decliningContact ? '지금은 먼저 연락을 보내고 싶지 않군요.' :
    partial.test(text ?? '') ? '지금 다 설명하지 않아도 괜찮아요.' :
    feelingText ?? (newSituation ? situation[0] : priorEmotion?.[2] ?? situation?.[0] ?? topic?.empathy ?? template);
  const question = partial.test(text ?? '') || (previous?.turn ?? 0) >= 2 ? null :
    newSituation ? situation[1] : previous ? '그중에서 지금 더 이야기하고 싶은 부분이 있어요?' :
      topic ? '어떤 일이 마음에 남았는지 이야기해 볼래요?' : '요즘 마음에 가장 남아 있는 일이 있어요?';
  const situationDraft = situation?.[2] ?? topicDrafts[topic?.id];
  const emotionDraft = feelingDraft ?? priorEmotion?.[3];
  return {
    reply, question,
    emotion: emotion ?? priorEmotion?.[0] ?? null,
    draft: [situationDraft, emotionDraft].filter(Boolean).join(' '),
  };
}
