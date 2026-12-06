// 판정 방법 비교 평가
// 사용법: node tools/evaluate.js [data/intros_narration.json] [data/labels.json] [tests/trap-sentences.json]
//
// 같은 데이터, 같은 정답으로 세 가지 판정 방법을 비교한다.
//   A. 낱말 포함   : 시간대 단어나 '비'·'눈' 글자가 들어 있으면 바로 켠다 (가장 단순한 방법)
//   B. 04단계 패턴 : 데이터 집계(DEVLOG 04)에서 처음 쓴 문맥 패턴. 고치기 전 버전
//   C. 문맥 점수   : rules.js (점수 + 거르기 + 상태 유지)
//
// 정답(labels.json)은 규칙을 만들기 전에 문장 뜻을 보고 붙였다.
// 원문은 플롯 제작자의 글이라 저장소에 올리지 않는다. data/ 폴더가 없으면 함정·상태 시험만 돌린다.
//   tests/trap-sentences.json : 판정 오류 유형별 문장 40개 (한 줄씩 따로 판정)
//   tests/scenarios.json      : 줄을 이어서 넣었을 때 장면이 유지·해제되는지 (5개 흐름, 24줄)

const fs = require('fs');
const path = require('path');
const SceneRules = require(path.join(__dirname, '..', 'rules.js'));

const [plotsFile = 'data/intros_narration.json', labelsFile = 'data/labels.json', trapsFile = 'tests/trap-sentences.json', scenariosFile = 'tests/scenarios.json'] = process.argv.slice(2);
// 원문 데이터(data/)는 저장소에 없다. 없으면 데이터 평가는 건너뛰고 함정·상태 시험만 돌린다.
const hasData = fs.existsSync(plotsFile) && fs.existsSync(labelsFile);
const { plots } = hasData ? JSON.parse(fs.readFileSync(plotsFile, 'utf8')) : { plots: [] };
const { labels } = hasData ? JSON.parse(fs.readFileSync(labelsFile, 'utf8')) : { labels: [] };
const { cases } = JSON.parse(fs.readFileSync(trapsFile, 'utf8'));
const { scenarios } = JSON.parse(fs.readFileSync(scenariosFile, 'utf8'));

const CODE = { M: 'morning', D: 'day', E: 'evening', N: 'night', W: 'dawn', R: 'rain', S: 'snow', X: 'clear', '-': 'none' };
const DIMS = ['time', 'weather'];

// ---------- A. 낱말 포함 ----------
const A_TIME = [[/아침|오전/, 'morning'], [/낮|점심|오후/, 'day'], [/저녁|노을/, 'evening'], [/밤/, 'night'], [/새벽/, 'dawn']];
const A_WEATHER = [[/비/, 'rain'], [/눈/, 'snow']];

// ---------- B. 04단계 처음 패턴 (첫눈(?!에), 비\s?오는 를 고치기 전) ----------
const B_TIME = [
  [/늦은\s?밤|깊은\s?밤|어느\s?(날\s?)?밤|겨울밤|여름밤|밤이\s?(내려|깊|찾아)|밤의|첫날\s?밤|전날\s?밤|밤까지|한밤|자정|달빛|밤하늘/, 'night'],
  [/새벽/, 'dawn'],
  [/아침|오전/, 'morning'],
  [/오후|한낮|정오|점심/, 'day'],
  [/저녁|해\s?질\s?녘|노을|석양|황혼/, 'evening'],
];
const B_WEATHER = [
  [/빗방울|빗소리|빗줄기|빗물|빗속|소나기|장대비|폭우|이슬비|가랑비|비가\s?(내|오|쏟|퍼|억수)|비를\s?맞|비에\s?젖/, 'rain'],
  [/눈이\s?(내|오|쌓|펑펑|흩날)|눈송이|함박눈|눈발|눈보라|폭설|첫눈|설원|눈밭/, 'snow'],
];

// 줄에서 가장 먼저 나온 패턴의 종류를 고른다
function firstMatch(line, table) {
  let found = null;
  let pos = Infinity;
  for (const [re, cls] of table) {
    const m = line.match(re);
    if (m && m.index < pos) { pos = m.index; found = cls; }
  }
  return found;
}

// A·B는 걸리면 바로 켜고, 다음에 걸릴 때까지 유지한다 (끄는 규칙 없음)
function makeSimpleTracker(timeTable, weatherTable) {
  return () => {
    let time = 'none';
    let weather = 'none';
    return {
      feed(line) {
        const t = firstMatch(line, timeTable);
        const w = firstMatch(line, weatherTable);
        if (t) time = t;
        if (w) weather = w;
        return { time, weather, fired: { time: t, weather: w } };
      },
    };
  };
}

const METHODS = {
  'A. 낱말 포함': makeSimpleTracker(A_TIME, A_WEATHER),
  'B. 04단계 패턴': makeSimpleTracker(B_TIME, B_WEATHER),
  'C. 문맥 점수': () => SceneRules.createTracker(),
};

// ---------- 정답 정리 ----------
const gold = new Map(); // "rank.i" → { time:Set, weather:Set, ambiguous }
for (const l of labels) {
  gold.set(`${l.rank}.${l.i}`, {
    time: new Set(l.time.map((c) => CODE[c])),
    weather: new Set(l.weather.map((c) => CODE[c])),
    ambiguous: l.ambiguous || null,
  });
}
function goldOf(rank, i) {
  return gold.get(`${rank}.${i}`) || { time: new Set(), weather: new Set(), ambiguous: null };
}

// ---------- 평가 ----------
function evaluate(makeTracker, plotFilter) {
  const res = {};
  for (const d of DIMS) res[d] = { tp: 0, fp: 0, fn: 0, labeled: 0, wrongPlots: 0, missPlots: 0, goldPlots: 0, okPlots: 0, fpExamples: [], fnExamples: [] };
  let bothOk = 0;
  let plotCount = 0;

  for (const p of plots.filter(plotFilter)) {
    plotCount++;
    const tracker = makeTracker();
    const fired = { time: [], weather: [] };
    p.narr.forEach((line, i) => {
      const r = tracker.feed(line);
      const g = goldOf(p.rank, i);
      for (const d of DIMS) {
        if (g.ambiguous === d) continue;          // 애매한 줄은 채점에서 뺀다
        const pred = r.fired[d] === 'clear' ? null : r.fired[d];
        const allowed = g[d];
        if (allowed.size > 0) res[d].labeled++;
        if (pred) fired[d].push(pred);
        if (pred && allowed.has(pred)) res[d].tp++;
        else {
          if (pred) { res[d].fp++; if (res[d].fpExamples.length < 40) res[d].fpExamples.push(`#${p.rank}.${i} [${pred}] ${line.slice(0, 60)}`); }
          if (allowed.size > 0) { res[d].fn++; if (res[d].fnExamples.length < 40) res[d].fnExamples.push(`#${p.rank}.${i} [정답 ${[...allowed].join('/')}, 판정 ${pred || '없음'}] ${line.slice(0, 60)}`); }
        }
      }
    });

    // 플롯 단위: 사용자가 보게 되는 효과
    let allOk = true;
    for (const d of DIMS) {
      const groups = [];
      const union = new Set();
      p.narr.forEach((_, i) => {
        const g = goldOf(p.rank, i);
        if (g.ambiguous === d || g[d].size === 0) return;
        groups.push(g[d]);
        for (const c of g[d]) union.add(c);
      });
      const shown = new Set(fired[d]);
      const wrong = [...shown].some((c) => !union.has(c));
      const missed = groups.some((grp) => ![...grp].some((c) => shown.has(c)));
      if (groups.length) res[d].goldPlots++;
      if (wrong) res[d].wrongPlots++;
      if (missed) res[d].missPlots++;
      if (!wrong && !missed) res[d].okPlots++;
      else allOk = false;
    }
    if (allOk) bothOk++;
  }
  return { res, bothOk, plotCount };
}

function trapTest(makeTracker) {
  let pass = 0;
  let trapPass = 0;
  let trapTotal = 0;
  const fails = [];
  for (const c of cases) {
    const r = makeTracker().feed(c.text);
    const okT = c.time === null ? r.fired.time === null : [].concat(c.time).map((x) => CODE[x]).includes(r.fired.time);
    const okW = c.weather === null ? r.fired.weather === null : CODE[c.weather] === r.fired.weather;
    const isTrap = c.type.startsWith('함정');
    if (isTrap) trapTotal++;
    if (okT && okW) { pass++; if (isTrap) trapPass++; }
    else fails.push(`${c.type} — ${c.text} → 시간 ${r.fired.time || '없음'}, 날씨 ${r.fired.weather || '없음'}`);
  }
  return { pass, total: cases.length, trapPass, trapTotal, normalPass: pass - trapPass, normalTotal: cases.length - trapTotal, fails };
}

// 상태 추적 시험: 줄마다 화면에 남아 있는 장면이 맞는지
function scenarioTest(makeTracker) {
  let ok = 0;
  let total = 0;
  const fails = [];
  for (const sc of scenarios) {
    const tracker = makeTracker();
    sc.steps.forEach((st, n) => {
      const r = tracker.feed(st.text);
      total++;
      if (r.time === CODE[st.time] && r.weather === CODE[st.weather]) ok++;
      else fails.push(`${sc.name} ${n + 1}번째 줄 — 기대 ${st.time}/${st.weather}, 결과 ${r.time}/${r.weather}`);
    });
  }
  return { ok, total, fails };
}

const pct = (a, b) => (b === 0 ? '-' : `${Math.round((a / b) * 100)}%`);

const SPLITS = {
  '전체 130개 플롯': () => true,
  '개발용 (홀수 순위)': (p) => p.rank % 2 === 1,
  '확인용 (짝수 순위)': (p) => p.rank % 2 === 0,
};

const verbose = process.env.VERBOSE === '1';

if (!hasData) console.log('data/ 폴더에 원문 데이터가 없어서 데이터 평가는 건너뜁니다. (함정·상태 시험만 실행)');
for (const [splitName, filter] of Object.entries(hasData ? SPLITS : {})) {
  console.log(`\n=== ${splitName} ===`);
  for (const d of DIMS) {
    console.log(`\n[${d === 'time' ? '시간대' : '날씨'}] 방법 / 정밀도(켠 것 중 맞음) / 재현율(정답 중 잡음) / 잘못 켠 줄 / 놓친 줄 / 잘못 켜진 플롯 / 놓친 플롯`);
    for (const [name, make] of Object.entries(METHODS)) {
      const { res } = evaluate(make, filter);
      const r = res[d];
      console.log(`${name} / ${pct(r.tp, r.tp + r.fp)} (${r.tp}/${r.tp + r.fp}) / ${pct(r.tp, r.labeled)} (${r.tp}/${r.labeled}) / ${r.fp} / ${r.fn} / ${r.wrongPlots} / ${r.missPlots} (정답 있는 플롯 ${r.goldPlots})`);
      if (verbose && splitName.startsWith('개발')) {
        r.fpExamples.forEach((e) => console.log('    잘못 켬', e));
        r.fnExamples.forEach((e) => console.log('    놓침', e));
      }
    }
  }
  console.log('\n[플롯 단위] 방법 / 시간대·날씨 모두 맞은 플롯');
  for (const [name, make] of Object.entries(METHODS)) {
    const { bothOk, plotCount } = evaluate(make, filter);
    console.log(`${name} / ${bothOk}/${plotCount} (${pct(bothOk, plotCount)})`);
  }
}

console.log('\n=== 함정 문장 회귀 시험 ===');
console.log('방법 / 전체 통과 / 정상 문장 통과 / 함정 문장 통과');
for (const [name, make] of Object.entries(METHODS)) {
  const t = trapTest(make);
  console.log(`${name} / ${t.pass}/${t.total} / ${t.normalPass}/${t.normalTotal} / ${t.trapPass}/${t.trapTotal}`);
  if (verbose) t.fails.forEach((f) => console.log('    실패', f));
}

console.log('\n=== 상태 추적 시험 (줄마다 남아 있는 장면) ===');
console.log('방법 / 맞은 줄');
for (const [name, make] of Object.entries(METHODS)) {
  const t = scenarioTest(make);
  console.log(`${name} / ${t.ok}/${t.total}`);
  if (verbose) t.fails.forEach((f) => console.log('    실패', f));
}
