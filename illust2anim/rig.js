// 나뉜 레이어(parts.json)를 보고 본을 심고, 메시와 흔들림을 넣고, 기본 애니메이션을 만든다.
// 좌표는 뼈대 도구와 같다: 캔버스 아래 가운데가 (0, 0), y는 위쪽.
'use strict';

const HEAD = ['face', 'ears', 'headwear'], FEATURES = ['nose', 'mouth', 'eyewear', 'eyebrow'], EYE = ['eyewhite', 'irides', 'eyelash'];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), round = v => Math.round(v * 10) / 10;

function rig(p, parts, [W, H]) {
  const notes = [], ops = [], angle = { root: 0 }; // angle: 본이 화면에서 향하는 각도(라디안)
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
  const one = tag => union(all(tag)), names = list => list.map(q => q.name);
  // 같은 쪽의 몸 부위와 그 위에 입힌 옷('왼팔', '왼팔-소매')은 한 묶음: 몸이 앞에 오고, 본은 몸을 보고 심는다
  const groups = tag => { const g = {}; for (const q of all(tag)) (g[q.side || q.name] ||= []).push(q); return Object.values(g).map(l => l.sort((a, b) => !!a.wear - !!b.wear)); };
  const bone = (name, parent, from, to) => { ops.push({ op: 'bone', name, parent, from: from.map(round), to: to.map(round) }); angle[name] = Math.atan2(to[1] - from[1], to[0] - from[0]); return name; };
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
  const N = one('neck'), T = one('topwear'), Bw = one('bottomwear'), hair = union([...all('front hair'), ...all('back hair'), ...all('headwear'), F]);
  const headAt = [F.cx, F.b + .12 * u], chest = [N ? N.cx : F.cx, N ? N.b + .3 * N.h : F.b - .35 * u];
  const waistY = Math.min(chest[1] - .5 * u, Bw ? Bw.t - .08 * Bw.h : T ? T.b + .1 * T.h : chest[1] - 1.5 * u), hipX = Bw ? Bw.cx : T ? T.cx : chest[0];
  const hip = [hipX, Bw ? Bw.t - .45 * Bw.h : waistY - .5 * u], waist = [(hipX + chest[0]) / 2, waistY];
  bone('골반', 'root', hip, waist); bone('몸통', '골반', waist, chest); bone('목', '몸통', chest, headAt); bone('머리', '목', headAt, [headAt[0], hair.t]);
  const sided = q => !!q.side; // 좌우로 나뉜 다리와 그 신발은 아래에서 본을 심는다
  put([...all('legwear'), ...all('footwear')].filter(q => !sided(q)).concat(all('objects')), 'root');
  put(all('bottomwear'), '골반');
  put([...all('neck'), ...all('neckwear'), ...all('wings')], '몸통');
  if (T) ops.push({ op: 'slotBone', slots: names(all('topwear')), bone: '몸통' }, { op: 'bind', slots: names(all('topwear')), bones: ['골반', '몸통'], gap: round(Math.max(T.w, T.h) / 12) });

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
    const a = at(t0), m = at((t0 + t1) / 2), b = at(t1);
    bone(`${base}1`, parent, a, m); bone(`${base}2`, `${base}1`, m, b);
    ops.push({ op: 'slotBone', slots: names(list), bone: `${base}1` }, { op: 'bind', slots: names(list), bones: [`${base}1`, `${base}2`], gap: round(Math.max(q.w, q.h) / 14) });
    return [`${base}1`, `${base}2`];
  };
  const arms = groups('handwear').map(l => limb(l, l[0].name, '몸통', [chest[0] + (l[0].cx - chest[0]) * .3, chest[1]]));
  // 다리: 골반에서 발목까지 두 마디. 발목은 IK로 땅에 붙여 둬서 골반이 움직여도 발이 미끄러지지 않는다
  const legs = groups('legwear').filter(l => sided(l[0])).map(l => {
    const q = l[0], pair = limb(l, q.name, '골반', [q.cx, hip[1]]);
    put(all('footwear', q.side), pair[1]); ops.push({ op: 'ik', bone: pair[1], count: 2 });
    return pair;
  });
  const tails = groups('tail').map(l => limb(l, l[0].name, '골반', hip));
  for (const [first] of tails) ops.push({ op: 'physics', bone: first, strength: 60, damping: .85 });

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
    eyes.push({ at, eye, look, lid, under, E, hide: names([...white, ...iris, ...line]) });
  }
  for (const q of all('earwear')) { bone(`${q.name} 본`, '머리', [q.cx, q.t], [q.cx, q.b]); put([q], `${q.name} 본`); ops.push({ op: 'physics', bone: `${q.name} 본`, strength: 80, damping: .85 }); }

  // ── 머리카락: 가닥마다 아래로 내려가는 본을 잇고 흔들리게 한다 ──
  const strands = [];
  const hairOf = (tag, base, top, count) => {
    for (const q of all(tag)) {
      const rootBone = bone(`${base}`, '머리', [F.cx, F.cy], [F.cx, hair.t]), made = [rootBone], n = clamp(Math.round(q.w / (F.w * count)), 2, 5);
      for (let i = 0; i < n; i++) {
        const x0 = q.l + q.w * i / n, x1 = q.l + q.w * (i + 1) / n; let low = Infinity;
        q.each((x, y) => { if (x >= x0 && x < x1 && y < low) low = y; });
        const len = top - low; if (!(len > .3 * u)) continue;
        const k = clamp(Math.round(len / (.75 * u)), 1, 4), pts = [];
        for (let j = 0; j <= k; j++) { const y = top - len * j / k, c = mid(q, x0, x1, y - len / k / 3, y + len / k / 3); pts.push([c ? c[0] : pts.at(-1)?.[0] ?? (x0 + x1) / 2, y]); }
        const chain = pts.slice(1).map((pt, j) => bone(`${base}${i + 1}-${j + 1}`, j ? `${base}${i + 1}-${j}` : rootBone, pts[j], pt));
        made.push(...chain); strands.push({ chain, len });
        ops.push({ op: 'physics', bone: chain[0], strength: 45, damping: .88, inertia: .6 });
      }
      ops.push({ op: 'slotBone', slots: q.name, bone: rootBone }, { op: 'bind', slots: q.name, bones: made, gap: round(Math.max(q.w, q.h) / 16) });
    }
  };
  hairOf('front hair', '앞머리 본', F.t - .25 * u, .3); hairOf('back hair', '뒷머리 본', F.cy, .4); hairOf('side hair', '옆머리 본', F.cy, .3); // 옆머리: 몸 앞으로 늘어진 긴 가닥
  p.edit(ops);

  // ── 애니메이션 ──
  const smooth = '부드럽게', move = (name, dx, dy) => { const par = p.doc.bones.find(b => b.name === name).parent, a = -(angle[par] || 0); return [round(dx * Math.cos(a) - dy * Math.sin(a)), round(dx * Math.sin(a) + dy * Math.cos(a))]; };
  const key = (anim, boneName, prop, list) => ({ op: 'keys', anim, bone: boneName, [prop]: list, curve: smooth });
  const wave = (len, amp, shift = 0, n = 8) => Array.from({ length: n + 1 }, (_, i) => [round(len * i / n * 100) / 100, round(amp * Math.sin(2 * Math.PI * (i / n - shift)) * 100) / 100]);
  const lag = .07, late = (list, d = lag) => list.map(([s, v], i) => [i && i < list.length - 1 ? round((s + d) * 100) / 100 : s, v]); // 겹침: 한 단계 늦는 시간(30fps에서 2장). 처음과 끝 키는 그대로 둔다
  const idle = [], L = 4;
  // 깊은 숨: 몸이 커지지 않고 상체가 위아래로 오르내린다(들이쉴 때 올라가고 내쉰 뒤 살짝 내려앉음), 골반과 상체가 반대로 기우는 S자 흔들림, 목 → 머리 순으로 늦게 따라온다
  idle.push(key('대기', '몸통', 'translate', [[0, 0], [L * .42, .035 * u], [L * .8, -.006 * u], [L, 0]].map(([t, y]) => [round(t * 100) / 100, ...move('몸통', 0, y)])), key('대기', '골반', 'rotate', wave(L, 1.5, .1, 8)), key('대기', '몸통', 'rotate', wave(L, -1.9, .16, 8)), key('대기', '목', 'rotate', wave(L, .7, .24, 8)), key('대기', '머리', 'rotate', wave(L, 1.6, .32, 8)));
  if (legs.length) { // 발은 그대로 두고 골반이 숨에 맞춰 살짝 내려앉고 좌우로 실린다
    const leg = Math.max(...all('legwear').map(q => q.h)), sway = wave(L, leg * .022, .1, 4), sink = wave(L / 2, leg * .006, .25, 2);
    idle.push(key('대기', '골반', 'translate', sway.map(([t, x], i) => [t, ...move('골반', x, i % 2 ? sink[1][1] - leg * .006 : 0)])));
  }
  arms.forEach(([a, b], i) => idle.push(key('대기', a, 'rotate', wave(L, 2, .2 + i * .5, 8)), key('대기', b, 'rotate', wave(L, 1.8, .32 + i * .5, 8))));
  tails.forEach(([a, b]) => idle.push(key('대기', a, 'rotate', wave(L, 6, 0, 8)), key('대기', b, 'rotate', wave(L, 10, .3, 8))));
  strands.forEach(({ chain }, i) => chain.forEach((b, j) => idle.push(key('대기', b, 'rotate', wave(L, 1.3 + 1.1 * j, .13 * i + .18 * j, 8)))));
  p.edit(idle);

  if (eyes.length) { // 눈꺼풀이 내려오고 눈이 납작해지며 사라진다
    const t = [0, 1.3, 1.39, 1.47, 1.6, 3], shut = [0, 0, 1, 1, 0, 0], blink = [];
    const H = Math.max(...eyes.map(e => e.E.h)); // 양쪽 속눈썹이 같은 거리만큼 움직인다
    for (const { eye, lid, under, hide } of eyes) {
      const drop = H * (under ? .62 : .5), up = H * .12;
      if (under) blink.push(key('눈깜빡임', under, 'translate', t.map((s, i) => [s, ...move(under, shut[i] ? -up * Math.sin(th) : 0, shut[i] ? up * Math.cos(th) : 0)])), key('눈깜빡임', under, 'scale', t.map((s, i) => [s, 1, shut[i] ? .6 : 1])));
      blink.push(key('눈깜빡임', eye, 'scale', t.map((s, i) => [s, 1, shut[i] ? .08 : 1])), key('눈깜빡임', lid, 'translate', t.map((s, i) => [s, ...move(lid, shut[i] ? drop * Math.sin(th) : 0, shut[i] ? -drop * Math.cos(th) : 0)])), key('눈깜빡임', lid, 'scale', t.map((s, i) => [s, 1, shut[i] ? .55 : 1])));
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
      const slots = names(all('topwear')), at = [T.cx, T.cy].map(round), r = round(T.w * .8);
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
      tails.forEach(([a, b]) => acts.push(rot('갸웃', a, wave(2, 9, 0, 8)), rot('갸웃', b, wave(2, 15, .15, 8))));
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
