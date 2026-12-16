# 온기

중·고등학생이 고민을 한 문장으로 적으면 공감 답변과 행동 카드 세 장을 받아요. 마음에 드는 행동을 골라 시도하고, 원할 때만 기록을 남길 수 있는 웹 프로토타입입니다.

**2026 영원톤(대학 연합 해커톤) 최우수상** · 2026년 11월 28일–29일 · 부산 스페이스 유주

창원대 멋쟁이사자처럼 1기 활동으로 참가했습니다. 경성대학교와 국립창원대학교 멋쟁이사자처럼이 공동 주최한 1박 2일 해커톤에서 팀 온기가 최우수상을 받았습니다. [공식 행사 안내](https://luma.com/xcqt808i) · [대회 소개·일정 캡처](docs/competition/yeongwonthon-event.png)

[온기 체험하기](https://ongi-vercel.vercel.app) · [발표자료 PDF 다운로드](docs/presentation/ongi-presentation.pdf?raw=true)

<a href="docs/demo/playback.mp4"><img src="docs/demo/demo.gif" width="720" alt="고민을 적고 온기와 대화한 뒤, 행동카드를 골라 해보고 결과와 메모를 기록하는 시연"></a>

[시연 영상 재생](https://cdn.jsdelivr.net/gh/unknownamed/ongi@5cf60ae56948931d0a192dc6d600ea8d5cb3b053/docs/demo/playback.mp4)

## 왜 만들었나요?

2024년 사망원인통계에서 자살은 국내 10대 사망원인 1위였습니다. 이 문제를 출발점으로, 온기는 청소년이 일상의 불안이나 고민을 어떻게 말해야 할지 막막한 순간에 주목했습니다. 마음을 설명하고 무언가를 시작하는 부담을 줄이기 위해, 한 문장으로 고민을 적거나 주제를 고르거나 카드부터 둘러볼 수 있게 했습니다. [2024년 사망원인통계](https://kostat.go.kr/boardDownload.es?bid=218&list_no=438787&seq=4)

작은 행동을 고르고 계획하는 흐름은 청소년 온라인 행동활성화 연구에서 착안했습니다. 온기의 효과는 별도로 검증해야 하며, 이 프로젝트는 자살률 감소나 임상적 효과를 측정하지 않았습니다. 위기 표현이 감지되는 경우에는 도움 안내를 표시합니다. [연구 원문](https://pmc.ncbi.nlm.nih.gov/articles/PMC8881339/)

## 화면 시연

1. **시작 방식 선택** · 고민을 적거나, 주제를 고르거나, 카드부터 둘러봅니다.
2. **마음 정리** · 고민을 적으면 말한 내용에 대한 공감 답변을 보고, 원하면 대화를 이어갑니다.
3. **작은 행동 선택** · 상황에 맞는 카드 세 장 중 한 장을 고르거나 다른 카드를 요청합니다. 카드에 표시된 1–2분은 예상 소요 시간입니다.
4. **선택적 기록** · 원할 때만 시도 결과나 짧은 메모를 남깁니다. 고민 원문은 개인 기록에 저장하지 않습니다.

첫 화면의 시연은 고민 입력부터 대화, 행동카드 선택, 시도 기록까지 한 번에 이어서 녹화했습니다. 로컬 시연 모드(`npm run dev`)의 예시 응답을 사용했기 때문에 배포 서비스의 답변 문장과는 다를 수 있습니다. [시작 화면부터 행동 선택까지 한눈에 보기](docs/presentation/ongi-journey.png)

## 브라우저에서 확인한 동작

고민을 적고 답변의 근거를 연 다음, 행동 카드를 선택해 기록을 확인했습니다. 응답을 기다리다 취소하고 다시 요청하는 경우도 실행했습니다. 테스트용 로그인 세션에서는 새로고침 후 기록이 남고 로그아웃 후 사용자 연결이 풀리는지 확인했습니다.

브라우저 시나리오 세 개가 통과했습니다. 별도 PostgreSQL을 띄워 서버 테스트 29개도 실행했습니다. 여기에는 로그인한 테스트 계정 50개가 두 서버 인스턴스를 오가며 추천을 받고 자기 기록을 다시 읽는 경우가 포함됩니다. 이 실행에는 시험용 로그인과 고정된 응답을 사용했고, 실제 Gemini 답변을 생성하는 시나리오는 건너뛰었습니다. [브라우저 검증 실행 방법](package.json)

## 같은 고민이 행동 카드와 개인 기록으로 이어지는 과정

이용자가 학교에서 있었던 일을 적었다고 해보겠습니다. 첫 화면에서 읽는 공감 답변, 고를 수 있는 행동 세 가지, 나중에 다시 보는 기록은 서로 다른 결과물입니다. 행동을 고르기까지의 대화와 그날 남길 기록을 분리한 이유는, 짧은 실천을 돌아보기 위해 고민 원문까지 보관할 필요가 없기 때문입니다.

| 이용자의 선택 | 서비스가 처리하는 일 |
| --- | --- |
| 고민을 입력한다 | 대화 맥락을 바탕으로 공감 문장과 행동 후보를 제시합니다. 서비스 모드에서는 승인된 콘텐츠를 사용합니다. |
| 행동 하나를 고른다 | 선택한 행동을 중심으로 다음 화면을 구성합니다. 기록을 남길지는 이용자가 결정합니다. |
| 나중에 실천 결과를 돌아본다 | 본인에게 속한 기록을 불러옵니다. 같은 저장 요청을 다시 보내도 한 번의 실천이 중복 집계되지 않도록 처리합니다. |

기록에 관한 테스트는 서로 다른 두 이용자의 기록이 섞이는지, 저장 요청을 재전송했을 때 몇 건이 남는지, 삭제한 기록이 다시 조회되는지를 확인합니다. 주간 요약의 경계는 서울 시간 월요일입니다. 일요일 밤과 월요일 새벽의 실천을 어느 주에 넣는지도 테스트에서 따로 다룹니다. [대화 처리](server/conversation.js) · [기록 요약](server/record-summary.js) · [사용자별 기록과 날짜 경계 테스트](server/app.test.js)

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
