# Zeta Scene Effects

제타(zeta) 웹 채팅의 장면 묘사에 맞춰 화면 연출 효과를 보여 주는 크롬 익스텐션입니다.

> 현재 버전(v0)은 동작 확인용입니다. 채팅 화면 안에서 스크립트가 실행되는지, 새 메시지가 어떤 구조로 붙는지를 개발자 도구 콘솔에 기록합니다.

## 개발 과정

- [기획](docs/PLANNING.md): 조사한 것, 비어 있는 곳, 기능을 고른 근거
- [개발 기록](docs/DEVLOG.md): 단계별 목표·가설·결과·알게 된 것

## 설치 방법

1. 이 저장소를 내려받습니다.
   - `git clone https://github.com/osh010420/zeta-scene-effects.git`
   - 또는 GitHub의 **Code → Download ZIP**으로 받은 뒤 압축을 풉니다.
2. Chrome 주소창에 `chrome://extensions`를 입력합니다.
3. 오른쪽 위 **개발자 모드**를 켭니다.
4. **압축해제된 확장 프로그램을 로드합니다**를 누르고, `manifest.json`이 들어 있는 폴더를 선택합니다.

## 실행 방법

1. https://zeta-ai.io 에 로그인하고 채팅방을 엽니다.
2. F12로 개발자 도구를 열고, Console 탭의 필터에 `[SceneFX]`를 입력합니다.
3. 메시지를 보내면 화면에 새로 붙은 요소가 콘솔에 표시됩니다.

## 파일 구성

| 파일 | 역할 |
|---|---|
| `manifest.json` | 익스텐션 설정. 제타 페이지와 채팅 iframe(`frame.pingpong.ai`)에 `content.js`를 넣습니다. |
| `content.js` | 채팅 화면의 변화를 감시하는 스크립트입니다. |
