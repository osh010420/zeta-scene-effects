// 채팅 화면을 보다가 AI 답변의 내레이션(EM)으로 장면을 판정하고, 효과를 바꾼다.
// 채팅은 frame.pingpong.ai iframe 안에 있어서 그 안에서만 동작한다.

const IS_CHAT_FRAME = location.hostname === 'frame.pingpong.ai';

const MESSAGE = '[data-key^="message-"]';
const USER_BUBBLE = '[class*="ml-auto"], [class*="bg-primary"]'; // 오른쪽 사용자 말풍선
const SETTLE_MS = 1500;   // 방을 열고 메시지가 다 붙었다고 볼 시간
const IDLE_MS = 1200;     // 답변 글자가 이만큼 멈추면 읽는다
const WATCH_MS = 120000;  // 새 메시지는 2분까지 지켜본다 (답변이 늦게 시작할 때가 있음)
const STRENGTH = { weak: 0.6, normal: 1, strong: 1.4 };
const TIME_NAMES = { none: '-', morning: '아침', day: '낮', evening: '저녁', night: '밤', dawn: '새벽' };
const WEATHER_NAMES = { none: '-', rain: '비', snow: '눈' };

const storage = typeof chrome !== 'undefined' && chrome.storage ? chrome.storage.local : null;
const settings = { enabled: true, strength: 'normal', debug: false };

const tracker = SceneRules.createTracker();
const seenKeys = new Set();
const watched = new Map(); // 키 → { timer, lines, until }
const fedLines = [];       // 최근에 판정에 넣은 줄. 같은 답변을 두 번 읽지 않으려고 기억한다
let maxIndex = -1;
let settled = false;
let settleTimer = 0;
let liveTimer = 0;
let debugEl = null;
let debugNote = '';
let debugEvidence = [];

function indexOf(el) {
  const n = Number(el.getAttribute('data-index'));
  return Number.isFinite(n) ? n : -1;
}

function narration(root) {
  return [...root.querySelectorAll('em')]
    .filter((em) => !em.closest(USER_BUBBLE))
    .map((em) => em.textContent.trim())
    .filter(Boolean);
}

function onlyNew(lines) {
  return lines.filter((line) => !fedLines.includes(line));
}

// ---------- 판정과 효과 ----------

function feed(lines, note) {
  if (!lines.length) return;
  fedLines.push(...lines);
  if (fedLines.length > 300) fedLines.splice(0, fedLines.length - 300);

  debugEvidence = [];
  let result = null;
  for (const line of lines) {
    result = tracker.feed(line);
    const cue = result.fired.time || result.fired.weather;
    if (cue) debugEvidence.push(`${cue}: ${line.slice(0, 14)}`);
  }
  debugNote = `${note} ${lines.length}줄`;
  showScene();
}

function showScene() {
  const time = settings.enabled ? tracker.time : 'none';
  const weather = settings.enabled ? tracker.weather : 'none';
  SceneEffects.setStrength(STRENGTH[settings.strength] || 1);
  SceneEffects.setTime(time);
  SceneEffects.setWeather(weather);
  if (storage) storage.set({ scene: { time: tracker.time, weather: tracker.weather } });
  drawDebug();
}

// ---------- 방을 열었을 때 ----------

// 제타는 메시지를 한꺼번에 붙인 뒤 목록을 맨 아래로 내리면서 아래쪽을 나중에 그린다.
// 맨 아래 메시지가 그려질 때까지 기다렸다가 마지막 메시지 3개로 처음 장면을 정한다.
function settle(tries = 0) {
  const shown = [...document.querySelectorAll(MESSAGE)].sort((a, b) => indexOf(a) - indexOf(b));
  const bottom = shown.length ? indexOf(shown[shown.length - 1]) : -1;
  if (bottom < maxIndex && tries < 20) {
    settleTimer = setTimeout(() => settle(tries + 1), 1000);
    return;
  }
  settled = true;
  feed(shown.slice(-3).flatMap(narration), '처음 장면');
}

// ---------- 새 답변 ----------

function watch(key) {
  if (!watched.has(key)) watched.set(key, { timer: 0, lines: [], until: Date.now() + WATCH_MS });
  const w = watched.get(key);
  clearTimeout(w.timer);
  w.timer = setTimeout(() => readWatched(key), IDLE_MS);
}

function readWatched(key) {
  const w = watched.get(key);
  const el = document.querySelector(`[data-key="${CSS.escape(key)}"]`);
  if (el) feed(onlyNew(narration(el)), '새 답변');
  if (Date.now() > w.until) watched.delete(key);
}

// 방금 받은 답변은 메시지 키가 없는 곳에 따로 그려진다 (새로고침하면 키가 붙는다).
// 맨 아래 메시지보다 아래에 있는 EM을 읽는다.
function readLive() {
  let bottom = -Infinity;
  for (const el of document.querySelectorAll(MESSAGE)) bottom = Math.max(bottom, el.getBoundingClientRect().top);
  const lines = [...document.querySelectorAll('em')]
    .filter((em) => !em.closest(MESSAGE) && !em.closest(USER_BUBBLE) && em.getBoundingClientRect().top > bottom)
    .map((em) => em.textContent.trim())
    .filter(Boolean);
  feed(onlyNew(lines), '새 답변');
}

function onMessage(el) {
  const key = el.getAttribute('data-key');
  const index = indexOf(el);
  const isNew = !seenKeys.has(key);
  seenKeys.add(key);

  if (!settled) {
    maxIndex = Math.max(maxIndex, index);
    clearTimeout(settleTimer);
    settleTimer = setTimeout(settle, SETTLE_MS);
    return;
  }

  // 스크롤하면 이미 본 메시지가 다시 붙고, 위로 올리면 예전 메시지가 새 키로 붙는다.
  // 처음 보는 키이면서 맨 아래인 것만 새 메시지로 본다. (같은 번호는 답변을 다시 만든 경우)
  if (isNew && index >= maxIndex) watch(key);
  else if (watched.has(key)) watch(key);
  maxIndex = Math.max(maxIndex, index);
}

// ---------- 설정 (팝업) ----------

function applySettings(next) {
  Object.assign(settings, next);
  showScene();
}

// ---------- 디버그 표시 (팝업에서 '판정 과정 보기'를 켰을 때만) ----------

function drawDebug() {
  if (!settings.debug) {
    if (debugEl) debugEl.style.display = 'none';
    return;
  }
  if (!debugEl) {
    debugEl = document.createElement('div');
    debugEl.style.cssText = 'position:fixed;left:8px;top:56px;z-index:2147483647;padding:4px 8px;border-radius:6px;' +
      'background:rgba(0,0,0,0.65);color:#7CFC9A;font:11px/1.4 monospace;white-space:pre;pointer-events:none;';
    document.body.appendChild(debugEl);
  }
  debugEl.style.display = '';
  debugEl.textContent = [
    `SceneFX  시간대: ${TIME_NAMES[tracker.time]}  날씨: ${WEATHER_NAMES[tracker.weather]}${settings.enabled ? '' : ' (꺼짐)'}`,
    debugNote || (settled ? '' : '메시지 기다리는 중'),
    ...debugEvidence.slice(-3).map((e) => '  ' + e),
  ].join('\n');
}

// 디버그용 단축키: Alt+Shift+ 1~5 시간대, R 비, S 눈, 0 끄기 (채팅을 한 번 클릭해야 들어온다)
function onKey(event) {
  if (!settings.debug || !event.altKey || !event.shiftKey) return;
  const times = { Digit1: 'morning', Digit2: 'day', Digit3: 'evening', Digit4: 'night', Digit5: 'dawn' };
  if (times[event.code]) SceneEffects.setTime(times[event.code]);
  else if (event.code === 'KeyR') SceneEffects.setWeather('rain');
  else if (event.code === 'KeyS') SceneEffects.setWeather('snow');
  else if (event.code === 'Digit0') { SceneEffects.setTime('none'); SceneEffects.setWeather('none'); }
}

// ---------- 시작 ----------

if (IS_CHAT_FRAME) {
  new MutationObserver((mutations) => {
    for (const m of mutations) {
      for (const node of m.addedNodes) {
        if (node.nodeType !== Node.ELEMENT_NODE) continue;
        if (node.matches(MESSAGE)) onMessage(node);
        node.querySelectorAll(MESSAGE).forEach(onMessage);
      }
      // 지켜보는 메시지의 글자가 바뀌는 중이면 다 써질 때까지 기다린다
      const target = m.target.nodeType === Node.ELEMENT_NODE ? m.target : m.target.parentElement;
      const msg = target && target.closest(MESSAGE);
      if (msg && watched.has(msg.getAttribute('data-key'))) watch(msg.getAttribute('data-key'));
    }
    if (settled) {
      clearTimeout(liveTimer);
      liveTimer = setTimeout(readLive, IDLE_MS);
    }
  }).observe(document.body, { childList: true, subtree: true, characterData: true });

  document.addEventListener('keydown', onKey, true);

  if (storage) {
    storage.get(['enabled', 'strength', 'debug'], (saved) => applySettings(saved));
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      const next = {};
      for (const key of ['enabled', 'strength', 'debug']) if (changes[key]) next[key] = changes[key].newValue;
      if (Object.keys(next).length) applySettings(next);
    });
  }
}
