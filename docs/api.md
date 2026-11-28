# 온기 PC 웹 API v1

PC Figma의 홈, 고민 입력, 주제 선택, 공감과 한 문장, 행동카드, 행동 시도, 선택 기록, 도움 안내의 통신 규격이다. 기계 판독용 정의는 [OpenAPI](openapi.json)에 있다.

| 화면 | 요청 | 프론트 처리 |
| --- | --- | --- |
| 홈·주제 선택 | `GET /api/v1/bootstrap` | 주제와 입력 제한을 가져온다. 이 응답에서 익명 세션 쿠키가 발급된다. |
| 고민 적기 | `POST /api/v1/recommendations` | `mode: "text"`와 입력을 보내고 응답을 기다리는 동안 대기 화면을 표시한다. |
| 주제 고르기 | 같은 요청 | `mode: "topic"`과 `topicId`를 보낸다. |
| 고민 없이 보기 | 같은 요청 | `mode: "browse"`만 보낸다. |
| 가상 사례로 Gemini 체험 | 같은 요청 | 시연 모드에서만 `mode: "demo"`, `synthetic: true`와 `scenarioId` 또는 `syntheticText` 하나를 보낸다. |
| 다른 카드 보기 | 같은 요청 | `mode: "reroll"`과 직전 `recommendationToken`을 보낸다. 직전 세트의 카드는 제외된다. |
| 행동카드 상세 | `GET /api/v1/cards/{cardId}` | 방법, 시간, 장소, 대안, 중단 안내를 보여준다. 시작과 중단은 화면 상태로 처리한다. |
| 선택 기록 | `POST /api/v1/records` | 사용자가 기록하기를 눌렀을 때만 보낸다. |
| 내 기록 | `GET /api/v1/records` | 최신순으로 표시한다. `items: []`이면 빈 화면을 표시한다. |
| 기록 상세·삭제 | `GET /api/v1/records/{recordId}`, `DELETE /api/v1/records/{recordId}` | 삭제를 확인한 뒤 요청한다. |
| 도움 안내 | `GET /api/v1/help` | 상단 도움 버튼과 `support` 결과에서 동일한 도움 페이지로 연결한다. |

## 추천 상태

추천은 동기 JSON 요청이다. POST의 응답을 기다리는 동안 프론트에서 대기 상태를 유지한다. HTTP 200의 `state`로 화면을 결정한다.

- `ready`에는 유형이 다른 카드 세 장과 `recommendationToken`이 있다. `empathy` 또는 `quote`가 `null`이면 해당 영역을 감춘다. `quote`가 있는 경우 `sourceLabel`과 `sourceUrl`을 함께 표시한다.
- `no_cards`는 유형이 다른 적합한 카드 세 장을 구성할 수 없는 상태다. 반환된 안내와 함께 주제 변경 또는 종료를 표시한다.
- `support`는 일반 추천을 중단하고 도움 화면을 열라는 신호다. 진단이나 위기 여부의 확정으로 표시하지 않는다. 카드와 공감·명언은 응답에 없다.
- 네트워크 오류나 `503`에서는 입력을 메모리에 유지하고 다시 시도할 수 있게 한다. 성공, 도움 분기, 종료 시 입력 화면 상태를 지운다. 요청을 연속 제출하지 않고 취소 시 진행 중인 요청을 취소하거나 늦게 돌아온 응답을 무시한다.

서버는 고민 원문을 기록하지 않는다. 일반 사용자 경로의 고민 원문은 서버 내부에서만 처리한다. 일반 사용자 경로는 `kind: "template"`을 반환하고 프론트에서는 ‘온기의 공감’으로 표시한다. 성인 개발자용 로컬 시연에서만 가상 입력을 Gemini로 보내며, 생성된 공감 문구에는 `kind: "generated"`를 표시한다. 모델 제공자를 연동할 경우에도 카드와 인용문은 별도 콘텐츠 목록에서 선택한다. 현재 Google Gemini Developer API는 18세 미만 대상 서비스에 적용하지 않는다. [공식 약관](https://ai.google.dev/gemini-api/terms)

## 예시

```json
{ "mode": "text", "text": "요즘 학교에서 집중하기가 어려워요." }
```

```json
{
  "requestId": "013c49e6-d22e-4796-b141-c72cfa0a835a",
  "cardId": "window",
  "outcome": "partial",
  "reflection": "잠깐 쉬어 봤어요.",
  "recommendationToken": "<추천 응답의 토큰>"
}
```

`outcome`은 `completed`, `partial`, `deferred` 중 하나다. 회고를 함께 보내면 회고도 저장되므로 저장 안내에 표시한다. 회고를 생략하면 결과만 기록한다. 같은 저장을 재시도할 때는 같은 `requestId`를 재사용한다. 기존 요청 ID에 다른 값을 보내면 `409`가 반환된다. 추천 토큰은 2시간 동안 유효하며 현재 익명 세션에 묶인다. 기록은 현재 브라우저의 세션 쿠키로 조회되고 여러 기기에서 공유되지 않는다.

프론트는 배포 시 같은 출처의 `/api/v1`을 호출한다. 개발 중 프론트 서버에서는 `/api`를 백엔드로 프록시한다. 날짜는 UTC ISO 8601로 받고 화면의 지역 시간으로 표시한다. 응답 오류 형식은 `{"error":{"code":"INVALID_INPUT","message":"..."}}`다.

## Gemini 프로토타입 시연

프로젝트 루트의 Git 제외 파일 `.env`에 `GEMINI_API_KEY=...`를 넣고 `env -u GEMINI_API_KEY npm run dev:gemini`로 실행한다. 이미 셸 환경변수로 받은 키를 사용한다면 `npm run dev:gemini`만 실행하면 된다. 기본 모델은 `gemini-3.5-flash-lite`이며 `GEMINI_MODEL`로 바꿀 수 있다. API는 `127.0.0.1`에만 바인딩되고, 공개 서비스 모드에서는 이 시연 경로를 제공하지 않는다.

```json
{ "mode": "demo", "synthetic": true, "scenarioId": "school-focus" }
```

가상 문장을 직접 써서 체험하려면 `scenarioId` 자리에 `syntheticText`를 보낸다. `bootstrap.demo.geminiEnabled`가 참일 때만 노출하고 가상의 내용만 전송된다는 점을 화면에 표시한다. 전송 전에 도움 안내 분기를 검사한다. Gemini 호출이 시간 초과되거나 한도에 도달해도 적합한 카드가 있으면 HTTP 200의 `ready`와 `empathy.kind: "template"`을 반환한다. `503 GEMINI_UNAVAILABLE`는 Gemini 시연이 비활성화된 환경에서 시연 경로를 호출한 경우에 반환한다. 승인된 인용문 데이터가 등록되기 전에는 `quote: null`이다. 시연의 명시적 표현 검사는 임상적으로 검증된 위험 탐지기가 아니다.

## 동시 사용과 Gemini 한도

50개 익명 세션이 추천을 요청하고 기록을 저장·조회하는 흐름을 단일 Node 프로세스에서 테스트한다. 테스트의 Gemini 응답은 모의 응답이다. 실제 프로젝트의 무료 할당량과 호스팅 환경의 수용량은 별도로 측정해야 한다.

시연에서 프로세스당 Gemini 동시 요청은 기본 3건, 분당 요청은 기본 15건으로 제한한다. `GEMINI_MAX_CONCURRENT`와 `GEMINI_REQUESTS_PER_MINUTE`로 조정할 수 있다. 여러 프로세스를 운영할 경우 Google 프로젝트 할당량을 공유한다. 실제 한도는 [Google AI Studio](https://aistudio.google.com/rate-limit)에서 확인한다.

## 로컬 실행

Node.js 24 이상에서 저장소 루트에서 `npm run dev` 실행 후 `http://127.0.0.1:3000/api/v1/bootstrap`을 연다. 개발 모드는 Figma 체험용 카드 데이터를 사용한다. `npm start`는 `ONGI_CATALOG_PATH`에 지정한 서비스용 카탈로그와 `ONGI_SECRET` 및 HTTPS `ONGI_PUBLIC_ORIGIN` 없이 실행되지 않는다. 로컬 개발은 기본적으로 메모리에 기록을 저장한다. 재시작 후에도 기록을 유지하려면 `ONGI_DB_PATH`와 최소 32바이트의 고정 `ONGI_SECRET`을 설정한다. `npm test`로 HTTP 계약과 저장 경계를 확인한다. 현재 프론트 코드가 없는 상태라 PC Figma를 기준으로 규격을 작성했다.
