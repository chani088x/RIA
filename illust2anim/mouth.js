// 입을 Live2D처럼 메시 변형으로 여닫는다. 가장 크게 벌린 입 그림 한 장을 메시 셋(입안, 아랫입술 선, 윗입술 선)이 나눠 쓰고,
// 다문 입과 조금 벌린 입 그림은 그때의 윤곽을 알려 주는 본보기다. 같은 자리의 점끼리 짝지어 윤곽에서 윤곽으로 이어서 움직인다.
// 다물면 윗선의 바깥 절반과 아랫선의 바깥 절반이 만나 한 줄이 되고, 입안은 두 선 사이로 잘려 사라진다.
'use strict';
const path = require('path'), { setupWorld, inv } = require(path.join(__dirname, '..', 'bone-editor', 'runtime.js'));
const N = 28, COLS = Array.from({ length: N + 1 }, (_, i) => i), SWAP = .02; // SWAP: 이보다 덜 벌어지면 다문 입 그림을 그대로 보인다
const add = (p, d, k) => [p[0] + d[0] * k, p[1] + d[1] * k], mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k), median = l => [...l].sort((a, b) => a - b)[l.length >> 1] || 0;

// 그림 q의 윤곽을 잰다. 좌표는 [입이 누운 방향(th)으로 간 거리, 그 위쪽으로 간 거리]이고, 왼쪽 끝에서 오른쪽 끝까지 N+1곳의 위 끝 T와 아래 끝 B를 돌려준다
function measure(p, q, th) {
  const { w, h } = p.doc.images[q.name], { rgba } = p.rgba(q.name), px = q.w / w, c = Math.cos(th), s = Math.sin(th);
  const look = (x, y, dark) => { // 그 자리가 얼마나 불투명한지, 또는 얼마나 어두운지. 픽셀 사이는 섞어서 읽는다
    const u = (x * c - y * s - q.l) / px - .5, v = (q.t - x * s - y * c) * h / q.h - .5, i = Math.floor(u), j = Math.floor(v); let sum = 0;
    for (const [a, b, k] of [[i, j, (1 - u + i) * (1 - v + j)], [i + 1, j, (u - i) * (1 - v + j)], [i, j + 1, (1 - u + i) * (v - j)], [i + 1, j + 1, (u - i) * (v - j)]])
      if (a >= 0 && b >= 0 && a < w && b < h) { const o = (b * w + a) * 4; sum += k * rgba[o + 3] / 255 * (dark ? 1 - (rgba[o] * .3 + rgba[o + 1] * .6 + rgba[o + 2] * .1) / 255 : 1); }
    return sum;
  };
  const mx = q.cx * c + q.cy * s, my = q.cy * c - q.cx * s, R = Math.hypot(q.w, q.h) / 2 + px, step = px / 4;
  const ends = x => { let lo = Infinity, hi = -Infinity; for (let y = my - R; y <= my + R; y += step) if (look(x, y) > .5) { lo = Math.min(lo, y); hi = y; } return lo < hi && [hi, lo]; };
  let a = Infinity, b = -Infinity; for (let x = mx - R; x <= mx + R; x += step) if (ends(x)) { a = Math.min(a, x); b = x; }
  if (!(a < b)) return null;
  const S = COLS.map(i => a + (b - a) * (1 - Math.cos(Math.PI * i / N)) / 2), seen = S.map(ends), near = (i, d) => { while (!seen[i]) i += d; return i; }; // 양 끝일수록 촘촘하게: 입꼬리의 가파른 벽을 놓치지 않는다
  const cols = seen.map((v, i) => { if (v) return v; const l = near(i, -1), r = near(i, 1), m = j => (seen[j][0] + seen[j][1]) / 2, y = m(l) + (m(r) - m(l)) * (S[i] - S[l]) / (S[r] - S[l]); return [y, y]; }); // 선이 끊긴 곳은 두께 없이 이어 간다
  for (const i of [0, N]) cols[i] = cols[i].map((_, j, v) => (v[0] + v[1]) / 2); // 위아래 선은 양 끝에서 한 점으로 만난다. 아니면 입꼬리에 구멍이 난다
  return { S, T: cols.map(v => v[0]), B: cols.map(v => v[1]), look, px, width: b - a, open: median(cols.slice(N / 4, N * 3 / 4 + 1).map(v => v[0] - v[1])) };
}
// 윤곽선 Y(위는 up = 1, 아래는 -1)를 따라 입 안쪽을 향하는 방향
const inward = ({ S }, Y, up) => COLS.map(i => { const l = Math.max(0, i - 1), r = Math.min(N, i + 1), x = S[r] - S[l], y = Y[r] - Y[l], d = Math.hypot(x, y) || 1; return [up * y / d, -up * x / d]; });
// 선의 바깥 끝에서 가장 어두운 곳까지의 깊이: 선 두께의 절반
function depth(m) {
  const found = [];
  for (const [Y, up] of [[m.T, 1], [m.B, -1]]) { const n = inward(m, Y, up); for (let i = N / 4; i <= N * 3 / 4; i++) { let best = [0, 0]; for (let d = 0; d <= Math.max(3 * m.px, .05 * m.width); d += m.px / 4) { const v = m.look(...add([m.S[i], Y[i]], n[i], d), true); if (v > best[0] + .01) best = [v, d]; } found.push(best); } }
  const dark = Math.max(...found.map(f => f[0])); return Math.max(m.px / 2, median(found.filter(f => f[0] > .7 * dark).map(f => f[1]))); // 선이 흐려져 사라지는 곳은 빼고 잰다
}
// 한 모양에서 입술 선의 점들. 줄 0은 투명한 가장자리의 바깥, 1은 안쪽(여기부터 진하다), 2는 선의 한가운데, 3은 선의 안쪽 끝. line: 벌린 입의 선 두께의 절반
function lips(m, line, closed) {
  // 조금 벌린 입은 입안까지 어두워서 선이 실제보다 두껍게 재진다. 크게 벌린 입의 선보다 두껍게 보지 않는다
  const d = closed ? line : Math.min(line, depth(m)), rim = [m.px, -.4 * line]; // 가장자리의 폭은 모양이 바뀌어도 그대로 둔다. 선과 함께 늘이면 털처럼 번진다
  return [[m.T, 1], [m.B, -1]].map(([Y, up]) => { const n = closed ? COLS.map(() => [0, -up]) : inward(m, Y, up), row = f => COLS.map(i => {
    const half = (m.T[i] - m.B[i]) / 2, D = closed ? half : Math.abs(n[i][1]) > .5 ? Math.min(d, half / 2 / Math.abs(n[i][1])) : d; return add([m.S[i], Y[i]], n[i], f(D, Math.min(1, D / line))); }); // 입꼬리가 선보다 얇아지면 선도 얇아진다
  return [row((D, k) => -rim[0] * k), row((D, k) => -rim[1] * k), row(D => D), row(D => closed ? D : 2 * D)]; });
}
// 줄(위에서 아래로)과 칸으로 된 메시. 둘레의 점이 먼저 온다
function strip(rows) {
  const R = rows.length - 1, order = [...COLS.map(i => [0, i]), ...Array.from({ length: R - 1 }, (_, r) => [r + 1, N]), ...COLS.map(i => [R, N - i]), ...Array.from({ length: R - 1 }, (_, r) => [R - 1 - r, 0])], hull = order.length;
  for (let r = 1; r < R; r++) for (let i = 1; i < N; i++) order.push([r, i]);
  const id = (r, i) => order.findIndex(o => o[0] === r && o[1] === i), tris = [];
  for (let r = 0; r < R; r++) for (let i = 0; i < N; i++) { const [a, b, c, d] = [id(r, i), id(r, i + 1), id(r + 1, i + 1), id(r + 1, i)]; tris.push(a, b, c, a, c, d); }
  return { hull, tris, pick: rows => order.map(([r, i]) => rows[r][i]) };
}

// list: 입 그림들([0]이 원본의 입), th: 얼굴이 기운 각도, parent: 입이 붙을 본. '입' 슬롯에 그림을 모두 모은 뒤에 부른다. 만들었으면 원본의 입이 얼마나 벌어져 있는지(0~1)를 돌려준다
function mouth(p, list, th, parent) {
  const seen = list.map(q => ({ q, m: measure(p, q, th) })).filter(o => o.m).sort((a, b) => a.m.open - b.m.open), shut = seen[0], wide = seen.at(-1);
  if (seen.length < 2 || shut.m.open > .3 * wide.m.open) return null;
  const c = Math.cos(th), s = Math.sin(th), world = ([x, y]) => [x * c - y * s, x * s + y * c], half = N / 2, open = o => (o.m.open - shut.m.open) / (wide.m.open - shut.m.open);
  const at = [(shut.m.S[0] + shut.m.S[N]) / 2, (shut.m.T[half] + shut.m.B[half]) / 2]; // 다문 선의 가운데: 입이 이곳을 축으로 벌어지고 좁아진다
  p.edit([{ op: 'bone', name: '입 본', parent, from: world(at), to: world([at[0] + wide.m.width / 2, at[1]]) }, { op: 'slotBone', slots: '입', bone: '입 본' }]);

  const line = depth(wide.m), forms = seen.map(o => { const [U, L] = lips(o.m, line, o === shut); return { t: open(o), U, L }; }), base = forms.at(-1), K = .55;
  const inner = f => { // 입안: 위는 윗입술에 붙어 따라가고, 아래는 아랫입술을 절반쯤 따라 올라오다가 나머지는 잘린다. 벌린 그림보다 더 벌어진 곳은 늘어난다
    const top = f.U[3], low = COLS.map(i => { const stay = add(base.L[3][i], [f.U[3][i][0] - base.U[3][i][0], f.U[3][i][1] - base.U[3][i][1]], 1); return mix(stay, f.L[3][i], stay[1] > f.L[3][i][1] ? 1 : K); });
    return [f.U[0], ...[0, .25, .5, .75, 1].map(k => COLS.map(i => mix(top[i], low[i], k))), COLS.map(i => [low[i][0] + base.L[0][i][0] - base.L[3][i][0], low[i][1] + base.L[0][i][1] - base.L[3][i][1]])];
  };
  const D = p.doc, art = D.skins.default.입[wide.q.name], im = D.images[art.image], to = inv(setupWorld(D)['입 본']), A = D.anims.입모양 = { slots: {}, deform: {} }, b = wide.q, before = D.slots.findIndex(o => o.name === '입') + 1;
  [['입 클리핑', f => [f.U[2], f.L[2]]], ['입-안', inner], ['입-아랫입술', f => [...f.L].reverse()], ['입-윗입술', f => f.U]].forEach(([name, rowsOf], n) => {
    const { hull, tris, pick } = strip(rowsOf(base)), points = f => pick(rowsOf(f)).map(world), { image, ...place } = art, set = points(base).map(([x, y]) => [Math.max(b.l, Math.min(b.r, x)), Math.max(b.b, Math.min(b.t, y))]); // 그림 밖은 가장자리 색이 번지므로 그림 안에 둔다
    const uvs = set.flatMap(([x, y]) => [(x - b.l) / b.w, (b.t - y) / b.h]), still = [{ t: 0, v: null }, { t: SWAP, v: name }];
    D.slots.splice(before + n, 0, { name, bone: '입 본', att: null, color: [1, 1, 1, 1], blend: 'normal' });
    D.skins.default[name] = { [name]: { ...place, ...(n ? { image } : { clip: true, end: '입-안', w: im.w, h: im.h }), uvs, tris, hull } };
    A.slots[name] = { att: still };
    A.deform[name] = { [name]: forms.map(f => ({ t: f.t, v: points(f).flatMap(([x, y], i) => { const dx = f === base ? 0 : x - set[i][0], dy = f === base ? 0 : y - set[i][1]; return [to[0] * dx + to[2] * dy, to[1] * dx + to[3] * dy]; }) })) };
  });
  A.slots.입 = { att: [{ t: 0, v: shut.q.name }, { t: SWAP, v: null }] };
  return open(seen.find(o => o.q === list[0]));
}
module.exports = { mouth };
