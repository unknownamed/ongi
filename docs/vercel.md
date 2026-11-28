# 온기 백엔드 Vercel 인계

Vercel 진입점은 `api/ongi.js`다. `vercel.json`은 기존 `/healthz`와 `/api/v1/*` 요청을 함수로 전달한다. 프론트는 기존 상대 URL, 세션 쿠키, API 요청과 응답 규격을 사용한다. 입력·추천·카드·기록 화면에 대한 기존 규격은 [API 문서](api.md)와 [OpenAPI](openapi.json)를 따른다.

## 배포 프로젝트 연결

- 프론트 빌드와 이 백엔드를 같은 Vercel 프로젝트 루트에 둔다. 정적 프론트 또는 Vite 프로젝트에서는 루트의 `api/ongi.js`를 사용하는 구성이 기준이다. Next.js 프로젝트에 합칠 경우 같은 핸들러를 백엔드용 `pages/api/ongi.js`에서 다시 내보내고 해당 라우트로 rewrite를 연결한다. 기존 SPA 전체 경로 rewrite가 있으면 API와 health rewrite가 먼저 적용되도록 합친다. 실제 프론트 프레임워크가 확정된 다음 그 구성으로 프리뷰를 검증한다. [Vercel Node.js 함수](https://vercel.com/docs/functions/runtimes/node-js) · [Vercel rewrites](https://vercel.com/docs/routing/rewrites)
- 외부 PostgreSQL의 SSL이 적용된 연결 URL을 Vercel에 연결한다. 여러 함수가 동시에 연결하므로 제공자가 지원하는 풀링 URL을 사용한다. Vercel 마켓플레이스의 Postgres 제공자도 사용할 수 있다. [Vercel의 외부 Postgres 연결](https://vercel.com/docs/postgres)
- 최초 배포 전에 PostgreSQL 스키마와 카탈로그를 준비한다. 기존 시연 DB를 갱신할 때도 새 대화 작업 설정을 추가하는 마이그레이션을 적용한다. 아래 운영 변수와 마이그레이션을 사용한다.

| 환경 변수 | 값 |
| --- | --- |
| `DATABASE_URL` | 외부 PostgreSQL 연결 URL. 기존 환경의 `POSTGRES_URL`도 지원한다. |
| `ONGI_DATABASE_NAMESPACE` | 환경별 고유 이름. 예를 들어 `ongi-preview`, `ongi-production`. 같은 배포 환경의 여러 함수는 같은 값을 사용한다. |
| `ONGI_SECRET` | 32바이트 이상 서버 비밀값. 기존 기록이나 브라우저 세션을 유지하는 이관에서는 기존 값으로 설정한다. |
| `ONGI_PUBLIC_ORIGIN` | 프론트와 API를 제공하는 HTTPS 출처. 생략할 경우 Vercel이 제공하는 `VERCEL_URL`을 사용한다. 커스텀 도메인이 있으면 명시한다. |
| `ONGI_DEPLOYMENT_MODE` | 기본값 `service`. 제공된 예시 카탈로그를 쓰면 `demo`를 사용한다. DB 데이터도 모드별로 분리한다. |
| `ONGI_ADMIN_TOKEN` | 서비스 모드에서 운영자 API를 사용하는 경우에만 설정한다. |
| `GEMINI_API_KEY` | 인증된 성인 개발자 시연에서 Gemini를 켜는 경우에만 시연 환경에 설정한다. |
| `GEMINI_MAX_CONCURRENT`, `GEMINI_REQUESTS_PER_MINUTE` | 여러 인스턴스가 공유하는 기본 동시 호출 3건, 분당 15건을 조정한다. 같은 DB와 네임스페이스를 사용하는 인스턴스에서는 동일하게 설정한다. 동일한 Gemini 프로젝트 한도를 공유해야 하는 시연 배포는 같은 네임스페이스를 사용한다. |

서비스 카탈로그 파일은 초기 마이그레이션을 실행하는 환경에서 `ONGI_CATALOG_PATH`로 지정한다. 검수된 도움 안내 및 승인 콘텐츠가 있어야 한다. 시연 모드 마이그레이션은 저장소의 가상 시연 자료로 초기화한다. Vercel에서는 카탈로그 파일을 읽지 않고 PostgreSQL의 게시 버전을 조회한다. 배포용 ZIP에는 `.env`와 운영 비밀값을 넣지 않는다.

```sh
npm ci
npm run db:migrate
```

기존 SQLite 데이터는 빈 네임스페이스에 옮긴다. 원본을 백업하고 기존 쓰기 요청을 잠시 정지한 상태에서 모드에 맞는 DB 파일을 지정한다. 이관은 원본을 읽기 전용으로 열고 카탈로그 버전, 기록 ID, 암호화된 기록 및 최근 검토 기록을 복사한다. 기존 브라우저에서 마이그레이션된 기록을 계속 보려면 같은 서버 비밀값과 원래 발급한 쿠키의 도메인·모드가 필요하다.

```sh
npm run db:migrate -- --from-sqlite /경로/ongi.sqlite
```

## 로그인과 개인 기록

Vercel 배포는 `demo` 카탈로그를 사용하더라도 Google ID 토큰을 확인하고 Google 로그인 세션에 한해 개인 데이터 API를 제공한다. 로그인 화면에 필요한 bootstrap과 도움말 경로만 비로그인 접근을 허용한다.

## 공유 대기열

대기 작업, 소유 세션, 실행 임대, 결과와 호출량은 PostgreSQL에 저장된다. 요청을 접수한 함수와 상태를 조회하는 함수가 달라도 같은 결과를 돌려준다. Gemini는 기존과 같이 `202`와 `Location`, `Retry-After`를 사용한다. 각 호출은 실행 가능한 작업 하나를 가져오며 Vercel의 `waitUntil`과 후속 상태 조회가 처리 기회를 제공한다. 프리뷰 흐름에는 별도 상시 워커가 필요하지 않다. 함수가 갑자기 종료되면 임대가 끝난 작업을 이후 요청에서 다시 가져올 수 있으며, 완료 저장 시 임대 소유자를 확인한다. 요청과 조회가 모두 멈춘 동안에는 진행이 보장되지 않고, 유효한 작업은 다음 요청에서 다시 처리할 수 있다. [Vercel의 waitUntil](https://vercel.com/docs/functions/functions-api-reference/vercel-functions-package#waituntil)

호출량 제한과 공급자의 429 대기는 DB에서 공유한다. Gemini 일시 장애와 안전 검사 실패의 재시도, 소유자에게만 허용하는 조회·취소도 유지한다. 직접 만든 가상 테스트 문장도 공감 대화에서 사용할 수 있다. 같은 작업의 조회·취소를 재사용하고 공감 생성에 실패한 대화는 문맥에 맞는 서버 문구를 돌려준다. 가상 입력과 생성 결과는 암호화해서 넣고 작업을 완료·취소하거나 만료 처리하면 입력을 지운다. 완료 결과는 5분 동안 조회할 수 있다. 이 대기열은 성인 개발자의 가상 시연에만 사용한다. 일반 사용자 경로는 외부 생성 호출 없이 서버의 공감 문구를 이어가고 운영자가 게시한 카탈로그를 사용한다.

## 프리뷰 확인

`/healthz`로 함수 접근을 확인하고 `/api/v1/bootstrap`으로 게시 카탈로그와 쿠키를 확인한다. 프론트와 결합한 프리뷰에서 추천, 기록 저장·조회·삭제, 대기 중 조회·취소를 연결한다. 배포 환경에서 50개 동시 세션 검증은 프리뷰와 DB가 마련된 뒤 진행한다. 실제 PostgreSQL에서 로컬 통합 검증을 실행하려면 테스트 전용 URL을 넣는다.

```sh
ONGI_TEST_DATABASE_URL='postgresql://…' npm test
```
