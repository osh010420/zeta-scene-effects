// 팝업: 설정은 chrome.storage.local에 저장하고, content.js가 바뀐 값을 바로 반영한다.

const TIME_NAMES = { none: '', morning: '아침', day: '낮', evening: '저녁', night: '밤', dawn: '새벽' };
const WEATHER_NAMES = { none: '', rain: '비', snow: '눈' };

const enabledBox = document.getElementById('enabled');
const debugBox = document.getElementById('debug');
const sceneText = document.getElementById('scene');

function showScene(scene) {
  const parts = [TIME_NAMES[scene?.time], WEATHER_NAMES[scene?.weather]].filter(Boolean);
  sceneText.textContent = parts.length ? parts.join(' · ') : '판정 전이거나 특별한 장면 없음';
}

chrome.storage.local.get({ enabled: true, strength: 'normal', debug: false, scene: null }, (saved) => {
  enabledBox.checked = saved.enabled;
  debugBox.checked = saved.debug;
  document.querySelector(`input[name="strength"][value="${saved.strength}"]`).checked = true;
  showScene(saved.scene);
});

enabledBox.addEventListener('change', () => chrome.storage.local.set({ enabled: enabledBox.checked }));
debugBox.addEventListener('change', () => chrome.storage.local.set({ debug: debugBox.checked }));
document.querySelectorAll('input[name="strength"]').forEach((radio) => {
  radio.addEventListener('change', () => chrome.storage.local.set({ strength: radio.value }));
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.scene) showScene(changes.scene.newValue);
});
