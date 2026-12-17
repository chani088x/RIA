// 눈 감기. 윗속눈썹이 아래로 휘어 내려오고, 눈 안쪽은 그 선으로 잘린다. '눈모양'의 시간이 감긴 정도다(0 크게 뜸, 0.1 원래, 1.1 감음).
// 속눈썹 메시는 선을 따라가는 띠다: 세로 칸마다 점 셋(선의 아래, 선의 위, 삐친 털의 끝). 칸의 순서가 바뀌지 않으므로 눈꼬리에서도 접히지 않는다. 그물처럼 고르게 덮은 메시는 눈꼬리의 쐐기에서 뒤집혀 가시가 돋는다
'use strict';
const path = require('path'), B = require(path.join(__dirname, '..', 'bone-editor', 'runtime.js')), COLS = 14, FINE = 70;
const r2 = v => Math.round(v * 100) / 100, lerp = (a, b, k) => a + (b - a) * k, unit = k => Math.max(0, Math.min(1, k)), median = l => [...l].sort((a, b) => a - b)[l.length >> 1];

const alphaOf = (p, q) => { const im = p.doc.images[q.name], a = p.alpha(q.name); return (x, y) => { const i = Math.floor((x - q.l) / q.w * im.w), j = Math.floor((q.t - y) / q.h * im.h); return i < 0 || j < 0 || i >= im.w || j >= im.h ? 0 : a[j * im.w + i] / 255; }; };
// 눈을 수평으로 돌려 놓고 잰다. 좌표는 [눈이 누운 방향, 그 위쪽]이고 흰자의 가운데가 0이다
const level = (W, angle) => { const [x0, y0] = [W.cx, W.cy], c = Math.cos(angle), s = Math.sin(angle); return { toEye: (x, y) => [(x - x0) * c + (y - y0) * s, (y - y0) * c - (x - x0) * s], toWorld: (u, v) => [x0 + u * c - v * s, y0 + u * s + v * c] }; };
// 속눈썹의 선: 가로 자리마다 꼭대기(hi), 털을 뺀 선의 위(top)와 아래(lo), 맨 아래(end). 눈을 덮는 윗선이 아니면(감은 눈, 점 같은 눈) null
function lineOf(p, W, S, angle) {
  const { toEye, toWorld } = level(W, angle), ink = alphaOf(p, S), step = S.w / p.doc.images[S.name].w / 2, us = [], vs = []; S.each((x, y) => { const [u, v] = toEye(x, y); us.push(u); vs.push(v); }); if (!us.length) return null;
  const [u0, u1, v0, v1] = [Math.min(...us), Math.max(...us), Math.min(...vs) - 4 * step, Math.max(...vs) + 4 * step], rows = [];
  for (let i = 0; i <= FINE; i++) { // 한 자리에 털과 선이 떨어져 있으면 두꺼운 쪽이 선이다
    const u = lerp(u0, u1, i / FINE), runs = []; let off = 9;
    for (let v = v1; v >= v0; v -= step) if (ink(...toWorld(u, v)) > .4) { if (off > 3) runs.push([v, v]); runs.at(-1)[1] = v; off = 0; } else off++;
    const line = runs.reduce((a, b) => a && a[0] - a[1] >= b[0] - b[1] ? a : b, null); rows.push(line && { u, hi: runs[0][0], crest: line[0], lo: line[1], end: runs.at(-1)[1] });
  }
  const list = rows.filter(Boolean); if (list.length < FINE * .6 || u1 - u0 < .6 * W.w || list.reduce((s, q) => s + q.hi, 0) / list.length < 0) return null;
  const R = Math.round(FINE * .06), low = list.map((_, i) => Math.min(...list.slice(Math.max(0, i - R), i + R + 1).map(q => q.crest))), top = low.map((_, i) => Math.max(...low.slice(Math.max(0, i - R), i + R + 1))); // 좁게 솟은 것(털)만 깎인다
  list.forEach((q, i) => { q.top = Math.max(q.lo, Math.min(q.crest, top[i])); });
  const at = u => { const i = Math.max(0, Math.min(list.length - 2, list.findIndex(q => q.u > u) < 0 ? list.length - 2 : list.findIndex(q => q.u > u) - 1)), [a, b] = [list[i], list[i + 1]], k = unit((u - a.u) / (b.u - a.u)); return Object.fromEntries(['hi', 'top', 'lo', 'end'].map(n => [n, lerp(a[n], b[n], k)])); };
  return { list, u0, u1, px: 2 * step, at, thick: median(list.slice(FINE * .15, -FINE * .15).map(q => q.top - q.lo)) };
}

// list: 눈마다 { white, iris, lash, low?: 슬롯 이름(name)과 범위(l, r, t, b, w, h, cx, cy)와 each, angle: 눈이 기운 각도, end: 잘리는 마지막 슬롯 }. 감기는 눈의 수를 돌려준다
function lids(p, list) {
  const shape = { deform: {} }, slotOf = n => p.doc.slots.find(s => s.name === n), geo = n => p.doc.skins.default[n][slotOf(n).att]; let done = 0;
  // 뜬 모습(from)과 감은 모습(to)의 점들. 그 사이는 곧게 움직인다
  const morph = (slot, from, to) => { const m = B.inv(B.setupWorld(p.doc)[slotOf(slot).bone]), v = q => from.flatMap(([x, y], i) => { const dx = q * (to[i][0] - x), dy = q * (to[i][1] - y); return [r2(m[0] * dx + m[2] * dy), r2(m[1] * dx + m[3] * dy)]; }); shape.deform[slot] = { [slotOf(slot).att]: [{ t: 0, v: v(-.07) }, { t: .1, v: v(0) }, { t: 1.1, v: v(1) }] }; };
  const spots = n => { const v = B.bindVerts(p.doc, geo(n)), m = B.setupWorld(p.doc)[slotOf(n).bone]; return Array.from({ length: v.length / 2 }, (_, i) => B.apply(m, v[i * 2], v[i * 2 + 1])); };
  const band = (rows, n) => { const R = rows - 1, order = [...Array.from({ length: n + 1 }, (_, i) => [i, R]), ...Array.from({ length: R - 1 }, (_, j) => [n, R - 1 - j]), ...Array.from({ length: n + 1 }, (_, i) => [n - i, 0]), ...Array.from({ length: R - 1 }, (_, j) => [0, j + 1])], hull = order.length; // 둘레의 점이 먼저 온다
    for (let i = 1; i < n; i++) for (let j = 1; j < R; j++) order.push([i, j]); const id = (i, j) => order.findIndex(o => o[0] === i && o[1] === j), tris = [];
    for (let i = 0; i < n; i++) for (let j = 0; j < R; j++) { const [a, b, c, d] = [id(i, j), id(i + 1, j), id(i + 1, j + 1), id(i, j + 1)]; tris.push(a, b, c, a, c, d); } return { order, hull, tris }; };
  for (const { white: W, iris: I, lash: S, low, angle, end } of list) {
    const line = lineOf(p, W, S, angle); if (!line) continue;
    const { toEye, toWorld } = level(W, angle), white = alphaOf(p, W), iris = alphaOf(p, I), full = (u, v) => Math.max(white(...toWorld(u, v)), iris(...toWorld(u, v))) > .5, reach = Math.hypot(W.w, W.h), step = line.px / 2;
    // 눈의 윤곽: 가로 자리마다 흰자와 눈동자의 위와 아래
    const scan = u => { let a = null, b = null; for (let v = reach; v >= -reach; v -= step) if (full(u, v)) { a ??= v; b = v; } return a === null ? null : [a, b]; }, rim = []; for (let u = -reach; u <= reach; u += step) { const q = scan(u); if (q) rim.push([u, ...q]); } if (rim.length < 8) continue;
    const L = rim[0][0], R = rim.at(-1)[0], base = Math.min(...rim.map(q => q[2])), H = Math.max(...rim.map(q => q[1])) - base, mid = (L + R) / 2, half = (R - L) / 2, rimAt = u => rim.reduce((a, b) => Math.abs(b[0] - u) < Math.abs(a[0] - u) ? b : a);
    // 감은 선: 양 끝이 조금 높고 가운데가 처진 호. off: 선에서 바깥(위)으로 떨어진 거리
    const shut = (u, off) => { const x = Math.max(-1.35, Math.min(1.35, (u - mid) / half)), slope = 2 * .27 * H * x / half, d = Math.hypot(1, slope); return [mid + (u - mid) * .97 - slope / d * off, base + .42 * H - .27 * H * (1 - x * x) + off / d]; };

    // 속눈썹: 칸 사이의 점까지 덮도록 이웃한 칸만큼 넓게 본다. 선 아래로 따로 삐친 것이 있으면 줄을 하나 더 둔다
    const m = 2 * line.px, wide = (line.u1 - line.u0 + 2 * m) / COLS, cut = Array.from({ length: COLS + 1 }, (_, i) => { const u = line.u0 - m + wide * i, near = line.list.filter(q => Math.abs(q.u - u) <= wide), q = line.at(u); return { u, top: q.top, lo: Math.min(q.lo, ...near.map(o => o.lo + (q.lo - line.at(o.u).lo))) - m, hi: Math.max(q.hi, ...near.map(o => o.hi)) + m, end: Math.min(q.end, ...near.map(o => o.end)) - m }; });
    for (const q of cut) { const near = line.list.filter(o => Math.abs(o.u - q.u) <= wide); q.lo = Math.min(q.lo, ...near.map(o => o.lo - m / 2)); }
    const tail = cut.some(q => q.lo - q.end > 2 * line.px), rows = q => [...(tail ? [Math.min(q.end, q.lo - .1)] : []), q.lo, q.top, q.hi], flat = q => { const T = Math.min(q.top - q.lo - m, 1.15 * line.thick), over = .45 * (q.hi - q.top - m); return [...(tail ? [-T / 2 - m - .3 * Math.max(0, q.lo - q.end)] : []), -T / 2 - m, T / 2, T / 2 + over + m]; }; // 감으면 두꺼운 눈꼬리는 선의 두께로, 털은 절반으로 눕는다
    const { order, hull, tris } = band(tail ? 4 : 3, COLS), g = geo(S.name), open = cut.map(q => rows(q).map(v => toWorld(q.u, v))), shutAt = cut.map(q => flat(q).map(off => toWorld(...shut(q.u, off))));
    Object.assign(g, { uvs: order.flatMap(([i, j]) => { const [x, y] = open[i][j]; return [unit((x - S.l) / S.w), unit((S.t - y) / S.h)]; }), tris, hull }); delete g.weights; // 그림 밖의 점은 가장자리에 붙인다: 밖을 읽으면 가장자리 색이 번진다
    morph(S.name, spots(S.name), order.map(([i, j]) => shutAt[i][j]));
    if (low) { p.edit([{ op: 'grid', slots: low.name, cols: 8, rows: 1 }]); const at = spots(low.name); morph(low.name, at, at.map(([x, y]) => { const [u, v] = toEye(x, y), [, , floor] = rimAt(u); return toWorld(u, v + Math.max(0, shut(u, 0)[1] - floor) - .012 * H); })); } // 아래 속눈썹은 감은 선까지 올라온다

    // 자르는 모양: 위는 속눈썹 두께의 가운데, 아래는 눈의 윤곽. 감으면 두 선이 만나 아무것도 남지 않는다
    const us = Array.from({ length: COLS + 1 }, (_, i) => lerp(L - .7, R + .7, i / COLS)), upper = us.map(u => { const q = line.at(u); return u < line.u0 || u > line.u1 ? rimAt(u)[1] + .7 : (q.top + q.lo) / 2; }), lower = us.map((u, i) => Math.min(rimAt(u)[2] - .7, upper[i])), N = COLS, E = 2 * N + 1;
    const ring = [...us.map((u, i) => [u, upper[i]]), ...us.map((u, i) => [u, lower[i]]).reverse()], closed = [...us.map(u => shut(u, 0)), ...us.map(u => shut(u, -.3)).reverse()];
    p.edit([{ op: 'clip', slot: W.name, points: ring.map(q => toWorld(...q).map(r2)), end }]); const clip = `${W.name} 클리핑`, c = geo(clip); c.hull = E + 1; c.tris = Array.from({ length: N }, (_, i) => [i, i + 1, E - i - 1, i, E - i - 1, E - i]).flat();
    morph(clip, ring.map(q => toWorld(...q)), closed.map(q => toWorld(...q))); done++;
  }
  if (done) p.doc.anims.눈모양 = shape; // 편집할 때마다 문서가 새로 만들어지므로 다 모은 뒤에 넣는다
  return done;
}
// 시선: 눈알은 공이다. 눈동자는 겉을 따라 밀려나며 보는 쪽으로 좁아지고, 눈꺼풀과 눈썹은 위아래를 조금 따라간다. 눈동자만 납작하게 밀면 스티커가 미끄러지는 것처럼 보인다
// eyes: { look: 눈동자의 본, lid?: 눈꺼풀의 본, E: 눈의 범위 }. move(본, dx, dy): 화면에서의 이동을 본의 값으로
function gaze(p, eyes, move) {
  const way = [-1, 0, 1], keys = (bone, prop, anim, f) => ({ op: 'keys', anim, bone, [prop]: way.map((v, i) => [i, ...f(v).map(r2)]) });
  p.edit([...eyes.flatMap(({ look, lid, E }) => [keys(look, 'translate', '시선X', v => move(look, .1 * v * E.w, 0)), keys(look, 'scale', '시선X', v => [1 - .12 * v * v, 1]), keys(look, 'translate', '시선Y', v => move(look, 0, .06 * v * E.w)), keys(look, 'scale', '시선Y', v => [1, 1 - .08 * v * v]),
    ...(lid ? [keys(lid, 'translate', '시선Y', v => move(lid, 0, (v < 0 ? .05 : .02) * v * E.w))] : [])])]);
  const shut = p.doc.anims.눈모양; // 따라 내려온 눈꺼풀: 눈을 22% 감은 모양. 올려다보면 조금 더 뜬다
  if (shut) { const A = p.doc.anims.시선Y, part = (keys, t) => B.sample(keys, t).map(r2), tracks = [...B.tracks(shut)].filter(q => ['bones', 'deform'].includes(q.group)), put = (a, { group, name, prop }, keys) => { ((a[group] ||= {})[name] ||= {})[prop] = keys; };
    for (const q of tracks) put(A, q, [[0, .32], [1, .1], [2, 0]].map(([t, at]) => ({ t, v: part(q.keys, at) }))); }
  p.edit(['시선X', '시선Y'].map(anim => ({ op: 'addParam', anim })));
  if (shut && p.doc.params.some(q => q.name === '눈감기')) for (const [v, at, what] of [[-1, .32, '아래'], [1, 0, '위']]) { // 감을 때는 따라간 만큼을 되돌린다: 더하기만 하면 눈꺼풀이 감은 선을 지나친다
    const name = `시선 보정 ${what}`; p.edit([{ op: 'corner', at: { 눈감기: 1, 시선Y: v }, name }]);
    for (const q of B.tracks(p.doc.anims.눈모양)) if (['bones', 'deform'].includes(q.group)) ((p.doc.anims[name][q.group] ||= {})[q.name] ||= {})[q.prop] = [{ t: 0, v: B.sample(q.keys, at).map(x => r2(-x)) }];
  }
}
module.exports = { lids, lineOf, gaze };
