# 온기 Vercel 배포 인계

이 저장소에는 PC 프론트엔드, API, npm 잠금 파일, PostgreSQL 스키마와 시연용 초기 데이터, 검증 코드가 들어 있다. 저장소 최상위 폴더가 Vercel 프로젝트 루트다. 배포용 비밀값은 프로젝트 환경변수에 입력한다. 배포 앱은 Google 로그인 뒤 사용자별 기록 API를 제공한다.

## 1. 환경변수 준비

| Vercel 환경변수 | 준비할 값 |
| --- | --- |
| `ONGI_DEPLOYMENT_MODE` | 제공된 카탈로그를 쓰려면 `demo` |
| `ONGI_DATABASE_NAMESPACE` | 환경을 구분하는 이름. 예를 들어 `ongi-preview` |
| `DATABASE_URL` | PostgreSQL 제공자가 발급한 SSL·풀링 연결 URL |
| `ONGI_SECRET` | 신규 배포에 사용할 32바이트 이상의 서버 비밀값. 기존 DB의 기록을 이관하는 경우 기존 값을 사용한다. |
| `ONGI_PUBLIC_ORIGIN` | 브라우저에서 열 고정 HTTPS 출처. 예를 들어 Vercel 프로젝트의 고정 도메인 |
| `GEMINI_API_KEY` | 가상 테스트 데이터로 생성 답변을 사용하려면 기존 Gemini Developer API 키 1개를 설정한다. |
| `ONGI_GOOGLE_CLIENT_ID` | Google 로그인을 켤 경우 웹 애플리케이션용 OAuth 클라이언트 ID를 설정한다. 공개 식별자다. Google Cloud에서 고정 HTTPS 출처와 테스트용 로컬 출처를 승인한다. |

신규 서버 비밀값은 아래 명령으로 생성할 수 있다. 이 값은 Vercel 환경변수에서 관리한다.

```sh
node --input-type=module -e "import {randomBytes} from 'node:crypto'; console.log(randomBytes(32).toString('base64url'))"
```

배포 로그인 화면은 개발자 시연 우회 없이 Google 로그인을 사용한다. 서버가 Google ID 토큰을 확인하고 서명된 HTTP 전용 세션으로 해당 계정의 기록을 식별한다. OAuth 앱이 테스트 모드라면 등록된 테스트 사용자만 로그인할 수 있다. [Google 공식 서버 검증 안내](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token)

## 2. PostgreSQL 초기화

최상위 폴더에서 Node.js 24 이상을 사용한다. `deploy.env.example`을 로컬 `.env`로 복사하고 실제 값을 채우거나 같은 값으로 환경변수를 제공한다. Vercel 프로젝트와 동일한 DB 및 네임스페이스를 지정한다.

```sh
npm ci
npm run db:migrate
```

시연 모드는 행동카드 75개와 인용문 30개를 등록한다. 이미 같은 데이터가 등록된 경우 반복 실행할 수 있다. 공개 서비스 전환에는 운영 콘텐츠 검수본과 별도 환경 설정이 필요하다. [PostgreSQL 상세 인계](vercel.md)

## 3. Vercel에 올리기

Git 저장소를 Vercel 프로젝트로 가져오거나, 담당자 권한으로 저장소 루트에서 Vercel CLI를 실행한다. 프레임워크 프리셋은 Other, 프로젝트 루트는 최상위 폴더다. 별도 프론트 빌드가 필요 없는 구성이다. `vercel.json`이 `public`을 정적 출력 폴더로 지정하고 `/api/v1/*`와 `/healthz`를 Node.js 함수로 연결한다.

```sh
npx vercel link
npx vercel deploy
```

프리뷰 확인 후 담당자가 준비한 대상에 배포한다. [Vercel 프로젝트 설정](https://vercel.com/docs/project-configuration) · [Vercel deploy](https://vercel.com/docs/cli/deploy)

## 4. 프리뷰에서 확인

1. 브라우저에서 배포 주소를 열고 Google 계정으로 로그인한다. `/healthz`는 상태 확인용 공개 주소다.
2. Google 로그인 후 주제 선택, 자유 대화, 행동카드와 기록 흐름을 확인한다. Gemini를 설정했다면 가상 입력 후 응답을 확인한다.
3. 카드 교체·선택, 기록 저장·상세·삭제, 도움 안내, 대기 중 취소를 확인한다.
4. Google 로그아웃과 다시 로그인도 확인한다.

## 로컬에서 실행한 검증

```sh
npm test
npm run test:browser
ONGI_BROWSER_GEMINI=1 npm run test:browser
```

배포 API에서는 Google 계정 세션이 필요한 개인 데이터 경로를 사용한다. PostgreSQL 초기화와 배포 상태는 담당자 환경에서 별도로 확인한다.
