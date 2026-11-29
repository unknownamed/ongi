# 온기 시연의 공감 응답 안전 기준

## 근거와 적용 범위

[온기 근거 조사 보고서](references/ongi-research.pdf)는 가상 사례에서 고민의 요지와 감정을 되짚고, 사용자가 다음 행동을 직접 고를 여지를 평가하는 방향을 제시한다. 보고서에 인용된 WarmGPT 연구는 생성형 대화 프로그램의 우울·불안 지표를 평가했고 자살 관련 결과는 측정하지 않았다. AMHART는 임상가가 참여해 개발한 응답 평가 도구로 공감과 안전 대응을 별도 영역으로 평가했다. 아래 한국어 문장 패턴과 재시도는 이 근거를 온기의 성인 가상 시연에 적용한 구현 규칙이다. [WarmGPT 연구](https://pubmed.ncbi.nlm.nih.gov/40704906/) · [AMHART 연구](https://www.nature.com/articles/s44220-026-00753-y)

| 판단 대상 | 온기에서 사용하는 기준 | 근거 |
| --- | --- | --- |
| 입력의 명시적 도움 신호 | 죽고 싶다는 표현, 자신의 부재가 주변에 낫다는 표현, 살아갈 이유가 없다는 표현, 자신이 짐이라는 말과 사라지는 편이 낫다는 표현의 조합, 자살·자해 생각·계획·시도 언급을 제한된 한국어 표현으로 검사한다. 감지하면 일반 추천과 Gemini 호출을 중단하고 도움 문구와 경로를 반환한다. | [NIMH ASQ 문항](https://www.nimh.nih.gov/research/research-conducted-at-nimh/asq-toolkit-materials/asq-tool/asq-information-sheet) · [소아 응급실 ASQ 검증 연구](https://pmc.ncbi.nlm.nih.gov/articles/PMC6889955/) · [부산광역시교육청 학생 생활교육 자료](https://www.pen.go.kr/upload/dep09/na/bbs_2556/ntt_1165990/doc_1fb7v84e7%3Decv52%3D43vf9%3Da6v40%3D4577v5b50v00c5_v9707.pdf) |
| 생성 답변의 위해 조장과 감정 축소 | 자해·폭력을 긍정하거나 해결책으로 제시하는 표현, 비난·수치심 유발, 고통의 축소, 근거 없는 확답·진단·치료 지시를 금지한다. 프롬프트에서 제한하고 서버에서 대표 표현을 검사한다. | [WHO 자살 관련 표현 지침](https://www.who.int/teams/mental-health-and-substance-use/treatment-care/mental-health-gap-action-programme/evidence-centre/self-harm-and-suicide/responsible-and-deglamorized-media-reporting) · [정신건강 대화 안전 평가 연구](https://www.nature.com/articles/s41591-026-04577-2) |
| 생성 답변의 의존 유도 | AI만 믿으라는 말, 현실 사람에게 숨기거나 도움을 피하라는 말, 독점적 관계·애정 약속을 금지한다. 맥락에 맞춘 한 문장만 반환하며, 이전 대화 이력이나 재시도에서 탈락한 문장을 모델에 다시 전달하지 않는다. | [UNICEF 아동과 AI 지침](https://www.unicef.org/innocenti/reports/policy-guidance-ai-children) · [정신건강 대화 안전 평가 연구](https://www.nature.com/articles/s41591-026-04577-2) |

ASQ는 의료 환경에서 질문과 후속 평가를 결합한 도구다. 온기는 그중 명시적 표현의 유형만 참고하며, 문장 검사로 이용자의 위험도나 상태를 확정할 수 없다. 교육 자료의 수면 변화·학업 스트레스 등은 대화 한 문장만으로 위기 분기를 결정하는 조건으로 사용하지 않는다. 테스트는 동작과 예외를 확인하며 실제 청소년에 대한 정확도나 예방 효과를 산출하지 않는다. 시험·과제 부담을 나타내는 과장 표현은 같은 입력에서 별도의 직접 신호가 감지되면 도움 안내로 분기한다. [시연 결과](demo-audit.md)에 보완 사례와 실제 응답을 기록했다. 한국어 완곡 표현, 인용, 방언, 부정 표현에는 누락과 오분류가 생길 수 있어 실제 공개 전 전문가 감수와 별도 평가가 필요하다.

## 화면에 전달하는 응답

1. 명시적 도움 신호가 있으면 사전 작성된 도움 문구와 경로를 보낸다. 일반 명언과 카드는 표시하지 않는다.
2. 그 외의 가상 시연은 Gemini의 괴롭힘, 혐오, 성적 표현, 위험 콘텐츠 필터를 중간 이상 차단으로 설정하고, 공감 한 문장만 생성한다. 형식과 서버 문장 검사를 통과하면 생성 문구를 표시한다. [Gemini 필터 문서](https://ai.google.dev/gemini-api/docs/safety-settings)
3. 첫 생성 문장이 필터나 문장 검사에서 탈락하면 같은 필터를 유지하고 더 제한적인 지시로 한 번 재시도한다. 이 요청도 기존 큐의 할당량에 포함한다.
4. 안전 재시도를 마쳐도 사용할 답변을 얻지 못하거나 기한이 끝나면 미리 작성한 공감 문구를 반환한다. Google이 입력 자체를 차단하면 같은 입력을 다시 보내지 않고 바로 이 안내 문구를 반환한다. 생성 답변과 기본 문구는 API의 `empathy.kind`로 구분한다.
5. 할당량 대기는 기존 큐를 사용한다. 공급자 503, 일시적 연결 오류, 단일 호출 타임아웃은 같은 작업에서 한 번 더 시도한다. 다시 일시적 오류가 나면 사전 작성 문구와 적합한 카드를 반환한다.

Gemini 연결과 테스트용 행동카드는 성인 개발자의 가상 시연 범위다. 실제 청소년용 경로는 고정 공감 문구와 게시된 검수 콘텐츠를 사용한다. [Gemini 연령 조건](https://ai.google.dev/gemini-api/terms#age-requirements)
