// Zeta Scene FX v0.4 — 새 AI 답변의 내레이션으로 장면을 판정해 효과를 켠다
//
// 흐름
//   1) 채팅 iframe(frame.pingpong.ai) 안에서만 동작한다. (v0에서 확인)
//   2) 방에 들어가 처음 불러온 메시지가 다 붙을 때까지 기다린다.
//      처음 상태는 마지막 AI 답변 몇 개로 맞춘다. (예전 대화를 다시 열어도 그 장면에서 시작)
//   3) 그 뒤로는 "새 AI 답변"만 본다. 스크롤로 다시 붙는 메시지와 위로 불러온 예전 메시지는 무시한다. (v0.2에서 확인)
//   4) 답변이 다 써질 때까지(글자가 잠시 멈출 때까지) 기다렸다가, 내레이션(EM)만 rules.js에 넣는다. (v0.1에서 확인)
//   5) 판정된 시간대·날씨를 effects.js에 넘긴다. 효과는 서서히 바뀐다.
//
// 디버그 표시와 단축키는 개발 중에만 켠다 (DEBUG_OVERLAY).

const TAG = '[SceneFX]';
const IS_CHAT_FRAME = location.hostname === 'frame.pingpong.ai';
const DEBUG_OVERLAY = true;      // 개발 중에만 쓰는 화면 표시와 단축키. 완성 버전에서는 false

const SETTLE_MS = 1500;          // 처음 불러오기가 끝났다고 보는 조용한 시간
const STREAM_IDLE_MS = 1200;     // 답변 글자가 이 시간 동안 안 바뀌면 다 써진 것으로 본다
const INITIAL_REPLIES = 3;       // 처음 장면을 맞출 때 볼 마지막 AI 답변 수

const MESSAGE_SELECTOR = '[data-key^="message-"]';
const TIME_NAMES = { none: '-', morning: '아침', day: '낮', evening: '저녁', night: '밤', dawn: '새벽' };
const WEATHER_NAMES = { none: '-', rain: '비', snow: '눈' };

const seenKeys = new Set();      // 한 번이라도 붙은 메시지 키
const pending = new Map();       // 새 답변 키 → 다 써지기를 기다리는 타이머
let maxIndex = -1;               // 지금까지 본 가장 큰 data-index (맨 아래 메시지)
let settled = false;             // 처음 불러오기가 끝났는지
let settleTimer = 0;
let tracker = SceneRules.createTracker();
let overlayEl = null;
let lastNote = '대기 중';
let reattachCount = 0;

function indexOf(messageEl) {
  const n = Number(messageEl.getAttribute('data-index'));
  return Number.isFinite(n) ? n : -1;
}

// 사용자 메시지는 오른쪽 정렬(ml-auto) 말풍선이다 (v0.1에서 확인)
function isUserMessage(messageEl) {
  return messageEl.matches('[class*="ml-auto"]') || !!messageEl.querySelector('[class*="ml-auto"]');
}

// 내레이션은 EM(기울임) 요소다. 대사(P)는 넣지 않는다.
function narrationLines(messageEl) {
  return [...messageEl.querySelectorAll('em')]
    .map((el) => el.textContent.trim())
    .filter(Boolean);
}

function findMessages(node) {
  const found = [];
  if (node.matches(MESSAGE_SELECTOR)) found.push(node);
  found.push(...node.querySelectorAll(MESSAGE_SELECTOR));
  return found;
}

// 내레이션을 판정기에 넣고, 결과를 효과에 넘긴다
function applyReply(messageEl, reason) {
  const lines = narrationLines(messageEl);
  let fired = 0;
  let state = { time: tracker.time, weather: tracker.weather };
  for (const line of lines) {
    state = tracker.feed(line);
    if (state.fired.time || state.fired.weather) fired++;
  }
  SceneEffects.setTime(state.time);
  SceneEffects.setWeather(state.weather);
  lastNote = `${reason}: 내레이션 ${lines.length}줄, 근거 ${fired}줄`;
  console.log(TAG, lastNote, '→', state.time, state.weather);
  updateOverlay();
}

// 처음 불러오기가 끝나면, 마지막 AI 답변 몇 개로 처음 장면을 맞춘다
function settle() {
  settled = true;
  const replies = [...document.querySelectorAll(MESSAGE_SELECTOR)]
    .filter((el) => !isUserMessage(el))
    .sort((a, b) => indexOf(a) - indexOf(b))
    .slice(-INITIAL_REPLIES);
  tracker.reset();
  for (const el of replies) applyReply(el, '처음 장면');
  if (replies.length === 0) { lastNote = '처음 장면: 답변 없음'; updateOverlay(); }
}

// 새 답변은 글자가 다 써질 때까지 기다린다 (글자가 바뀔 때마다 타이머를 다시 건다)
function waitForReply(messageEl) {
  const key = messageEl.getAttribute('data-key');
  clearTimeout(pending.get(key));
  pending.set(key, setTimeout(() => {
    pending.delete(key);
    const current = document.querySelector(`[data-key="${CSS.escape(key)}"]`) || messageEl;
    applyReply(current, '새 답변');
  }, STREAM_IDLE_MS));
}

function onMessageAttached(messageEl) {
  const key = messageEl.getAttribute('data-key');
  const index = indexOf(messageEl);
  const isNewKey = !seenKeys.has(key);
  seenKeys.add(key);
  if (!isNewKey) reattachCount++;

  if (!settled) {
    // 처음 불러오는 중: 조용해질 때까지 기다린다
    maxIndex = Math.max(maxIndex, index);
    clearTimeout(settleTimer);
    settleTimer = setTimeout(settle, SETTLE_MS);
    return;
  }

  // 새 AI 답변 = 처음 보는 키 + 맨 아래(지금까지 가장 큰 index 이상) + 사용자 메시지가 아님
  //   index가 같아도 받는 이유: 답변을 다시 생성하면 같은 자리에 새 키가 붙을 수 있다 (추측, 실제 확인 필요)
  const atBottom = index >= maxIndex;
  maxIndex = Math.max(maxIndex, index);
  if (isNewKey && atBottom && !isUserMessage(messageEl)) waitForReply(messageEl);
  updateOverlay();
}

function updateOverlay() {
  if (!DEBUG_OVERLAY) return;
  if (!overlayEl) {
    overlayEl = document.createElement('div');
    overlayEl.style.cssText = [
      'position:fixed', 'left:8px', 'top:56px', 'z-index:2147483647',
      'padding:4px 8px', 'border-radius:6px', 'background:rgba(0,0,0,0.65)',
      'color:#7CFC9A', 'font:11px/1.4 monospace', 'white-space:pre',
      'pointer-events:none', // 클릭을 막지 않게
    ].join(';');
    document.body.appendChild(overlayEl);
  }
  overlayEl.textContent =
    'SceneFX 디버그\n' +
    '메시지: ' + seenKeys.size + '개 (다시 붙음 ' + reattachCount + '회)\n' +
    '시간대: ' + TIME_NAMES[SceneEffects.getTime()] + ' / 날씨: ' + WEATHER_NAMES[SceneEffects.getWeather()] + '\n' +
    lastNote;
}

if (!IS_CHAT_FRAME) {
  console.log(TAG, '바깥 페이지에서 실행됨:', location.hostname);
} else {
  console.log(TAG, '채팅 iframe 안에서 실행됨');

  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      // 새로 붙은 메시지
      for (const node of mutation.addedNodes) {
        if (node.nodeType !== Node.ELEMENT_NODE) continue;
        for (const messageEl of findMessages(node)) onMessageAttached(messageEl);
      }
      // 이미 붙은 새 답변의 글자가 늘어나는 중이면 기다리는 시간을 다시 잰다
      const target = mutation.target.nodeType === Node.ELEMENT_NODE ? mutation.target : mutation.target.parentElement;
      const messageEl = target && target.closest(MESSAGE_SELECTOR);
      if (messageEl && pending.has(messageEl.getAttribute('data-key'))) waitForReply(messageEl);
    }
  });
  observer.observe(document.body, { childList: true, subtree: true, characterData: true });

  // 메시지가 하나도 없는 방에서도 처음 상태를 정한다
  settleTimer = setTimeout(settle, SETTLE_MS);

  // 효과 확인용 단축키 (개발 중에만): Alt+Shift+ R 비, S 눈, 1 아침, 2 낮, 3 저녁, 4 밤, 5 새벽, 0 모두 끄기
  if (DEBUG_OVERLAY) {
    document.addEventListener('keydown', (event) => {
      if (!event.altKey || !event.shiftKey) return;
      const weatherKeys = { KeyR: 'rain', KeyS: 'snow' };
      const timeKeys = { Digit1: 'morning', Digit2: 'day', Digit3: 'evening', Digit4: 'night', Digit5: 'dawn' };
      if (weatherKeys[event.code]) SceneEffects.setWeather(weatherKeys[event.code]);
      else if (timeKeys[event.code]) SceneEffects.setTime(timeKeys[event.code]);
      else if (event.code === 'Digit0') { SceneEffects.setWeather('none'); SceneEffects.setTime('none'); }
      else return;
      lastNote = '단축키';
      updateOverlay();
    }, true);
  }
}
