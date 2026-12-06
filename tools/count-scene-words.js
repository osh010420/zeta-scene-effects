// 장면 단어 빈도 세기
// 사용법: node tools/count-scene-words.js data/intros_narration.json
//
// 입력: 제타 플롯 첫 장면에서 *별표*로 감싼 내레이션만 모은 JSON
//       { plots: [ { rank, url, tags, narr: ["내레이션 한 줄", ...] } ] }
// 출력: 장면 종류마다 "몇 개 플롯에서, 몇 줄에" 나왔는지와 예문
//
// 한 글자로 찾으면 엉뚱한 말(눈=eye, 비=비웃다)에 걸리므로, 문맥 패턴으로 찾는다.

const fs = require('fs');

const file = process.argv[2] || 'data/intros_narration.json';
const { plots } = JSON.parse(fs.readFileSync(file, 'utf8'));

// 장면 종류별 문맥 패턴
const SCENES = {
  '비':        /빗방울|빗소리|빗줄기|빗물|빗속|소나기|장대비|폭우|이슬비|가랑비|비가\s?(내|오|쏟|퍼|억수)|비\s?오는|비를\s?맞|비에\s?젖/,
  '눈(雪)':    /눈이\s?(내|오|쌓|펑펑|흩날)|눈송이|함박눈|눈발|눈보라|폭설|첫눈(?!에)|설원|눈밭/,
  '바람':      /바람이\s?(불|세|거세|차|스치|스쳤|휘|몰아)|바람에\s?(흩|날|머리|나부|커튼|흔들)|거센\s?바람|산들바람|칼바람|찬바람|돌풍|강풍|바닷바람|밤바람|봄바람|가을바람/,
  '낙엽·단풍': /낙엽|단풍/,
  '벚꽃·꽃잎': /벚꽃|꽃잎/,
  '안개':      /안개|자욱/,
  '불빛':      /모닥불|벽난로|촛불|횃불|화롯불|장작/,
  '별빛':      /별빛|별이\s?(쏟|빛|반짝|총총)|밤하늘의?\s?별|반딧불|은하수/,
  '햇살':      /햇살|햇빛|햇볕/,
  '밤':        /늦은\s?밤|깊은\s?밤|어느\s?(날\s?)?밤|겨울밤|여름밤|밤이\s?(내려|깊|찾아)|밤의|첫날\s?밤|전날\s?밤|밤까지|한밤|자정|달빛|밤하늘/,
  '새벽':      /새벽/,
  '아침':      /아침|오전/,
  '오후·한낮': /오후|한낮|정오|점심/,
  '저녁·노을': /저녁|해\s?질\s?녘|노을|석양|황혼/,
};

// 한 글자로 찾으면 얼마나 걸리는지 비교용
const SINGLE_CHARS = ['비', '눈', '별', '밤', '바람'];

function count(re) {
  let plotHits = 0;
  let lineHits = 0;
  const examples = [];
  for (const p of plots) {
    let hit = false;
    for (const line of p.narr) {
      const m = line.match(re);
      if (!m) continue;
      hit = true;
      lineHits++;
      if (examples.length < 3) examples.push(`#${p.rank} …${line.slice(Math.max(0, m.index - 8), m.index + 12)}…`);
    }
    if (hit) plotHits++;
  }
  return { plotHits, lineHits, examples };
}

const totalLines = plots.reduce((s, p) => s + p.narr.length, 0);
console.log(`플롯 ${plots.length}개, 내레이션 ${totalLines}줄\n`);

console.log('장면 | 플롯 수 | 줄 수 | 예문');
for (const [name, re] of Object.entries(SCENES)) {
  const r = count(re);
  console.log(`${name} | ${r.plotHits} | ${r.lineHits} | ${r.examples.join(' / ')}`);
}

console.log('\n한 글자로 찾았을 때 걸리는 횟수');
for (const ch of SINGLE_CHARS) {
  const n = plots.reduce((s, p) => s + p.narr.reduce((t, l) => t + (l.split(ch).length - 1), 0), 0);
  console.log(`${ch}: ${n}회`);
}
