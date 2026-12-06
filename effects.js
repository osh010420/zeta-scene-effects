// Zeta Scene FX — 장면 연출 효과 (은은한 상태형)
// 원칙 (docs/PLANNING.md 4-3)
//   - 글자를 가리지 않게 옅게 깐다.
//   - 상태형: 한 번 켜지면 유지하고, 바뀔 때는 서서히 켜고 끈다.
//   - 필요할 때만 그린다: 효과가 없으면 그리기 반복(requestAnimationFrame)을 멈춘다.
//
// 층 (아래부터)
//   1) 시간대 조명: 화면 가장자리 빛깔만 바꾼다. 입자 없음. 두 층을 엇갈려 서서히 바꾼다.
//   2) 날씨 가장자리: 비·눈일 때 가장자리를 옅게 물들인다.
//   3) 날씨 입자: 비·눈 입자를 그리는 캔버스.

const SceneEffects = (() => {
  const FADE_MS = 2000; // 켜지거나 꺼지는 데 걸리는 시간

  // 날씨별 설정: 입자 수, 입자 불투명도, 화면 가장자리 색
  const SETTINGS = {
    rain: { count: 70, alpha: 0.22, edge: 'rgba(70, 100, 150, 0.22)' },
    snow: { count: 45, alpha: 0.45, edge: 'rgba(190, 205, 230, 0.12)' },
  };

  // 시간대별 가장자리 빛깔 (낮은 거의 티 나지 않게, 밤은 조금 어둡게)
  const TIME_LIGHT = {
    morning: 'rgba(255, 190, 120, 0.16)', // 아침 햇살
    day: 'rgba(255, 245, 225, 0.07)',     // 낮
    evening: 'rgba(255, 120, 70, 0.20)',  // 저녁 노을
    night: 'rgba(20, 30, 80, 0.32)',      // 밤
    dawn: 'rgba(110, 120, 190, 0.20)',    // 새벽
  };

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let canvas = null;    // 비·눈 입자를 그리는 판
  let ctx = null;
  let edgeEl = null;    // 화면 가장자리를 옅게 물들이는 층 (날씨)
  let timeEls = [];     // 시간대 조명 두 층 (번갈아 쓰며 서서히 바꾼다)
  let timeFront = 0;    // 지금 보이는 시간대 층 번호
  let timeTarget = 'none';
  let current = 'none'; // 지금 그리고 있는 날씨
  let target = 'none';  // 바뀌어야 할 날씨
  let level = 0;        // 0~1. 서서히 켜고 끄기 위한 세기
  let particles = [];
  let rafId = 0;
  let lastTime = 0;
  let width = 0;
  let height = 0;

  // 효과를 그릴 층을 처음 한 번 만든다
  function ensureLayers() {
    if (canvas) return;
    for (let i = 0; i < 2; i++) {
      const el = document.createElement('div');
      el.style.cssText =
        'position:fixed;inset:0;pointer-events:none;z-index:2147482998;opacity:0;' +
        'transition:opacity ' + FADE_MS + 'ms ease;';
      document.body.appendChild(el);
      timeEls.push(el);
    }
    canvas = document.createElement('canvas');
    canvas.style.cssText =
      'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:2147483000;';
    edgeEl = document.createElement('div');
    edgeEl.style.cssText =
      'position:fixed;inset:0;pointer-events:none;z-index:2147482999;opacity:0;';
    document.body.appendChild(edgeEl);
    document.body.appendChild(canvas);
    ctx = canvas.getContext('2d');
    resize();
    window.addEventListener('resize', resize);
  }

  // 화면 크기에 맞춰 판 크기를 바꾼다 (고해상도 화면에서도 선명하게)
  function resize() {
    const dpr = window.devicePixelRatio || 1;
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function makeParticle(type, anywhere) {
    const y = anywhere ? Math.random() * height : -20;
    if (type === 'rain') {
      return { x: Math.random() * width, y, len: 10 + Math.random() * 8, speed: 600 + Math.random() * 300 };
    }
    return { x: Math.random() * width, y, r: 1 + Math.random() * 1.5, speed: 20 + Math.random() * 30, phase: Math.random() * Math.PI * 2 };
  }

  function makeParticles(type) {
    particles = [];
    if (type === 'none' || reduceMotion) return;
    for (let i = 0; i < SETTINGS[type].count; i++) particles.push(makeParticle(type, true));
  }

  function draw(dt) {
    ctx.clearRect(0, 0, width, height);
    if (current === 'none' || level <= 0) return;

    const setting = SETTINGS[current];
    ctx.globalAlpha = setting.alpha * level;

    if (current === 'rain') {
      ctx.strokeStyle = 'rgb(185, 205, 235)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (const p of particles) {
        p.y += p.speed * dt;
        p.x -= p.speed * dt * 0.12; // 살짝 비스듬히
        if (p.y > height + 20 || p.x < -20) Object.assign(p, makeParticle('rain', false), { x: Math.random() * (width + 40) });
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x + p.len * 0.12, p.y - p.len);
      }
      ctx.stroke();
    } else if (current === 'snow') {
      ctx.fillStyle = 'rgb(240, 244, 255)';
      for (const p of particles) {
        p.y += p.speed * dt;
        p.phase += dt;
        const x = p.x + Math.sin(p.phase) * 8; // 좌우로 살랑살랑
        if (p.y > height + 10) Object.assign(p, makeParticle('snow', false));
        ctx.beginPath();
        ctx.arc(x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  // 매 프레임: 세기를 목표 쪽으로 조금씩 옮기고, 그린다
  function step(time) {
    const dt = Math.min((time - (lastTime || time)) / 1000, 0.05);
    lastTime = time;

    const goal = current === target && target !== 'none' ? 1 : 0;
    const delta = dt * (1000 / FADE_MS);
    level = goal > level ? Math.min(goal, level + delta) : Math.max(goal, level - delta);

    // 다 꺼졌는데 바뀔 날씨가 있으면 바꾼다 (비 → 눈은 비가 다 사라진 뒤 눈이 시작)
    if (level === 0 && current !== target) {
      current = target;
      makeParticles(current);
      if (current !== 'none') {
        edgeEl.style.background =
          'radial-gradient(ellipse at center, transparent 55%, ' + SETTINGS[current].edge + ' 100%)';
      }
    }

    edgeEl.style.opacity = String(level);
    draw(dt);

    // 아무 효과도 없으면 반복을 멈춘다 (필요할 때만 그리기)
    if (current === 'none' && level === 0) {
      rafId = 0;
      lastTime = 0;
      return;
    }
    rafId = requestAnimationFrame(step);
  }

  function setWeather(next) {
    if (!(next in SETTINGS) && next !== 'none') return;
    ensureLayers();
    target = next;
    if (!rafId) rafId = requestAnimationFrame(step);
  }

  // 시간대 조명: 안 보이는 층에 새 빛깔을 칠하고, 두 층의 투명도를 엇갈려 바꾼다 (2초 동안 서서히)
  function setTime(next) {
    if (!(next in TIME_LIGHT) && next !== 'none') return;
    if (next === timeTarget) return;
    ensureLayers();
    timeTarget = next;
    const front = timeEls[timeFront];
    const back = timeEls[1 - timeFront];
    if (next === 'none') {
      front.style.opacity = '0';
      return;
    }
    back.style.background =
      'radial-gradient(ellipse at center, transparent 50%, ' + TIME_LIGHT[next] + ' 100%)';
    back.style.opacity = '1';
    front.style.opacity = '0';
    timeFront = 1 - timeFront;
  }

  return {
    setWeather,
    getWeather: () => target,
    setTime,
    getTime: () => timeTarget,
  };
})();
