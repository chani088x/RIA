// 나뉜 레이어(parts.json)를 보고 본을 심고, 메시와 흔들림을 넣고, 기본 애니메이션을 만든다.
// 좌표는 뼈대 도구와 같다: 캔버스 아래 가운데가 (0, 0), y는 위쪽.
'use strict';
const { mouth } = require('./mouth.js'), { split } = require('./locks.js'), { joints, draft, grow, FACE } = require('./tree.js'), { ranges } = require('./range.js'), { lids, lineOf, gaze } = require('./eyes.js'), { measure, volume, head } = require('./head.js'), B = require('../bone-editor/runtime.js');

const HEAD = ['face', 'ears', 'headwear'], FEATURES = ['nose', 'mouth', 'eyewear', 'eyebrow'], EYE = ['eyewhite', 'irides', 'eyelash'];
// 레이어 이름의 '-' 뒤가 이런 말이면 몸에 붙지 않고 따로 흔들린다
const HANG = /고리|방울|펜던트|열쇠|지퍼/, SOFT = /깃|리본|넥타이|스카프|망토|자락|프릴|레이스/; // 매달린 단단한 것(휘지 않고 추처럼), 늘어진 천
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), round = v => Math.round(v * 10) / 10;

// 이름은 달라도 도구가 아는 사람의 부위
const ALIAS = [[/땋은|묶은|꽁지|양갈래|포니/, 'side hair'], [/모자|헬멧|왕관/, 'headwear'], [/치마|바지|스커트/, 'bottomwear'], [/셔츠|재킷|코트|조끼|드레스|원피스/, 'topwear']];
const BEAST = /앞다리|뒷다리|앞발|뒷발/; // 네발짐승은 얼굴이 있어도 사람처럼 골반 위에 세우지 않는다

// plan: 설계도({ 부위: { 이름: { 붙은곳, 본, 움직임, 세기 } }, 관절: { 본 이름: { 붙은곳, 본, 자식, 그림 } }, 가닥: { 머리카락 그림: [길, …] }, 앞뒤: { 머리카락 그림: [뒤에서 앞으로 적은 가닥 번호] }, 가닥칠: { 머리카락 그림: { 가닥 번호: [덧그린 길, …] } }, 갈래: { 머리카락 그림: { 가닥 번호: 달릴 가닥 번호 } } }). 적힌 부위는 설계도대로 하고, 도구가 모르는 부위는 이 자리에서 채워 넣는다
// 사람의 팔, 다리, 신발, 꼬리, 날개도 설계도가 맡는다(팔다리가 휘지 않는다). plan을 주지 않으면 예전 초벌 그대로다: 그 본 이름에 기대는 옛 다듬기.js가 있다
function rig(p, parts, [W, H], { plan } = {}) {
  ranges(plan); // 잘못 적은 범위는 만들기 전에 알린다
  const notes = [], ops = [], ends = {}, angle = { root: 0 }; // angle: 본이 화면에서 향하는 각도(라디안)
  // 레이어마다 화면 좌표의 범위와, 불투명한 점을 훑는 함수
  const fit = q => {
    const [x0, y0, x1, y1] = q.box;
    Object.assign(q, { l: x0 - W / 2, r: x1 - W / 2, t: H - y0, b: H - y1, w: x1 - x0, h: y1 - y0, cx: (x0 + x1) / 2 - W / 2, cy: H - (y0 + y1) / 2 });
    q.each = f => { // f(x, y): 불투명한 점마다. 큰 그림은 건너뛰며 본다
      const im = p.doc.images[q.name], a = q.alpha ||= p.alpha(q.name), step = Math.max(1, Math.round(Math.max(im.w, im.h) / 300));
      for (let j = 0; j < im.h; j += step) for (let i = 0; i < im.w; i += step) if (a[j * im.w + i] > 100) f(q.l + (i + .5) * q.w / im.w, q.t - (j + .5) * q.h / im.h);
    };
    return q;
  };
  parts.forEach(fit);
  const all = (tag, side) => parts.filter(q => q.tag === tag && (side === undefined || q.side === side));
  const union = list => list.length ? (b => ({ ...b, w: b.r - b.l, h: b.t - b.b, cx: (b.l + b.r) / 2, cy: (b.t + b.b) / 2 }))({ l: Math.min(...list.map(q => q.l)), r: Math.max(...list.map(q => q.r)), t: Math.max(...list.map(q => q.t)), b: Math.min(...list.map(q => q.b)) }) : null;
  const kind = q => { const n = q.wear && ['topwear', 'bottomwear', 'legwear', 'handwear', 'neckwear'].includes(q.tag) ? q.name.split('-')[1] || '' : ''; return HANG.test(n) ? 'hang' : SOFT.test(n) ? 'soft' : ''; };
  const one = tag => union(all(tag)), names = list => list.map(q => q.name), fixed = tag => all(tag).filter(q => !kind(q)), loose = tag => all(tag).filter(kind);
  // 같은 쪽의 몸 부위와 그 위에 입힌 옷('왼팔', '왼팔-소매')은 한 묶음: 몸이 앞에 오고, 본은 몸을 보고 심는다
  const groups = tag => { const g = {}; for (const q of fixed(tag)) (g[q.side || q.name] ||= []).push(q); return Object.values(g).map(l => l.sort((a, b) => !!a.wear - !!b.wear)); };
  const bone = (name, parent, from, to) => { ops.push({ op: 'bone', name, parent, from: from.map(round), to: to.map(round) }); angle[name] = Math.atan2(to[1] - from[1], to[0] - from[0]); ends[name] = [from, to]; return name; };
  const put = (list, to) => { if (list.length) ops.push({ op: 'slotBone', slots: names(list), bone: to }); };
  const mid = (q, x0, x1, y0, y1) => { let n = 0, sx = 0, sy = 0; q.each((x, y) => { if (x >= x0 && x < x1 && y >= y0 && y < y1) { n++; sx += x; sy += y; } }); return n ? [sx / n, sy / n] : null; };

  // ── 옷과 천: 위는 몸에 붙고 아래는 늘어져 흔들린다 ──
  // 매달림, 바람결, 한계: 길이 long 안에서 기울기의 droop배만큼(지수) 아래로 늘어지고, 바람에 sway도까지 휘고, 빨리 움직이면 sweep도까지 뒤로 쓸린다. 그림이 커도 작아도 같은 모양이 된다
  const air = (long, droop, sway, limit, sweep = 0) => ({ ...(sweep && { drag: Math.round(1e5 * sweep / long) / 1e3 }), hang: Math.round(1e5 * droop / long) / 1e3, gust: Math.round(1e5 * sway / long) / 1e3, limit });
  const drapes = [], swings = [], droops = [], told = [];
  const span = (q, y0, y1) => { let l = Infinity, r = -Infinity; q.each((x, y) => { if (y >= y0 && y <= y1) { l = Math.min(l, x); r = Math.max(r, x); } }); return l < r ? [l, r] : [q.l, q.r]; };
  const low = (q, x, w) => { let v = Infinity; q.each((i, j) => { if (Math.abs(i - x) <= w) v = Math.min(v, j); }); return v < q.t ? v : q.b; };
  const lerp = (a, b, k) => a + (b - a) * k;
  // q를 왼쪽에서 오른쪽으로 n줄, 줄마다 k마디로 늘어뜨린다. 주름처럼 위의 폭에서 밑단의 폭으로 벌어진다. list: 같은 본을 쓸 레이어들
  const drape = (list, q, base, parent, n, k) => {
    const [tl, tr] = span(q, q.t - .15 * q.h, q.t), top = q.t - .04 * q.h, chains = Array.from({ length: n }, (_, i) => {
      const s = n > 1 ? lerp(.05, .95, i / (n - 1)) : .5, a = [lerp(tl, tr, s), top], hem = lerp(q.l, q.r, s), b = [hem, Math.min(low(q, hem, .04 * q.w), top - .2 * q.h)];
      const chain = Array.from({ length: k }, (_, j) => bone(`${base}${i + 1}-${j + 1}`, j ? `${base}${i + 1}-${j}` : parent, [0, 1].map(c => lerp(a[c], b[c], j / k)), [0, 1].map(c => lerp(a[c], b[c], (j + 1) / k))));
      ops.push({ op: 'physics', bone: chain[0], inertia: .4, strength: 90, damping: .13, ...air(Math.hypot(b[0] - a[0], b[1] - a[1]), .6, 0, 14) }); drapes.push({ chain, i }); return chain;
    });
    ops.push({ op: 'slotBone', slots: names(list), bone: parent }, { op: 'bind', slots: names(list), bones: chains.flat(), gap: round(Math.max(q.w, q.h) / 16) }, { op: 'weight', slots: names(list), bone: parent, at: [q.l, q.t].map(round), to: [q.r, q.t].map(round), r: round(.3 * q.h) });
    told.push(`${q.name} ${n}줄`); return chains;
  };

  // ── 애니메이션 도우미 ──
  const L = 4; // 사람의 대기와 입 움직임의 길이(초)
  const smooth = '부드럽게', move = (name, dx, dy) => { const par = p.doc.bones.find(b => b.name === name).parent, a = -(angle[par] || 0); return [round(dx * Math.cos(a) - dy * Math.sin(a)), round(dx * Math.sin(a) + dy * Math.cos(a))]; };
  const key = (anim, boneName, prop, list) => ({ op: 'keys', anim, bone: boneName, [prop]: list, curve: smooth });
  const wave = (len, amp, shift = 0, n = 24) => Array.from({ length: n + 1 }, (_, i) => [round(len * i / n * 100) / 100, round(amp * Math.sin(2 * Math.PI * (i / n - shift)) * 100) / 100]);
  const flow = (anim, boneName, prop, list) => ({ ...key(anim, boneName, prop, list), curve: '선형' }); // 물결용: '부드럽게'는 키마다 멈춰서 이어지는 흔들림이 끊겨 보인다
  const lag = .07, late = (list, d = lag) => list.map(([s, v], i) => [i && i < list.length - 1 ? round((s + d) * 100) / 100 : s, v]); // 겹침: 한 단계 늦는 시간(30fps에서 2장). 처음과 끝 키는 그대로 둔다

  // ── 눈과 입 ──
  const flat = (name, parent, at, len) => bone(name, parent, at, [at[0] + len, at[1]]); // 오른쪽을 보는 짧은 본: 가로·세로 배율이 화면과 맞는다
  // 눈 심기. '이목구비' 본이 먼저 있어야 한다
  const seat = cross => { // cross: 얼굴의 십자선을 쟀다(기운 얼굴에 맞춰 돌린다)
    const eyes = [];
    // 눈 기울기: 두 눈 중심을 잇는 선. 눈·눈꺼풀 본을 이 방향으로 눕혀야 감을 때 속눈썹이 눈 모양을 따라 내려온다
    const ec = ['l', 'r'].map(sd => union([...all('eyewhite', sd), ...all('irides', sd)]) || union(all('eyelash', sd))).filter(Boolean).sort((p, q) => p.cx - q.cx);
    const th = cross ? Math.atan2(cross.눈선[1][1] - cross.눈선[0][1], cross.눈선[1][0] - cross.눈선[0][0]) : ec.length === 2 ? Math.atan2(ec[1].cy - ec[0].cy, ec[1].cx - ec[0].cx) : 0, tilt = (name, parent, at, len) => bone(name, parent, at, [at[0] + len * Math.cos(th), at[1] + len * Math.sin(th)]);
    for (const side of ['l', 'r', '']) {
      const white = all('eyewhite', side), iris = all('irides', side), lash = all('eyelash', side), line = all('eyeline', side), E = union([...white, ...iris]) || union(lash);
      if (!E) continue;
      const pre = { l: '왼', r: '오른', '': '' }[side];
      if (cross && white.length && iris.length && lash.length && lineOf(p, white[0], lash[0], th)) { // 눈이 통째로 붙는 자리와 시선만 둔다. 감기는 모양은 속눈썹의 메시가 맡는다
        const at = tilt(`${pre}눈자리`, '이목구비', [E.cx, E.cy], E.w / 2), look = tilt(`${pre}시선`, at, [E.cx, E.cy], E.w / 4), low = all('lower lash', side); put([...white, ...line, ...lash, ...low], at); put(iris, look);
        iris.sort((a, b) => !!a.wear - !!b.wear); iris.forEach((q, i) => ops.push({ op: 'order', slots: q.name, above: (iris[i - 1] || white.at(-1)).name })); // 클리핑은 한 번에 하나뿐이다. 두 눈의 흰자가 먼저 쌓인 그림에서는 다른 눈의 클리핑이 눈동자를 지운다
        eyes.push({ at, look, E, pre, fold: { white: white[0], iris: iris[0], lash: lash[0], low: low[0], angle: th, end: iris.at(-1).name } }); continue;
      }
      const at = flat(`${pre}눈자리`, '이목구비', [E.cx, E.cy], E.w / 2), eye = tilt(`${pre}눈`, at, [E.cx, E.cy], E.w / 2), look = flat(`${pre}시선`, eye, [E.cx, E.cy], E.w / 4), lid = tilt(`${pre}눈꺼풀`, at, [E.cx, E.t], E.w / 2); // 눈자리: 고개 돌리기가 쓰는 본. 깜빡임이 쓰는 눈·눈꺼풀과 키가 겹치지 않는다
      put(white, eye); put(line, eye); put(iris, look); put(lash, lid);
      const low = all('lower lash', side), under = low.length ? tilt(`${pre}아래눈꺼풀`, at, [E.cx, E.b], E.w / 2) : null; put(low, under); // 아래 속눈썹: 감을 때 조금 올라와 윗속눈썹과 만난다 // 테두리선은 눈과 함께 접히고, 속눈썹만 내려온다
      if (white.length && iris.length) { // 눈동자는 눈 모양 안에서만 보인다. 아래는 흰자의 끝까지, 위는 속눈썹 두께의 가운데까지: 속눈썹 위로도 흰자 밖으로도 나오지 않는다
        iris.sort((a, b) => !!a.wear - !!b.wear); iris.slice(1).forEach((q, i) => ops.push({ op: 'order', slots: q.name, above: iris[i].name })); // 반사광이 눈동자 바로 위에 있어야 같이 잘린다
        const edge = (list, x) => { let lo = Infinity, hi = -Infinity; for (const q of list) q.each((i, j) => { if (Math.abs(i - x) <= 1.5) { lo = Math.min(lo, j); hi = Math.max(hi, j); } }); return lo <= hi && [lo, hi]; };
        const Wh = union(white), under = [], over = [];
        for (let i = 0; i <= 12; i++) { const x = Wh.l + Wh.w * i / 12, a = edge(white, x), b = edge(lash, x); if (a) { under.push([x, a[0] - 1]); over.unshift([x, b && b[1] > a[1] ? (a[1] + b[1]) / 2 : a[1]]); } }
        if (under.length > 2) ops.push({ op: 'clip', slot: iris[0].name, points: [...under, ...over].map(v => v.map(round)), end: iris.at(-1).name }, { op: 'slotBone', slots: `${iris[0].name} 클리핑`, bone: eye });
      }
      eyes.push({ at, eye, look, lid, under, E, hide: names([...white, ...iris, ...line]) });
    }
    return { eyes, th };
  };
  const blinkEyes = ({ eyes: every, th }) => { const eyes = every.filter(e => !e.fold), fine = every.filter(e => e.fold);
    if (fine.length) { lids(p, fine.map(e => e.fold)); const brows = fine.filter(e => p.doc.bones.some(b => b.name === `${e.pre}눈썹 본`)); // 감을 때 눈썹도 조금 내려온다. 좌우를 따로 둬서 윙크도 된다
      p.edit([...brows.map(e => ({ op: 'keys', anim: '눈모양', bone: `${e.pre}눈썹 본`, translate: [[0, 0, round(.02 * e.E.w)], [.1, 0, 0], [1.1, 0, round(-.14 * e.E.w)]] })), { op: 'addParam', anim: '눈모양', name: '눈감기' }, { op: 'param', anim: '눈깜빡임', from: '눈모양', curve: smooth, value: [[0, .1], [1.3, .1], [1.43, 1.1], [1.5, 1.1], [1.7, .06], [1.8, .1], [3, .1]] }]); } // 빠르게 감고, 잠깐 머물고, 조금 더 떴다가 자리를 잡는다
    if (!eyes.length) return; // 눈꺼풀이 내려오고 눈이 납작해지며 사라진다. 눈도 같이 내려가야 감기는 중간에 속눈썹 위로 비치지 않는다
    const t = [0, 1.3, 1.39, 1.47, 1.6, 3], shut = [0, 0, 1, 1, 0, 0], blink = [];
    const H = Math.max(...eyes.map(e => e.E.h)); // 양쪽 속눈썹이 같은 거리만큼 움직인다
    for (const { eye, lid, under, hide } of eyes) {
      const drop = H * (under ? .62 : .5), up = H * .12;
      if (under) blink.push(key('눈깜빡임', under, 'translate', t.map((s, i) => [s, ...move(under, shut[i] ? -up * Math.sin(th) : 0, shut[i] ? up * Math.cos(th) : 0)])), key('눈깜빡임', under, 'scale', t.map((s, i) => [s, 1, shut[i] ? .6 : 1])));
      blink.push(key('눈깜빡임', eye, 'scale', t.map((s, i) => [s, 1, shut[i] ? .08 : 1])), key('눈깜빡임', eye, 'translate', t.map((s, i) => [s, ...move(eye, 0, shut[i] ? -drop * .4 : 0)])), key('눈깜빡임', lid, 'translate', t.map((s, i) => [s, ...move(lid, shut[i] ? drop * Math.sin(th) : 0, shut[i] ? -drop * Math.cos(th) : 0)])), key('눈깜빡임', lid, 'scale', t.map((s, i) => [s, 1, shut[i] ? .55 : 1])));
      if (hide.length) blink.push({ op: 'keys', anim: '눈깜빡임', slot: hide, color: t.map((s, i) => [s, 1, 1, 1, shut[i] ? 0 : 1]) });
    }
    p.edit(blink);
  };
  // 입: '입모양'의 시간이 벌어진 정도다(0초가 다문 입, 1초가 크게 벌린 입). 움직임은 그 값을 따라간다
  const talk = (th, to = '이목구비') => {
    const rest = M && mouth(p, lips.filter(q => q === M || /-(다문|조금|크게)$/.test(q.name)), th, to);
    if (rest == null) { if (M) notes.push('다문 입과 벌린 입이 다 있어야 입이 움직입니다. 원본이 벌린 입이면 입-다문, 다문 입이면 입-크게를 더 뽑아 주세요'); } else {
      notes.push(`입: ${names(lips).join(', ')}의 윤곽을 이어서 여닫습니다`);
      const open = (anim, list) => ({ op: 'param', anim, from: '입모양', value: list, curve: smooth }), form = (anim, list) => key(anim, '입 본', 'scale', list.map(([t, x]) => [t, x, 1])); // form: 입의 너비. '오·우'는 좁고 '이'는 넓다
      p.edit([{ op: 'addParam', anim: '입모양', name: '입벌리기', min: 0, max: 1, value: rest }]);
      // 입움직임(대기에 겹친다): 벌린 입은 내쉴 때 다물었다가 다시 벌어지고, 다문 입은 들이쉴 때 살짝 열린다
      p.edit(rest > .5 ? [open('입움직임', [[0, rest], [1.9, rest], [2.25, 0], [2.75, 0], [3.2, rest], [L, rest]]), form('입움직임', [[0, 1], [1.9, 1], [2.25, 1.04], [2.75, 1.04], [3.2, .98], [3.5, 1], [L, 1]])]
        : [open('입움직임', [[0, rest], [.7, rest], [1.2, .22], [1.6, .18], [2.2, rest], [L, rest]]), form('입움직임', [[0, 1], [.7, 1], [1.2, .95], [2.2, 1], [L, 1]])]);
      // 말하기: 두 마디를 말하고 쉰다. 소리마다 벌어지는 크기와 너비가 다르고, 말하는 중에는 거의 다물지 않는다. 벌릴 때는 빠르고 다물 때는 느리다
      p.edit([open('말하기', [[0, 0], [.2, 0], [.33, .7], [.45, .35], [.57, .95], [.72, .12], [.83, .5], [.95, .28], [1.08, .85], [1.27, .4], [1.5, 0], [2, 0], [2.12, .45], [2.23, .15], [2.36, 1], [2.53, .3], [2.65, .6], [2.78, .08], [2.9, .75], [3.1, .5], [3.45, 0], [L, 0]]),
        form('말하기', [[0, 1], [.2, 1], [.33, 1.03], [.45, .9], [.57, 1], [.72, .84], [.83, .86], [.95, 1.06], [1.08, 1.02], [1.5, 1], [2, 1], [2.12, 1.08], [2.23, .95], [2.36, .98], [2.53, .84], [2.65, .85], [2.9, 1.04], [3.1, 1.05], [3.45, 1], [L, 1]])]);
    }
  };

  // ── 설계도: 사람이 아닌 그림의 모든 부위와, 사람 그림에서 도구가 모르는 부위 ──
  const lines = plan ? plan.부위 ||= {} : {}, HOME = { handwear: '몸통', wings: '몸통', legwear: '골반', tail: '골반' }, was = new Map(), say = m => notes.push(m);
  if (plan) for (const q of parts) { const [, tag] = q.tag === 'objects' && ALIAS.find(([r]) => r.test(q.name.split('-')[0])) || []; if (tag) { q.tag = tag; q.side = { 왼: 'l', 오: 'r' }[q.name[0]] || ''; } was.set(q, q.tag); if (lines[q.name] || HOME[q.tag] || q.tag === 'footwear') q.tag = 'objects'; }
  for (const n of Object.keys(lines)) if (!parts.some(q => q.name === n)) say(`설계도의 '${n}'은(는) 레이어에 없어서 건너뜁니다`);
  if (!plan && !one('face') && !['eyewhite', 'irides', 'front hair'].some(t => all(t).length)) { say('얼굴을 찾지 못해서 본을 심지 않았습니다'); return notes; }
  const human = !plan || (all('face').length || all('front hair').length) && !parts.some(q => BEAST.test(q.name)), scene = !human && parts.some(q => q.name === '배경');
  const lineOk = l => Array.isArray(l) && l.length > 1 && l.every((v, i) => Array.isArray(v) && v.length === 2 && v.every(Number.isFinite) && !(i && v[0] === l[i - 1][0] && v[1] === l[i - 1][1]));
  for (const [n, list] of Object.entries(plan?.가닥 || {})) { // 가닥: 그림마다 길의 목록, 길은 점 [x, y]가 둘 이상
    if (!human || !['front hair', 'back hair', 'side hair'].some(t => all(t).some(q => q.name === n && !q.wear))) throw new Error(`설계도: 가닥의 '${n}'은(는) 사람의 머리카락 그림이 아닙니다`);
    if (!Array.isArray(list) || !list.length || !list.every(lineOk)) throw new Error(`설계도: 가닥의 '${n}'에는 길마다 서로 다른 점을 뿌리부터 둘 이상 [[x, y], [x, y], …]로 적습니다`);
  }
  for (const [n, marks] of Object.entries(plan?.가닥칠 || {})) if (!Object.entries(marks || {}).every(([k, l]) => plan.가닥?.[n]?.[k - 1] && Array.isArray(l) && l.every(lineOk))) throw new Error(`설계도: 가닥칠의 '${n}'에는 { "가닥 번호": [길, …] }로 적습니다. 번호는 가닥에 있어야 합니다`);
  for (const [n, to] of Object.entries(plan?.갈래 || {})) for (const [k, v] of Object.entries(to || {})) if (!plan.가닥?.[n]?.[k - 1] || !Number.isInteger(v) || v < 1 || v >= +k) throw new Error(`설계도: 갈래의 '${n}'에는 { "가닥 번호": 달릴 가닥 번호 }로 적습니다. 달릴 가닥은 가닥에 먼저 적은 것이어야 합니다`);
  for (const [n, list] of Object.entries(plan?.앞뒤 || {})) { const want = plan.가닥?.[n]?.map((_, i) => i + 1); if (!want || !Array.isArray(list) || [...list].sort((a, b) => a - b).join() !== want.join()) throw new Error(`설계도: 앞뒤의 '${n}'에는 가닥의 번호를 뒤에서 앞으로 빠짐없이 한 번씩 적습니다(${want ? `1~${want.length}` : '가닥에 없는 그림입니다'})`); }
  const byPlan = (todo, opt = {}) => { // 본이 다 심긴 뒤에 부른다
    const at = n => p.doc.slots.findIndex(s => s.name === n), list = parts.slice().sort((a, b) => at(a.name) - at(b.name)), said = draft(list, [W, H], new Set(names(todo)), lines, { scene, ...opt }); notes.push(...said.notes);
    const flush = (...a) => { const [o, d, t] = [ops, drapes, told].map(l => l.length), made = drape(...a); p.edit(ops.splice(o)); drapes.length = d; told.length = t; return made; };
    return { host: said.host, bones: grow(p, list, [W, H], lines, B, { scene, drape: flush, ...opt }) };
  };
  // 입: 모양이 다른 그림('입-다문', '입-조금', '입-크게' …)은 '입' 슬롯 하나에 모은다. 그리는 순서를 바꾸기 전에 모은다: 첫 슬롯이 달라지면 이름도 달라진다
  const lips = all('mouth').sort((a, b) => !!a.wear - !!b.wear), M = lips[0];
  if (lips.length > 1) {
    const first = p.doc.slots.find(s => names(lips).includes(s.name)).name;
    p.edit([{ op: 'gather', slots: names(lips), ...(first !== '입' && { name: '입' }) }, { op: 'setSlot', slots: '입', att: M.name }]);
    parts = parts.filter(q => !lips.includes(q)).concat({ ...M, name: '입' });
  }
  if (!human) {
    const features = parts.filter(q => FACE.has(q.tag)), rest = parts.filter(q => !FACE.has(q.tag)); if (!rest.length) { notes.push('몸이 될 부위가 없어서 본을 심지 않았습니다'); return notes; }
    joints(p, plan.관절, v => [v[0] - W / 2, H - v[1]]); const { host } = byPlan(rest, { L: plan.길이 ||= scene ? 8 : 4 });
    if (features.length) { const G = union(features); flat('이목구비', p.doc.slots.find(s => s.name === host).bone, [G.cx, G.cy], G.w / 4); put(features, '이목구비'); const made = seat(); p.edit(ops); blinkEyes(made); talk(made.th); }
    notes.push(`설계도대로 심은 본 ${p.doc.bones.length}개${scene ? '(배경)' : ''}, 애니메이션: ${Object.keys(p.doc.anims).join(', ') || '없음'}`); return notes;
  }

  parts = parts.filter(q => q.name !== '배경'); // 캐릭터와 배경은 따로 만든다. 같이 있으면 배경은 가만히 둔다
  const F = one('face') || union([...all('eyewhite'), ...all('irides'), ...all('front hair')]);
  const u = F.h; // 얼굴 높이: 다른 길이의 기준

  // 눈코입이 얼굴 뒤로 들어가 있으면 얼굴 바로 앞으로 꺼낸다(앞뒤 추정이 틀리는 일이 있다)
  const order = p.doc.slots.map(s => s.name), face = all('face')[0];
  if (face) for (const tag of ['mouth', 'nose', 'eyewhite', 'irides', 'eyeline', 'eyelash', 'eyebrow']) for (const q of all(tag)) {
    const under = { irides: all('eyewhite', q.side)[0], eyeline: all('irides', q.side)[0] || all('eyewhite', q.side)[0], eyelash: all('irides', q.side)[0] || all('eyewhite', q.side)[0] }[tag] || face;
    if (order.indexOf(q.name) < order.indexOf(under.name)) { ops.push({ op: 'order', slots: q.name, above: under.name }); order.splice(order.indexOf(q.name), 1); order.splice(order.indexOf(under.name) + 1, 0, q.name); }
  }

  // ── 몸의 축: 골반 → 몸통 → 목 → 머리 ──
  const N = one('neck'), T = union(fixed('topwear')), Bw = union(fixed('bottomwear')), hair = union([...all('front hair'), ...all('back hair'), ...all('headwear'), F]);
  const headAt = [F.cx, F.b + .12 * u], chest = [N ? N.cx : F.cx, N ? N.b + .3 * N.h : F.b - .35 * u];
  const stand = plan && !Bw && !T ? parts.filter(q => was.get(q) === 'legwear' && !q.wear) : [], mean = f => stand.reduce((s, q) => s + f(q), 0) / stand.length; // 옷의 이름을 몰라도 다리가 있으면 골반은 다리 위 끝에 있다
  const waistY = stand.length ? mean(q => q.t - .08 * q.h) + .5 * u : Math.min(chest[1] - .5 * u, Bw ? Bw.t - .08 * Bw.h : T ? T.b + .1 * T.h : chest[1] - 1.5 * u), hipX = Bw ? Bw.cx : T ? T.cx : stand.length ? mean(q => span(q, q.t - .1 * q.h, q.t).reduce((a, b) => a + b) / 2) : chest[0];
  const hip = [hipX, Bw ? Bw.t - .45 * Bw.h : waistY - .5 * u], waist = [(hipX + chest[0]) / 2, waistY];
  bone('골반', 'root', hip, waist); bone('몸통', '골반', waist, chest); bone('목', '몸통', chest, headAt); bone('머리', '목', headAt, [headAt[0], hair.t]);
  const sided = q => !!q.side; // 좌우로 나뉜 다리와 그 신발은 아래에서 본을 심는다
  put([...all('legwear'), ...all('footwear')].filter(q => !sided(q)).concat(plan ? [] : all('objects')), 'root');
  put(all('bottomwear'), '골반');
  put([...all('neck'), ...all('neckwear'), ...all('wings')], '몸통');
  if (T) ops.push({ op: 'slotBone', slots: names(fixed('topwear')), bone: '몸통' }, { op: 'bind', slots: names(fixed('topwear')), bones: ['골반', '몸통'], gap: round(Math.max(T.w, T.h) / 12) });

  // ── 길쭉한 것(팔, 꼬리): 가장 긴 방향으로 본 두 개를 잇고 메시를 연결한다 ──
  const limb = (list, base, parent, near) => {
    const q = list[0];
    let n = 0, mx = 0, my = 0, xx = 0, xy = 0, yy = 0;
    q.each((x, y) => { n++; mx += x; my += y; }); mx /= n; my /= n;
    q.each((x, y) => { xx += (x - mx) ** 2; xy += (x - mx) * (y - my); yy += (y - my) ** 2; });
    const th = .5 * Math.atan2(2 * xy, xx - yy), d = [Math.cos(th), Math.sin(th)], ts = [];
    q.each((x, y) => ts.push((x - mx) * d[0] + (y - my) * d[1])); ts.sort((a, b) => a - b);
    let t0 = ts[Math.floor(ts.length * .03)], t1 = ts[Math.floor(ts.length * .97)];
    const at = t => { let k = 0, sx = 0, sy = 0; const band = (t1 - t0) * .08; q.each((x, y) => { if (Math.abs((x - mx) * d[0] + (y - my) * d[1] - t) < Math.abs(band)) { k++; sx += x; sy += y; } }); return k ? [sx / k, sy / k] : [mx + d[0] * t, my + d[1] * t]; };
    const far = pt => Math.hypot(pt[0] - near[0], pt[1] - near[1]);
    if (far(at(t1)) < far(at(t0))) [t0, t1] = [t1, t0]; // 몸에 가까운 쪽에서 시작한다
    let a = at(t0), m = at((t0 + t1) / 2), b = at(t1);
    const hand = list.find(o => /-손/.test(o.name)); // 손이 따로 있으면(허리에 짚은 손 등) 팔이 접혀 있어도 팔꿈치를 안다: 어깨와 손을 이은 선에서 가장 먼 곳
    if (hand) { b = [hand.cx, hand.cy]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]), off = []; q.each((x, y) => off.push([Math.abs((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) / L, x, y])); off.sort((p, r) => r[0] - p[0]);
      const top = off.slice(0, Math.ceil(off.length * .02)), elbow = [1, 2].map(c => top.reduce((s, v) => s + v[c], 0) / top.length); if (top[0][0] > .25 * L) m = elbow.map((v, c) => (a[c] + b[c]) / 2 + (v - (a[c] + b[c]) / 2) * .8); }
    bone(`${base}1`, parent, a, m); bone(`${base}2`, `${base}1`, m, b);
    ops.push({ op: 'slotBone', slots: names(list), bone: `${base}1` }, { op: 'bind', slots: names(list), bones: [`${base}1`, `${base}2`], gap: round(Math.max(q.w, q.h) / 14) });
    return [`${base}1`, `${base}2`];
  };
  const arms = groups('handwear').map(l => limb(l, l[0].name, '몸통', [chest[0] + (l[0].cx - chest[0]) * .3, chest[1]]));
  // 다리: 골반에서 발목까지 두 마디. 발목은 IK로 땅에 붙여 둬서 골반이 움직여도 발이 미끄러지지 않는다
  const legs = groups('legwear').filter(l => sided(l[0])).map(l => {
    const q = l[0], pair = limb(l, q.name, '골반', [q.cx, hip[1]]), shoes = all('footwear', q.side), S = union(shoes), tip = ends[pair[1]][1];
    ops.push({ op: 'ik', bone: pair[1], count: 2 });
    if (S) { // 발은 땅(발목 IK의 타깃)에 붙어 있고, 신발 목만 정강이를 따라 기운다. 안쪽(다리 뒤)과 앞자락(다리 앞)이 똑같이 움직인다
      const foot = bone(q.name.replace('다리', '발'), `${pair[1]}-target`, tip, [tip[0], Math.min(S.b, tip[1] - .1 * S.h)]);
      ops.push({ op: 'slotBone', slots: names(shoes), bone: foot }, { op: 'bind', slots: names(shoes), bones: [foot, pair[1]], gap: round(S.h / 12) }, { op: 'weight', slots: names(shoes), bone: foot, at: [S.l, S.b].map(round), to: [S.r, S.b].map(round), r: round(.7 * S.h) });
      if (!shoes.some(o => /-앞/.test(o.name)) && S.t - q.b > .25 * S.h && order.indexOf(shoes[0].name) > order.indexOf(q.name)) notes.push(`${shoes[0].name}이(가) 다리를 덮습니다. 빈 신발 입구가 다리 앞에 보이면 신발의 앞자락만 '${shoes[0].name}-앞'으로 따로 뽑아 주세요`);
    }
    return pair;
  });
  let tails = groups('tail').map(l => limb(l, l[0].name, '골반', hip));
  for (const [first] of tails) ops.push({ op: 'physics', bone: first, strength: 60, damping: .15 }); // 이 도구의 감쇠는 60분의 1초마다 없애는 비율이다. Spine 자료의 .85(남기는 비율)를 그대로 넣으면 굳어서 제자리로 오는 데 10초가 걸린다

  // ── 옷: 위는 몸에 붙고 아래는 늘어져 흔들린다 ──
  const skirt = fixed('bottomwear').find(q => !q.wear);
  if (skirt) { // 바지는 흔들지 않는다: 밑단의 폭이 허리와 비슷하고 가운데가 가랑이까지 파여 있다
    const [tl, tr] = span(skirt, skirt.t - .15 * skirt.h, skirt.t), legsLow = [.25, .75].map(k => low(skirt, lerp(skirt.l, skirt.r, k), .1 * skirt.w)), crotch = Math.max(...[.4, .45, .5, .55, .6].map(k => low(skirt, lerp(skirt.l, skirt.r, k), .01 * skirt.w)));
    if (skirt.w > 1.35 * (tr - tl) || crotch - Math.max(...legsLow) < .25 * skirt.h) drape(fixed('bottomwear'), skirt, '치마 본', '골반', clamp(Math.round(skirt.w / (.5 * u)), 3, 5), clamp(Math.round(skirt.h / (.45 * u)), 2, 3));
  }
  const scarf = all('neckwear').filter(q => kind(q) === 'soft' || !q.wear && q.h > .45 * u && q.h > .6 * q.w); // 길게 늘어진 넥타이, 스카프
  for (const q of new Set([...loose('topwear'), ...loose('bottomwear'), ...loose('legwear'), ...loose('handwear'), ...loose('neckwear'), ...scarf])) {
    const limbOf = { legwear: legs, handwear: arms }[q.tag]?.find(([n]) => n.startsWith({ l: '왼', r: '오른' }[q.side] || ' ')), near = limbOf && limbOf.map(n => [n, Math.abs((ends[n][0][1] + ends[n][1][1]) / 2 - q.t)]).sort((a, b) => a[1] - b[1])[0][0];
    const parent = near || (q.tag === 'bottomwear' ? '골반' : '몸통');
    if (kind(q) !== 'hang') { drape([q], q, `${q.name} 본`, parent, clamp(Math.round(q.w / (.55 * u)), /깃/.test(q.name) ? 2 : 1, 5), clamp(Math.round(q.h / (.45 * u)), 1, 3)); continue; }
    const [tl, tr] = span(q, q.t - .12 * q.h, q.t), [bl, br] = span(q, q.b, q.b + .12 * q.h), name = bone(`${q.name} 본`, parent, [(tl + tr) / 2, q.t], [(bl + br) / 2, q.b]);
    put([q], name); ops.push({ op: 'physics', bone: name, inertia: .7, strength: 70, damping: .12, ...air(q.h, 1, 0, 25) }); swings.push({ name, q }); told.push(q.name);
  }
  // 소매: 팔보다 아래로 늘어진 자루가 있으면 그곳만 한 박자 늦게 흔들린다
  for (const l of groups('handwear')) { const pair = arms.find(([n]) => n === `${l[0].name}1`), q = l.find(o => /소매/.test(o.name)) || l[0], pts = [ends[pair[0]][0], ends[pair[0]][1], ends[pair[1]][1]];
    const above = [], under = []; // 팔의 가운뎃선에서 위로, 아래로 얼마나 부풀었나
    q.each((x, y) => { const [d, i, k, dy] = [0, 1].map(i => { const [a, b] = [pts[i], pts[i + 1]], dx = b[0] - a[0], ey = b[1] - a[1], k = clamp(((x - a[0]) * dx + (y - a[1]) * ey) / (dx * dx + ey * ey), 0, 1), oy = y - a[1] - ey * k; return [Math.hypot(x - a[0] - dx * k, oy), i, k, oy]; }).sort((a, b) => a[0] - b[0])[0];
      if (Math.abs(dy) > .7 * d && i + k > .3 && i + k < 1.95) (dy < 0 ? under : above).push([Math.abs(dy), x, y, i]); });
    const top = list => list.sort((a, b) => b[0] - a[0]).slice(0, Math.ceil(list.length * .04)), far = top(under), deep = far.at(-1)?.[0] || 0;
    if (deep - (top(above).at(-1)?.[0] || 0) < .12 * u) continue;
    const at = [1, 2].map(c => far.reduce((s, v) => s + v[c], 0) / far.length), name = bone(`${l[0].name} 소매 본`, pair[far[0][3]], [at[0], at[1] + .7 * deep], at);
    ops.push({ op: 'physics', bone: name, inertia: .6, strength: 45, damping: .12, ...air(deep, .7, 0, 20) }, { op: 'weight', slots: q.name, bone: name, at: at.map(round), r: round(.9 * deep), value: .85 }); droops.push(name); told.push(`${q.name} 늘어진 곳`);
  }
  if (told.length) notes.push(`흔들리는 옷: ${told.join(', ')}`);

  // ── 머리: 이목구비는 따로 움직일 수 있게 본을 둔다(고개 돌리기, 눈 깜빡임) ──
  flat('이목구비', '머리', [F.cx, F.cy], F.w / 4);
  put(HEAD.flatMap(t => all(t)), '머리'); put(FEATURES.flatMap(t => all(t)), '이목구비');
  flat('얼굴 본', '머리', [F.cx, F.cy], F.w / 4); put(all('face'), '얼굴 본'); // 고개를 돌리면 얼굴 살도 이목구비를 따라간다
  // 십자선: 두 눈과 얼굴이 있으면 기울기와 치우침을 재서 설계도에 적는다. 적혀 있으면 그대로 쓴다
  const both = ['r', 'l'].map(sd => all('eyewhite', sd)[0]).filter(Boolean).sort((a, b) => a.cx - b.cx), px = v => [v[0] + W / 2, H - v[1]].map(round), un = v => [v[0] - W / 2, H - v[1]];
  if (plan && !plan.얼굴 && both.length === 2 && all('face').length) { const m = measure({ eyes: both, nose: all('nose')[0], mouth: M, face: all('face')[0], hair: all('front hair')[0] }); plan.얼굴 = { ...Object.fromEntries(Object.entries(m).map(([k, v]) => [k, v.map(px)])), 각도: [30, 18] }; }
  const drawn = plan?.얼굴, bad = drawn && [['눈선', 2, 2], ['중심선', 2, 4], ['머리', 2, 2], ['각도', 2, 2]].find(([k, a, b]) => !(Array.isArray(drawn[k]) && drawn[k].length >= a && drawn[k].length <= b && drawn[k].flat().every(Number.isFinite) && (k === '각도' || drawn[k].every(v => v.length === 2))));
  if (bad) throw new Error(`설계도: 얼굴의 ${bad[0]}을(를) 읽을 수 없습니다. 이 줄을 지우면 다시 잽니다`);
  if (drawn?.제한 && !(Array.isArray(drawn.제한) && drawn.제한.length === 2 && drawn.제한.every(v => Number.isFinite(v) && v > 0))) throw new Error('설계도: 얼굴의 제한은 [화면 왼쪽으로 도는 각도, 오른쪽으로 도는 각도]로 적습니다. 0보다 커야 합니다. 지우면 다시 정합니다');
  const cross = drawn && all('face').length && Object.fromEntries(['눈선', '중심선', '머리'].map(k => [k, drawn[k].map(un)]));
  const { eyes, th } = seat(cross), seats = []; // seats: [본, 얼굴 면에서 나온 정도(얼굴 폭 단위)]
  if (cross) {
    const sit = (q, name, out, more) => { seats.push([bone(name, '이목구비', [q.cx, q.cy], [q.cx + q.w / 2 * Math.cos(th), q.cy + q.w / 2 * Math.sin(th)]), out]); put(more || [q], name); };
    for (const e of eyes) { seats.push([e.look, -.04]); const brow = all('eyebrow', { 왼: 'l', 오른: 'r', '': '' }[e.pre]); if (brow.length) { const q = brow[0], name = `${e.pre}눈썹 본`; sit(q, `${e.pre}눈썹자리`, .05); bone(name, `${e.pre}눈썹자리`, ...ends[`${e.pre}눈썹자리`]); put(brow, name); } }
    if (all('nose').length) sit(union(all('nose')), '코 본', .08, all('nose')); if (M) sit(M, '입자리', 0, [{ name: '입' }, M].filter(q => p.doc.slots.some(s => s.name === q.name))); for (const q of all('eyewear')) sit(q, `${q.name} 자리`, .1);
    for (const q of [...all('headwear'), ...all('ears')]) { const name = flat(`${q.name} 자리`, '머리', [q.cx, q.tag === 'ears' ? q.cy : q.b + .25 * q.h], q.w / 4); put([q], name); }
    ops.push({ op: 'mesh', slots: names(all('face')), gap: round(F.w / 9) });
  }
  for (const q of all('earwear')) { bone(`${q.name} 본`, '머리', [q.cx, q.t], [q.cx, q.b]); put([q], `${q.name} 본`); ops.push({ op: 'physics', bone: `${q.name} 본`, strength: 80, damping: .08, ...air(q.h, 1.5, 4, 30) }); }

  // ── 머리카락: 가닥마다 아래로 내려가는 본을 잇고 흔들리게 한다 ──
  const HAIR = { 'front hair': [.4, 4, 8, 9], 'back hair': [1.2, 12, 10, 80], 'side hair': [1.5, 20, 12, 130] }; // [늘어짐, 바람에 휘는 각도, 본 하나의 한계, 끌림]. 관성은 마디가 짧을수록 크게 돌아서 이웃한 가닥이 벌어지므로 쓰지 않는다
  const locked = new Set(); // locked: 설계도의 길로 나눈 가닥
  const hairOf = (tag, base, top, count) => {
    const every = all(tag), list = every.filter(q => !q.wear || !every.some(o => !o.wear)), of = new Map(), rootBone = list.length && bone(base, '머리', [F.cx, F.cy], [F.cx, hair.t]); let no = 0; // 레이어가 여러 장이어도 뿌리 본은 하나
    for (const q of list) {
      const drawnLocks = plan?.가닥?.[q.name]; if (drawnLocks) { // 그림을 보고 적은 덩어리의 흐름. 본이 그 길을 그대로 따라간다
        const own = [], size = drawnLocks.map(l => l.slice(1).reduce((s, v, i) => s + Math.hypot(v[0] - l[i][0], v[1] - l[i][1]), 0)), long = Math.max(...size); for (const line of drawnLocks) { const pts = line.map(un), a = pts[0], d = (v, w) => Math.hypot(v[0] - w[0], v[1] - w[1]); const on = own[plan.갈래?.[q.name]?.[own.length + 1] - 1]; const twin = own.find(o => d(o.pts[0], a) < .1 * F.w); let parent = twin && !on ? twin.parent : rootBone, best = on ? Infinity : .08 * F.w; // 나란히 갈라진 가닥은 먼저 적은 가닥과 같은 데 달린다
          if (on || !twin) for (const o of on ? [on] : own) o.chain.forEach((b, i) => { const [s, e] = [o.pts[i], o.pts[i + 1]], t = clamp(((a[0] - s[0]) * (e[0] - s[0]) + (a[1] - s[1]) * (e[1] - s[1])) / d(s, e) ** 2, 0, 1), far = d(a, [s[0] + t * (e[0] - s[0]), s[1] + t * (e[1] - s[1])]); if (far < best) { best = far; parent = b; } }); // 첫 점이 다른 가닥 위에 있으면 거기서 갈라져 나온다
          no++; const chain = pts.slice(1).map((pt, j) => bone(`${base}${no}-${j + 1}`, j ? `${base}${no}-${j}` : parent, pts[j], pt)), len = pts.slice(1).reduce((s, v, i) => s + d(v, pts[i]), 0); own.push({ pts, chain, parent, limb: parent !== rootBone });
          ops.push({ op: 'physics', bone: chain[0], strength: round(clamp(50 * u / long, 10, 60)), damping: .08, ...air(long, ...HAIR[tag]), inertia: 0 }); } // 한 그림의 가닥은 같은 빠르기로 흔들리고 길이가 같은 만큼 같이 휜다. 저마다 다르면 이웃한 가닥이 벌어진다
        const base1 = tag === 'side hair' ? [rootBone] : [], cuts = split(p, q, drawnLocks, plan.앞뒤?.[q.name], plan.가닥칠?.[q.name]).map(fit); parts.splice(parts.indexOf(q), 1, ...cuts); cuts.forEach(c => locked.add(c)); of.set(q, [...base1, ...own.flatMap(o => o.chain)]); // 가닥마다 그림도 메시도 따로: 한 가닥의 본은 그 가닥만 움직인다
        cuts.forEach((c, k) => ops.push({ op: 'slotBone', slots: c.name, bone: rootBone }, { op: 'bind', slots: c.name, bones: [...own[k].limb ? [] : base1, ...own[k].chain], gap: round(Math.max(c.w, c.h) / 20), max: 120 })); continue;
      }
      const lock = tag === 'side hair' && q.side, made = [rootBone], n = lock ? 1 : clamp(Math.round(q.w / (F.w * count)), 2, 5); // 좌우로 나뉜 옆머리는 한 장이 한 가닥이다
      for (let i = 0; i < n; i++) {
        const x0 = q.l + q.w * i / n, x1 = q.l + q.w * (i + 1) / n; let low = Infinity;
        q.each((x, y) => { if (x >= x0 && x < x1 && y < low) low = y; });
        const len = top - low; if (!(len > .3 * u)) continue;
        const k = clamp(Math.round(len / ((lock ? .35 : .75) * u)), lock ? 1 : 3, 4), pts = [];
        for (let j = 0; j <= k; j++) { const y = top - len * j / k, c = mid(q, x0, x1, y - len / k / 3, y + len / k / 3); pts.push([c ? c[0] : pts.at(-1)?.[0] ?? (x0 + x1) / 2, y]); }
        no++; const stem = lock && bone(`${base}${no}-0`, rootBone, mid(q, q.l, q.r, q.t - .15 * q.h, q.t + 1) || pts[0], pts[0]); // 이마 위쪽 뿌리는 머리에 붙어 있다
        if (stem) made.push(stem);
        const chain = pts.slice(1).map((pt, j) => bone(`${base}${no}-${j + 1}`, j ? `${base}${no}-${j}` : stem || rootBone, pts[j], pt));
        made.push(...chain);
        // 긴 머리는 진자처럼 천천히 돌아온다. 아니면 고개를 조금만 돌려도 바닥에 닿은 끝이 크게 쓸린다. 마디가 짧으면 같은 관성에도 크게 돌아서 이웃한 가닥 사이가 찢어진다
        ops.push({ op: 'physics', bone: chain[0], strength: round(clamp(50 * u / len, 10, 60)), damping: .08, ...air(len, ...HAIR[tag]), inertia: 0 }); // 앞머리는 이마에 붙어 있다: 고개보다 많이 늦으면 속에 있던 눈꼬리가 머리카락 위로 나온다
      }
      of.set(q, made); ops.push({ op: 'slotBone', slots: q.name, bone: rootBone }, { op: 'bind', slots: q.name, bones: made, gap: round(Math.max(q.w, q.h) / 16), ...(plan && { max: 320 }) });
    }
    // 덧얹은 장('앞머리-엔젤링')은 가닥을 새로 만들지 않고 밑에 있는 머리의 본을 함께 쓴다
    for (const q of every) if (!of.has(q)) ops.push({ op: 'slotBone', slots: q.name, bone: rootBone }, { op: 'bind', slots: q.name, bones: of.get(list.find(o => o.side === q.side) || list[0]), gap: round(Math.max(q.w, q.h) / 8) });
  };
  hairOf('front hair', '앞머리 본', F.t - .25 * u, .3); hairOf('back hair', '뒷머리 본', F.cy, .4); hairOf('side hair', '옆머리 본', F.cy, .3); // 옆머리: 몸 앞으로 늘어진 긴 가닥
  p.edit(ops); ops.length = 0; const spineMore = joints(p, plan?.관절, un); for (const [n, v] of Object.entries(spineMore)) { ends[n] = v; angle[n] = Math.atan2(v[1][1] - v[0][1], v[1][0] - v[0][0]); }
  // 도구가 모르는 부위(와 맡긴 팔다리)는 이제 있는 본 가운데 맞닿은 곳에 단다
  const mine = plan ? (() => { const spine = { 골반: [hip, waist], 몸통: [waist, chest] }, lies = (q, [a, b]) => { let n = 0; const want = Array.from({ length: 9 }, (_, i) => [0, 1].map(c => a[c] + (b[c] - a[c]) * (i + .5) / 9)), hit = new Set(); q.each((x, y) => want.forEach((v, i) => { if (Math.hypot(x - v[0], y - v[1]) < .04 * u) hit.add(i); })); return hit.size / 9; };
    const home = q => { const t = was.get(q); if (t === 'footwear') return parts.find(o => was.get(o) === 'legwear' && o.side === q.side && !o.wear)?.name; if (HOME[t]) return HOME[t]; const low = lies(q, spine.골반), up = lies(q, spine.몸통); return up > .7 || up > .5 && up >= low ? '몸통' : low > .5 ? '골반' : undefined; }; // 등뼈를 덮는 조각은 몸에 붙는다. 긴 윗옷은 골반까지 덮어도 몸통의 것이다
    const anchor = (n, q) => n === '몸통' ? [chest[0] + (q.cx - chest[0]) * .3, chest[1]] : ends[n]?.[0];
    return byPlan(all('objects'), { home, anchor, L, scale: hair.t - Math.min(...parts.map(q => q.b)) }); })() : { bones: {} };
  const planted = parts.filter(q => lines[q.name]?.움직임 === '딛기'), holds = new Set(Object.keys(lines).filter(n => lines[n].짚은곳 !== undefined).map(n => `${n} 본-target`)); // 짚은 손이 붙은 자리
  tails = [...tails, ...parts.filter(q => was.get(q) === 'tail' && mine.bones[q.name]?.length > 1).map(q => mine.bones[q.name].slice(0, 2))];

  // ── 애니메이션 ──
  const idle = [];
  // 깊은 숨: 몸이 커지지 않고 상체가 위아래로 오르내린다(들이쉴 때 올라가고 내쉰 뒤 살짝 내려앉음), 골반과 상체가 반대로 기우는 S자 흔들림, 목 → 머리 순으로 늦게 따라온다
  const standing = legs.length || !parts.some(q => was.get(q) === 'legwear' && lines[q.name]) ? legs.every(([a, b]) => { const [h] = ends[a], [, f] = ends[b]; return h[1] - f[1] > Math.abs(h[0] - f[0]); }) : planted.length > 0; // 앉아 있으면 골반은 바닥에 붙어 있고 상체만 움직인다
  idle.push(key('대기', '몸통', 'translate', [[0, 0], [L * .42, .035 * u], [L * .8, -.006 * u], [L, 0]].map(([t, y]) => [round(t * 100) / 100, ...move('몸통', 0, y)])), flow('대기', '몸통', 'rotate', wave(L, standing ? -1.9 : -.7, .16)), flow('대기', '목', 'rotate', wave(L, .7, .24)), flow('대기', '머리', 'rotate', wave(L, 1.6, .32)));
  if (standing) idle.push(flow('대기', '골반', 'rotate', wave(L, 1.5, .1)));
  if (legs.length && standing) { // 발은 그대로 두고 골반이 숨에 맞춰 살짝 내려앉고 좌우로 실린다
    const leg = Math.max(...all('legwear').map(q => q.h)), sink = leg * .006, tilt = wave(L, 1.5, .1), far = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
    const reach = (x, y, deg) => Math.max(0, ...legs.map(([a, b]) => { // 다리를 다 펴도 땅에 닿지 않으면 모자란 만큼 골반을 더 낮춘다. 아니면 발이 끌려간다
      const [O] = ends.골반, [h] = ends[a], [knee, foot] = ends[b], r = deg * Math.PI / 180, dx = h[0] - O[0], dy = h[1] - O[1], long = .998 * (far(h, knee) + far(knee, foot)), X = O[0] + dx * Math.cos(r) - dy * Math.sin(r) + x - foot[0], Y = O[1] + dx * Math.sin(r) + dy * Math.cos(r) + y - foot[1];
      return Y - Math.sqrt(Math.max(0, long * long - X * X)); }));
    idle.push(flow('대기', '골반', 'translate', wave(L, leg * .022, .1).map(([t, x], i) => { const y = -sink * Math.sin(Math.PI * 2 * t / L) ** 2; return [t, ...move('골반', x, y - reach(x, y, tilt[i][1]))]; })));
  }
  else if (planted.length) { const leg = Math.max(...planted.map(q => q.h)); idle.push(flow('대기', '골반', 'translate', wave(L, leg * .018, .1).map(([t, x]) => [t, ...move('골반', x, -leg * .004 * Math.sin(Math.PI * 2 * t / L) ** 2)]))); }
  arms.forEach(([a, b], i) => idle.push(flow('대기', a, 'rotate', wave(L, 2, .2 + i * .5)), flow('대기', b, 'rotate', wave(L, 1.8, .32 + i * .5))));
  tails.filter(([a]) => ends[a]).forEach(([a, b]) => idle.push(flow('대기', a, 'rotate', wave(L, 6, 0)), flow('대기', b, 'rotate', wave(L, 10, .3))));
  // 머리카락은 키를 넣지 않는다: 물리의 바람결이 화면을 가로질러 지나가서 이웃한 가닥이 함께 움직이고, 고개를 돌리면 늦게 따라온다
  // 옷: 몸이 먼저, 천은 뿌리에서 끝으로 늦게. 줄마다 조금씩 늦어서 밑단에 물결이 지나간다
  drapes.forEach(({ chain, i }) => chain.forEach((b, j) => idle.push(flow('대기', b, 'rotate', wave(L, [.75, 1.4, 2.2][j], .1 + (4 + 5 * j + 5 * i) / 120)))));
  droops.forEach((b, i) => idle.push(flow('대기', b, 'rotate', wave(L, 3, .2 + .03 * i)))); swings.forEach(({ name }, i) => idle.push(flow('대기', name, 'rotate', wave(L, 1.2, .25 + .04 * i))));
  p.edit(idle);

  blinkEyes({ eyes, th }); talk(th, cross ? '입자리' : undefined);

  { // 고개 돌리기: 앞에 있는 것일수록 많이 움직여서 입체처럼 보인다
    // 반대로 살짝 갔다가(예비) 돌리고, 지나쳤다 정착해 머문다. 눈이 먼저 가고 목 → 머리 → 머리카락 순으로 늦게 따라온다
    const d = F.w * .07, look = [], turn = [[0, 0], [.14, .08], [.48, -1.08], [.64, -1], [1.5, -1], [1.64, -1.06], [2.12, 1.08], [2.28, 1], [3.2, 1], [3.34, 1.06], [3.78, -.05], [4, 0]];
    const amt = v => Math.min(1, Math.abs(v)), track = (name, prop, f, delay = 0) => look.push(key('둘러보기', name, prop, late(turn, delay).map(([s, v]) => [s, ...f(v)])));
    const slide = (name, k, delay) => track(name, 'translate', v => move(name, v * d * k, 0), delay);
    if (cross) { // 십자선에 맞춘 덩어리를 돌린다. 가로로 미는 예전 방식은 기운 얼굴에서 눈이 얼굴 가장자리로 몰린다
      const box = volume(cross, union([...all('front hair'), ...all('back hair'), F]).t, { yaw: drawn.각도[0], pitch: drawn.각도[1] }), h = head(p, box), { form } = h, has = n => p.doc.bones.some(b => b.name === n), level = n => p.doc.slots.findIndex(s => s.name === n);
      const under = n => p.doc.bones.reduce((on, b) => on.has(b.parent) ? on.add(b.name) : on, new Set([n])), feature = under('이목구비');
      h.bend('얼굴 격자', '머리', p.doc.slots.filter(s => feature.has(s.bone) || s.bone === '얼굴 본').map(s => s.name), form.얼굴); // 눈, 코, 입은 얼굴과 한 격자로 휘어서 서로 어긋나지 않는다
      for (const [n, out] of seats) h.lift(n, out);
      for (const q of all('ears')) h.ride(`${q.name} 자리`, form.귀); for (const q of all('earwear')) h.ride(`${q.name} 본`, form.얼굴);
      for (const q of all('headwear')) { const e = [Infinity, -Infinity, Infinity, -Infinity]; q.each((x, y) => h.flat(x, y).forEach((v, i) => { e[2 * i] = Math.min(e[2 * i], v); e[2 * i + 1] = Math.max(e[2 * i + 1], v); })); h.bend(`${q.name} 격자`, `${q.name} 자리`, [q.name], form.모자(...e)); }
      { const skull = under('머리'); for (const n of holds) if (skull.has(n)) h.ride(n, form.얼굴); } // 볼에 댄 손은 얼굴과 함께 간다
      const behind = q => level(q.name) < level(all('face')[0].name); // 얼굴 뒤에 그린 옆머리는 뒤로 묶은 머리다
      for (const [name, n, list, f] of [['앞머리 격자', '앞머리 본', all('front hair'), form.앞머리], ['옆머리 격자', '옆머리 본', all('side hair').filter(q => !behind(q)), form.앞머리], ['묶은머리 격자', '옆머리 본', all('side hair').filter(behind), -.12], ['뒷머리 격자', '뒷머리 본', all('back hair'), form.뒷머리]]) if (has(n) && list.length) h.bend(name, n, names(list), f);
      for (const [n, e] of Object.entries(lines)) if (e.깊이 !== undefined) { const b = mine.bones[n]?.[0]; if (!Number.isFinite(e.깊이) || !b) throw new Error(`설계도: ${n}의 깊이를 쓸 수 없습니다. 본이 있는 부위에 얼굴 폭을 1로 본 숫자로 적습니다(얼굴 가운데 0.5, 윤곽 0.3, 머리 뒤 -0.15)`); h.ride(b, e.깊이); }
      // 그려진 얼굴에서 좌우로 몇 도까지 도는가. 파라미터의 끝(-1, 1)이 이 각도라서 어떤 동작이나 컨트롤러도 넘지 못한다
      // 보는 쪽: 정면에서 42도를 넘기면 먼 쪽 볼과 눈이 남아 있지 않다. 반대쪽: 안 그려진 옆얼굴이 나올 차례라 10도를 넘기면 두 눈이 벌어지고 얼굴이 무너진다. 정면에 가까울수록 풀린다
      const most = drawn.각도[0], seen = Math.abs(h.turned) * 180 / Math.PI, same = clamp(42 - seen, .3 * most, most), back = Math.min(most, most + (10 - most) * Math.min(1, seen / 10));
      drawn.제한 ??= (box.lean > 0 ? [back, same] : [same, back]).map(v => Math.round(v)); const free = v => v * Math.min(1, drawn.제한[v < 0 ? 0 : 1] / most);
      const body = p.doc.slots.filter(s => ['골반', '몸통', '목'].includes(s.bone)), sheet = new Map(body.map(s => [s.name, parts.find(q => q.name === s.name)]));
      { const neck = body.filter(s => s.bone === '목' || sheet.get(s.name)?.t > F.b + .02 * u).map(s => s.name), chin = h.flat(F.cx, F.b)[1]; // 목 위쪽은 턱을 따라가고 아래쪽은 몸에 남는다
        if (neck.length) h.bend('목 격자', '골반', neck, { z: (a, v) => .2 * clamp((v - chin + .3) / .3, 0, 1), hold: [-9, 9] }, 9); }
      h.params(free);
      // 몸도 통처럼 돈다: 앞섶은 보는 쪽으로, 등 뒤의 것은 반대로 간다. 팔은 휘지 않고 자리만 옮기고, 골반 아래로 갈수록 덜 돌아서 발은 제자리에 있다
      const trunk = union([...sheet.values()].filter(q => q && q.w > .5 * F.w));
      if (trunk) { const half = trunk.w / 2 / box.face, b = head(p, { ...box, at: chest, w: trunk.w / 2, h: box.face, tilt: 0, lean: 0, yaw: 22 * Math.PI / 180, pitch: 10 * Math.PI / 180 }, '골반'), bound = new Set(body.flatMap(s => Object.keys(p.doc.skins.default[s.name]?.[s.att]?.weights || {}))), long = (chest[1] - hip[1]) / box.face, skew = (chest[0] - hip[0]) / box.face / long;
        const much = v => clamp(1.1 + v / long, 0, 1), front = { z: (a, v) => .1 + .26 * Math.max(0, 1 - Math.abs((a - skew * v) / half) ** 1.5), much }, back = { z: () => -.12, much }; // 밑단과 꼬리 뿌리는 거의 안 간다: 가만히 있는 다리와 어긋나면 옆선이 두 겹으로 보인다
        b.bend('몸 격자', '골반', [...sheet.keys()].filter(n => sheet.get(n)), front);
        for (const { name: n, parent } of p.doc.bones) if ((['골반', '몸통'].includes(parent) || parent in spineMore) && !['몸통', '목', '머리'].includes(n) && !bound.has(n) && (!/-target$/.test(n) || holds.has(n)) && !legs.flat().includes(n)) b.ride(n, /꼬리|날개|망토|가방|배낭/.test(n) ? back : front);
        b.ride('머리', { z: () => 0, nod: () => .3, hold: [-9, 9] }); // 숙이거나 젖히면 고개도 목을 따라 오르내린다. 옆으로는 목이 축이라 제자리다
        b.params(free, ['몸각도X', '몸각도Y'], '몸'); } // 고개가 덜 도는 쪽으로는 몸도 그만큼 덜 돈다
      if (eyes.length) gaze(p, eyes, move);
      { const size = .45 * F.w, top = Math.max(...parts.map(q => q.t)) + 1.8 * size; // 컨트롤러: 그림을 가리지 않게 머리 위에 한 줄로 놓는다
        p.edit([['시선', '시선X', eyes.length], ['얼굴', '각도X', 1], ['몸', '몸각도X', trunk]].flatMap(([name, x, on], i) => on ? [{ op: 'control', name, params: [x, x.replace('X', 'Y')], at: [F.cx + (i - 1) * 2.8 * size, top].map(round), size: round(size) }] : [])); }
      const value = (param, list) => look.push({ op: 'keys', anim: '둘러보기', param, value: list.map(([s, v]) => [s, round(v / 1.08 * 1000) / 1000]), curve: smooth }), nod = [0, 0, -.2, .1, .15, 0, -.2, .1, .15, 0, -.1, 0]; // 1.08: 지나쳤다 돌아올 때가 끝까지 돌린 것이다
      value('각도X', late(turn)); value('각도Y', late(turn).map(([s], i) => [s, nod[i]])); if (trunk) value('몸각도X', late(turn, lag * 2).map(([s, v]) => [s, .6 * v])); value('시선X', late(turn, -lag).map(([s, v]) => [s, .7 * v])); // 지나가는 동안 고개가 조금 숙여져 호를 그리고, 시선은 고개보다 먼저 간다
      notes.push(`고개 돌리기: 얼굴이 ${round(box.tilt * 180 / Math.PI)}도 기울었고 ${Math.abs(box.lean) < .04 * box.w ? '정면을 봅니다' : `화면 ${box.lean < 0 ? '왼쪽' : '오른쪽'}으로 ${Math.round(Math.abs(h.turned) * 180 / Math.PI)}도쯤 돌아가 있습니다`}. 거기서 화면 왼쪽으로 ${Math.min(most, drawn.제한[0])}도, 오른쪽으로 ${Math.min(most, drawn.제한[1])}도까지 돕니다(설계도의 '제한'). 설계도의 '얼굴'에 적은 십자선이 그림과 맞는지 확인-십자선.png로 보세요`);
    } else {
    slide('이목구비', 1, lag);
    if (all('face').length) slide('얼굴 본', .6, lag);
    for (const e of eyes) { // 얼굴 가장자리에 가까운 눈은 그쪽으로 덜 가고 가로로 눌린다: 눈이 얼굴 밖으로 나가지 않는다
      let fl = Infinity, fr = -Infinity;
      for (const q of all('face')) q.each((x, y) => { if (y <= e.E.t && y >= e.E.b) { fl = Math.min(fl, x); fr = Math.max(fr, x); } });
      if (fl > fr) { fl = F.l; fr = F.r; }
      const keep = v => v ? clamp((v < 0 ? e.E.l - fl : fr - e.E.r) * .6 / d, 0, 1) : 1; // 갈 수 있는 비율
      track(e.at, 'translate', v => move(e.at, v * d * (keep(v) - 1), 0), lag); track(e.at, 'scale', v => [round((1 - .2 * (1 - keep(v)) * amt(v)) * 100) / 100, 1], lag);
      track(e.look, 'translate', v => move(e.look, v * d * .6 * keep(v), 0), -lag); // 시선이 고개보다 먼저 간다
    }
    if (all('front hair').length) slide('앞머리 본', .8, lag * 2);
    if (all('side hair').length) slide('옆머리 본', .3, lag * 2);
    if (all('back hair').length) slide('뒷머리 본', -.4, lag * 2);
    track('목', 'rotate', v => [-v * 2]); track('머리', 'rotate', v => [-v * 5], lag); // 머리 전체가 목과 함께 기운다
    if (all('face').length) track('얼굴 본', 'scale', v => [round((1 - .04 * amt(v)) * 100) / 100, 1], lag); // 돌아간 얼굴은 가로로 조금 좁아 보인다
    }
    if (T && !cross) { // 몸통도 조금 늦게 따라 돈다: 옷 가운데(지퍼·무늬)를 도는 쪽으로 밀고 가장자리는 두면 돌아간 것처럼 보인다. 한 장짜리라 살짝만
      const slots = names(all('topwear').filter(q => kind(q) !== 'hang')), at = [T.cx, T.cy].map(round), r = round(T.w * .8);
      for (const { name, q } of swings) if (q.tag === 'topwear') { const d = Math.hypot(q.cx - at[0], q.t - at[1]) / r; if (d < 1) track(name, 'translate', v => move(name, v * T.w * .06 * (1 - d * d) ** 2, 0), lag * 2); } // 매달린 것은 메시가 아니라서 달린 자리만큼 본을 옮긴다
      for (const [s, v] of late(turn, lag * 2)) look.push(v ? { op: 'deform', anim: '둘러보기', slots, t: s, at, r, move: [round(v * T.w * .06), 0], curve: smooth } : { op: 'deform', anim: '둘러보기', slots, t: s, at: [0, 0], r: 0 });
      track('몸통', 'scale', v => [1, round((1 - .025 * amt(v)) * 1000) / 1000], lag * 2); // 돌아간 몸은 가로로 조금 좁아 보인다
      for (const [arm] of arms) { // 어깨와 팔: 앞으로 나오는 쪽 어깨는 가운데로 많이, 뒤로 가는 쪽은 조금 당겨지고, 팔은 한 박자 늦게 돌림을 따라 흔들린다
        const out = Math.cos(angle[arm]) >= 0 ? 1 : -1;
        track(arm, 'translate', v => move(arm, -out * amt(v) * T.w * (v * out < 0 ? .035 : .012), 0), lag * 2); track(arm, 'rotate', v => [round(-v * 2.5 * 100) / 100], lag * 3);
      }
    }
    p.edit(look);
  }
  { // 모션: 인사(손 흔들기), 점프, 갸웃(고개를 기울이고 꼬리를 살랑)
    // 애니메이션 원칙: 예비 동작(반대로 살짝 갔다가), 지나쳤다 돌아오는 정착, 뿌리가 먼저·끝이 나중(겹침), 눌림과 늘어남(부피 유지). 가감속은 smooth 곡선, 머리카락·꼬리 끌림은 물리가 맡는다
    const deg = (to, from) => { let v = (to - from) * 180 / Math.PI; while (v > 180) v -= 360; while (v < -180) v += 360; return v; };
    const rot = (anim, name, list) => key(anim, name, 'rotate', list), acts = [];
    const squash = (anim, list) => key(anim, '몸통', 'scale', list.map(([s, v]) => [s, v, round(100 / v) / 100])); // 세로로 눌린 만큼 가로로 퍼진다
    const arm = arms.find(([n]) => n.startsWith('오른')) || arms[0];
    if (arm) { // 팔을 살짝 내렸다가 바깥쪽 위로 들고(지나쳤다 정착) 아래팔을 흔든다. 흔들기는 갈수록 작아진다
      const [a, b] = arm, out = Math.cos(angle[a]) >= 0 ? 1 : -1, up = deg(out > 0 ? .9 : Math.PI - .9, angle[a]), bend = -out * 25, w = 22;
      const body = [[0, 0], [.15, -1], [.45, 1.4], [.6, 1], [1.9, 1], [2.15, -.3], [2.4, 0]];
      acts.push(rot('인사', a, [[0, 0], [.15, -up * .07], [.45, up * 1.08], [.6, up], [1.9, up], [2.15, -up * .04], [2.4, 0]]));
      acts.push(rot('인사', b, [[0, 0], [.22, -bend * .3], [.52, bend * 1.3], [.7, bend + w], [.92, bend - w], [1.14, bend + w * .9], [1.36, bend - w * .8], [1.58, bend + w * .6], [1.8, bend], [2.0, bend * .5], [2.25, -bend * .12], [2.4, 0]]));
      acts.push(rot('인사', '몸통', body.map(([s, v]) => [s, out * v * 1.5])), rot('인사', '목', late(body).map(([s, v]) => [s, out * v * 1.5])), rot('인사', '머리', late(body, lag * 2).map(([s, v]) => [s, out * v * 4])));
      acts.push(squash('인사', [[0, 1], [.15, .985], [.45, 1.015], [.6, 1], [2.4, 1]]));
    }
    if (legs.length) { // 눌렸다가(예비) 늘어나며 뛰고, 꼭대기에서 머물다 떨어져 눌리고, 되튀며 정착한다. 발목 IK 목표도 같이 올려야 발이 땅에서 떨어진다
      const h = .7 * u, t = [0, .3, .42, .56, .7, .84, .94, 1.04, 1.18, 1.35], lift = [0, 0, .45 * h, .93 * h, h, .93 * h, .45 * h, 0, 0, 0]; // 정면 그림은 골반을 내리면 무릎이 옆으로 꺾여 다리가 꼬이므로 웅크림은 몸통 눌림으로만 한다
      acts.push(key('점프', '골반', 'translate', t.map((s, i) => [s, ...move('골반', 0, lift[i])])));
      for (const [, shin] of legs) acts.push(key('점프', `${shin}-target`, 'translate', t.map((s, i) => [s, ...move(`${shin}-target`, 0, lift[i])])));
      acts.push(squash('점프', t.map((s, i) => [s, [1, .9, 1.07, 1.03, 1, 1.03, 1.06, .9, 1.03, 1][i]])));
      const nod = [0, 4, -3, -1, 0, -2, -3, 5, -1.5, 0]; // 머리는 몸보다 늦게: 뜰 때 뒤로 남고 착지하면 숙여진다
      acts.push(rot('점프', '목', late(t.map((s, i) => [s, nod[i] * .4]))), rot('점프', '머리', late(t.map((s, i) => [s, nod[i]]), lag * 2)));
      for (const [a, b] of arms) { // 팔: 웅크릴 때 모으고, 올라갈 때 끌려 처졌다가 꼭대기에서 벌어지고, 착지 뒤에 한 번 더 흔들린다
        const out = Math.cos(angle[a]) >= 0 ? 1 : -1, sw = [0, -10, 4, 22, 32, 30, 20, -8, 5, 0];
        acts.push(rot('점프', a, late(t.map((s, i) => [s, out * sw[i]]))), rot('점프', b, late(t.map((s, i) => [s, out * sw[i] * .5]), lag * 2)));
      }
    }
    { // 갸웃: 반대로 살짝 갔다가 기울이고(지나쳤다 정착), 목이 먼저 머리가 나중. 돌아올 때도 살짝 지나친다
      const t = [0, .14, .42, .58, 1.55, 1.82, 2.0], tilt = [0, -2, 13, 11, 11, -1.2, 0], list = t.map((s, i) => [s, tilt[i]]);
      acts.push(rot('갸웃', '몸통', list.map(([s, v]) => [s, -v * .15])), rot('갸웃', '목', late(list).map(([s, v]) => [s, v * .3])), rot('갸웃', '머리', late(list, lag * 2)));
      acts.push(squash('갸웃', [[0, 1], [.14, .99], [.42, 1.01], [.58, 1], [2, 1]]));
      tails.forEach(([a, b]) => acts.push(flow('갸웃', a, 'rotate', wave(2, 9, 0)), flow('갸웃', b, 'rotate', wave(2, 15, .15))));
    }
    p.edit(acts);
  }
  notes.push(`본 ${p.doc.bones.length}개, 애니메이션: ${Object.keys(p.doc.anims).join(', ')}`);
  if (plan) { // 빠진 관절: 초벌은 여기까지다. 그림을 보고 채운다
    const has = r => p.doc.bones.some(b => r.test(b.name)), miss = [], arm = Object.keys(lines).filter(n => /팔(?!걸이|찌)/.test(n)), hand = Object.keys(lines).filter(n => /손[\s\d]*$/.test(n)), bare = all('front hair').concat(all('back hair'), all('side hair')).filter(q => !q.wear && !locked.has(q));
    if (arm.length && !has(/쇄골|어깨/)) miss.push("어깨(설계도의 '관절'에 왼쇄골과 오른쇄골을 적고 위팔을 거기에 붙입니다)"); if (arm.some(n => !/위|아래/.test(n))) miss.push('팔꿈치(팔을 위팔과 아래팔 두 장으로 나눕니다)');
    if (arm.length && !hand.length) miss.push('손목(손을 따로 나눕니다)'); if (hand.length && !has(/엄지|검지|중지|약지|새끼/)) miss.push('손가락 마디(마디마다 나누고 관절로 잇습니다)'); if (bare.length) miss.push(`머리카락의 흐름(설계도의 '가닥'에 덩어리마다 길을 적습니다: ${names(bare).join(', ')})`);
    if (miss.length) notes.push(`빠진 관절: ${miss.join(', ')}`);
  }
  if (!T) notes.push('상의 레이어가 없어서 숨쉬기 변형은 넣지 않았습니다');
  if (all('legwear').length && !legs.length) notes.push('다리가 좌우로 나뉘어 있지 않아서 다리 본은 심지 않았습니다');
  if (!eyes.length) notes.push('눈 레이어가 없어서 눈깜빡임은 만들지 않았습니다');
  return notes;
}

module.exports = { rig };
