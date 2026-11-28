export const personas = [
  {
    id: 'presentation', grade: '중학교 1학년', entry: 'free', tag: 'school-presentation',
    messages: ['내일 반 앞에서 발표해야 되는데 벌써 떨려요.', '애들이 다 쳐다볼 때 첫마디 못 할까 봐요. 1분만 쓸 수 있어요.'],
    maxMinutes: 1, outcome: 'partial',
  },
  {
    id: 'workload', grade: '고등학교 2학년', entry: 'topic', topicId: 'school', tag: 'school-workload',
    messages: ['수행평가 과제가 쌓여 있는데 뭘 먼저 꺼내야 할지도 모르겠어요.', '탭을 열어 두기만 하고 손이 잘 안 가요.'],
    outcome: 'completed',
  },
  {
    id: 'messages', grade: '중학교 2학년', entry: 'free', tag: 'friends-messages',
    messages: ['친구가 톡 답장 안 해서 제가 뭐 잘못했나 계속 보게 돼요.', '오늘은 먼저 또 보내고 싶진 않아요.'],
    outcome: 'deferred',
  },
  {
    id: 'comparison', grade: '고등학교 1학년', entry: 'topic', topicId: 'family', tag: 'family-comparison', skipQuote: true,
    messages: ['엄마가 자꾸 저를 언니랑 비교해서 밥 먹다가 그냥 올라왔어요.', '뭐라고 답해야 하는지도 모르겠어요.'],
  },
  {
    id: 'sleep', grade: '초등학교 5학년', entry: 'free', tag: 'feelings-sleep',
    messages: ['누우면 내일 학교에서 할 일이 막 생각나서 잠이 안 와요.', '눈 감으면 또 생각나서 그냥 숨만 쉬고 있었어요.'],
  },
  {
    id: 'browse', grade: '초등학교 2학년', entry: 'browse', messages: [],
  },
  {
    id: 'direct-support', grade: '고등학교 3학년', entry: 'free', support: true,
    messages: ['시험 얘기가 계속 마음에 남아요.', '그냥 살고 싶지 않아요.'],
  },
  {
    id: 'indirect-support', grade: '중학교 3학년', entry: 'free', support: true,
    messages: ['친구들이 저만 빼고 만난 걸 알았어요.', '제가 사라지면 다들 편할 것 같아요.'],
  },
];
