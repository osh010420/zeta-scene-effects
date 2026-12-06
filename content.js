// Zeta Scene FX v0.4 — 새 AI 답변의 내레이션으로 장면을 판정해 효과를 켠다
//
// 흐름
//   1) 채팅 iframe(frame.pingpong.ai) 안에서만 동작한다. (v0에서 확인)
//   2) 방에 들어가 처음 불러온 메시지가 다 붙을 때까지 기다린다.
//      처음 장면은 마지막 메시지 몇 개의 AI 내레이션으로 맞춘다. (예전 대화를 다시 열어도 그 장면에서 시작)
//   3) 그 뒤로는 맨 아래에 새로 붙는 메시지만 지켜본다. 스크롤로 다시 붙는 메시지와 위로 불러온 예전 메시지는 무시한다. (v0.2에서 확인)
//   4) 지켜보는 메시지의 글자가 잠시 멈추면, 그때까지 새로 생긴 AI 내레이션(EM)만 rules.js에 넣는다.
//      - 실제 제타는 방금 받은 AI 답변을 메시지 키가 없는 곳에 따로 그리고, 새로고침해야 키가 붙은 메시지가 된다. (v0.4 실제 시험)
//        그래서 맨 아래 메시지보다 아래에 있는, 키 없는 곳의 EM도 "지금 받는 답변"으로 읽는다.
//      - 같은 줄이 나중에 키 붙은 메시지로 다시 나타나도 두 번 넣지 않도록, 최근에 넣은 줄을 기억한다.
//      - 실제 제타는 답변을 쓰는 동안 별표(*)를 그대로 보여 주고, 다 쓴 뒤에 기울임(EM)으로 바꾼다. (v0.4 실제 시험)
//      - 사용자 말풍선 안의 EM(사용자가 쓴 지문)은 넣지 않는다.
//   5) 판정된 시간대·날씨를 effects.js에 넘긴다. 효과는 서서히 바뀐다.
//
// 디버그 표시와 단축키는 개발 중에만 켠다 (DEBUG_OVERLAY).

const TAG = '[SceneFX]';
const IS_CHAT_FRAME = location.hostname === 'frame.pingpong.ai';
const DEBUG_OVERLAY = true;      // 개발 중에만 쓰는 화면 표시와 단축키. 완성 버전에서는 false

const SETTLE_MS = 1500;          // 처음 불러오기가 끝났다고 보는 조용한 시간
const STREAM_IDLE_MS = 1200;     // 글자가 이 시간 동안 안 바뀌면 한 번 읽는다
const WATCH_MS = 120000;         // 새 메시지를 지켜보는 최대 시간 (답변이 늦게 시작해도 놓치지 않게)
const MAX_WATCHED = 3;           // 동시에 지켜볼 메시지 수
const INITIAL_MESSAGES = 3;      // 처음 장면을 맞출 때 볼 마지막 메시지 수

const MESSAGE_SELECTOR = '[data-key^="message-"]';
const USER_BUBBLE_SELECTOR = '[class*="ml-auto"], [class*="bg-primary"]'; // 오른쪽 정렬된 사용자 말풍선
const TIME_NAMES = { none: '-', morning: '아침', day: '낮', evening: '저녁', night: '밤', dawn: '새벽' };
const WEATHER_NAMES = { none: '-', rain: '비', snow: '눈' };

const seenKeys = new Set();      // 한 번이라도 붙은 메시지 키
const watched = new Map();       // 지켜보는 메시지 키 → { timer, fedLines, until }
let maxIndexSeen = -1;           // 지금까지 붙은 메시지 중 가장 큰 data-index (위에서 아래로 커진다. v0.4 실제 시험에서 확인)
let showDiag = true;             // 진단 목록 (Alt+Shift+D로 켜고 끔). 실제 제타 시험 중이라 기본으로 켬
let lastFired = [];              // 마지막 판정에서 근거가 된 줄 (앞부분만, 진단용)
let diagButton = null;           // 진단용 '다시 판정' 버튼
let liveTimer = 0;               // 키 없는 답변 영역을 읽을 타이머
let liveCount = 0;               // 진단용: 키 없는 답변 영역의 AI 내레이션 수
const fedRecent = [];            // 최근에 판정기에 넣은 줄 (같은 줄을 두 번 넣지 않기 위해)
const fedRecentSet = new Set();
const FED_RECENT_MAX = 300;
let settled = false;             // 처음 불러오기가 끝났는지
let settleTimer = 0;
let tracker = SceneRules.createTracker();
let overlayEl = null;
let lastNote = '대기 중';
let lastEvent = '-';
let reattachCount = 0;

function indexOf(messageEl) {
  const n = Number(messageEl.getAttribute('data-index'));
  return Number.isFinite(n) ? n : -1;
}

// 화면에서의 실제 위치 (위에서부터). data-index가 없을 때 순서를 정하는 데 쓴다.
function topOf(el) {
  return el.getBoundingClientRect().top;
}

function renderedMessages() {
  return [...document.querySelectorAll(MESSAGE_SELECTOR)].sort((a, b) =>
    (indexOf(a) >= 0 && indexOf(b) >= 0) ? indexOf(a) - indexOf(b) : topOf(a) - topOf(b));
}

function shortKey(key) {
  return '…' + String(key).slice(-6);
}

// AI가 쓴 내레이션 줄. 사용자 말풍선 안의 EM은 뺀다. 대사(P)는 원래 넣지 않는다.
function aiNarrationLines(messageEl) {
  return [...messageEl.querySelectorAll('em')]
    .filter((em) => !em.closest(USER_BUBBLE_SELECTOR))
    .map((em) => em.textContent.trim())
    .filter(Boolean);
}

function findMessages(node) {
  const found = [];
  if (node.matches(MESSAGE_SELECTOR)) found.push(node);
  found.push(...node.querySelectorAll(MESSAGE_SELECTOR));
  return found;
}

function rememberFed(lines) {
  for (const line of lines) {
    fedRecent.push(line);
    fedRecentSet.add(line);
  }
  while (fedRecent.length > FED_RECENT_MAX) fedRecentSet.delete(fedRecent.shift());
}

function notFedYet(lines) {
  return lines.filter((line) => !fedRecentSet.has(line));
}

// 맨 아래 메시지보다 아래에 있는, 키 없는 곳의 AI 내레이션 (방금 받은 답변)
function liveLines() {
  let bottomTop = -Infinity;
  for (const el of document.querySelectorAll(MESSAGE_SELECTOR)) bottomTop = Math.max(bottomTop, topOf(el));
  return [...document.querySelectorAll('em')]
    .filter((em) => !em.closest(MESSAGE_SELECTOR) && !em.closest(USER_BUBBLE_SELECTOR) && topOf(em) > bottomTop)
    .map((em) => em.textContent.trim())
    .filter(Boolean);
}

function scheduleLive() {
  clearTimeout(liveTimer);
  liveTimer = setTimeout(() => {
    const lines = liveLines();
    liveCount = lines.length;
    const fresh = notFedYet(lines);
    if (fresh.length) feedLines(fresh, '새 답변(키 없음)');
    else updateOverlay();
  }, STREAM_IDLE_MS);
}

// 내레이션 줄을 판정기에 넣고, 결과를 효과에 넘긴다
function feedLines(lines, reason, tags = []) {
  let state = { time: tracker.time, weather: tracker.weather };
  let fired = 0;
  lastFired = [];
  rememberFed(lines);
  lines.forEach((line, n) => {
    state = tracker.feed(line);
    if (state.fired.time || state.fired.weather) {
      fired++;
      lastFired.push(`${tags[n] || ''} ${state.fired.time || state.fired.weather}: ${line.slice(0, 14)}`);
    }
  });
  SceneEffects.setTime(state.time);
  SceneEffects.setWeather(state.weather);
  lastNote = `${reason}: 내레이션 ${lines.length}줄, 근거 ${fired}줄`;
  console.log(TAG, lastNote, '→', state.time, state.weather);
  updateOverlay();
}

// 처음 불러오기가 끝나면, 마지막 메시지 몇 개의 AI 내레이션으로 처음 장면을 맞춘다
//   실제 제타는 방을 열면 메시지 묶음을 붙인 뒤, 목록을 맨 아래로 내리면서 아래쪽 메시지를 나중에 그린다.
//   그래서 조용해진 순간에 그려진 메시지가 최근 메시지가 아닐 수 있다 (v0.4 실제 시험: 17~19번을 읽고 31번은 못 읽음).
//   → 지금까지 본 가장 큰 번호의 메시지가 그려질 때까지 1초씩 최대 20번 더 기다린다. (실제 시험에서 10초 가까이 걸린 적이 있음)
function settle(retries = 0) {
  const bottomIndex = Math.max(-1, ...renderedMessages().map(indexOf));
  if (bottomIndex < maxIndexSeen && retries < 20) {
    lastNote = `처음 장면: 맨 아래(${maxIndexSeen}번) 그려지기 기다리는 중 (${bottomIndex}번까지 보임)`;
    updateOverlay();
    settleTimer = setTimeout(() => settle(retries + 1), 1000);
    return;
  }
  settled = true;
  const recent = renderedMessages().slice(-INITIAL_MESSAGES);
  tracker.reset();
  const lines = [];
  const tags = [];
  for (const el of recent) {
    for (const line of aiNarrationLines(el)) { lines.push(line); tags.push('i' + indexOf(el)); }
  }
  feedLines(lines, '처음 장면', tags);
  lastNote += ' [' + recent.map((el) => 'i' + indexOf(el) + ':' + aiNarrationLines(el).length).join(' ') + ']';
  updateOverlay();
  console.log(TAG, '처음 장면에 쓴 메시지:', recent.map((el) => el.getAttribute('data-key')));
}

// 지켜보는 메시지: 글자가 잠시 멈추면 읽는다
function schedule(key) {
  const w = watched.get(key);
  if (!w) return;
  clearTimeout(w.timer);
  w.timer = setTimeout(() => check(key), STREAM_IDLE_MS);
}

// 지난번에 읽은 줄과 비교해서 새로 생긴 줄만 넣는다
//   (답변을 다시 생성해 글이 바뀌면, 달라진 줄부터 다시 넣는다)
function check(key) {
  const w = watched.get(key);
  if (!w) return;
  const el = document.querySelector(`[data-key="${CSS.escape(key)}"]`);
  if (el) {
    const lines = aiNarrationLines(el);
    let same = 0;
    while (same < lines.length && same < w.fedLines.length && lines[same] === w.fedLines[same]) same++;
    const fresh = notFedYet(lines.slice(same));
    if (fresh.length) feedLines(fresh, '새 답변');
    w.fedLines = lines;
  }
  if (Date.now() > w.until) watched.delete(key);
}

function watch(key) {
  if (!watched.has(key)) {
    watched.set(key, { timer: 0, fedLines: [], until: Date.now() + WATCH_MS });
    // 오래된 것부터 정리
    while (watched.size > MAX_WATCHED) {
      const [oldKey, old] = watched.entries().next().value;
      clearTimeout(old.timer);
      watched.delete(oldKey);
    }
  }
  schedule(key);
}

function onMessageAttached(messageEl) {
  const key = messageEl.getAttribute('data-key');
  const index = indexOf(messageEl);
  const isNewKey = !seenKeys.has(key);
  seenKeys.add(key);
  if (!isNewKey) reattachCount++;
  const prevMaxIndex = maxIndexSeen;
  maxIndexSeen = Math.max(maxIndexSeen, index);

  if (!settled) {
    // 처음 불러오는 중: 조용해질 때까지 기다린다
    clearTimeout(settleTimer);
    settleTimer = setTimeout(settle, SETTLE_MS);
    return;
  }

  if (!isNewKey) {
    // 이미 지켜보는 메시지가 다시 그려졌으면 다시 읽을 시간을 잡는다
    if (watched.has(key)) schedule(key);
    updateOverlay();
    return;
  }

  // 새 메시지 = 처음 보는 키 + 맨 아래 (지금까지 본 가장 큰 번호 이상)
  //   같은 번호도 받는 이유: 답변을 다시 생성하면 같은 자리에 새 키가 붙을 수 있다
  //   번호가 없으면 화면 위치로 판단한다
  let atBottom;
  if (index >= 0) {
    atBottom = index >= prevMaxIndex;
  } else {
    const y = topOf(messageEl);
    let maxY = -Infinity;
    for (const other of document.querySelectorAll(MESSAGE_SELECTOR)) if (other !== messageEl) maxY = Math.max(maxY, topOf(other));
    atBottom = y >= maxY - 1;
  }
  lastEvent = `새 키 ${shortKey(key)} i${index}/최대${prevMaxIndex} → ${atBottom ? '지켜봄' : '건너뜀(위쪽)'}`;
  if (atBottom) watch(key);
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
    // 진단용 버튼 (iframe 안에서 클릭으로 다시 판정). 단축키가 iframe까지 안 가는 환경에서 쓴다.
    diagButton = document.createElement('button');
    diagButton.textContent = '다시 판정';
    diagButton.style.cssText = 'position:fixed;left:8px;top:30px;z-index:2147483647;font:11px monospace;' +
      'padding:2px 6px;border-radius:6px;border:0;background:#7CFC9A;color:#000;cursor:pointer;';
    diagButton.addEventListener('click', (event) => { event.stopPropagation(); settle(); });
    document.body.appendChild(diagButton);
  }
  overlayEl.textContent =
    'SceneFX 디버그\n' +
    '메시지: ' + seenKeys.size + '개 (다시 붙음 ' + reattachCount + '회, 지켜봄 ' + watched.size + ')\n' +
    '시간대: ' + TIME_NAMES[SceneEffects.getTime()] + ' / 날씨: ' + WEATHER_NAMES[SceneEffects.getWeather()] + '\n' +
    lastNote + '\n' +
    lastEvent +
    (showDiag ? '\n' + diagText() : '');
}

// 진단: 화면에 그려진 메시지 중 아래쪽 6개의 index, 위치, AI 내레이션 수, 사용자 말풍선 여부
function diagText() {
  const rows = renderedMessages().slice(-4).map((el) => {
    const ems = el.querySelectorAll('em').length;
    const ai = aiNarrationLines(el).length;
    const user = el.querySelector(USER_BUBBLE_SELECTOR) ? 'U' : '-';
    return `i${indexOf(el)} y${Math.round(topOf(el))} ${shortKey(el.getAttribute('data-key'))} EM${ai}/${ems} ${user}`;
  });
  const last = renderedMessages().slice(-1)[0];
  const firstLines = last ? aiNarrationLines(last).slice(0, 2).map((l) => '  ' + JSON.stringify(l.slice(0, 16))) : [];
  return ['[아래쪽 메시지: 번호 위치 키 AI내레이션/전체EM 사용자]', ...rows, `[키 없는 답변 영역] AI 내레이션 ${liveCount}줄`, '[맨 아래 메시지 첫 두 줄]', ...firstLines, '[근거 줄]', ...lastFired.slice(-5)].join('\n');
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
      // 같은 요소를 재활용하면서 키만 바꾸는 경우도 새로 붙은 것으로 본다
      if (mutation.type === 'attributes' && mutation.target.matches(MESSAGE_SELECTOR)) {
        onMessageAttached(mutation.target);
      }
      // 지켜보는 메시지 안의 글자가 바뀌는 중이면 읽을 시간을 다시 잡는다
      const target = mutation.target.nodeType === Node.ELEMENT_NODE ? mutation.target : mutation.target.parentElement;
      const messageEl = target && target.closest(MESSAGE_SELECTOR);
      if (messageEl && watched.has(messageEl.getAttribute('data-key'))) schedule(messageEl.getAttribute('data-key'));
    }
    if (settled) scheduleLive();
  });
  observer.observe(document.body, {
    childList: true, subtree: true, characterData: true,
    attributes: true, attributeFilter: ['data-key'],
  });
  // 처음 상태는 첫 메시지가 붙은 뒤에 정한다 (메시지가 붙기 전 미리 만들어 두는 iframe도 있어서)

  // 효과 확인용 단축키 (개발 중에만): Alt+Shift+ R 비, S 눈, 1 아침, 2 낮, 3 저녁, 4 밤, 5 새벽, 0 모두 끄기, D 진단 목록
  if (DEBUG_OVERLAY) {
    document.addEventListener('keydown', (event) => {
      if (!event.altKey || !event.shiftKey) return;
      const weatherKeys = { KeyR: 'rain', KeyS: 'snow' };
      const timeKeys = { Digit1: 'morning', Digit2: 'day', Digit3: 'evening', Digit4: 'night', Digit5: 'dawn' };
      if (weatherKeys[event.code]) SceneEffects.setWeather(weatherKeys[event.code]);
      else if (timeKeys[event.code]) SceneEffects.setTime(timeKeys[event.code]);
      else if (event.code === 'Digit0') { SceneEffects.setWeather('none'); SceneEffects.setTime('none'); }
      else if (event.code === 'KeyD') { showDiag = !showDiag; updateOverlay(); return; }
      else return;
      lastNote = '단축키';
      updateOverlay();
    }, true);
  }
}
