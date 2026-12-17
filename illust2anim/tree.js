// 괴물, 사물, 배경, 이름을 모르는 부위: 맞닿은 곳을 재서 설계도를 쓰고(draft), 설계도대로 본과 움직임을 만든다(grow).
// 자동으로 쓴 설계도는 초벌이다. 에이전트가 그림을 보고 틀린 줄만 고치면 그대로 다시 만든다.
//   "꼬리": { "붙은곳": "몸", "본": [[420, 610], [300, 560], [180, 350]], "움직임": "휨", "세기": 1.5 }
//   붙은곳: 다른 부위나 본의 이름(null이면 아무 데도 안 붙음). 본: 그림의 픽셀 자리, 첫 점이 축이다. 본과 세기는 빼도 된다
//   손과 손가락: 나눈 그림마다 '관절'로 적고 앞 마디에 붙인다(왼손 → 왼검지1 → 왼검지2). 짚은 팔에 붙인 손도 '관절'이라고 적으면 손목에서 따로 돈다
//   짚은곳: 팔에만. 본의 끝(손목)을 그 부위나 본에 붙여 둔다(허리에 짚은 손은 '골반', 볼에 댄 손은 '얼굴'). 레이어를 나누기 전에 이것만 적어 두어도 나머지 칸은 채워진다
'use strict';
const { touch, pin } = require('./touch.js');

const KINDS = { 가만히: '움직이지 않는다(가구, 바닥, 땅에 놓인 발)', 고정: '붙은 곳을 그대로 따라간다', 숨: '몸통: 조금씩 오르내리고 기운다', 관절: '휘지 않고 축에서 돈다(팔, 머리, 턱, 날개)', 딛기: '아래 끝은 땅에 붙어 있고 위 끝은 붙은 곳을 따라간다(다리)',
  매달림: '위 끝을 축으로 추처럼 흔들린다', 휨: '여러 마디로 휜다(꼬리, 천, 끈, 털). "줄": 3이면 커튼처럼 세 줄로', 늘어짐: '양 끝은 붙어 있고 가운데만 흔들린다(전구줄, 빨랫줄, 가방끈)', 떠있음: '떠서 천천히 오르내린다', 깜빡임: '한 장으로 된 눈: 감았다 뜬다' };
// 이름으로 짐작하는 움직임. 위에서부터 처음 맞는 것을 쓴다
const GUESS = [['깜빡임', /눈(알|[\s\d]*)$/], ['늘어짐', /전구줄|빨랫줄|가랜드|목걸이|멜빵|(어깨|가방).*(끈|줄)/], ['휨', /(줄|끈|꼬리|천)[\s\d]*$/], ['떠있음', /구름|헤일로|후광|풍선|유령|먼지|나비|반딧불|행성|달$|별$|물방울|연기/],
  ['매달림', /고리|방울|펜던트|열쇠|지퍼|키링|종$|시계|액자|등불|랜턴|전등|전구|간판|팻말|우표|국자|프라이팬|가방|배낭|거품기|고드름|그네|호루라기/], ['휨', /머리카락|[앞뒷옆]머리|갈기|수염|커튼|망토|리본|깃발|덩굴|넝쿨|촉수|더듬이|잎|풀|꽃|불꽃|이불|스카프|밧줄|전선|자락|치마|지느러미/],
  ['고정', /뿔|이빨|송곳니|발톱|무늬|안경|모자|왕관|투구|핀$|단추|배지/], ['가만히', /배경|의자|책상|탁자|벽|바닥|땅|창문|건물|산$|바위|상자|침대|책장|선반|받침/], ['관절', /머리|얼굴|목$|팔(?!걸이|찌)|손(?!잡이|수건)|턱|날개|귀|집게|부리|갓$|뚜껑/]];
const LEG = /다리(?!미)|앞발|뒷발|^(왼|오른)?발[\s\d]*$/, SHOE = /신발|구두|부츠|장화/, TRUNK = /^(몸|몸통|본체|동체|기둥|줄기)[\s\d]*$/, ALIVE = /몸|머리|얼굴|눈$|입$|턱|팔(?!걸이|찌)|다리|앞발|뒷발|꼬리|날개|촉수/, FACE = new Set(['eyewhite', 'irides', 'eyelash', 'eyeline', 'lower lash', 'eyebrow', 'nose', 'mouth']);
const BELONG = [[/뿔|귀|턱|부리|이빨|송곳니|혀|갈기|수염|눈|모자|안경/, /머리$|얼굴/], [/손|발톱|발[\s\d]*$/, /팔|다리/], [/팔|다리|날개|꼬리|목$/, /^(몸|몸통|본체)$/], [/머리$|얼굴/, /목$|^(몸|몸통)$/], [/머리|핀$|모자|리본/, /머리|얼굴/]]; // 닿은 넓이가 비슷하면 이쪽에 붙는다
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), mean = list => [0, 1].map(a => list.reduce((s, v) => s + v[a], 0) / list.length), side = n => n.startsWith('왼') ? 1 : n.startsWith('오른') ? 2 : 0, wornOn = n => n.includes('-') ? n.split('-')[0] : null, guess = n => GUESS.find(([, r]) => r.test(n.split('-').at(-1)))?.[0];

// list: 뒤에서 앞으로 그리는 순서의 부위. todo: 설계도가 맡을 부위의 이름. 이미 적힌 줄은 그대로 두고 빠진 줄과 빠진 칸만 채운다
function draft(list, [W, H], todo, lines, { scene, home = () => undefined, anchor = () => null } = {}) {
  list = list.filter(q => scene || q.name !== '배경'); const T = touch(list, [W, H]), at = n => list.findIndex(q => q.name === n), px = pts => pts.map(([x, y]) => [Math.round(x + W / 2), Math.round(H - y)]), notes = [], unsure = [];
  const mine = i => todo.has(list[i].name), face = i => FACE.has(list[i].tag), inTree = new Set(list.map((_, i) => i).filter(i => !face(i) && (!mine(i) || lines[list[i].name]?.붙은곳 !== undefined)));
  const known = new Map(), score = (a, b) => { const k = a * list.length + b; if (known.has(k)) return known.get(k); const p = list[a].name, c = list[b].name, fit = c.startsWith(p) || BELONG.some(([x, y]) => x.test(c) && y.test(p)), soft = guess(p); // '가방뒤끈'은 가방의 것이다
    // 어울리는 짝은 사이에 다른 것이 끼어 있어도 겹친 넓이로 친다(목과 머리 사이의 갈기). 머리카락, 구름, 덩굴은 넓게 겹칠 뿐, 다른 것이 거기 달려 있는 일은 드물다
    const v = (fit ? 4 * T.shared(a, b).length : T.much(a, b) * (/[앞뒷옆]머리|갈기/.test(p) || soft === '떠있음' ? .1 : soft === '휨' ? .3 : 1)) * (side(p) && side(c) && side(p) !== side(c) ? .2 : 1); known.set(k, v); return v; };
  const floor = Math.min(...list.map(q => q.b)), left = () => list.map((_, i) => i).filter(i => !face(i) && !inTree.has(i)), join = (i, par) => { lines[list[i].name] = { 붙은곳: par, ...lines[list[i].name] }; inTree.add(i); };
  const main = !inTree.size && left().sort((a, b) => (list[b].name === '배경') - (list[a].name === '배경') || TRUNK.test(list[b].name) - TRUNK.test(list[a].name) || T.size[b] - T.size[a])[0];
  if (main !== false && main !== undefined) join(main, null);
  for (const i of left()) { const n = list[i].name, w = wornOn(n) || n.replace(/아래$/, '위'), h = home(list[i]); const on = w !== n && at(w) >= 0; if (on || h !== undefined) join(i, on ? w : h); } // '가방-끈'은 가방에, '왼팔 아래'는 '왼팔 위'에, 사람의 팔다리는 정해진 본에
  for (let rest; (rest = left()).length;) { // 이미 이어진 것들과 가장 많이 맞닿은 부위부터 하나씩 잇는다
    let best = [0]; for (const a of inTree) for (const b of rest) { const s = score(a, b); if (s > best[0]) best = [s, a, b]; }
    if (best[0]) { join(best[2], list[best[1]].name); continue; }
    const b = rest.sort((p, q) => T.size[q] - T.size[p])[0], near = T.nearest(b, j => inTree.has(j)), ground = list[b].b < floor + .03 * Math.max(W, H), ok = !ground && near && near[1] < .12 * Math.max(W, H); // 아무 데도 안 닿은 것: 가까우면 따라다니고 멀면 혼자 있다
    join(b, ok ? list[near[0]].name : null); notes.push(`${list[b].name}: 닿은 부위가 없습니다. ${ok ? `가장 가까운 ${list[near[0]].name}에 붙였습니다` : '혼자 두었습니다'}`); if (ground) lines[list[b].name].움직임 = '가만히'; // 바닥에 따로 놓인 것
  }
  const all = list.filter(q => q.name !== '배경'), low = Math.min(...all.map(q => q.b)), tall = Math.max(...all.map(q => q.t)) - low, live = !scene && all.some(q => ALIVE.test(q.name));
  for (const [i, q] of list.entries()) { const e = lines[q.name]; if (!mine(i) || !e) continue;
    const j = at(e.붙은곳), cells = T.cells(i), hit = j >= 0 ? T.shared(i, j) : [], c = mean(cells), over = j >= 0 ? hit.length / Math.max(1, cells.length) : 0, root = e.붙은곳 === null;
    const top = cells.filter(v => v[1] > q.t - Math.max(.08 * q.h, 2 * T.g)), bottom = cells.filter(v => v[1] < q.b + Math.max(.08 * q.h, 2 * T.g)), head = mean(top.length ? top : cells), foot = mean(bottom.length ? bottom : cells);
    e.움직임 ||= (() => {
      if (q.name === '배경') return '가만히'; const worn = wornOn(q.name) || e.붙은곳 && q.name !== e.붙은곳 && q.name.startsWith(e.붙은곳), part = worn && guess(q.name.slice((wornOn(q.name) || e.붙은곳).length)), known = part || (worn && guess(q.name) === guess(wornOn(q.name) || e.붙은곳) ? undefined : guess(q.name)); // '앞머리비침'은 '비침'만 보고 짐작한다
      if (SHOE.test(q.name)) return q.b < low + .06 * tall ? '가만히' : '고정';
      if (e.짚은곳 !== undefined) return '관절'; if (/손[\s\d]*$/.test(q.name) && lines[e.붙은곳]?.짚은곳 !== undefined) return '고정'; if (worn) return known || '고정'; // '왼팔-소매'처럼 입힌 것은 그 부위를 따라간다
      if (LEG.test(q.name)) return q.b < low + .06 * tall ? (q.h < .12 * tall && q.h < 1.5 * q.w ? '가만히' : '딛기') : list.some((o, k) => k !== i && LEG.test(o.name) && T.much(i, k) && o.b < q.b && o.b < low + .06 * tall && o.h < .15 * tall) ? '딛기' : '관절'; // 작은 발은 땅에 두고, 다리는 땅을 딛는다
      if (root && !scene && known !== '떠있음') return live ? '숨' : '가만히';
      if (['휨', '늘어짐'].includes(known) && over > .8 && q.w > 1.2 * q.h) return '고정'; // 몸에 두른 띠
      if (known) return known;
      if (scene) { unsure.push(q.name); return '가만히'; }
      if (over > .85 || j < 0) return '고정';
      unsure.push(q.name); return hit.length && mean(hit)[1] > c[1] + .2 * q.h && q.w * q.h < .03 * W * H ? '매달림' : live ? '관절' : '고정';
    })();
    if (e.본 || ['가만히', '고정'].includes(e.움직임)) continue;
    const pivot = () => { // 축: 맞닿은 곳의 가운데. 길쭉한 것은 두 끝 가운데 하나에서 돈다
      let xx = 0, xy = 0, yy = 0; for (const [x, y] of cells) { xx += (x - c[0]) ** 2; xy += (x - c[0]) * (y - c[1]); yy += (y - c[1]) ** 2; }
      const th = .5 * Math.atan2(2 * xy, xx - yy), d = [Math.cos(th), Math.sin(th)], along = v => (v[0] - c[0]) * d[0] + (v[1] - c[1]) * d[1], slim = Math.sqrt((xx + yy + Math.hypot(xx - yy, 2 * xy)) / Math.max(1e-6, xx + yy - Math.hypot(xx - yy, 2 * xy))) > 1.8;
      const ts = cells.map(along).sort((a, b) => a - b), t0 = ts[Math.floor(ts.length * .02)], t1 = ts[Math.ceil(ts.length * .98) - 1], long = t1 - t0, tip = t => mean(cells.filter(v => Math.abs(along(v) - t) <= Math.max(T.g, .06 * long))), ends = slim && [tip(t0 + .08 * long), tip(t1 - .08 * long)], upper = ends && (ends[0][1] > ends[1][1] ? 0 : 1);
      if (!hit.length) { // 본에 붙거나 떨어져 있는 것: 거기서 가까운 끝(어깨)
        const to = j >= 0 ? [list[j].cx, list[j].cy] : anchor(e.붙은곳, q); if (!to) return head; const gap = v => Math.hypot(v[0] - to[0], v[1] - to[1]);
        if (ends) return ends[Math.abs(gap(ends[0]) - gap(ends[1])) < .15 * long ? upper : gap(ends[0]) < gap(ends[1]) ? 0 : 1];
        return mean(cells.slice().sort((a, b) => gap(a) - gap(b)).slice(0, Math.ceil(cells.length * .08)));
      }
      const hs = hit.map(along).sort((a, b) => a - b); if (!ends || hs[Math.floor(hs.length * .9)] - hs[Math.floor(hs.length * .1)] < .6 * long) return mean(hit);
      const a = hs.filter(t => t < t0 + .25 * long).length, b = hs.filter(t => t > t1 - .25 * long).length; return ends[Math.abs(a - b) > .25 * Math.max(a, b) ? (a > b ? 0 : 1) : upper]; // 통째로 겹쳐 있으면(몸 앞으로 내린 팔) 더 많이 닿은 끝, 비슷하면 위쪽 끝
    };
    const p = pivot();
    if (e.움직임 === '딛기') e.본 = [foot, head]; else if (e.움직임 === '숨') e.본 = [foot, head]; else if (e.움직임 === '매달림') e.본 = [head, foot];
    else if (e.움직임 === '늘어짐') { const ends = cells.slice().sort((a, b) => a[0] - b[0]), n = Math.ceil(ends.length * .04), flat = q.w > .5 * q.h; e.본 = flat ? [mean(ends.slice(0, n)), mean(ends.slice(-n))] : [head, foot]; }
    else if (['떠있음', '깜빡임'].includes(e.움직임)) e.본 = [c, [c[0] + .25 * q.w, c[1]]];
    else if (e.움직임 === '휨') { let fat = false; const from = /커튼|깃발/.test(q.name) && q.h > q.w ? head : p, pts = T.walk(i, from, (len, w) => { fat = w > .5 * len; return clamp(Math.round(len / (1.2 * w)), 2, 5); }); e.본 = pts; if (fat && e.줄 === undefined && Math.abs(from[1] - q.t) < .25 * q.h) e.줄 = clamp(Math.round(q.w / (.45 * q.h)), 2, 5); }
    else if (e.짚은곳 !== undefined && at(`${q.name}-손`) >= 0) { const h = at(`${q.name}-손`), wrist = T.shared(i, h); e.본 = [p, wrist.length ? mean(wrist) : [list[h].cx, list[h].cy]]; } // 짚은 팔의 끝은 손목이다
    else { const far = [2 * c[0] - p[0], 2 * c[1] - p[1]]; e.본 = [p, Math.hypot(far[0] - p[0], far[1] - p[1]) > .2 * Math.max(q.w, q.h) ? far : T.walk(i, p, 1)[1]]; }
    e.본 = px(e.본);
  }
  if (unsure.length) notes.push(`이름만으로는 어떻게 움직일지 모르는 부위: ${unsure.map(n => `${n}(${lines[n].움직임})`).join(', ')}. 그림을 보고 설계도를 고쳐 주세요`);
  const under = list.map((_, i) => i).filter(i => !face(i)).map(i => [list.reduce((n, _, k) => n + (face(k) ? T.much(i, k) : 0), 0), list[i].name]).sort((a, b) => b[0] - a[0])[0]; // 눈코입이 얹힌 부위
  return { notes, host: under?.[1] };
}

// 설계도대로 본을 심고 그림을 달고 '대기'와 '눈깜빡임'을 넣는다. 돌려주는 값: 부위마다 본의 이름들
function grow(p, list, [W, H], lines, B, { scene, L = 4, drape, scale } = {}) {
  const fail = m => { throw new Error(`설계도: ${m}`); }, r1 = v => Math.round(v * 10) / 10, r2 = v => Math.round(v * 100) / 100, un = ([x, y]) => [r1(x - W / 2), r1(H - y)], part = n => list.find(q => q.name === n), bones = {}, depth = {}, idle = [], blink = [];
  const slot = n => p.doc.slots.find(s => s.name === n), S = scale || .6 * Math.max(W, H);
  // 붙은 곳의 그림이 휘는 그림이면 그 자리에서 가장 힘이 센 본에 단다: 휘어도 떨어지지 않는다
  const holder = (n, at) => { if (n === null) return 'root'; const s = slot(n), a = s && p.doc.skins.default[n]?.[s.att]; if (!s) return p.doc.bones.some(b => b.name === n) ? n : fail(`'${n}'(이)라는 부위나 본이 없습니다`); if (!a?.weights) return s.bone;
    const w = B.setupWorld(p.doc), v = B.worldVerts(p.doc, w, w, s, a); let i = 0; for (let k = 1; k < v.length / 2; k++) if (Math.hypot(v[k * 2] - at[0], v[k * 2 + 1] - at[1]) < Math.hypot(v[i * 2] - at[0], v[i * 2 + 1] - at[1])) i = k;
    return Object.entries(a.weights).sort((x, y) => y[1][i] - x[1][i])[0][0]; };
  const ripple = (amp, shift, turns = 1) => Array.from({ length: 24 * turns + 1 }, (_, i) => [r2(L * i / 24 / turns), r2(amp * Math.sin(2 * Math.PI * (i / 24 - shift)))]);
  const keys = (bone, prop, list, anim = '대기', curve = '선형') => ({ op: 'keys', anim, bone, [prop]: list, curve }), turn = (len, far, lo, hi) => clamp(Math.atan2(far * S, Math.max(len, 1)) * 180 / Math.PI, lo, hi); // 끝이 가는 거리를 맞춘다: 긴 것은 조금, 짧은 것은 많이 돈다
  const open = new Set(), one = name => {
    if (name in depth) return; const e = lines[name], q = part(name); if (!q) return; if (open.has(name)) fail(`${[...open, name].join(' → ')}: 서로에게 붙어 있습니다`); open.add(name);
    if (!KINDS[e.움직임]) fail(`${name}의 움직임 '${e.움직임}'을(를) 모릅니다. 쓸 수 있는 것: ${Object.keys(KINDS).join(', ')}`);
    for (const to of [e.붙은곳, e.짚은곳]) if (to && lines[to]) one(to); depth[name] = (depth[e.붙은곳] ?? 0) + 1; open.delete(name);
    const k = e.움직임, held = e.짚은곳 !== undefined, pts = (e.본 || []).map(un), [a, b] = pts, power = e.세기 ?? 1, late = scene ? .3 * (q.cx / W + .5) + .03 * depth[name] : .12 + .06 * depth[name], len = pts.slice(1).reduce((s, v, i) => s + Math.hypot(v[0] - pts[i][0], v[1] - pts[i][1]), 0);
    if (!['가만히', '고정'].includes(k) && !(pts.length > 1 && pts.flat().every(Number.isFinite))) fail(`${name}의 본은 [[x, y], [x, y]]처럼 점이 둘 이상이어야 합니다`);
    if (a && (a[0] < q.l - .1 * W || a[0] > q.r + .1 * W || a[1] < q.b - .1 * H || a[1] > q.t + .1 * H)) fail(`${name}의 본이 그림에서 너무 멉니다(그림은 ${[q.l + W / 2, H - q.t, q.r + W / 2, H - q.b].map(Math.round).join(', ')})`);
    if (held && (k !== '관절' || /손[\s\d]*$/.test(name))) fail(`${name}의 짚은곳은 움직임이 '관절'인 팔에만 적습니다. 손을 따로 나눈 그림이면 손이 아니라 팔에 적고, 손은 '고정'으로 둡니다`);
    const wrist = /손[\s\d]*$/.test(name) && lines[e.붙은곳]?.짚은곳 !== undefined && `${e.붙은곳} 본-target`; // 짚은 손은 팔이 아니라 짚은 자리를 따라간다
    const stay = to => { p.edit([{ op: 'slotBone', slots: name, bone: to }]); bones[name] = []; }, on = a && (wrist || holder(e.붙은곳, k === '딛기' ? b : a)), base = `${name} 본`;
    if (k === '가만히') return stay('root'); if (k === '고정' && wrist) return stay(wrist);
    if (k === '고정') { // 휘는 그림 위에 넓게 얹힌 것(무늬, 윤기)은 밑그림과 똑같이 휜다. 작은 것(단추, 핀)은 휘지 않고 자리만 따라간다
      const s = e.붙은곳 && slot(e.붙은곳), g = s && p.doc.skins.default[s.name]?.[s.att], under = part(e.붙은곳); stay(holder(e.붙은곳, [q.cx, q.cy])); if (!g?.weights || !g.tris || q.w * q.h < .15 * under.w * under.h) return;
      p.edit([{ op: 'mesh', slots: name, gap: r1(Math.max(q.w, q.h) / 16) }]); const w = B.setupWorld(p.doc), base = B.worldVerts(p.doc, w, w, s, g), me = slot(name), a = p.doc.skins.default[name][me.att], v = B.worldVerts(p.doc, w, w, me, a), W = Object.fromEntries(Object.keys(g.weights).map(n => [n, Array(v.length / 2).fill(0)]));
      for (let i = 0; i < v.length / 2; i++) { const { ids, w } = pin(base, g.tris, [v[i * 2], v[i * 2 + 1]]), all = w.map(v => Math.max(0, v)), sum = all[0] + all[1] + all[2]; for (const n in W) W[n][i] = ids.reduce((t, k, j) => t + g.weights[n][k] * all[j] / sum, 0); }
      a.weights = W; return;
    }
    if (k === '휨') {
      const n = e.줄 || 1, made = n > 1 ? drape([q], q, `${name} 본`, on, n, clamp(pts.length - 1, 1, 3)) : [pts.slice(1).map((to, i) => `${base}${i + 1}`)];
      if (n === 1) p.edit([...pts.slice(1).map((to, i) => ({ op: 'bone', name: `${base}${i + 1}`, parent: i ? `${base}${i}` : on, from: pts[i], to })), { op: 'slotBone', slots: name, bone: `${base}1` }, { op: 'bind', slots: name, bones: made[0], gap: r1(Math.max(q.w, q.h) / 16), max: 240 }, { op: 'physics', bone: `${base}1`, inertia: .5, strength: 60, damping: .15 }]);
      made.forEach((chain, c) => chain.forEach((bone, j) => idle.push(keys(bone, 'rotate', ripple(power * turn(len, .012, .6, 3.5) * (1 + .7 * j), late + .1 * j + .05 * c))))); bones[name] = made[0]; return;
    }
    if (k === '늘어짐') { const end = pts.at(-1), mid = [q.cx, q.cy].map(r1), d = [end[0] - a[0], end[1] - a[1]], tie = holder(e.붙은곳, end), tips = [on, tie]; // 가운데로 갈수록 가운데 본을 따른다
      p.edit([{ op: 'bone', name: base, parent: on, from: mid, to: [mid[0], r1(mid[1] - .2 * len)] }, { op: 'slotBone', slots: name, bone: base }, { op: 'mesh', slots: name, gap: r1(Math.max(q.w, q.h) / 24) }]);
      const s = slot(name), g = p.doc.skins.default[name][s.att], w = B.setupWorld(p.doc), v = B.worldVerts(p.doc, w, w, s, g), weights = Object.fromEntries([...new Set([base, ...tips])].map(n => [n, Array(v.length / 2).fill(0)]));
      for (let i = 0; i < v.length / 2; i++) { const t = clamp(((v[i * 2] - a[0]) * d[0] + (v[i * 2 + 1] - a[1]) * d[1]) / (d[0] ** 2 + d[1] ** 2), 0, 1), m = Math.sin(Math.PI * t); weights[base][i] += m; weights[on][i] += (1 - m) * (1 - t); weights[tie][i] += (1 - m) * t; }
      g.weights = weights; idle.push(keys(base, 'translate', ripple(.006 * S * power, late).map(([t, y], i) => [t, r2(y * .4), y]))); bones[name] = [base]; return;
    }
    const ops = [{ op: 'bone', name: base, parent: k === '딛기' ? 'root' : on, from: a, to: pts.at(-1) }, { op: 'slotBone', slots: name, bone: base }];
    if (k === '딛기') ops.push({ op: 'ik', bone: base, count: 1 }, { op: 'reparent', name: `${base}-target`, parent: on }); // 위 끝을 붙은 곳에 단 목표가 끌고 다닌다: 발은 제자리, 그림은 휘지 않는다
    if (held) ops.push({ op: 'ik', bone: base, count: /팔(?!걸이|찌)|앞다리/.test(e.붙은곳) && bones[e.붙은곳]?.length === 1 ? 2 : 1 }, { op: 'reparent', name: `${base}-target`, parent: holder(e.짚은곳, pts.at(-1)) }); // 손은 짚은 자리에, 어깨는 몸에 붙어 있다. 위팔과 아래팔을 나눈 그림은 팔꿈치가 굽는다
    if (k === '매달림') ops.push({ op: 'physics', bone: base, inertia: .6, strength: 60, damping: .09, hang: Math.round(1.2e5 / len) / 1e3, limit: 30 }); // 기울여도 아래로 늘어지고, 지나쳤다가 돌아온다
    p.edit(ops); bones[name] = [base]; const m = B.setupWorld(p.doc)[p.doc.bones.find(v => v.name === base).parent] || [1, 0, 0, 1], det = m[0] * m[3] - m[1] * m[2], local = (x, y) => [r2((x * m[3] - y * m[2]) / det), r2((y * m[0] - x * m[1]) / det)]; // 화면에서의 이동을 부모 본의 좌표로
    const drift = (dx, dy, turns) => { const x = ripple(dx, late + .25, turns); return keys(base, 'translate', ripple(dy, late, turns).map(([t, y], i) => [t, ...local(x[i][1], y)])); };
    if (k === '숨') idle.push(drift(0, .007 * S * power), keys(base, 'rotate', ripple(.8 * power, late + .12)));
    if (k === '관절' && !held) idle.push(keys(base, 'rotate', ripple(power * turn(len, .014, .8, 4), late)));
    if (k === '매달림') idle.push(keys(base, 'rotate', ripple(power * turn(len, .012, 1.2, 5), late, scene ? 2 : 1)));
    if (k === '떠있음') idle.push(scene ? drift(.016 * S * power, .005 * S * power) : drift(.003 * S * power, .01 * S * power));
    if (k === '깜빡임') { const t = [0, 1.3, 1.39, 1.47, 1.6, 3], shut = [0, 0, 1, 1, 0, 0]; blink.push(keys(base, 'scale', t.map((s, i) => [s, 1, shut[i] ? .1 : 1]), '눈깜빡임', '부드럽게')); }
  };
  for (const name of Object.keys(lines)) one(name);
  if (idle.length) p.edit(idle); if (blink.length) p.edit(blink);
  return bones;
}

// 그림이 없는 관절(등뼈의 마디, 쇄골): 설계도의 '관절'. 이미 있는 본의 이름이면 그 본을 옮긴다. 돌려주는 값: { 이름: [시작, 끝] }
function joints(p, list = {}, un) {
  const fail = m => { throw new Error(`설계도: 관절의 ${m}`); }, has = n => p.doc.bones.some(b => b.name === n), made = {}, art = new Map();
  for (const [name, { 붙은곳, 본, 자식 = [], 그림 = [] }] of Object.entries(list)) {
    if (본 ? !(Array.isArray(본) && 본.length === 2 && 본.every(v => Array.isArray(v) && v.length === 2 && v.every(Number.isFinite))) : !has(name)) fail(`${name}에 본을 [[x, y], [x, y]]로 적습니다`);
    if (!has(name) && !has(붙은곳)) fail(`${name}의 붙은곳 '${붙은곳}'(이)라는 본이 없습니다`);
    for (const n of 자식) if (!has(n)) fail(`${name}의 자식 '${n}'(이)라는 본이 없습니다`);
    for (const n of 그림) { if (!p.doc.slots.some(s => s.name === n)) fail(`${name}의 그림 '${n}'이(가) 없습니다`); art.set(n, [...(art.get(n) || []), name]); }
    const [from, to] = (본 || []).map(un); if (본) { p.edit([has(name) ? { op: 'moveBone', name, from, to } : { op: 'bone', name, parent: 붙은곳, from, to }]); made[name] = [from, to]; }
    if (has(name) && 붙은곳 && p.doc.bones.find(b => b.name === name).parent !== 붙은곳) p.edit([{ op: 'reparent', name, parent: 붙은곳 }]);
    if (자식.length) p.edit(자식.map(n => ({ op: 'reparent', name: n, parent: name })));
  }
  for (const [n, more] of art) { const s = p.doc.slots.find(s => s.name === n), g = p.doc.skins.default[n][s.att], im = p.doc.images[g.image || s.att]; p.edit([{ op: 'bind', slots: n, bones: [...new Set([...Object.keys(g.weights || {}), ...more])], gap: Math.round(Math.max(im.w, im.h) / 12) }]); } // 그림은 원래 따르던 본과 새 관절을 함께 따른다
  return made;
}

module.exports = { joints, draft, grow, guess, KINDS, FACE };
