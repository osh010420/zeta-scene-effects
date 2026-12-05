// Zeta Scene FX v0.1 — 메시지 구조 확인용
// 확인할 것
//   1) 이 스크립트가 제타 채팅 iframe(frame.pingpong.ai) 안에서도 실행되는지 (v0에서 확인함)
//   2) 메시지 안의 내레이션·대사가 어떤 태그와 스타일로 그려지는지
//      (제타가 오른쪽 클릭 메뉴를 자체 메뉴로 바꿔 놔서 '검사'를 쓸 수 없어, 스크립트로 직접 읽는다)

const TAG = '[SceneFX]';
const IS_CHAT_FRAME = location.hostname === 'frame.pingpong.ai';
const MAX_MESSAGES = 6;          // 구조를 찍을 메시지 수 (콘솔이 너무 길어지지 않게)
const MAX_LINES_PER_MESSAGE = 12; // 메시지 하나에서 찍을 글자 요소 수

const dumpedKeys = new Set();     // 이미 구조를 찍은 메시지 키 (같은 메시지를 두 번 찍지 않기 위해)

// 요소가 직접 글자를 가지고 있는지 (자식 요소의 글자는 제외)
function hasOwnText(el) {
  for (const child of el.childNodes) {
    if (child.nodeType === Node.TEXT_NODE && child.textContent.trim() !== '') return true;
  }
  return false;
}

// 메시지 하나의 구조를 콘솔에 찍는다
function dumpMessage(messageEl) {
  const key = messageEl.getAttribute('data-key');
  if (dumpedKeys.has(key) || dumpedKeys.size >= MAX_MESSAGES) return;
  dumpedKeys.add(key);

  console.log(TAG, '=== 메시지', key, '| class:', (messageEl.getAttribute('class') || '').slice(0, 60));

  let lines = 0;
  for (const el of messageEl.querySelectorAll('*')) {
    if (!hasOwnText(el)) continue;
    if (lines >= MAX_LINES_PER_MESSAGE) break;
    lines++;

    const style = getComputedStyle(el);
    console.log(
      TAG, '   ',
      el.tagName,
      '| class:', (el.getAttribute('class') || '-').slice(0, 50),
      '| 기울임:', style.fontStyle,
      '| 굵기:', style.fontWeight,
      '| 색:', style.color,
      '|', el.textContent.trim().slice(0, 25)
    );
  }
}

// 새로 붙은 요소 안에서 메시지(data-key가 message-로 시작)를 모두 찾는다
function findMessages(node) {
  const found = [];
  if (node.matches('[data-key^="message-"]')) found.push(node);
  found.push(...node.querySelectorAll('[data-key^="message-"]'));
  return found;
}

if (!IS_CHAT_FRAME) {
  console.log(TAG, '바깥 페이지에서 실행됨:', location.hostname);
} else {
  console.log(TAG, '채팅 iframe 안에서 실행됨');

  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      for (const node of mutation.addedNodes) {
        if (node.nodeType !== Node.ELEMENT_NODE) continue;
        for (const messageEl of findMessages(node)) dumpMessage(messageEl);
      }
    }
  });

  observer.observe(document.body, { childList: true, subtree: true });
}
