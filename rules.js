// Zeta Scene FX — 장면 판정 규칙 (문맥 점수 + 상태 추적)
//
// 내레이션을 한 줄씩 넣으면, 지금 장면의 시간대와 날씨를 돌려준다.
// 익스텐션(content script)과 평가 스크립트(node tools/evaluate.js)가 같은 파일을 쓴다.
//
// 원칙
//   1) 잘못 켜지는 것이 안 켜지는 것보다 나쁘다. 애매하면 켜지 않는다. (연출이 이상하면 몰입이 깨진다)
//   2) 단어 하나가 아니라 "장면을 말하는 표현"을 찾는다. (눈=eye, 비=비웃다 문제)
//   3) 한 번 정해진 장면은 그칠 때(그쳤다)나 시간이 넘어갈 때(다음 날, 며칠 뒤)까지 유지한다.
//   4) 지난 일·앞으로의 일·습관·비유·끼니 약속은 지금 장면이 아니므로 뺀다.

const SceneRules = (() => {
  // ---- 점수 ----
  const EXPLICIT = 3;    // 시간을 직접 밝힘: "오전 7시", "그날 저녁", "겨울밤." (빛 단서보다 우선)
  const STRONG = 2;      // 장면을 분명히 말함: "빗방울", "해가 저물고", "햇살이 내리쬐는"
  const WEAK = 1;        // 혼자서는 부족함: "아침", "달빛", "쌓인 눈" (가까이 둘이 나와야 바뀜)
  const DECAY = 0.5;     // 다음 줄로 넘어갈 때 남는 점수 비율
  const THRESHOLD = 1.5; // 이 점수 이상이어야 장면이 바뀜 (약한 단서 하나로는 안 바뀜)

  // ---- 1) 장면이 아닌 표현: 단서를 찾기 전에 문장에서 지운다 ----
  const REMOVE = [
    // 비유: "눈처럼 하얀", "비 오듯", "눈덩이처럼"
    /(?:눈|비|빗발|눈송이|함박눈|눈보라)\s?(?:처럼|같이|같은|같던|마냥|오듯|듯)/g,
    /눈덩이/g,
    // 관용구: "첫눈에 반했다"
    /첫눈에/g,
    // 지난 일·앞으로의 일: "어젯밤", "졸업 전날 밤", "내일 아침", "밤새"
    /어젯\s?밤|어제\s?(?:밤|아침|저녁|오후|새벽|오전)|전날\s?밤|지난\s?밤|간밤|밤사이|밤새|내일\s?(?:아침|저녁|밤|새벽|오후|오전)|모레/g,
    // 지난 일을 꾸미는 말: "오후에 보낸 카톡"
    /(?:아침|오전|오후|저녁|밤|새벽)에\s?(?:보낸|했던|받은|있었던|만난|봤던|본|나눈|들은)/g,
    // 끼니 약속·메뉴: "저녁을 함께 먹기로", "저녁 메뉴"
    /(?:아침|점심|저녁)(?:을|은|도)?\s?(?:함께\s?|같이\s?)?(?:먹기로|먹자|먹을까|먹으러\s?가기로)/g,
    /(?:아침|점심|저녁)\s?메뉴/g,
    // 아직 오지 않은 비·눈: "비가 올 것 같은"
    /(?:비|눈)(?:가|이)?\s?올\s?(?:것|듯|까|지도|모양)/g,
  ];

  // ---- 2) 문장 전체를 판단에서 빼는 표지 ----
  const HABIT = /곤\s?했|곤\s?한다|곤\s?하던|하곤|마다|매일|매번|항상|언제나|평소(?:처럼|대로|에는|엔)|일상이|익숙한\s?일/; // 습관
  const FLASHBACK = /\d+\s?년\s?전|몇\s?년\s?전|어린\s?시절|어릴\s?(?:때|적)|과거|예전에|옛날|그\s?시절|당시/; // 회상
  const CONDITIONAL = /(?:으면|리면|하면|되면|지면|오면|이면|나면|가면|서면)\s/; // "새벽 종이 울리면 ~했다" 같은 반복 묘사 (시간대만 뺌)

  // ---- 3) 상태를 바꾸는 표지 ----
  const STOP = /(?:비|눈|빗줄기|빗발|빗방울|소나기|눈발|빗소리)(?:가|이|는|은)?\s?(?:그쳤|그치|그친|그쳐|멎었|멎은|멈췄|멈추었|멈춘|멈춰|잦아들|잦아든)|(?:날|하늘)이\s?개|맑게\s?갠/;
  const JUMP = /다음\s?날|이튿날|며칠\s?(?:뒤|후|이\s?지나)|몇\s?(?:시간|주|달|개월|년)\s?(?:뒤|후|이\s?흘러|이\s?지나)|\d+\s?(?:시간|일|주|개월|년)\s?(?:뒤|후)|그로부터|시간이\s?흘러|세월이\s?흘러/;

  // ---- 4) 시간대 단서 ----
  const WHEN = '(?:오늘|어느\\s?날|어느|그날|그\\s?날|다음\\s?날|이튿날|[월화수목금토일]요일|주말)';
  const TIME_CUES = [
    // 시각 (오후 N시는 아래 hourCue에서 따로 처리)
    [/(?:오전|아침)\s?\d{1,2}\s?시(?!간)/, 'morning', EXPLICIT],
    [/새벽\s?\d{1,2}\s?시(?!간)/, 'dawn', EXPLICIT],
    [/저녁\s?\d{1,2}\s?시(?!간)/, 'evening', EXPLICIT],
    [/밤\s?\d{1,2}\s?시(?!간)/, 'night', EXPLICIT],
    // "그날 저녁", "어느 날 밤", "토요일 아침"
    [new RegExp(WHEN + '\\s?아침'), 'morning', EXPLICIT],
    [new RegExp(WHEN + '\\s?오후'), 'day', EXPLICIT],
    [new RegExp(WHEN + '\\s?저녁'), 'evening', EXPLICIT],
    [new RegExp(WHEN + '\\s?새벽'), 'dawn', EXPLICIT],
    [/날\s?밤(?!새)/, 'night', EXPLICIT],                      // "어느 날 밤", "비오는 날 밤", "첫날 밤"
    // 꾸밈말이 붙은 시간: "화창한 아침", "늦은 밤", "겨울밤"
    [/(?:화창한|맑은|이른|평온한|평화로운|조용한|상쾌한|나른한|떠오른|밝아온)\s?아침/, 'morning', EXPLICIT],
    [/(?:늦은|이른)\s?저녁/, 'evening', EXPLICIT],
    [/(?:늦은|이른)\s?새벽/, 'dawn', EXPLICIT],
    [/(?:늦은|깊은|쌀쌀한|추운|조용한|고요한|캄캄한|어두운)\s?밤|(?:겨울|여름|봄|가을)밤|한밤중?|자정/, 'night', EXPLICIT],
    [/점심\s?시간|점심때|한낮|대낮|정오/, 'day', EXPLICIT],
    // 시간이 흘러 바뀜: "몇시간이 흘러 저녁"
    [/흘러\s?아침/, 'morning', EXPLICIT],
    [/흘러\s?저녁/, 'evening', EXPLICIT],
    [/흘러\s?밤/, 'night', EXPLICIT],
    [/흘러\s?새벽/, 'dawn', EXPLICIT],
    // "발할라의 아침은 ~로 시작됐다"
    [/[가-힣]의\s?아침(?:은|이)\s/, 'morning', STRONG],
    [/[가-힣]의\s?새벽(?:은|이)\s/, 'dawn', STRONG],
    [/[가-힣]의\s?저녁(?:은|이)\s/, 'evening', STRONG],
    [/[가-힣]의\s?밤(?:은|이)\s/, 'night', STRONG],
    // 하늘의 변화
    [/아침이\s?(?:밝|왔|찾아|되)|날이\s?밝|(?<![가-힣])(?:해|태양)(?:가|이|는)\s?[^.,]{0,8}?(?:떠오|떴|뜨고|뜨는|솟아|솟았)/, 'morning', STRONG], // '해'는 낱말 첫머리만 (이해, 말해 등 제외)
    [/새벽이\s?(?:밝|오|찾아|가까|다가|되)|동이\s?(?:트|텄|틀)/, 'dawn', STRONG],
    [/저녁이\s?(?:되|찾아|내려|왔)|(?<![가-힣])해\s?질\s?녘|(?<![가-힣])해(?:가|는)\s?(?:지고|졌|지는|지자|저물|기울|넘어)|노을|석양|황혼|땅거미/, 'evening', STRONG],
    [/밤이\s?(?:내려|깊어|깊은|깊었|찾아|되자|되었|왔)|밤공기|밤바람/, 'night', STRONG],
    // 햇빛: 장면을 비추는 서술일 때만 강한 단서
    [/(?:햇살|햇빛|햇볕)(?:이|을|은|에)?[^.]{0,15}?(?:내리쬐|쏟아|비추|비치|들어오|들어와|스며|받으며|받고|가득|부서)/, 'day', STRONG],
    // 약한 단서
    [/햇살|햇빛|햇볕/, 'day', WEAK],
    [/달빛|밤하늘|별빛/, 'night', WEAK],
    [/아침|오전/, 'morning', WEAK],
    [/점심|오후/, 'day', WEAK],
    [/저녁/, 'evening', WEAK],
    [/밤(?![낮송톨])/, 'night', WEAK],
    [/새벽/, 'dawn', WEAK],
  ];

  // 오후 N시: 1~4시 낮, 5~7시 저녁, 8시 이후 밤
  function hourCue(s) {
    const m = s.match(/(?:오후|낮)\s?(\d{1,2})\s?시(?!간)/);
    if (!m) return null;
    const h = Number(m[1]);
    if (h >= 8 && h <= 11) return ['night', EXPLICIT];
    if (h >= 5 && h <= 7) return ['evening', EXPLICIT];
    return ['day', EXPLICIT];
  }

  // 짧은 장면 줄: "겨울밤.", "그날 저녁", "화창한 아침" — 장면이 바뀔 때 따로 쓰는 한 줄
  const SHORT_WORDS = [['아침', 'morning'], ['점심', 'day'], ['오후', 'day'], ['한낮', 'day'], ['저녁', 'evening'], ['새벽', 'dawn'], ['밤', 'night']];
  function shortLineCue(s) {
    const bare = s.replace(/[\s.,…!?~·'"“”‘’]/g, '');
    if (bare.length === 0 || bare.length > 10) return null;
    for (const [word, cls] of SHORT_WORDS) if (bare.endsWith(word)) return [cls, EXPLICIT];
    return null;
  }

  // ---- 5) 날씨 단서 ----
  const WEATHER_CUES = [
    [/빗방울|빗소리|빗줄기|빗속|빗발(?!치)|소나기|장대비|폭우|이슬비|가랑비|보슬비|장맛비|여우비|호우/, 'rain', STRONG],
    [/(?<![가-힣])비(?:가|는)?\s?(?:오는|오던|오고|온다|오네|와서|왔|내리|내려|쏟|퍼붓|퍼부|억수|흩뿌)/, 'rain', STRONG],
    [/비를\s?맞|비에\s?(?:젖|흠뻑)/, 'rain', STRONG],
    [/빗물|우산을\s?(?:쓰|쓴|펴|펼|받쳐|씌)/, 'rain', WEAK],
    [/함박눈|눈발|눈보라|폭설|진눈깨비|싸락눈|눈송이|첫눈(?:이|은)?\s?(?:내리|왔|오|온|내린)/, 'snow', STRONG],
    [/(?<![가-힣])눈(?:이|은)?\s?(?:내리(?!깔|뜨)|내려(?!다|깔)|오는|오던|오고|온다|오네|와서|왔|펑펑|소복|흩날|날리|쏟아|쌓이|쌓여)/, 'snow', STRONG],
    [/(?:하얀|흰|새하얀)\s?눈(?:이|발|송이)?[^.]{0,25}?(?:내려앉|내리|쌓|흩날|날리|덮|떨어)/, 'snow', STRONG],
    [/눈에\s?(?:젖|덮인|덮여)|(?<![가-힣])눈\s?(?:묻은|덮인|쌓인)|쌓인\s?눈|설원|눈밭/, 'snow', WEAK],
  ];

  function splitSentences(line) {
    return String(line)
      .replace(/^\s*나레이터\s*:\s*/, '')
      .replace(/\s+/g, ' ')
      .split(/(?<=[.!?…])\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
  }

  function addMax(target, cls, score) {
    if (!target[cls] || target[cls] < score) target[cls] = score;
  }

  // 문장 하나를 분석한다. 상태는 바꾸지 않는다.
  function analyzeSentence(raw) {
    const out = { time: {}, weather: {}, stop: false, jump: false };
    out.jump = JUMP.test(raw);
    out.stop = STOP.test(raw);

    let s = raw;
    for (const re of REMOVE) s = s.replace(re, ' ');

    const skipAll = HABIT.test(s) || FLASHBACK.test(s);
    const skipTime = skipAll || CONDITIONAL.test(s);

    if (!skipTime) {
      const hc = hourCue(s);
      if (hc) addMax(out.time, hc[0], hc[1]);
      const sc = shortLineCue(s);
      if (sc) addMax(out.time, sc[0], sc[1]);
      for (const [re, cls, score] of TIME_CUES) if (re.test(s)) addMax(out.time, cls, score);
    }
    if (!skipAll && !out.stop) {
      for (const [re, cls, score] of WEATHER_CUES) if (re.test(s)) addMax(out.weather, cls, score);
    }
    return out;
  }

  // 줄 단위로 상태를 이어 가는 추적기
  function createTracker() {
    let time = 'none';
    let weather = 'none';
    let tScore = {};
    let wScore = {};

    function best(scores) {
      let cls = null;
      let max = 0;
      for (const [k, v] of Object.entries(scores)) if (v > max) { max = v; cls = k; }
      return [cls, max];
    }

    // 반환: { time, weather, fired: { time, weather } }
    //   fired.time / fired.weather: 이 줄이 근거가 된 판정 (없으면 null, 날씨가 그치면 'clear')
    function feed(line) {
      for (const k in tScore) tScore[k] *= DECAY;
      for (const k in wScore) wScore[k] *= DECAY;
      const lineTime = {};
      const lineWeather = {};
      let stopped = false;

      for (const sentence of splitSentences(line)) {
        const a = analyzeSentence(sentence);
        if (a.jump) {
          time = 'none'; weather = 'none'; tScore = {}; wScore = {};
        }
        if (a.stop) {
          weather = 'none'; wScore = {}; stopped = true;
        }
        for (const [k, v] of Object.entries(a.time)) { tScore[k] = (tScore[k] || 0) + v; addMax(lineTime, k, v); }
        for (const [k, v] of Object.entries(a.weather)) { wScore[k] = (wScore[k] || 0) + v; addMax(lineWeather, k, v); }
      }

      const [tBest, tMax] = best(tScore);
      if (tBest && tMax >= THRESHOLD) time = tBest;
      const [wBest, wMax] = best(wScore);
      if (wBest && wMax >= THRESHOLD) weather = wBest;

      // 이 줄의 단서가 지금 보이는 장면을 받쳐 주면 "이 줄이 근거"로 본다
      const fired = { time: null, weather: stopped ? 'clear' : null };
      const [lt] = best(lineTime);
      if (lt && lt === time) fired.time = lt;
      const [lw] = best(lineWeather);
      if (lw && lw === weather) fired.weather = lw;

      return { time, weather, fired };
    }

    function reset() {
      time = 'none'; weather = 'none'; tScore = {}; wScore = {};
    }

    return { feed, reset, get time() { return time; }, get weather() { return weather; } };
  }

  return { createTracker, analyzeSentence, splitSentences };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = SceneRules;
