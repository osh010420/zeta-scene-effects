// Zeta Scene FX v0 — 동작 확인용
// 확인할 것
//   1) 이 스크립트가 제타 채팅 iframe(frame.pingpong.ai) 안에서도 실행되는지
//   2) 새 메시지가 화면에 어떤 모양(태그, 클래스)으로 붙는지

const TAG = '[SceneFX]';

if (location.hostname !== 'frame.pingpong.ai') {
  // 바깥 페이지(zeta-ai.io)에서는 실행됐다는 것만 남긴다.
  console.log(TAG, '바깥 페이지에서 실행됨:', location.hostname);
} else {
  console.log(TAG, '채팅 iframe 안에서 실행됨');

  // 화면에 새 요소가 붙을 때마다 알려 주는 감시자
  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      for (const node of mutation.addedNodes) {
        // 글자 조각(텍스트 노드)은 건너뛰고 요소만 본다.
        if (node.nodeType !== Node.ELEMENT_NODE) continue;

        const text = node.innerText ? node.innerText.trim() : '';
        if (text === '') continue;

        // 태그 이름과 HTML 앞부분을 찍어서 구조를 확인한다.
        console.log(TAG, '새 요소:', node.tagName, '|', text.slice(0, 40));
        console.log(TAG, 'HTML:', node.outerHTML.slice(0, 300));
      }
    }
  });

  // body 아래 모든 깊이에서 요소가 추가되는지 감시한다.
  observer.observe(document.body, { childList: true, subtree: true });
}
