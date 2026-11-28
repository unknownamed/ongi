# 온기

온기 PC 웹과 백엔드를 같은 Vercel 프로젝트에서 실행하는 소스입니다. PC 화면은 `public/`, API 진입점은 `api/ongi.js`에 있습니다.

## 빠른 인계

- [배포 담당자용 순서와 환경변수](docs/deploy-handoff.md)
- [Vercel 및 PostgreSQL 기술 인계](docs/vercel.md)
- [프론트 화면별 API 흐름](docs/frontend-handoff.md)
- [대화·인용문 개선 전후 결과](docs/grounding-qa.md)
- [OpenAPI 명세](docs/openapi.json)

Node.js 24 이상에서 `npm ci`와 `npm run dev`를 실행하고 `http://127.0.0.1:3000`을 엽니다. 개발자 시연 시작 버튼으로 대화·추천을 바로 확인할 수 있습니다. Gemini 시연에는 서버 환경에서 `GEMINI_API_KEY`를 설정한 뒤 `npm run dev:gemini`를 사용합니다.
