# 온기

중·고등학생이 고민을 한 문장으로 적으면 공감 답변과 행동 카드 세 장을 받아요. 마음에 드는 행동을 골라 시도하고, 원할 때만 기록을 남길 수 있는 웹 프로토타입입니다.

**2026 영원톤 2등** · 2026년 11월 28일–29일 · 부산 스페이스 유주

창원대 멋쟁이사자처럼 1기 활동으로 참가했습니다. 경성대학교와 국립창원대학교 멋쟁이사자처럼이 공동 주최한 1박 2일 해커톤에서 팀 온기가 2등을 받았습니다. [공식 행사 안내](https://luma.com/xcqt808i) · [대회 소개·일정 캡처](docs/competition/yeongwonthon-event.png)

[온기 체험하기](https://ongi-vercel.vercel.app) · [발표자료 PDF 다운로드](docs/presentation/ongi-presentation.pdf?raw=true) · [Figma 발표 원본](https://www.figma.com/deck/RUa4Gcv4TkgnCgkVHNuPu5?node-id=7-600)

<a href="https://cdn.jsdelivr.net/gh/unknownamed/ongi@013c98850ea2ee27ef390ea42b9dd4af84f6ccee/docs/demo/playback.mp4"><img src="docs/presentation/demo.gif" width="720" alt="배포된 온기에서 공감 답변을 확인하고, 행동카드를 고른 뒤 기록 여부를 결정하는 시연"></a>

[시연 영상 재생](https://cdn.jsdelivr.net/gh/unknownamed/ongi@013c98850ea2ee27ef390ea42b9dd4af84f6ccee/docs/demo/playback.mp4)

## 왜 만들었나요?

2024년 사망원인통계에서 자살은 국내 10대 사망원인 1위였습니다. 이 문제를 출발점으로, 온기는 청소년이 일상의 불안이나 고민을 어떻게 말해야 할지 막막한 순간에 주목했습니다. 마음을 설명하고 무언가를 시작하는 부담을 줄이기 위해, 한 문장으로 고민을 적거나 주제를 고르거나 카드부터 둘러볼 수 있게 했습니다. [2024년 사망원인통계](https://kostat.go.kr/boardDownload.es?bid=218&list_no=438787&seq=4)

작은 행동을 고르고 계획하는 흐름은 청소년 온라인 행동활성화 연구에서 착안했습니다. 온기의 효과는 별도로 검증해야 하며, 이 프로젝트는 자살률 감소나 임상적 효과를 측정하지 않았습니다. 위기 표현이 감지되는 경우에는 도움 안내를 표시합니다. [연구 원문](https://pmc.ncbi.nlm.nih.gov/articles/PMC8881339/)

## 화면 시연

1. **시작 방식 선택** · 고민을 적거나, 주제를 고르거나, 카드부터 둘러봅니다.
2. **마음 정리** · 고민을 적으면 말한 내용에 대한 공감 답변을 보고, 원하면 대화를 이어갑니다.
3. **작은 행동 선택** · 상황에 맞는 카드 세 장 중 한 장을 고르거나 다른 카드를 요청합니다. 카드에 표시된 1–2분은 예상 소요 시간입니다.
4. **선택적 기록** · 원할 때만 시도 결과나 짧은 메모를 남깁니다. 고민 원문은 개인 기록에 저장하지 않습니다.

첫 화면의 GIF는 발표자료 11번 슬라이드에 담긴 배포 시연 일부입니다. [시작 화면부터 행동 선택까지 한눈에 보기](docs/presentation/ongi-journey.png)

## 로컬 실행

Node.js 24 이상이 필요합니다.

```bash
npm ci
npm run dev
```

브라우저에서 [http://127.0.0.1:3000](http://127.0.0.1:3000)을 열면 기본 시연을 확인할 수 있습니다. 공개 배포는 Google 로그인과 PostgreSQL을 사용합니다. Gemini 호출은 시연 모드에서 가상 입력을 대상으로 선택적으로 설정합니다. 실제 배포에 필요한 환경변수와 초기화 순서는 [배포 가이드](docs/deploy-handoff.md)에 있습니다.

## 저장소 구조

| 경로 | 역할 |
| --- | --- |
| `public/` | PC 웹 화면, 스타일 및 브라우저 API 호출 |
| `api/` | Vercel에 공개되는 API 진입점 |
| `server/` | 로그인 검증, 대화·추천·기록, PostgreSQL 연동 |
| `scripts/` | 브라우저와 가상 시나리오 검증 |
| `docs/` | 통신 규격, 배포 가이드, 조사·발표자료 |

[API 명세](docs/openapi.json) · [프론트엔드 통신 규격](docs/frontend-handoff.md) · [자료조사와 기획 문서](docs/references/README.md)

`npm test`로 기본 테스트를 실행할 수 있습니다. PostgreSQL 통합 테스트는 [배포 환경 안내](docs/vercel.md#프리뷰-확인)에 따라 테스트용 DB를 설정하세요.

## 팀원

<table>
  <tr>
    <td align="center">
      <a href="https://github.com/yunji-0504">
        <img src="https://avatars.githubusercontent.com/u/265478304?v=4&amp;s=160" width="64" height="64" alt="김윤지 GitHub 프로필 사진"><br>
        <strong>김윤지</strong>
      </a>
    </td>
    <td align="center">
      <a href="https://github.com/KSMM11">
        <img src="https://avatars.githubusercontent.com/u/257081571?v=4&amp;s=160" width="64" height="64" alt="김승민 GitHub 프로필 사진"><br>
        <strong>김승민</strong>
      </a>
    </td>
    <td align="center">
      <a href="https://github.com/unknownamed">
        <img src="https://avatars.githubusercontent.com/u/206541113?v=4&amp;s=160" width="64" height="64" alt="황대겸 GitHub 프로필 사진"><br>
        <strong>황대겸</strong>
      </a>
    </td>
  </tr>
</table>

## 릴리즈

[v0.1.0 · 첫 공개 프로토타입](https://github.com/unknownamed/ongi/releases/tag/v0.1.0)에서 버전별 소스와 발표 PDF를 내려받을 수 있습니다.
