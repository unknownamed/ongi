# 온기 PC 웹 API v1

화면 연동 순서와 화면 상태 처리는 [프론트 작업자 인계](frontend-handoff.md)를 따른다.

PC Figma의 홈, 고민 입력, 주제 선택, 공감과 한 문장, 행동카드, 행동 시도, 선택 기록, 도움 안내의 통신 규격이다. 기계 판독용 정의는 [OpenAPI](openapi.json)에 있다. 외부 DB·공유 대기열을 쓰는 배포는 [Vercel 인계](vercel.md)를 따른다. [시연 결과와 Vercel 인계 검토](demo-audit.md)에서 PC 화면별 통합 상태를 확인할 수 있다.

| 화면 | 요청 | 프론트 처리 |
| --- | --- | --- |
| 홈·주제 선택 | `GET /api/v1/bootstrap` | 주제와 입력 제한을 가져온다. 이 응답에서 익명 세션 쿠키가 발급된다. |
| 고민 적기 | `POST /api/v1/recommendations` | `mode: "text"`와 입력을 보내고 응답을 기다리는 동안 대기 화면을 표시한다. |
| 주제 고르기 | 같은 요청 | `mode: "topic"`과 `topicId`를 보낸다. |
| 고민 없이 보기 | 같은 요청 | `mode: "browse"`만 보낸다. |
| 가상 사례로 Gemini 체험 | 같은 요청 | 시연 모드에서만 `mode: "demo"`, `synthetic: true`와 `scenarioId` 또는 `syntheticText` 하나를 보낸다. |
| 다른 카드 보기 | 같은 요청 | `mode: "reroll"`과 직전 `recommendationToken`을 보낸다. 같은 카탈로그 버전의 추천에서 이미 본 카드는 제외된다. 조건을 만족하는 새 카드 세 장이 없으면 `no_cards`를 반환한다. |
| 행동카드 상세 | `GET /api/v1/cards/{cardId}` | 방법, 예상 소요 시간, 장소, 대안, 중단 안내를 보여준다. 시작과 중단은 화면 상태로 처리한다. |
| 카드 선택 | `POST /api/v1/selections` | 선택한 카드 ID와 추천 토큰을 보낸다. 익명 추천 검토 기록만 갱신한다. |
| 선택 기록 | `POST /api/v1/records` | 사용자가 기록하기를 눌렀을 때만 보낸다. |
| 내 기록 | `GET /api/v1/records` | 최신순으로 표시한다. `items: []`이면 빈 화면을 표시한다. |
| 기록 상세·삭제 | `GET /api/v1/records/{recordId}`, `DELETE /api/v1/records/{recordId}` | 삭제를 확인한 뒤 요청한다. |
| 기록 요약 | `GET /api/v1/records/summary?period=week` | 같은 세션의 저장 기록을 한국 시간 기준으로 요약한다. |
| 도움 안내 | `GET /api/v1/help` | 상단 도움 버튼과 `support` 결과에서 동일한 도움 페이지로 연결한다. |

## 여러 턴 대화

PC 대화 화면은 `POST /api/v1/conversation`을 사용한다. 기존 `/recommendations`의 한 번에 추천받는 요청도 그대로 사용할 수 있다.

| 동작 | 요청 | 결과 |
| --- | --- | --- |
| 주제로 시작 | `{"action":"topic","topicId":"friends"}` | 첫 공감과 이어갈 질문 |
| 바로 말하기 | `{"action":"message","text":"내일 발표인데 떨려요."}` | 첫 공감과 대화 토큰 |
| 대화 이어가기 | `action: "message"`, 새 `text`, 직전 `conversationToken` | 앞선 상황과 조건을 이어받은 공감, 선택적 질문, 새 토큰 |
| 마음 정리 | `action: "reflect"`, 토큰 | 사용자가 수정할 수 있는 `state: "reflection"`의 초안 `draft` |
| 행동카드 보기 | `action: "recommend"`, 토큰 | 기존 `ready`, `no_cards` 형식의 카드·인용문 결과 |
| 고민 없이 둘러보기 | `/recommendations`에서 `mode: "browse"` | 대화 없이 공통 카드 |

`state: "message"`에서는 `reply.text`를 대화에 추가하고 `question`이 있으면 추가로 표시한다. 주제·상황·감정·카드 조건은 현재 익명 세션의 30분 유효 토큰으로 이어간다. 일반 경로에서는 대화 원문과 초안을 서버의 대화 기록으로 저장하지 않는다. 배포 시연의 가상 원문은 공감 생성 작업을 진행하는 동안 PostgreSQL 대기열에 암호화되어 있다가 작업 완료·취소·만료 때 지워진다. 초안을 직접 고쳐 기록할 경우 기존 기록 API에 명시적으로 제출한다. 종료할 때 브라우저 메모리에서 대화와 토큰을 지운다. 위험 신호가 감지된 응답은 `support`다. 도움 화면으로 바꾸고 이전 토큰과 추천 화면을 정리한다.

성인 개발자용 보호 시연에서 자유롭게 작성한 가상 테스트 메시지를 Gemini에 보내려면 `action: "message"`에 `synthetic: true`를 넣는다. 현재 가상 문장과 앞선 상황을 담은 짧은 초안으로 공감 문구를 생성한다. 이전 메시지 원문, 카드, 인용문, 세션 정보는 보내지 않는다. `202`의 `statusPath`를 기존 작업 조회·취소 API에서 사용한다. 공감 응답에서 바람·걱정·거절을 사실이나 반대 의사로 바꾸는 일부 패턴을 검사한다. 검사에 걸리면 다시 시도하고 필요하면 서버 문구로 답한다. 명시적인 시간 조건만 보낸 메시지는 서버에서 확인한다. 대화 작업은 최대 12초를 배정하며 대기열이 가득 차거나 공급자가 계속 실패하면 서버 공감 문구를 표시한다. 일반 경로는 외부 생성 요청 없이 대화를 처리한다.

## 추천 상태

일반 추천은 동기 JSON 요청이다. POST 응답을 기다리는 동안 대기 상태를 표시하고, HTTP 200의 `state`로 화면을 결정한다. Gemini 시연에서는 HTTP 202를 받을 수 있다.

- `ready`에는 유형이 다른 카드 세 장과 `recommendationToken`이 있다. `empathy` 또는 `quote`가 `null`이면 해당 영역을 감춘다. `quote`가 있는 경우 `sourceLabel`과 `sourceUrl`을 함께 표시한다.
- `no_cards`는 유형이 다른 적합한 카드 세 장을 구성할 수 없는 상태다. 반환된 안내와 함께 주제 변경 또는 종료를 표시한다. 고민·주제·Gemini 시연 경로에서는 카드가 없어도 `empathy`와 조회 가능한 `quote`가 함께 올 수 있다.
- `support`는 일반 추천을 중단하고 도움 화면을 열라는 신호다. `message`를 먼저 표시하고 `helpPath`를 연결한다. 안내를 진단이나 위기 확정으로 표시하지 않는다. 일반 추천 카드, 공감과 명언은 생략한다.
- 네트워크 오류나 `503`에서는 입력을 메모리에 유지하고 다시 시도할 수 있게 한다. 성공, 도움 분기, 종료 시 입력 화면 상태를 지운다. 요청을 연속 제출하지 않고 취소 시 진행 중인 요청을 취소하거나 늦게 돌아온 응답을 무시한다.

서버는 고민 원문을 기록하지 않는다. 일반 사용자 경로의 고민 원문은 서버 내부에서만 처리한다. 일반 사용자 경로는 `kind: "template"`을 반환하고 프론트에서는 ‘온기의 공감’으로 표시한다. 성인 개발자용 로컬 또는 보호된 배포 시연에서만 가상 입력을 Gemini로 보내며, 생성된 공감 문구에는 `kind: "generated"`를 표시한다. Gemini는 `empathy` 한 문장만 생성한다. `quote`는 주제별 명언 테이블에서, `cards`는 주제·시간·장소·난이도 조건에 맞는 행동카드 테이블에서 별도로 조회한다. 세부 상황이 식별되면 인용문의 `contextTags`가 맞는 후보만 고른다. 여러 고민이 섞이거나 해당 상황의 후보가 없으면 `quote: null`로 반환하고 카드 흐름을 이어간다. 현재 Google Gemini Developer API는 18세 미만 대상 서비스에 적용하지 않는다. [공식 약관](https://ai.google.dev/gemini-api/terms)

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

`outcome`은 `completed`, `partial`, `deferred` 중 하나다. 회고를 함께 보내면 회고도 저장되므로 저장 안내에 표시한다. 회고를 생략하면 결과만 기록한다. 카드 선택 요청만으로 내 기록이 생성되지 않는다. 같은 저장을 재시도할 때는 같은 `requestId`를 재사용한다. 기존 요청 ID에 다른 값을 보내면 `409`가 반환된다. 추천 토큰은 2시간 동안 유효하며 현재 익명 세션에 묶인다. 기록은 현재 브라우저의 세션 쿠키로 조회되고 여러 기기에서 공유되지 않는다.

추천 모드 `text`, `topic`, `browse`는 선택적으로 `constraints`를 받는다. `maxMinutes`(0~999), `indoorsOnly`, `easyOnly`로 후보를 제한한다. 원문에서 확인한 조건과 요청 조건을 함께 적용하고 다시 추천할 때도 유지한다. 입력에서 쉬고 싶다는 의사를 확인하면 휴식, 감각 전환, 관심사, 마음 알아차리기 범위의 카드로 제한한다. 기록 요약은 `day`, `week`, `month`, `quarter`, `year`를 지원한다. `date=YYYY-MM-DD`를 생략하면 한국 현지 날짜다. 주의 시작은 월요일이며 빈 버킷은 생략한다. 카운트는 완료·일부 시도·보류를 각각 반환한다.

프론트는 배포 시 같은 출처의 `/api/v1`을 호출한다. 개발 중 프론트 서버에서는 `/api`를 백엔드로 프록시한다. 날짜는 UTC ISO 8601로 받고 화면의 지역 시간으로 표시한다. 응답 오류 형식은 `{"error":{"code":"INVALID_INPUT","message":"..."}}`다.

## Gemini 프로토타입 시연

프로젝트 루트의 Git 제외 파일 `.env`에 `GEMINI_API_KEY=...`를 넣고 `env -u GEMINI_API_KEY npm run dev:gemini`로 실행한다. 이미 셸 환경변수로 받은 키를 사용한다면 `npm run dev:gemini`만 실행하면 된다. 기본 모델은 `gemini-3.5-flash-lite`이며 `GEMINI_MODEL`로 바꿀 수 있다. API는 `127.0.0.1`에만 바인딩되고, 공개 서비스 모드에서는 이 시연 경로를 제공하지 않는다.

```json
{ "mode": "demo", "synthetic": true, "scenarioId": "school-focus" }
```

기본 네 사례의 입력, 문구 출처와 행동카드 선택 예시는 [온기 PC 가상 시연](demo.md)에서 확인한다. `bootstrap.demo.scenarios`는 각 사례의 표시용 페르소나와 시연에서 고를 카드 ID를 함께 보낸다. 이 메타데이터는 Gemini로 전송하지 않는다.

가상 문장을 직접 써서 체험하려면 `scenarioId` 자리에 `syntheticText`를 보낸다. `bootstrap.demo.geminiEnabled`가 참일 때 가상 데이터 전용임을 표시한다. 명시적인 지원 요청은 생성하기 전에 도움 화면으로 분기한다. 판단 기준의 근거, 차단 후 응답, 연구의 적용 범위는 [공감 응답 안전 기준](empathy-safety.md)에 정리했다.

- 생성 문장이 안전 검사를 통과하면 HTTP 200과 `empathy.kind: "generated"`를 반환한다. 생성 문장이 탈락하면 한 번 더 시도한다. 이후에도 표시가 어려우면 검수용 고정 공감 문구를 `kind: "template"`로 반환한다. 입력 자체가 제공자에서 차단되면 재전송 없이 고정 공감 문구를 반환한다. 짧은 대기 시간 안에 생성되지 않으면 HTTP 202, `state: "pending"`, `statusPath`, `retryAfterSeconds`를 반환한다.
- 프론트는 같은 세션에서 `GET statusPath`를 호출한다. 202면 안내된 시간 뒤 다시 조회하고 200이면 공감 문구와 카드를 한 번에 표시한다. 대기 중 사용자가 종료하면 `DELETE statusPath`로 취소한다. 큐가 가득 차면 HTTP 429를 반환한다. 일시적인 Gemini 503·타임아웃·연결 오류는 같은 작업에서 한 번 더 자동 시도하며, 계속 실패하면 사전 작성 공감 문구와 적합한 카드를 반환한다. 할당량 대기 기한을 넘기거나 설정 오류 등으로 생성할 수 없으면 HTTP 503으로 안내한다.
- 로컬 시연의 대기 데이터는 프로세스 메모리에 있다. Vercel 시연의 대기 작업과 결과는 PostgreSQL에서 공유한다. 가상 원문은 완료·실패·취소 시 대기 객체에서 제거한다. 완료된 결과는 완료 시점부터 5분 동안 같은 브라우저에서 조회할 수 있다. 공개 서비스용 경로는 시연 큐를 사용하지 않는다.

## 동시 사용과 Gemini 한도

기본 동시 호출은 3건, 분당 호출은 15건, 실행 중과 대기를 합친 큐 용량은 50건이다. 최초 응답에서 최대 850ms를 기다린 뒤 대기 상태를 반환한다. 큐의 전체 기한은 5분이고 Gemini 단일 호출 제한 시간은 최대 4초다. Google이 429를 반환할 경우 `Retry-After` 또는 기본 60초를 적용해 남은 기한 안에서 다시 호출한다.

`GEMINI_MAX_CONCURRENT`, `GEMINI_REQUESTS_PER_MINUTE`, `GEMINI_QUEUE_SIZE`, `GEMINI_INLINE_MS`, `GEMINI_QUEUE_DEADLINE_MS`로 조정한다. 15 RPM 그대로 빈 큐에 50건이 한꺼번에 들어오면 마지막 묶음은 빨라도 약 3분 뒤 시작한다. 큐의 수용량과 사용자에게 보장 가능한 응답 시간은 별개이며, 실제 동시 사용 계획에 맞춰 [Google AI Studio의 프로젝트 한도](https://aistudio.google.com/rate-limit)와 배포 환경을 확인한다. 로컬 시연의 메모리 큐는 단일 프로세스에서 운영한다. Vercel 시연은 PostgreSQL의 공유 큐에서 호출량을 조정한다. 테스트는 모의 Gemini로 50개 세션이 생성 응답을 받고 각자 기록을 저장·조회하는 흐름을 검증한다.

## 운영자 API

서비스 모드에서 `ONGI_ADMIN_TOKEN`을 환경 변수로 설정하고 `Authorization: Bearer <토큰>`을 보낸다. 32바이트 이상 무작위 값의 base64url 표현을 사용한다. 운영 토큰은 사용자용 프론트에 넣거나 공개하지 않는다. 운영 라우트는 내부 백엔드 또는 운영 접근으로 제한한다.

| 요청 | 용도 |
| --- | --- |
| `GET /api/v1/admin/catalog` | 최신 편집본과 버전 번호를 조회한다. |
| `PUT /api/v1/admin/catalog` | 최신 `baseRevision`, `note`, `catalog`, `publish`로 새 버전을 만든다. 초안은 `publish: false`로 저장한다. 여러 수정이 겹치면 먼저 성공한 버전이 우선이고 다른 수정에는 409가 반환된다. |
| `GET /api/v1/admin/catalog/revisions?before=4` | 지정 버전 미만의 최근 50개 수정 이력을 조회한다. |
| `GET /api/v1/admin/catalog/revisions/{revision}` | 해당 버전의 편집 내용을 조회한다. |
| `GET /api/v1/admin/recommendation-audit` | 최근 30일 안의 추천 검토 기록을 최신순 최대 200개 조회한다. |

카탈로그는 `topics`, `cards`, `quotes`, `help`로 구성한다. 카드에는 난이도와 승인 여부를 입력한다. 게시 시 승인된 카드·명언은 HTTPS 출처, 이용 조건, 검토자, 검토일이 필요하다. 도움 안내도 검토 정보를 입력해야 게시할 수 있다. 안내 링크가 있으면 HTTPS 주소를 사용한다. 게시 시 버전과 두 조회 테이블을 함께 갱신한다. 게시된 스냅샷이 공개 화면에 적용되고 미승인 콘텐츠 및 내부 검토 필드는 공개 API에서 제외된다. 검토용 추천 기록에는 주제·명시된 조건·카드 ID·선택 ID·카탈로그 버전을 보관하고 고민 원문, 회고, 사용자 식별자와 세션 정보는 넣지 않는다. 추천 화면에서 처음 고른 카드가 검토 기록에 남으며, 개인 기록은 사용자가 따로 저장할 때만 생성된다.

## 로컬 실행

Node.js 24 이상에서 저장소 루트에서 `npm run dev` 실행 후 `http://127.0.0.1:3000/api/v1/bootstrap`을 연다. 개발 모드는 출처가 있는 인용문 30개, 공통 카드 11개, 주제 카드 16개와 세부 상황 카드 48개를 각각 SQLite 테이블에 등록한다. `npm start`는 `ONGI_CATALOG_PATH`에 지정한 서비스용 카탈로그와 `ONGI_SECRET` 및 HTTPS `ONGI_PUBLIC_ORIGIN` 없이 실행되지 않는다. 로컬 개발은 기본적으로 메모리에 기록을 저장한다. 재시작 후에도 기록을 유지하려면 `ONGI_DB_PATH`와 최소 32바이트의 고정 `ONGI_SECRET`을 설정한다. `npm test`로 HTTP 계약과 저장 경계를 확인한다. 서비스 모드의 카탈로그 파일은 첫 기동 때 초기 게시본으로 등록된다. 이후 게시 내용은 SQLite 수정 이력에서 읽는다. 서비스용 콘텐츠는 운영자 검토와 게시가 필요하다. 기존 DB의 게시 버전은 별도 조회 테이블로 자동 이관되고 기존 시연 DB에는 새 기본 카탈로그가 다음 시연 버전으로 등록된다. 프론트 통신 규격은 PC Figma 화면을 기준으로 한다.
