# 온기 Vercel 배포 인계

이 ZIP에는 PC 프론트엔드, API, npm 잠금 파일, PostgreSQL 스키마와 시연용 초기 데이터, 검증 코드가 들어 있다. 압축을 푼 최상위 폴더가 Vercel 프로젝트 루트다. 배포용 비밀값은 프로젝트 환경변수에 입력한다. 아래 단계는 성인 개발자가 가상 사례로 쓰는 보호 시연을 기준으로 한다.

## 1. 환경변수 준비

| Vercel 환경변수 | 준비할 값 |
| --- | --- |
| `ONGI_DEPLOYMENT_MODE` | 보호된 가상 시연은 `demo` |
| `ONGI_DATABASE_NAMESPACE` | 환경을 구분하는 이름. 예를 들어 `ongi-preview` |
| `DATABASE_URL` | PostgreSQL 제공자가 발급한 SSL·풀링 연결 URL |
| `ONGI_SECRET` | 신규 배포에 사용할 32바이트 이상의 서버 비밀값. 기존 DB의 기록을 이관하는 경우 기존 값을 사용한다. |
| `ONGI_DEMO_ACCESS_TOKEN` | 시연 접근 비밀번호. 32바이트 이상의 무작위 값을 base64url로 만들어 사용한다. 접속 사용자명은 `ongi`다. |
| `ONGI_PUBLIC_ORIGIN` | 브라우저에서 열 고정 HTTPS 출처. 예를 들어 Vercel 프로젝트의 고정 도메인 |
| `GEMINI_API_KEY` | 가상 테스트 데이터로 생성 답변을 사용하려면 기존 Gemini Developer API 키 1개를 설정한다. |
| `ONGI_GOOGLE_CLIENT_ID` | Google 로그인을 켤 경우 웹 애플리케이션용 OAuth 클라이언트 ID를 설정한다. 공개 식별자다. Google Cloud에서 고정 HTTPS 출처와 테스트용 로컬 출처를 승인한다. |

신규 서버 비밀값과 별도의 시연 비밀번호는 아래 명령을 각각 한 번씩 실행해 생성할 수 있다. 두 값은 Vercel 환경변수에서 관리한다.

```sh
node --input-type=module -e "import {randomBytes} from 'node:crypto'; console.log(randomBytes(32).toString('base64url'))"
```

보호된 시연에서는 개발자 시연 시작 버튼을 쓸 수 있다. Google 로그인을 켜면 서버가 Google ID 토큰을 확인하고 서명된 HTTP 전용 세션으로 해당 계정의 기록을 식별한다. 실계정 인증에는 배포 주소가 등록된 Google Cloud 설정이 필요하다. [Google 공식 서버 검증 안내](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token)

## 2. PostgreSQL 초기화

최상위 폴더에서 Node.js 24 이상을 사용한다. `deploy.env.example`을 로컬 `.env`로 복사하고 실제 값을 채우거나 같은 값으로 환경변수를 제공한다. Vercel 프로젝트와 동일한 DB 및 네임스페이스를 지정한다.

```sh
npm ci
npm run db:migrate
```

시연 모드는 행동카드 75개와 인용문 30개를 등록한다. 이미 같은 데이터가 등록된 경우 반복 실행할 수 있다. 공개 서비스 전환에는 운영 콘텐츠 검수본과 별도 환경 설정이 필요하다. [PostgreSQL 상세 인계](vercel.md)

## 3. Vercel에 올리기

압축을 푼 폴더를 Git 프로젝트로 가져오거나, 담당자 권한으로 Vercel CLI를 실행한다. 프레임워크 프리셋은 Other, 프로젝트 루트는 최상위 폴더다. 별도 프론트 빌드가 필요 없는 구성이다. `vercel.json`이 `public`을 정적 출력 폴더로 지정하고 `/api/v1/*`와 `/healthz`를 Node.js 함수로 연결한다.

```sh
npx vercel link
npx vercel deploy
```

프리뷰 확인 후 담당자가 준비한 대상에 배포한다. [Vercel 프로젝트 설정](https://vercel.com/docs/project-configuration) · [Vercel deploy](https://vercel.com/docs/cli/deploy)

## 4. 프리뷰에서 확인

1. 브라우저에서 배포 주소의 `/healthz`를 먼저 열고 보호된 시연 접근 인증으로 접속한다. 상태 응답을 확인한 뒤 같은 출처의 홈을 연다.
2. 개발자 시연을 시작해 주제 선택, 자유 대화, 둘러보기를 확인한다. Gemini를 설정했다면 가상 입력 선택 후 공감 응답이 표시되는지 확인한다.
3. 카드 교체·선택, 기록 저장·상세·삭제, 도움 안내, 대기 중 취소를 확인한다.
4. Google 로그인을 켠 경우 승인된 주소에서 실제 계정 로그인과 로그아웃을 확인한다.

## 로컬에서 실행한 검증

```sh
npm test
npm run test:browser
ONGI_BROWSER_GEMINI=1 npm run test:browser
```

전달 ZIP을 별도 폴더에 풀어 `npm ci` 후 PostgreSQL을 포함한 자동 테스트 29개와 Chrome 테스트 4개를 실행했다. Vercel 진입점을 로컬 HTTP로 불러 PostgreSQL 초기화·접근 인증·첫 카드 조회도 확인했다. 브라우저 테스트는 설치된 Chrome을 사용한다. 실제 Gemini 테스트만 `GEMINI_API_KEY`가 필요하다. `ONGI_TEST_DATABASE_URL`을 테스트 DB에 설정하면 PostgreSQL 연동 테스트가 실행된다. Vercel 계정에 대한 실제 배포와 Google 계정 동의는 담당자의 환경에서 실행한다.
