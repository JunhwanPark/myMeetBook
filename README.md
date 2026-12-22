# myMeetBook

중국 고객 미팅 후 만든 한국어 HTML 회의록을 개인 Google Drive에 보관하고, 다음 미팅 전 질문·결정·챙길 일을 확인하는 모바일 우선 정적 웹앱입니다. 녹음·전사·AI API는 포함하지 않습니다.

홈은 최근 회의록의 요약을 중심으로 보여줍니다. 고객·날짜·프로젝트와 요약을 확인하고 회의를 열어 상세 내용과 액션 상태를 관리합니다. 요약이 없는 기존 회의는 원본 확인 안내를 표시하며, 앱이 임의로 요약을 생성하지 않습니다.

## 로컬 실행

Node.js 20 이상:

```sh
npm start
```

<http://localhost:5173/myMeetBook/>를 엽니다. 런타임 패키지는 없으며 로컬 서버도 Node 표준 라이브러리만 사용합니다. `file://`에서 직접 열면 ES 모듈·OAuth·파일 API가 정상 동작하지 않으므로 HTTP로 실행하세요.

기본 화면은 VS Code 계열의 다크 테마이며 앱을 열면 Google Drive 연결을 자동 복원합니다. 로그인 전에는 회의 목록·검색·가져오기를 사용할 수 없습니다. OAuth 설정 없이 검증할 때만 <http://localhost:5173/myMeetBook/?demo=1>을 열면 가상 고객 A의 예시가 표시됩니다. `examples/legacy-meeting.html`을 가져오면 불규칙 HTML의 확인·수정·등록 흐름도 시험할 수 있습니다. 가상 모드 데이터는 현재 브라우저 localStorage에만 저장됩니다. **Google 연결 시 가상 데이터는 업로드되지 않습니다.** 실제 자료는 연결 후 다시 가져오세요. 로컬 가상 모드도 가져온 자료를 브라우저에 저장하므로 공용 PC에서는 실제 자료를 사용하지 마세요.

## Google Drive API / OAuth

1. [Google Cloud Console](https://console.cloud.google.com/)에서 프로젝트를 만들거나 선택합니다.
2. API 및 서비스에서 **Google Drive API**를 사용 설정합니다.
3. Google Auth Platform에서 앱 이름·지원 이메일·대상 사용자를 설정합니다. 개인 테스트는 External / Testing으로 두고 사용할 Google 계정을 **테스트 사용자**에 추가합니다. 조직 계정은 조직 정책에 따라 Internal을 사용할 수 있습니다.
4. 데이터 액세스 범위는 `https://www.googleapis.com/auth/drive.file` 하나를 추가합니다. 전체 Drive 권한이나 `drive.appdata` 권한은 사용하지 않습니다.
5. OAuth 클라이언트를 **웹 애플리케이션** 유형으로 만듭니다. 승인된 JavaScript 원본에 `http://localhost:5173`, `http://127.0.0.1:5173`, 배포 주소 `https://<사용자>.github.io`를 추가합니다. 원본에는 `/myMeetBook/` 경로와 마지막 슬래시를 넣지 않습니다. 이 앱은 GIS token popup을 사용하므로 앱의 redirect URI는 필요하지 않습니다.
6. 웹 클라이언트 ID `…apps.googleusercontent.com`는 `config.js`의 `GOOGLE_CLIENT_ID`에 설정합니다. 현재는 제공받은 공개 ID가 포함되어 있어 기기마다 입력하지 않습니다. 미설정 환경에서는 로그인 화면의 ID 입력란을 사용할 수 있습니다. 클라이언트 ID는 공개 설정이며 secret은 필요하지 않습니다. 실제 토큰·client secret은 코드·레포·환경 파일에 넣지 않습니다.
7. 앱을 열면 자동 연결을 시도합니다. 처음 사용하거나 자동 팝업이 차단되면 **Google로 로그인**으로 계정을 선택하고 Drive 파일 권한을 승인합니다. 앱이 계정의 My Drive에 만든 **myMeetBook** 폴더를 사용합니다. 앱은 공유 권한을 생성하지 않습니다. 기존 고객 자료나 다른 Drive 파일을 검색하지 않습니다.
8. 갤럭시와 PC에서 **같은 사이트와 같은 OAuth 클라이언트 ID**, 같은 계정을 사용합니다. `drive.file`은 앱별 권한이므로 다른 Google Cloud 프로젝트의 ID를 쓰면 같은 파일을 볼 수 없습니다.

로그인한 탭에서는 만료 시각과 OAuth 클라이언트 ID를 포함한 단기 access token을 **sessionStorage**에 보관해 새로고침 후 팝업 없이 복원합니다. access token이나 refresh token을 localStorage에 영구 보관하지 않습니다. localStorage에는 다음 연결 시 계정 선택을 줄이기 위한 이메일 힌트만 저장합니다. 세션이 만료되면 화면 복귀 시 기존 계정 힌트로 다시 연결하고, 강제 계정 선택은 하지 않습니다. 주기적인 갱신 요청은 없으며, 브라우저가 탭 세션을 종료하면 이 토큰도 사라집니다.

Google Drive 토큰은 가계부 앱의 Google 로그인용 ID token과 다르므로, 정적 앱에서 영구 무인 로그인을 보장할 수는 없습니다. 브라우저가 자동 로그인 팝업을 차단하거나 Google이 재승인을 요구하면 로그인 버튼을 한 번 눌러야 합니다. 사이트의 팝업을 허용하고 기존 Google 세션·권한 동의가 있으면 자동 연결을 사용할 수 있습니다. 계정 메뉴에서 다른 계정을 선택하거나 로그아웃할 수 있습니다. 로그아웃하면 저장 토큰과 이메일 힌트를 지우고 현재 탭에서의 자동 재로그인을 멈추며, 가상 모드로 전환하지 않습니다. Google 계정 자체 로그아웃·앱 권한 철회·Drive 파일 삭제는 수행하지 않습니다.

Google Console 화면과 조직 정책은 달라질 수 있습니다. 실제 계정에서 동의 화면·팝업 허용·테스트 사용자 등록을 확인하세요. 토큰 모델 참고: [Google Identity Services](https://developers.google.com/identity/oauth2/web/guides/use-token-model), [Drive 파일 범위](https://developers.google.com/workspace/drive/api/guides/api-specific-auth).

## GitHub Pages 배포

1. 이 프로젝트를 GitHub 저장소 `myMeetBook`의 `main`에 push합니다.
2. 저장소 Settings → Pages → Source를 **GitHub Actions**로 선택합니다.
3. 포함된 `.github/workflows/pages.yml`이 `main` push 시 단위 검사 후 공개 파일만 Pages artifact로 올립니다. Actions 탭에서 수동 실행도 가능합니다. Pages의 Source 설정을 먼저 완료하세요. 빈 저장소여서 설정을 선택할 수 없다면 첫 push 후 Source를 설정하고 워크플로를 다시 실행하세요.
4. `https://<사용자>.github.io/myMeetBook/`에 접속합니다. 모든 자산·모듈·manifest 링크는 상대 경로이므로 하위 경로에서 동작합니다.
5. 위 주소의 원본을 OAuth 클라이언트에 등록합니다. 갤럭시 Chrome 메뉴에서 **홈 화면에 추가**하면 manifest 이름 `myMeetBook`을 사용합니다. 서비스 워커는 사용하지 않습니다. 오프라인 앱 시작·오프라인 Drive 편집·설치형 PWA 자격을 보장하지 않습니다.

공개 artifact는 `index.html`, `config.js`, `manifest.webmanifest`, `src`, `icons`, `examples`, `docs`만 포함합니다. 실제 회의록을 소스 폴더에 넣지 마세요. 예시는 모두 가상입니다.

## 저장과 동기화

- Drive 폴더에 **원본 HTML 1개 + 회의 메타데이터 JSON 1개**를 저장합니다. 메타데이터는 한국어 요약, 항목, 근거, 원문 검색용 텍스트를 포함합니다. 녹음·첨부 이미지·전사는 별도로 업로드하지 않습니다.
- 목록 조회는 파일 메타데이터와 작고 변경된 JSON만 읽습니다. 같은 세션에서는 파일의 `modifiedTime`으로 캐시를 재사용합니다. 원본 HTML은 **원본 열기** 시에만 다운로드합니다. 검색은 가져올 때 만든 텍스트 인덱스로 수행합니다.
- 액션 변경은 작은 불변 이벤트 JSON으로 자동 저장합니다. 두 기기가 각기 다른 액션을 수정해도 전체 회의 파일을 덮어쓰지 않습니다. 같은 액션의 동시 변경은 Drive 생성 시각이 나중인 기록을 적용합니다. 시각이 같으면 이벤트 ID 순서로 결정합니다.
- 접속·창 포커스·페이지 복귀·온라인 복귀 시 갱신합니다. 중복 복귀 이벤트는 합치며 주기적인 polling은 하지 않습니다. 계속 켜 둔 PC에 다른 기기 변경이 즉시 push되지는 않습니다. 다시 화면에 돌아오거나 **새로고침**을 누르면 반영됩니다.
- 저장 전에 작업과 Drive 생성 ID를 이 브라우저에 기록합니다. 실패 시 **저장 미완료**로 표시하고 수동 재시도합니다. 요청이 서버에 도착했으나 응답을 잃어도 같은 생성 ID로 재시도하여 중복 생성을 막습니다. 저장 응답 또는 동일 파일 확인 전에는 완료 표시를 하지 않습니다.
- 같은 원본 바이트의 SHA-256을 회의 ID로 사용합니다. 재가져오기 시 기존 회의를 엽니다. 두 기기가 동시에 동일 파일을 처음 등록하면 물리 파일이 중복될 수 있으나 목록은 회의 ID로 하나로 통합하고 **중복 감지 경고**를 표시합니다. 자동 삭제는 하지 않습니다. 공백·본문이 수정된 HTML은 다른 파일입니다.
- 회의 메타데이터가 실패하고 원본만 저장되면 보류 기록의 재시도로 이어서 저장할 수 있습니다. 보류 취소나 브라우저 저장소 삭제 후에는 미연결 원본이 Drive에 남을 수 있습니다. 첫 버전은 정리·삭제 UI를 제공하지 않습니다.
- 보류 저장은 한 번에 하나이며 다른 변경은 완료·취소 후 가능합니다. 보류 기록은 원래 계정/폴더와 연결되어 다른 계정으로 재시도하지 않습니다. 브라우저 저장소 부족 시 원격 저장을 시작하지 않습니다.
- HTML 한 건은 2MB 이하입니다. 500MB는 목표 사용 환경이며 앱이 공간을 예약하지는 않습니다. Drive 용량·권한·네트워크 오류는 저장 실패로 표시합니다. 액션 이벤트는 누적되므로 장기간 사용 시 이벤트 병합·백업/삭제 기능이 후속 과제입니다.
- 질문은 가져올 때 미해결로 등록된 목록을 보여줍니다. 질문 해결 처리·회의 메타데이터의 저장 후 재편집·전체 데이터 삭제는 이번 범위에 포함하지 않습니다. 액션 상태는 변경할 수 있습니다.

## HTML 형식과 보안

[지원 형식](docs/format.md), [ChatGPT 생성 프롬프트](docs/chatgpt-prompt.md), [가상 예시](examples/sample-meeting.html).

일반 HTML은 inert template에서 파싱합니다. 원문 보기는 내장 `<style>`, 요소의 인라인 스타일, `class`·`id`, 표 레이아웃 속성을 유지하므로 색상·여백·표·반응형 디자인을 대부분 살립니다. 가상 디자인 예시는 `examples/styled-meeting.html`입니다. 실행 코드·이벤트 속성·외부 자산 요소·링크 목적지는 제거합니다.

원문은 스크립트·동일 출처 권한이 없는 sandbox iframe에서 표시합니다. iframe 전용 CSP는 내장 CSS만 허용하며 외부 CSS의 `@import`, 웹 폰트, 이미지, CSS URL을 포함한 외부 및 같은 사이트의 리소스 요청을 모두 차단합니다. 외부 스타일시트·이미지·웹 폰트·SVG에 의존하는 디자인은 일부 달라질 수 있습니다. 앱 CSP에서도 인라인 CSS를 허용하는 이유는 `srcdoc`가 부모 CSP를 상속하기 때문입니다. 인라인 JavaScript는 계속 금지하며, 가져온 스타일은 iframe 안에서만 적용됩니다. 다운로드 파일과 Drive의 HTML은 수정하지 않습니다. 신뢰하지 않는 HTML을 브라우저에서 직접 실행하지 마세요.

## 검증

```sh
npm ci
npm test
npm run check
npx playwright test
```

브라우저 테스트 기본값은 이 환경의 설치된 **Microsoft Edge**입니다. 다른 환경은 `playwright.config.js`의 `channel`을 설치된 브라우저로 바꾸거나, 기본 Chromium을 설치하고 해당 옵션을 제거하세요. 테스트는 가상 데이터와 가짜 Drive 응답만 사용합니다. 실제 계정·토큰은 필요하지 않습니다.

직접 실행한 결과와 실계정 확인 목록은 [검증 보고서](docs/verification.md)에 기록합니다.
