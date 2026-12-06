// 화면 효과: 시간대 조명 + 비/눈
// 글자를 가리지 않게 가장자리 위주로 옅게 깔고, 바뀔 때는 2초 동안 서서히 바꾼다.

const SceneEffects = (() => {
  const FADE_MS = 2000;

  // [r, g, b, 불투명도]
  const TIME_LIGHT = {
    morning: [255, 190, 120, 0.16],
    day: [255, 245, 225, 0.07], // 낮은 거의 안 보이게
    evening: [255, 120, 70, 0.2],
    night: [20, 30, 80, 0.32],
    dawn: [110, 120, 190, 0.2],
  };

  const WEATHER = {
    rain: { count: 70, alpha: 0.22, edge: [70, 100, 150, 0.22] },
    snow: { count: 45, alpha: 0.45, edge: [190, 205, 230, 0.12] },
  };

  // 동작 줄이기를 켠 사용자에게는 입자 없이 가장자리 색만 보여 준다
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let strength = 1; // 팝업의 세기 설정 (약하게 0.6 / 보통 1 / 강하게 1.4)

  let canvas = null;
  let ctx = null;
  let weatherEdge = null;
  let timeLayers = []; // 두 장을 번갈아 써서 색이 자연스럽게 넘어가게 한다
  let front = 0;

  let time = 'none';
  let weather = 'none'; // 지금 그리는 날씨
  let nextWeather = 'none';
  let level = 0; // 날씨 세기 0~1 (서서히 켜고 끄기용)
  let particles = [];
  let rafId = 0;
  let lastTime = 0;
  let width = 0;
  let height = 0;

  function rgba([r, g, b, a]) {
    return `rgba(${r}, ${g}, ${b}, ${Math.min(1, a * strength).toFixed(3)})`;
  }

  function vignette(color) {
    return `radial-gradient(ellipse at center, transparent 50%, ${rgba(color)} 100%)`;
  }

  function makeLayers() {
    if (canvas) return;
    for (let i = 0; i < 2; i++) {
      const el = document.createElement('div');
      el.style.cssText = `position:fixed;inset:0;pointer-events:none;z-index:2147482998;opacity:0;transition:opacity ${FADE_MS}ms ease;`;
      document.body.appendChild(el);
      timeLayers.push(el);
    }
    weatherEdge = document.createElement('div');
    weatherEdge.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147482999;opacity:0;';
    document.body.appendChild(weatherEdge);

    canvas = document.createElement('canvas');
    canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:2147483000;';
    document.body.appendChild(canvas);
    ctx = canvas.getContext('2d');
    resize();
    window.addEventListener('resize', resize);
  }

  function resize() {
    const dpr = window.devicePixelRatio || 1;
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function newParticle(type, anywhere) {
    const y = anywhere ? Math.random() * height : -20;
    if (type === 'rain') {
      return { x: Math.random() * width, y, len: 10 + Math.random() * 8, speed: 600 + Math.random() * 300 };
    }
    return { x: Math.random() * width, y, r: 1 + Math.random() * 1.5, speed: 20 + Math.random() * 30, phase: Math.random() * Math.PI * 2 };
  }

  function resetParticles(type) {
    particles = [];
    if (type === 'none' || reduceMotion) return;
    for (let i = 0; i < WEATHER[type].count; i++) particles.push(newParticle(type, true));
  }

  function draw(dt) {
    ctx.clearRect(0, 0, width, height);
    if (weather === 'none' || level <= 0) return;

    ctx.globalAlpha = Math.min(1, WEATHER[weather].alpha * strength) * level;
    if (weather === 'rain') {
      ctx.strokeStyle = 'rgb(185, 205, 235)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (const p of particles) {
        p.y += p.speed * dt;
        p.x -= p.speed * dt * 0.12; // 살짝 비스듬히
        if (p.y > height + 20 || p.x < -20) Object.assign(p, newParticle('rain', false), { x: Math.random() * (width + 40) });
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x + p.len * 0.12, p.y - p.len);
      }
      ctx.stroke();
    } else {
      ctx.fillStyle = 'rgb(240, 244, 255)';
      for (const p of particles) {
        p.y += p.speed * dt;
        p.phase += dt;
        if (p.y > height + 10) Object.assign(p, newParticle('snow', false));
        ctx.beginPath();
        ctx.arc(p.x + Math.sin(p.phase) * 8, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  function frame(now) {
    const dt = Math.min((now - (lastTime || now)) / 1000, 0.05);
    lastTime = now;

    // 날씨가 바뀌면 먼저 다 꺼진 다음에 새 날씨를 켠다 (비 → 눈이 겹쳐 보이지 않게)
    const goal = weather === nextWeather && weather !== 'none' ? 1 : 0;
    const step = dt * (1000 / FADE_MS);
    level = goal > level ? Math.min(goal, level + step) : Math.max(goal, level - step);

    if (level === 0 && weather !== nextWeather) {
      weather = nextWeather;
      resetParticles(weather);
      if (weather !== 'none') weatherEdge.style.background = vignette(WEATHER[weather].edge);
    }
    weatherEdge.style.opacity = String(level);
    draw(dt);

    // 효과가 없으면 매 프레임 그리기를 멈춘다
    if (weather === 'none' && level === 0) {
      rafId = 0;
      lastTime = 0;
      return;
    }
    rafId = requestAnimationFrame(frame);
  }

  function setWeather(next) {
    if (next !== 'none' && !WEATHER[next]) return;
    makeLayers();
    nextWeather = next;
    if (!rafId) rafId = requestAnimationFrame(frame);
  }

  function paintTime(next) {
    const shown = timeLayers[front];
    const hidden = timeLayers[1 - front];
    if (next === 'none') {
      shown.style.opacity = '0';
      return;
    }
    hidden.style.background = vignette(TIME_LIGHT[next]);
    hidden.style.opacity = '1';
    shown.style.opacity = '0';
    front = 1 - front;
  }

  function setTime(next) {
    if (next !== 'none' && !TIME_LIGHT[next]) return;
    if (next === time) return;
    makeLayers();
    time = next;
    paintTime(next);
  }

  function setStrength(value) {
    if (value === strength) return;
    strength = value;
    if (!canvas) return;
    // 지금 켜진 색을 새 세기로 다시 칠한다
    if (time !== 'none') timeLayers[front].style.background = vignette(TIME_LIGHT[time]);
    if (weather !== 'none') weatherEdge.style.background = vignette(WEATHER[weather].edge);
  }

  return {
    setTime,
    setWeather,
    setStrength,
    getTime: () => time,
    getWeather: () => nextWeather,
  };
})();
