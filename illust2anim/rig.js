// 나뉜 레이어(parts.json)를 보고 본을 심고, 메시와 흔들림을 넣고, 기본 애니메이션을 만든다.
// 좌표는 뼈대 도구와 같다: 캔버스 아래 가운데가 (0, 0), y는 위쪽.
'use strict';

const HEAD = ['face', 'ears', 'headwear'], FEATURES = ['nose', 'mouth', 'eyewear', 'eyebrow'], EYE = ['eyewhite', 'irides', 'eyelash'];
// 레이어 이름의 '-' 뒤가 이런 말이면 몸에 붙지 않고 따로 흔들린다
const HANG = /고리|방울|펜던트|열쇠|지퍼/, SOFT = /깃|리본|넥타이|스카프|망토|자락|프릴|레이스/; // 매달린 단단한 것(휘지 않고 추처럼), 늘어진 천
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), round = v => Math.round(v * 10) / 10;

function rig(p, parts, [W, H]) {
  const notes = [], ops = [], ends = {}, angle = { root: 0 }; // angle: 본이 화면에서 향하는 각도(라디안)
  // 레이어마다 화면 좌표의 범위와, 불투명한 점을 훑는 함수
  for (const q of parts) {
    const [x0, y0, x1, y1] = q.box;
    Object.assign(q, { l: x0 - W / 2, r: x1 - W / 2, t: H - y0, b: H - y1, w: x1 - x0, h: y1 - y0, cx: (x0 + x1) / 2 - W / 2, cy: H - (y0 + y1) / 2 });
    q.each = f => { // f(x, y): 불투명한 점마다. 큰 그림은 건너뛰며 본다
      const im = p.doc.images[q.name], a = q.alpha ||= p.alpha(q.name), step = Math.max(1, Math.round(Math.max(im.w, im.h) / 300));
      for (let j = 0; j < im.h; j += step) for (let i = 0; i < im.w; i += step) if (a[j * im.w + i] > 100) f(q.l + (i + .5) * q.w / im.w, q.t - (j + .5) * q.h / im.h);
    };
  }
  const all = (tag, side) => parts.filter(q => q.tag === tag && (side === undefined || q.side === side));
  const union = list => list.length ? (b => ({ ...b, w: b.r - b.l, h: b.t - b.b, cx: (b.l + b.r) / 2, cy: (b.t + b.b) / 2 }))({ l: Math.min(...list.map(q => q.l)), r: Math.max(...list.map(q => q.r)), t: Math.max(...list.map(q => q.t)), b: Math.min(...list.map(q => q.b)) }) : null;
  const kind = q => { const n = q.wear && ['topwear', 'bottomwear', 'legwear', 'handwear', 'neckwear'].includes(q.tag) ? q.name.split('-')[1] || '' : ''; return HANG.test(n) ? 'hang' : SOFT.test(n) ? 'soft' : ''; };
  const one = tag => union(all(tag)), names = list => list.map(q => q.name), fixed = tag => all(tag).filter(q => !kind(q)), loose = tag => all(tag).filter(kind);
  // 같은 쪽의 몸 부위와 그 위에 입힌 옷('왼팔', '왼팔-소매')은 한 묶음: 몸이 앞에 오고, 본은 몸을 보고 심는다
  const groups = tag => { const g = {}; for (const q of fixed(tag)) (g[q.side || q.name] ||= []).push(q); return Object.values(g).map(l => l.sort((a, b) => !!a.wear - !!b.wear)); };
  const bone = (name, parent, from, to) => { ops.push({ op: 'bone', name, parent, from: from.map(round), to: to.map(round) }); angle[name] = Math.atan2(to[1] - from[1], to[0] - from[0]); ends[name] = [from, to]; return name; };
  const put = (list, to) => { if (list.length) ops.push({ op: 'slotBone', slots: names(list), bone: to }); };
  const mid = (q, x0, x1, y0, y1) => { let n = 0, sx = 0, sy = 0; q.each((x, y) => { if (x >= x0 && x < x1 && y >= y0 && y < y1) { n++; sx += x; sy += y; } }); return n ? [sx / n, sy / n] : null; };

  const F = one('face') || union([...all('eyewhite'), ...all('irides'), ...all('front hair')]);
  if (!F) { notes.push('얼굴을 찾지 못해서 본을 심지 않았습니다. 에디터에서 직접 심어 주세요'); return notes; }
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
  const waistY = Math.min(chest[1] - .5 * u, Bw ? Bw.t - .08 * Bw.h : T ? T.b + .1 * T.h : chest[1] - 1.5 * u), hipX = Bw ? Bw.cx : T ? T.cx : chest[0];
  const hip = [hipX, Bw ? Bw.t - .45 * Bw.h : waistY - .5 * u], waist = [(hipX + chest[0]) / 2, waistY];
  bone('골반', 'root', hip, waist); bone('몸통', '골반', waist, chest); bone('목', '몸통', chest, headAt); bone('머리', '목', headAt, [headAt[0], hair.t]);
  const sided = q => !!q.side; // 좌우로 나뉜 다리와 그 신발은 아래에서 본을 심는다
  put([...all('legwear'), ...all('footwear')].filter(q => !sided(q)).concat(all('objects')), 'root');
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
  const tails = groups('tail').map(l => limb(l, l[0].name, '골반', hip));
  for (const [first] of tails) ops.push({ op: 'physics', bone: first, strength: 60, damping: .15 }); // 이 도구의 감쇠는 60분의 1초마다 없애는 비율이다. Spine 자료의 .85(남기는 비율)를 그대로 넣으면 굳어서 제자리로 오는 데 10초가 걸린다

  // ── 옷: 위는 몸에 붙고 아래는 늘어져 흔들린다 ──
  const drapes = [], swings = [], droops = [], told = [];
  const span = (q, y0, y1) => { let l = Infinity, r = -Infinity; q.each((x, y) => { if (y >= y0 && y <= y1) { l = Math.min(l, x); r = Math.max(r, x); } }); return l < r ? [l, r] : [q.l, q.r]; };
  const low = (q, x, w) => { let v = Infinity; q.each((i, j) => { if (Math.abs(i - x) <= w) v = Math.min(v, j); }); return v < q.t ? v : q.b; };
  const lerp = (a, b, k) => a + (b - a) * k;
  // q를 왼쪽에서 오른쪽으로 n줄, 줄마다 k마디로 늘어뜨린다. 주름처럼 위의 폭에서 밑단의 폭으로 벌어진다. list: 같은 본을 쓸 레이어들
  const drape = (list, q, base, parent, n, k) => {
    const [tl, tr] = span(q, q.t - .15 * q.h, q.t), top = q.t - .04 * q.h, chains = Array.from({ length: n }, (_, i) => {
      const s = n > 1 ? lerp(.05, .95, i / (n - 1)) : .5, a = [lerp(tl, tr, s), top], hem = lerp(q.l, q.r, s), b = [hem, Math.min(low(q, hem, .04 * q.w), top - .2 * q.h)];
      const chain = Array.from({ length: k }, (_, j) => bone(`${base}${i + 1}-${j + 1}`, j ? `${base}${i + 1}-${j}` : parent, [0, 1].map(c => lerp(a[c], b[c], j / k)), [0, 1].map(c => lerp(a[c], b[c], (j + 1) / k))));
      ops.push({ op: 'physics', bone: chain[0], inertia: .4, strength: 90, damping: .19 }); drapes.push({ chain, i }); return chain;
    });
    ops.push({ op: 'slotBone', slots: names(list), bone: parent }, { op: 'bind', slots: names(list), bones: chains.flat(), gap: round(Math.max(q.w, q.h) / 16) }, { op: 'weight', slots: names(list), bone: parent, at: [q.l, q.t].map(round), to: [q.r, q.t].map(round), r: round(.3 * q.h) });
    told.push(`${q.name} ${n}줄`);
  };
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
    put([q], name); ops.push({ op: 'physics', bone: name, inertia: .7, strength: 70, damping: .18 }); swings.push({ name, q }); told.push(q.name);
  }
  // 소매: 팔보다 아래로 늘어진 자루가 있으면 그곳만 한 박자 늦게 흔들린다
  for (const l of groups('handwear')) { const pair = arms.find(([n]) => n === `${l[0].name}1`), q = l.find(o => /소매/.test(o.name)) || l[0], pts = [ends[pair[0]][0], ends[pair[0]][1], ends[pair[1]][1]];
    const above = [], under = []; // 팔의 가운뎃선에서 위로, 아래로 얼마나 부풀었나
    q.each((x, y) => { const [d, i, k, dy] = [0, 1].map(i => { const [a, b] = [pts[i], pts[i + 1]], dx = b[0] - a[0], ey = b[1] - a[1], k = clamp(((x - a[0]) * dx + (y - a[1]) * ey) / (dx * dx + ey * ey), 0, 1), oy = y - a[1] - ey * k; return [Math.hypot(x - a[0] - dx * k, oy), i, k, oy]; }).sort((a, b) => a[0] - b[0])[0];
      if (Math.abs(dy) > .7 * d && i + k > .3 && i + k < 1.95) (dy < 0 ? under : above).push([Math.abs(dy), x, y, i]); });
    const top = list => list.sort((a, b) => b[0] - a[0]).slice(0, Math.ceil(list.length * .04)), far = top(under), deep = far.at(-1)?.[0] || 0;
    if (deep - (top(above).at(-1)?.[0] || 0) < .12 * u) continue;
    const at = [1, 2].map(c => far.reduce((s, v) => s + v[c], 0) / far.length), name = bone(`${l[0].name} 소매 본`, pair[far[0][3]], [at[0], at[1] + .7 * deep], at);
    ops.push({ op: 'physics', bone: name, inertia: .6, strength: 45, damping: .15 }, { op: 'weight', slots: q.name, bone: name, at: at.map(round), r: round(.9 * deep), value: .85 }); droops.push(name); told.push(`${q.name} 늘어진 곳`);
  }
  if (told.length) notes.push(`흔들리는 옷: ${told.join(', ')}`);

  // ── 머리: 이목구비는 따로 움직일 수 있게 본을 둔다(고개 돌리기, 눈 깜빡임) ──
  const flat = (name, parent, at, len) => bone(name, parent, at, [at[0] + len, at[1]]); // 오른쪽을 보는 짧은 본: 가로·세로 배율이 화면과 맞는다
  flat('이목구비', '머리', [F.cx, F.cy], F.w / 4);
  put(HEAD.flatMap(t => all(t)), '머리'); put(FEATURES.flatMap(t => all(t)), '이목구비');
  flat('얼굴 본', '머리', [F.cx, F.cy], F.w / 4); put(all('face'), '얼굴 본'); // 고개를 돌리면 얼굴 살도 이목구비를 따라간다
  const eyes = [];
  // 눈 기울기: 두 눈 중심을 잇는 선. 눈·눈꺼풀 본을 이 방향으로 눕혀야 감을 때 속눈썹이 눈 모양을 따라 내려온다
  const ec = ['l', 'r'].map(sd => union([...all('eyewhite', sd), ...all('irides', sd)]) || union(all('eyelash', sd))).filter(Boolean).sort((p, q) => p.cx - q.cx);
  const th = ec.length === 2 ? Math.atan2(ec[1].cy - ec[0].cy, ec[1].cx - ec[0].cx) : 0, tilt = (name, parent, at, len) => bone(name, parent, at, [at[0] + len * Math.cos(th), at[1] + len * Math.sin(th)]);
  for (const side of ['l', 'r', '']) {
    const white = all('eyewhite', side), iris = all('irides', side), lash = all('eyelash', side), line = all('eyeline', side), E = union([...white, ...iris]) || union(lash);
    if (!E) continue;
    const pre = { l: '왼', r: '오른', '': '' }[side], at = flat(`${pre}눈자리`, '이목구비', [E.cx, E.cy], E.w / 2), eye = tilt(`${pre}눈`, at, [E.cx, E.cy], E.w / 2), look = flat(`${pre}시선`, eye, [E.cx, E.cy], E.w / 4), lid = tilt(`${pre}눈꺼풀`, at, [E.cx, E.t], E.w / 2); // 눈자리: 고개 돌리기가 쓰는 본. 깜빡임이 쓰는 눈·눈꺼풀과 키가 겹치지 않는다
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
  for (const q of all('earwear')) { bone(`${q.name} 본`, '머리', [q.cx, q.t], [q.cx, q.b]); put([q], `${q.name} 본`); ops.push({ op: 'physics', bone: `${q.name} 본`, strength: 80, damping: .15 }); }

  // ── 머리카락: 가닥마다 아래로 내려가는 본을 잇고 흔들리게 한다 ──
  const strands = [];
  const hairOf = (tag, base, top, count) => {
    const every = all(tag), list = every.filter(q => !q.wear || !every.some(o => !o.wear)), of = new Map(), rootBone = list.length && bone(base, '머리', [F.cx, F.cy], [F.cx, hair.t]); let no = 0; // 레이어가 여러 장이어도 뿌리 본은 하나
    for (const q of list) {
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
        made.push(...chain); strands.push({ chain, len });
        // 긴 머리는 진자처럼 천천히 돌아온다. 아니면 고개를 조금만 돌려도 바닥에 닿은 끝이 크게 쓸린다. 마디가 짧으면 같은 관성에도 크게 돌아서 이웃한 가닥 사이가 찢어진다
        ops.push({ op: 'physics', bone: chain[0], strength: round(clamp(50 * u / len, 10, 60)), damping: .14, inertia: round(clamp(1.5 * len / k / u, .3, .6)) });
      }
      of.set(q, made); ops.push({ op: 'slotBone', slots: q.name, bone: rootBone }, { op: 'bind', slots: q.name, bones: made, gap: round(Math.max(q.w, q.h) / 16) });
    }
    // 덧얹은 장('앞머리-엔젤링')은 가닥을 새로 만들지 않고 밑에 있는 머리의 본을 함께 쓴다
    for (const q of every) if (!of.has(q)) ops.push({ op: 'slotBone', slots: q.name, bone: rootBone }, { op: 'bind', slots: q.name, bones: of.get(list.find(o => o.side === q.side) || list[0]), gap: round(Math.max(q.w, q.h) / 8) });
  };
  hairOf('front hair', '앞머리 본', F.t - .25 * u, .3); hairOf('back hair', '뒷머리 본', F.cy, .4); hairOf('side hair', '옆머리 본', F.cy, .3); // 옆머리: 몸 앞으로 늘어진 긴 가닥
  p.edit(ops);

  // ── 애니메이션 ──
  const smooth = '부드럽게', move = (name, dx, dy) => { const par = p.doc.bones.find(b => b.name === name).parent, a = -(angle[par] || 0); return [round(dx * Math.cos(a) - dy * Math.sin(a)), round(dx * Math.sin(a) + dy * Math.cos(a))]; };
  const key = (anim, boneName, prop, list) => ({ op: 'keys', anim, bone: boneName, [prop]: list, curve: smooth });
  const wave = (len, amp, shift = 0, n = 24) => Array.from({ length: n + 1 }, (_, i) => [round(len * i / n * 100) / 100, round(amp * Math.sin(2 * Math.PI * (i / n - shift)) * 100) / 100]);
  const flow = (anim, boneName, prop, list) => ({ ...key(anim, boneName, prop, list), curve: '선형' }); // 물결용: '부드럽게'는 키마다 멈춰서 이어지는 흔들림이 끊겨 보인다
  const lag = .07, late = (list, d = lag) => list.map(([s, v], i) => [i && i < list.length - 1 ? round((s + d) * 100) / 100 : s, v]); // 겹침: 한 단계 늦는 시간(30fps에서 2장). 처음과 끝 키는 그대로 둔다
  const idle = [], L = 4;
  // 깊은 숨: 몸이 커지지 않고 상체가 위아래로 오르내린다(들이쉴 때 올라가고 내쉰 뒤 살짝 내려앉음), 골반과 상체가 반대로 기우는 S자 흔들림, 목 → 머리 순으로 늦게 따라온다
  const standing = legs.every(([a, b]) => { const [h] = ends[a], [, f] = ends[b]; return h[1] - f[1] > Math.abs(h[0] - f[0]); }); // 앉아 있으면 골반은 바닥에 붙어 있고 상체만 움직인다
  idle.push(key('대기', '몸통', 'translate', [[0, 0], [L * .42, .035 * u], [L * .8, -.006 * u], [L, 0]].map(([t, y]) => [round(t * 100) / 100, ...move('몸통', 0, y)])), flow('대기', '몸통', 'rotate', wave(L, standing ? -1.9 : -.7, .16)), flow('대기', '목', 'rotate', wave(L, .7, .24)), flow('대기', '머리', 'rotate', wave(L, 1.6, .32)));
  if (standing) idle.push(flow('대기', '골반', 'rotate', wave(L, 1.5, .1)));
  if (legs.length && standing) { // 발은 그대로 두고 골반이 숨에 맞춰 살짝 내려앉고 좌우로 실린다
    const leg = Math.max(...all('legwear').map(q => q.h)), sink = leg * .006, tilt = wave(L, 1.5, .1), far = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
    const reach = (x, y, deg) => Math.max(0, ...legs.map(([a, b]) => { // 다리를 다 펴도 땅에 닿지 않으면 모자란 만큼 골반을 더 낮춘다. 아니면 발이 끌려간다
      const [O] = ends.골반, [h] = ends[a], [knee, foot] = ends[b], r = deg * Math.PI / 180, dx = h[0] - O[0], dy = h[1] - O[1], long = .998 * (far(h, knee) + far(knee, foot)), X = O[0] + dx * Math.cos(r) - dy * Math.sin(r) + x - foot[0], Y = O[1] + dx * Math.sin(r) + dy * Math.cos(r) + y - foot[1];
      return Y - Math.sqrt(Math.max(0, long * long - X * X)); }));
    idle.push(flow('대기', '골반', 'translate', wave(L, leg * .022, .1).map(([t, x], i) => { const y = -sink * Math.sin(Math.PI * 2 * t / L) ** 2; return [t, ...move('골반', x, y - reach(x, y, tilt[i][1]))]; })));
  }
  arms.forEach(([a, b], i) => idle.push(flow('대기', a, 'rotate', wave(L, 2, .2 + i * .5)), flow('대기', b, 'rotate', wave(L, 1.8, .32 + i * .5))));
  tails.forEach(([a, b]) => idle.push(flow('대기', a, 'rotate', wave(L, 6, 0)), flow('대기', b, 'rotate', wave(L, 10, .3))));
  strands.forEach(({ chain }, i) => chain.forEach((b, j) => idle.push(flow('대기', b, 'rotate', wave(L, 1.3 + 1.1 * j, .13 * i + .18 * j)))));
  // 옷: 몸이 먼저, 천은 뿌리에서 끝으로 늦게. 줄마다 조금씩 늦어서 밑단에 물결이 지나간다
  drapes.forEach(({ chain, i }) => chain.forEach((b, j) => idle.push(flow('대기', b, 'rotate', wave(L, [.75, 1.4, 2.2][j], .1 + (4 + 5 * j + 5 * i) / 120)))));
  droops.forEach((b, i) => idle.push(flow('대기', b, 'rotate', wave(L, 3, .2 + .03 * i)))); swings.forEach(({ name }, i) => idle.push(flow('대기', name, 'rotate', wave(L, 1.2, .25 + .04 * i))));
  p.edit(idle);

  if (eyes.length) { // 눈꺼풀이 내려오고 눈이 납작해지며 사라진다. 눈도 같이 내려가야 감기는 중간에 속눈썹 위로 비치지 않는다
    const t = [0, 1.3, 1.39, 1.47, 1.6, 3], shut = [0, 0, 1, 1, 0, 0], blink = [];
    const H = Math.max(...eyes.map(e => e.E.h)); // 양쪽 속눈썹이 같은 거리만큼 움직인다
    for (const { eye, lid, under, hide } of eyes) {
      const drop = H * (under ? .62 : .5), up = H * .12;
      if (under) blink.push(key('눈깜빡임', under, 'translate', t.map((s, i) => [s, ...move(under, shut[i] ? -up * Math.sin(th) : 0, shut[i] ? up * Math.cos(th) : 0)])), key('눈깜빡임', under, 'scale', t.map((s, i) => [s, 1, shut[i] ? .6 : 1])));
      blink.push(key('눈깜빡임', eye, 'scale', t.map((s, i) => [s, 1, shut[i] ? .08 : 1])), key('눈깜빡임', eye, 'translate', t.map((s, i) => [s, ...move(eye, 0, shut[i] ? -drop * .4 : 0)])), key('눈깜빡임', lid, 'translate', t.map((s, i) => [s, ...move(lid, shut[i] ? drop * Math.sin(th) : 0, shut[i] ? -drop * Math.cos(th) : 0)])), key('눈깜빡임', lid, 'scale', t.map((s, i) => [s, 1, shut[i] ? .55 : 1])));
      if (hide.length) blink.push({ op: 'keys', anim: '눈깜빡임', slot: hide, color: t.map((s, i) => [s, 1, 1, 1, shut[i] ? 0 : 1]) });
    }
    p.edit(blink);
  }

  { // 고개 돌리기: 앞에 있는 것일수록 많이 움직여서 입체처럼 보인다
    // 반대로 살짝 갔다가(예비) 돌리고, 지나쳤다 정착해 머문다. 눈이 먼저 가고 목 → 머리 → 머리카락 순으로 늦게 따라온다
    const d = F.w * .07, look = [], turn = [[0, 0], [.14, .08], [.48, -1.08], [.64, -1], [1.5, -1], [1.64, -1.06], [2.12, 1.08], [2.28, 1], [3.2, 1], [3.34, 1.06], [3.78, -.05], [4, 0]];
    const amt = v => Math.min(1, Math.abs(v)), track = (name, prop, f, delay = 0) => look.push(key('둘러보기', name, prop, late(turn, delay).map(([s, v]) => [s, ...f(v)])));
    const slide = (name, k, delay) => track(name, 'translate', v => move(name, v * d * k, 0), delay);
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
    if (T) { // 몸통도 조금 늦게 따라 돈다: 옷 가운데(지퍼·무늬)를 도는 쪽으로 밀고 가장자리는 두면 돌아간 것처럼 보인다. 한 장짜리라 살짝만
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
  if (!T) notes.push('상의 레이어가 없어서 숨쉬기 변형은 넣지 않았습니다');
  if (all('legwear').length && !legs.length) notes.push('다리가 좌우로 나뉘어 있지 않아서 다리 본은 심지 않았습니다');
  if (!eyes.length) notes.push('눈 레이어가 없어서 눈깜빡임은 만들지 않았습니다');
  return notes;
}

module.exports = { rig };
