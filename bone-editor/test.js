// 실행: node test.js
const assert = require('node:assert');
const B = require('./runtime.js'), G = require('./geom.js');
const near = (a, b, e = 1e-4) => assert(Math.abs(a - b) < e, `${a} ≠ ${b}`);
const bone = (name, parent, o) => ({ name, parent, x: 0, y: 0, rot: 0, sx: 1, sy: 1, len: 50, ...o });
const doc = (bones, o) => ({ version: 3, bones, slots: [], ik: [], transform: [], path: [], physics: [], params: [], corners: [], lattices: [], controls: [], skins: { default: {} }, anims: {}, images: {}, ...o });
const meshArea = (pts, t) => { let s = 0; for (let i = 0; i < t.length; i += 3) { const [a, b, c] = [pts[t[i]], pts[t[i + 1]], pts[t[i + 2]]]; const k = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); assert(k > 0); s += k / 2; } return s; };

// 키프레임
const keys = [{ t: 0, v: [0] }, { t: 1, v: [10], c: 'step' }, { t: 2, v: [20], c: [.42, 0, .58, 1] }, { t: 3, v: [30] }];
near(B.sample(keys, -1)[0], 0); near(B.sample(keys, .5)[0], 5); near(B.sample(keys, 1.9)[0], 10);
near(B.sample(keys, 2.5)[0], 25); assert(B.sample(keys, 2.2)[0] < 22); near(B.sample(keys, 9)[0], 30);
assert.equal(B.sample([{ t: 0, v: 'a' }, { t: 1, v: null }], .9), 'a');
for (const u of [.1, .5, .9]) near(B.ease([1 / 3, 1 / 3, 2 / 3, 2 / 3], u), u);

// 본 계층
let d = doc([bone('a', null, { x: 10, rot: 90 }), bone('b', 'a', { x: 50 })]);
let w = B.setupWorld(d);
near(w.b[4], 10); near(w.b[5], 50);

// 격자: 점을 정확히 지나고, 2차 곡면까지는 그대로 나오고, 네모 밖은 가장자리를 따라간다
for (const [cols, rows] of [[2, 2], [3, 3], [5, 4], [2, 5]]) {
  const l = { cols, rows, w: 100, h: 60, x: 0, y: 0, rot: 0 }, r = B.gridRest(l), f = (x, y) => [x * .1 + y * .2 + 3, 1 - y * .3 + (cols > 2 ? x * x * .001 : 0)], on = r.flatMap((x, i) => i % 2 ? [] : f(x, r[i + 1])), wild = r.map((_, i) => Math.sin(i * 7.3) * 9);
  for (let x = -50; x <= 50; x += 7) for (let y = -30; y <= 30; y += 5) B.bend(l, on, x, y).forEach((v, i) => near(v, f(x, y)[i], 1e-9));
  for (let i = 0; i < r.length; i += 2) B.bend(l, wild, r[i], r[i + 1]).forEach((v, k) => near(v, wild[i + k], 1e-9));
  assert.deepEqual(B.bend(l, wild, 999, 0), B.bend(l, wild, 50, 0));
}
{ // 안쪽 격자가 먼저, 바깥 격자가 다음. 나눠 묶인 정점은 격자 아래 본의 몫만큼만 휜다. 돌고 커진 본에서도 격자 공간의 거리다
  const q = doc([bone('root', null), bone('머리', 'root', { y: 50, rot: 90, sx: 2, sy: 2 }), bone('앞', '머리', { x: 10 })], { images: { 그림: { w: 20, h: 20 } }, slots: ['안', '밖', '나눔'].map(name => ({ name, bone: name === '밖' ? '머리' : '앞', att: '그림', color: [1, 1, 1, 1], blend: 'normal' })) });
  for (const s of q.slots) q.skins.default[s.name] = { 그림: { image: '그림', x: 0, y: 0, rot: 0, sx: 1, sy: 1, ...G.gridMesh(1, 1, 20, 20) } };
  q.skins.default.나눔.그림.weights = { 앞: [1, 1, .25, .25], root: [0, 0, .75, .75] };
  const lat = (name, bone, o) => ({ name, bone, slots: [], x: 0, y: 0, rot: 0, w: 400, h: 400, cols: 2, rows: 2, points: Array(8).fill(0), ...o }), all = v => ({ points: [{ t: 0, v: Array(4).fill(v).flat() }] });
  q.lattices = [lat('큰', '머리'), lat('작은', '앞', { rot: -90, slots: ['안', '나눔'] })]; q.anims.a = { lattices: { 큰: all([0, 3]), 작은: all([5, 0]) } }; B.validate(q);
  const at = B.setupWorld(q), pose = B.samplePose(q, q.anims.a, 0), moved = n => { const s = q.slots.find(s => s.name === n), att = B.attachment(q, 'default', n, '그림'), a = B.worldVerts(q, at, at, s, att), b = B.worldVerts(q, at, at, s, att, pose); return [...b].map((v, i) => v - a[i]); };
  const both = [10 - 6, 0]; moved('안').forEach((v, i) => near(v, both[i % 2])); moved('밖').forEach((v, i) => near(v, [-6, 0][i % 2])); moved('나눔').forEach((v, i) => near(v, i % 2 ? 0 : (10 - 6) * (i < 4 ? 1 : .25)));
  const grid = B.gridVerts(q, at, q.lattices[1], pose); near(grid[0] - B.gridVerts(q, at, q.lattices[1], B.samplePose(q, null, 0))[0], 4);
}

// IK: 닿는 곳은 정확히 닿고, 좌우 반전에서도 닿는다
for (const sx of [1, -1]) for (const bend of [1, -1]) for (const c of [0, 5]) {
  d = doc([bone('root', null, { sx, rot: 20 }), bone('p', 'root', { rot: 10 }), bone('c', 'p', { x: 50, y: c, rot: 15 }), bone('t', null, { x: 30, y: -60 })],
    { ik: [{ name: 'k', bones: ['p', 'c'], target: 't', bend, mix: [1] }] });
  const tip = B.apply(B.solve(d, B.samplePose(d, null, 0)).world.c, 50, 0);
  near(tip[0], 30, 1e-3); near(tip[1], -60, 1e-3);
}
d = doc([bone('p', null), bone('t', null, { x: 0, y: 500 })], { ik: [{ name: 'k', bones: ['p'], target: 't', bend: 1, mix: [.5] }] });
near(B.solve(d, B.samplePose(d, null, 0)).world.p[1], Math.SQRT1_2);

// 삼각분할: 오목한 외곽선의 넓이가 그대로이고 내부 점이 모두 쓰인다
const star = Array.from({ length: 20 }, (_, i) => { const r = i % 2 ? 40 : 100, a = i * Math.PI / 10; return [Math.cos(a) * r, Math.sin(a) * r]; });
const poly = star.reduce((s, p, i) => { const q = star[(i + 1) % 20]; return s + (p[0] * q[1] - q[0] * p[1]) / 2; }, 0);
const pts = [...star, [0, 0], [10, 5], [-20, 8], [60, 0], [5, -25]];
for (const p of [pts, [...star].reverse().concat(pts.slice(20))]) {
  const t = G.triangulate(p, 20);
  near(meshArea(p, t), poly, 1e-3); assert.equal(new Set(t).size, 25); assert.equal(t.length / 3, 20 + 2 * 5 - 2);
}
const gm = G.gridMesh(4, 3, 80, 60);
assert.equal(gm.uvs.length / 2, 20); assert.equal(gm.tris.length / 3, 24);

// 외곽선: 떨어진 두 조각의 불투명 픽셀을 전부 덮는다
const W = 200, H = 120, alpha = new Uint8Array(W * H);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (Math.hypot(x - 40, y - 60) < 30 || Math.hypot(x - 150, y - 50) < 40) alpha[y * W + x] = 255;
const om = G.outlineMesh(alpha, W, H, 25), out = [];
for (let i = 0; i < om.hull; i++) out.push([om.uvs[i * 2] * W, om.uvs[i * 2 + 1] * H]);
for (let i = 0; i < alpha.length; i += 7) if (alpha[i]) assert(G.inPoly(out, i % W + .5, (i / W | 0) + .5), `빠진 픽셀 ${i % W},${i / W | 0}`);
assert.deepEqual(G.traceOutline(new Uint8Array(100), 10, 10), [[0, 0], [10, 0], [10, 10], [0, 10]]);
{ // 그림이 파일 끝에 딱 붙어 있어도(길고 울퉁불퉁한 구름) 성긴 메시가 끝을 자르지 않는다
  const w = 1500, h = 175, a = new Uint8Array(w * h), o = [], bump = (x, c, r) => Math.max(0, 1 - ((x - c) / r) ** 2);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (y >= 87 - 40 * bump(x, 500, 300) && y <= 110 + 64.5 * bump(x, 750, 750)) a[y * w + x] = 255;
  const m = G.outlineMesh(a, w, h, 110); for (let i = 0; i < m.hull; i++) o.push([m.uvs[i * 2] * w, m.uvs[i * 2 + 1] * h]);
  for (let i = 0; i < a.length; i += 7) if (a[i]) assert(G.inPoly(o, i % w + .5, (i / w | 0) + .5), `빠진 픽셀 ${i % w},${i / w | 0}`); }

// 가중치: 합이 1, 셋업 포즈에서 모양이 변하지 않고, 본을 돌리면 그 본 쪽만 움직인다
d = doc([bone('a', null, { x: 5, rot: 30 }), bone('b', 'a', { x: 50, rot: -20 })], { images: { i: { w: 100, h: 20 } }, slots: [{ name: 's', bone: 'a', att: 'm', color: [1, 1, 1, 1], blend: 'normal' }] });
const att = { image: 'i', x: 50, y: 0, rot: 0, sx: 1, sy: 1, ...G.gridMesh(10, 2, 100, 20) };
d.skins.default.s = { m: att };
w = B.setupWorld(d);
const toA = B.inv(w.a);
const chain = d.bones.map(b => ({ name: b.name, a: B.apply(toA, w[b.name][4], w[b.name][5]), b: B.apply(toA, ...B.apply(w[b.name], 50, 0)) })), place = (x, y) => B.apply(B.mat(att), x, y);
G.bind(att, d.images.i, place, chain);
const bind = B.bindVerts(d, att);
for (let i = 0; i < bind.length / 2; i++) near(att.weights.a[i] + att.weights.b[i], 1);
const still = B.worldVerts(d, w, w, d.slots[0], att);
for (let i = 0; i < bind.length; i += 2) { const p = B.apply(w.a, bind[i], bind[i + 1]); near(still[i], p[0]); near(still[i + 1], p[1]); }
G.setWeight(att.weights, 'a', 0, .25); near(att.weights.b[0], .75);
B.validate(d);
assert.throws(() => B.validate({ ...d, images: {} })); assert.throws(() => B.validate({})); assert.throws(() => B.validate(null));

// 휘는 곳: 정점 네 개로 시작하든 촘촘하게 시작하든 가중치가 같고, 꺾었을 때 매끄럽고 접히지 않는다
const uvKey = (g, i) => g.uvs.slice(i * 2, i * 2 + 2).map(n => n.toFixed(4)).join(), byUv = {};
for (const start of [G.gridMesh(1, 1, 100, 20), G.gridMesh(3, 3, 100, 20), G.gridMesh(30, 6, 100, 20)]) {
  const g = { ...att, ...start }, from = g.uvs.length, zero = g.uvs.map(() => 0), moved = g.uvs.map((v, i) => i & 1 ? 0 : v * 8);
  delete g.weights;
  G.bind(g, d.images.i, place, chain, [zero, moved]);
  assert(g.uvs.length > from || from > 100); assert(g.uvs.length / 2 < 260);
  assert.equal(zero.length, g.uvs.length); moved.forEach((v, i) => near(v, i & 1 ? 0 : g.uvs[i] * 8)); // 변형 키도 같이 늘어난다
  g.weights.b.forEach((v, i) => near(v, byUv[uvKey(g, i)] ??= v));
  const again = structuredClone(g); G.bind(again, d.images.i, place, chain); assert.deepEqual(again, g); // 다시 계산해도 그대로다
  const areas = v => Array.from({ length: g.tris.length / 3 }, (_, t) => { const [a, b, c] = g.tris.slice(t * 3, t * 3 + 3); return (v[b * 2] - v[a * 2]) * (v[c * 2 + 1] - v[a * 2 + 1]) - (v[b * 2 + 1] - v[a * 2 + 1]) * (v[c * 2] - v[a * 2]); });
  near(areas(g.uvs).reduce((a, b) => a + b, 0), 2, 1e-6); // 삼각형이 그림 전체를 빈틈없이 덮는다
  for (const turn of [45, 90]) {
    const p = B.samplePose(d, null, 0); p.bones.b.rot += turn;
    const v = B.worldVerts(d, w, B.solve(d, p).world, d.slots[0], g), side = Math.sign(areas(v)[0]);
    assert(areas(v).every(a => a * side > 0), `${turn}도에서 접힌 삼각형이 있다`);
    for (const edge of turn < 90 ? [0, 1] : [1]) { // 90도에서 안쪽 주름은 자연스러우므로 바깥쪽만 본다
      const line = [...Array(g.hull).keys()].filter(i => g.uvs[i * 2 + 1] === edge).sort((a, b) => g.uvs[a * 2] - g.uvs[b * 2]);
      const dir = line.slice(1).map((b, i) => Math.atan2(v[b * 2 + 1] - v[line[i] * 2 + 1], v[b * 2] - v[line[i] * 2]) / B.RAD);
      dir.slice(1).forEach((n, i) => assert(Math.abs(B.wrap(n - dir[i])) < 17, `${turn}도에서 외곽선이 ${B.wrap(n - dir[i]).toFixed(0)}도 꺾인다`));
    }
  }
}
// 경로는 삼각형이 없어도 본에 연결되고, 점이 늘지 않는다
const way = { uvs: [0, .5, .5, .5, 1, .5], tris: [], hull: 3 };
G.bind(way, { w: 100, h: 20 }, (x, y) => [x, y], [{ name: 'a', a: [-50, 0], b: [0, 0] }, { name: 'b', a: [0, 0], b: [50, 0] }]);
assert.equal(way.uvs.length, 6); near(way.weights.a[0], 1); near(way.weights.b[1], .5, .05); near(way.weights.b[2], 1);
// 굵은 몸통에 붙은 짧은 본도 자기 자리에서는 온전히 힘을 쓴다
const face = { image: 'i', ...G.gridMesh(4, 4, 200, 200) };
G.bind(face, { w: 200, h: 200 }, (x, y) => [x, y], [{ name: '얼굴', a: [0, -100], b: [0, 0] }, { name: '눈', a: [50, 50], b: [60, 50] }]);
near(face.weights.눈[face.uvs.findIndex((u, i) => !(i & 1) && u === .75 && face.uvs[i + 1] === .25) / 2], 1);

// 블렌딩: 회전은 가까운 쪽으로 돈다
d = doc([bone('a', null)], { anims: { x: { bones: { a: { rotate: [{ t: 0, v: [170] }] } } }, y: { bones: { a: { rotate: [{ t: 0, v: [-170] }, { t: 1, v: [-170] }] } } } } });
near(Math.abs(B.wrap(B.mixPose(B.samplePose(d, d.anims.x, 0), B.samplePose(d, d.anims.y, 0), .5).bones.a.rot)), 180);
const pl = new B.Player(d);
pl.play('x'); pl.update(0); near(pl.pose.bones.a.rot, 170);
pl.play('y', .2); pl.update(.1); near(Math.abs(B.wrap(pl.pose.bones.a.rot)), 180); pl.update(.2); near(B.wrap(pl.pose.bones.a.rot), -170);

// 아틀라스: 겹치지 않고 페이지 안에 있다
const items = Array.from({ length: 60 }, (_, i) => ({ name: 'i' + i, w: 20 + i * 37 % 300, h: 20 + i * 53 % 400 }));
const pk = G.pack(items, 1024);
items.forEach((a, i) => {
  const p = pk.pos[a.name], pg = pk.pages[p.page];
  assert(p.x >= 2 && p.y >= 2 && p.x + a.w + 2 <= pg.w && p.y + a.h + 2 <= pg.h);
  items.slice(i + 1).forEach(b => { const q = pk.pos[b.name]; assert(p.page !== q.page || p.x + a.w <= q.x || q.x + b.w <= p.x || p.y + a.h <= q.y || q.y + b.h <= p.y); });
});
const wide = G.pack([...items, { name: 'x', w: 5000, h: 10 }], 1024); // 한 장보다 큰 그림은 자기만의 페이지를 쓴다
assert.deepEqual([wide.pages.length, wide.pages[wide.pos.x.page]], [pk.pages.length + 1, { w: 5008, h: 18 }]);
assert.throws(() => G.pack([{ name: 'x', w: 17000, h: 10 }]), /너무 큽니다/);

// 스킨: 이미지만 바꾸고 메시는 물려받는다
d = doc([bone('a', null)], { images: { i: { w: 10, h: 10 }, j: { w: 10, h: 10 } } });
d.skins.default.s = { m: { image: 'i', x: 3, y: 0, rot: 0, sx: 1, sy: 1 } }; d.skins.red = { s: { m: { image: 'j' } } };
assert.deepEqual([B.attachment(d, 'red', 's', 'm').image, B.attachment(d, 'red', 's', 'm').x], ['j', 3]);
assert.equal(B.attachment(d, 'red', 's', null), null); B.validate(d);

// 예전 파일: 열면 새 구조로 바뀐다
d = B.validate({ version: 1, bones: [bone('a', null), bone('t', null)], slots: [], ik: [{ name: 'k', bones: ['a'], target: 't', bend: 1, mix: .5 }], skins: { default: {} }, anims: { x: { ik: { k: { mix: [{ t: 0, v: [1] }] } } } }, images: {} });
assert.deepEqual([d.version, d.ik[0].mix, d.physics, d.params, d.corners], [3, [.5], [], [], []]);

// 파라미터: 값만 든 동작이 모양을 옮겨 적은 동작과 똑같이 보이고, 동작과 코드가 정한 값이 자연스럽게 섞인다
{
  const k = (...l) => l.map(([t, ...v]) => ({ t, v })), q = doc([bone('a', null, { x: 5, rot: 30, sx: 2 }), bone('b', 'a')], { images: { i: { w: 10, h: 10 } } });
  q.slots = [{ name: 's', bone: 'b', att: 'm', color: [1, 1, 1, 1], blend: 'normal' }, { name: 'u', bone: 'b', att: null, color: [1, 1, 1, 1], blend: 'normal' }];
  q.skins.default.s = { m: { image: 'i', x: 0, y: 0, rot: 0, sx: 1, sy: 1, uvs: [0, 1, 1, 1, 1, 0], tris: [0, 1, 2], hull: 3 } };
  q.anims.옆 = { bones: { a: { translate: k([0, -10, 0], [1, 0, 0], [2, 20, 4]), rotate: k([0, -9], [1, 0], [2, 9]), scale: k([0, .5, 1], [1, 1, 1], [2, 1.5, 1]) } }, deform: { s: { m: k([0, 3, 3, 3, 3, 3, 3], [1, 0, 0, 0, 0, 0, 0], [2, -6, 0, 0, 0, 0, 0]) } } };
  q.anims.위 = { bones: { a: { translate: k([0, 0, 0], [1, 0, 8]) } } }; q.anims.비스듬 = { bones: { b: { rotate: k([0, 40]) } } };
  q.anims.동작 = { params: { 옆: { value: k([0, 0], [1, 1]) }, 위: { value: k([0, 0], [1, 1]) } }, bones: { b: { rotate: k([0, 0], [1, 10]) } } };
  q.params = [{ name: '옆', anim: '옆', min: -1, max: 1, value: [0] }, { name: '위', anim: '위', min: 0, max: 1, value: [0] }]; q.corners = [{ anim: '비스듬', at: { 옆: 1, 위: 1 } }]; B.validate(q);
  const p = new B.Player(q), see = (t = 0) => { p.play('동작', 0, false); p.entry.t = t; p.update(0); return p.pose; };
  assert.deepEqual([see().bones, p.pose.slots], [B.samplePose(q, null).bones, B.samplePose(q, null).slots]); p.pose.deform.s.forEach(v => near(v, 0)); // 원래 값에서는 원래 그림 그대로다
  let o = see(.5).bones; near(o.a.x, 15); near(o.a.y, 2 + 4); near(o.a.rot, 34.5); near(o.a.sx, 2.5); near(o.b.rot, 5 + 40 * .25); near(p.pose.deform.s[0], -3); // 보정은 두 값의 곱만큼
  p.set('옆', -1); o = see(.5).bones; near(o.a.x, -5); near(o.b.rot, 5); near(p.pose.deform.s[0], 3); p.set('옆', -1, .5); near(see(.5).bones.a.x, 5 - 10 * .25); p.set('옆', 9); near(see(.5).bones.a.x, 25); p.set('옆', null); near(see(.5).bones.a.x, 15);
  p.play('동작', 0, false); p.entry.t = 1; p.play('위', 2); p.entry.t = 0; p.update(1); near(p.pose.params.옆.value[0], .5); near(p.pose.bones.a.x, 15); // 동작끼리 넘어가는 동안에도 값이 이어진다
  q.slots[1].att = null; q.anims.옆.slots = { u: { att: [{ t: 0, v: 'x' }, { t: 1, v: null }] } }; p.tracks = []; p.play('동작', 0, false); const now = q.anims.동작.slots = { u: { att: [{ t: 0, v: '딴것' }] } }; assert.equal(see().slots.u.att, '딴것'); p.set('옆', -1); assert.equal(see().slots.u.att, 'x'); // 셋업과 같은 그림은 동작이 바꾼 그림을 되돌리지 않는다
  assert(now); assert.throws(() => p.set('없음', 1), /없습니다/);
  for (const bad of [{ params: [{ ...q.params[0], anim: '없음' }, q.params[1]] }, { params: [{ ...q.params[0], anim: '동작' }, q.params[1]] }, { params: [{ ...q.params[0], value: [3] }, q.params[1]] }, { params: [{ ...q.params[0], max: -1 }, q.params[1]] }, { corners: [{ anim: '비스듬', at: { 옆: 1 } }] }, { corners: [{ anim: '비스듬', at: { 옆: 0, 위: 1 } }] }]) assert.throws(() => B.validate({ ...q, ...bad }), /파라미터|보정/);
}

// 본 따라가기: 셋업에서는 그대로, 타깃이 돌면 붙어 다닌다. 부모가 따로 있어도 된다
d = doc([bone('t', null, { x: 10 }), bone('o', null, { x: -30, rot: 40 }), bone('a', 'o', { x: 5, rot: 7 })], { transform: [{ name: 'f', bones: ['a'], target: 't', mix: [1, 1, 1] }] });
const s0 = B.setupWorld(d), same = (a, b) => a.forEach((v, i) => near(v, b[i]));
same(B.solve(d, B.samplePose(d, null, 0)).world.a, s0.a);
let ps = B.samplePose(d, null, 0); Object.assign(ps.bones.t, { x: 50, rot: 90, sx: 2, sy: 2 });
w = B.solve(d, ps).world;
same(w.a, B.mul(B.mul(w.t, B.inv(s0.t)), s0.a));
d.transform[0].mix = [0, .5, 0]; w = B.solve(d, { ...ps, transform: { f: { mix: [0, .5, 0] } } }).world;
same(w.a.slice(0, 4), s0.a.slice(0, 4));
{ // 제자리에서 따라가기(local): 타깃이 스스로 움직인 만큼만, 화면에서 본 방향 그대로 더한다. 음수면 반대로 간다
  const bones = [bone('머리', null, { rot: 90 }), bone('돌림', '머리', { x: 100, y: -300 }), bone('눈대', '머리', { x: 20, rot: -40 }), bone('눈', '눈대', { x: 30 }), bone('뒤', '머리', { x: 80, y: -300 })], f = (n, v) => ({ name: n, bones: [n], target: '돌림', mix: [v, v, v], local: true }), d = B.validate(doc(bones, { transform: [f('눈', .5), f('뒤', -1)] }));
  const rest = B.setupWorld(d), at = move => { const ps = B.samplePose(d, null, 0); move(ps.bones); return B.solve(d, ps).world; }, gone = (w, n) => [w[n][4] - rest[n][4], w[n][5] - rest[n][5]], turned = (w, n) => B.wrap((Math.atan2(w[n][1], w[n][0]) - Math.atan2(rest[n][1], rest[n][0])) / B.RAD);
  let w = at(b => { b.돌림.x += 10; b.돌림.y -= 20; }); same(gone(w, '돌림'), [20, 10]); same(gone(w, '눈'), [10, 5]); same(gone(w, '뒤'), [-20, -10]);
  w = at(b => { b.돌림.rot += 30; b.돌림.sx = b.돌림.sy = 1.2; }); same(gone(w, '눈'), [0, 0]); near(turned(w, '눈'), 15); near(turned(w, '뒤'), -30); near(Math.hypot(w.눈[0], w.눈[1]), 1.1); near(Math.hypot(w.뒤[0], w.뒤[1]), .8); // 돌려도 자리를 지킨다
  w = at(b => { b.머리.rot += 25; }); const plain = B.solve({ ...d, transform: [] }, { ...B.samplePose({ ...d, transform: [] }, null, 0), bones: { ...B.samplePose(d, null, 0).bones, 머리: { ...d.bones[0], rot: 115 } } }).world; same(w.눈, plain.눈); same(w.뒤, plain.뒤); // 머리를 따라 도는 것은 더하지 않는다
}

// 경로: 곧은 선 위에 늘어놓고, 위치 1이면 끝을 지나 같은 방향으로 이어진다
const line = { path: true, closed: false, w: 100, h: 100, x: 0, y: 0, rot: 0, sx: 1, sy: 1, uvs: [.5, .5, 1.5, .5, 2.5, .5], tris: [], hull: 3 };
d = doc([bone('r', null), bone('a', 'r', { y: 30, rot: 50, len: 40 }), bone('b', 'a', { x: 40, rot: 20, len: 40 })],
  { slots: [{ name: 'p', bone: 'r', att: 'p', color: [1, 1, 1, 1], blend: 'normal' }], skins: { default: { p: { p: line } } }, path: [{ name: 'k', slot: 'p', bones: ['a', 'b'], position: [0], spacing: [5], mix: [1, 1] }] });
B.validate(d);
w = B.solve(d, B.samplePose(d, null, 0)).world;
near(w.a[4], 0); near(w.a[5], 0); near(w.a[1], 0); near(w.b[4], 45); near(w.b[5], 0);
d.path[0].position = [1]; w = B.solve(d, B.samplePose(d, null, 0)).world;
near(w.a[4], 200); near(w.b[4], 245); near(w.b[1], 0);
const ring = B.along(B.spline([0, 0, 100, 0, 100, 100, 0, 100], true), true);
near(B.dist(ring(0), ring(ring.total)), 0); near(B.dist(ring(-10), ring(ring.total - 10)), 0);

// 흔들림: 가만히 두면 안 움직이고, 움직이면 뒤처졌다가 돌아오고, 길이는 그대로다
d = doc([bone('r', null), bone('a', 'r')], { physics: [{ name: 'k', bones: ['a'], inertia: 1, strength: 100, damping: .1, gravity: 0, wind: 0, mix: [1] }],
  anims: { go: { bones: { r: { translate: [{ t: 0, v: [0, 0] }, { t: .2, v: [0, 60] }] } } } } });
let pp = new B.Player(d);
for (let i = 0; i < 60; i++) pp.update(1 / 60);
near(pp.world.a[1], 0);
pp.play('go', 0, false); for (let i = 0; i < 10; i++) pp.update(1 / 60);
assert(pp.world.a[1] < -.3, '뒤처져야 한다'); near(Math.hypot(pp.world.a[0], pp.world.a[1]), 1);
for (let i = 0; i < 300; i++) pp.update(1 / 60);
near(pp.world.a[1], 0, 1e-3);
pp.move(0, 30); pp.update(1 / 60); assert(pp.world.a[1] < -.3);
for (const s of [5000, 0]) { d.physics[0].strength = s; d.physics[0].gravity = 900; pp = new B.Player(d); for (let i = 0; i < 200; i++) pp.update(.1); assert(Number.isFinite(pp.world.a[0])); }
assert(pp.world.a[1] < -.99, '탄력이 없으면 중력으로 축 늘어진다');
// 매달림: 그린 자세에서는 힘이 없고, 몸을 기울이면 아래로 늘어진다. 길이가 같으면 마디 수가 달라도 같은 만큼 늘어진다
{ const down = { ...bone('r', null), rot: -90, len: 0 }, chain = n => Array.from({ length: n }, (_, i) => ({ ...bone(`c${i}`, i ? `c${i - 1}` : 'r', i ? 600 / n : 0), len: 600 / n }));
  const make = (n, more) => doc([down, ...chain(n)], { physics: [{ name: 'k', bones: chain(n).map(b => b.name), inertia: .4, strength: 60, damping: .12, gravity: 0, wind: 0, hang: 0, gust: 0, limit: 0, mix: [1], ...more }],
    anims: { tilt: { bones: { r: { rotate: [{ t: 0, v: [0] }, { t: .5, v: [30] }] } } }, idle: { bones: { r: { rotate: [{ t: 0, v: [0] }, { t: 2, v: [0] }] } } } } });
  const bend = (p, n) => B.wrap(Math.atan2(p.world[`c${n - 1}`][1], p.world[`c${n - 1}`][0]) / B.RAD + 90), run = (p, s) => { for (let i = 0; i < s * 60; i++) p.update(1 / 60); return p; };
  near(bend(run(new B.Player(make(6, { hang: .5 })), 2), 6), 0, 1e-6);
  const tilt = (n, more) => { const p = new B.Player(make(n, more)); p.play('tilt', 0, false); return bend(run(p, 8), n); };
  near(tilt(6, {}), 30, .01); const [six, twelve] = [6, 12].map(n => tilt(n, { hang: .5 })); assert(six > 0 && six < 6 && Math.abs(six - twelve) < 1.5, `매달림 ${six}, ${twelve}`);
  // 바람결: 가만히 있어도 흔들리고, 반복 동작의 끝과 처음이 이어진다. 한계는 본 하나가 휘는 각도를 막는다. 에디터처럼 air 없이 풀면 불지 않는다
  const p = new B.Player(make(6, { gust: 3 })); p.play('idle'); run(p, 10); const seen = []; for (let i = 0; i < 120; i++) { p.update(1 / 60); seen.push(bend(p, 6)); } p.update(1 / 60);
  assert(Math.max(...seen) - Math.min(...seen) > 4, '바람결에 흔들려야 한다'); near(bend(p, 6), seen[0], .02);
  const hard = make(1, { gravity: 0, wind: 90000, limit: 12 }), q = run(new B.Player(hard), 5); assert(bend(q, 1) > 11 && bend(q, 1) <= 12, '한계를 넘지 않는다');
  const calm = make(6, { gust: 9, wind: 500, gravity: 300 }), phys = {}; let w; for (let i = 0; i < 60; i++) w = B.solve(calm, B.samplePose(calm, null, 0), { phys, dt: 1 / 60, hold: 'c3' }).world; near(w.c5[0], 0, 1e-9); assert(!phys.c3 && phys.c4, '잡은 본은 흔들지 않는다');
  // 끌림: 움직이면 뒤로 쓸리고 멈추면 돌아온다. 마디 수가 달라도 같은 만큼 휜다. 게임에서 옮겨도(move) 똑같다
  const swept = n => { const p = new B.Player(make(n, { inertia: 0, drag: 8 })); for (let i = 0; i < 40; i++) { p.move(6, 0); p.update(1 / 60); } const a = bend(p, n); run(p, 8); near(bend(p, n), 0, .01); return a; }, [few, many] = [4, 12].map(swept);
  assert(few < -4 && Math.abs(few / many - 1) < .2, `끌림 ${few}, ${many}`);
  const old = make(1); for (const n of ['drag', 'hang', 'gust', 'limit']) delete old.physics[0][n]; B.upgrade(old); assert.deepEqual([old.physics[0].drag || old.physics[0].hang, old.physics[0].gust, old.physics[0].limit], [0, 0, 0]); }

// 이벤트: 건너뛴 프레임과 반복에서도 한 번씩, 순서대로
d = doc([bone('a', null)], { anims: { x: { events: { 발: { fire: [{ t: 0, v: '왼' }, { t: .5, v: '오' }] }, 끝: { fire: [{ t: 1, v: '' }] } } } } });
B.validate(d);
pp = new B.Player(d); let got = []; pp.onevent = (n, t) => got.push(n + t);
pp.play('x'); pp.update(.1); assert.deepEqual(got, ['발왼']); pp.update(.1); assert.equal(got.length, 1);
pp.update(1.2); assert.deepEqual(got, ['발왼', '발오', '끝', '발왼']); pp.update(.15); assert.equal(got.length, 5);
got = []; pp.play('x', 0, false); pp.update(5); pp.update(5); assert.deepEqual(got, ['발왼', '발오', '끝']);

// 그리는 순서: 키에서 바로 바뀌고 섞이지 않는다
const sl = n => ({ name: n, bone: 'a', att: null, color: [1, 1, 1, 1], blend: 'normal' });
d = doc([bone('a', null)], { slots: [sl('x'), sl('y')], anims: { k: { draw: { all: { order: [{ t: 0, v: ['x', 'y'] }, { t: 1, v: ['y', 'x'] }] } } } } });
B.validate(d);
const ord = t => B.drawOrder(d, B.samplePose(d, t == null ? null : d.anims.k, t)).map(s => s.name).join('');
assert.deepEqual([ord(null), ord(.9), ord(1)], ['xy', 'xy', 'yx']);
d.anims.k.draw.all.order[0].v = ['x', 'x']; assert.throws(() => B.validate(d), /순서/);

// PSD
const P = require('./psd.js');
function makePsd(layers, { depth = 8, version = 1 } = {}) {
  const be = (n, size) => { const b = Buffer.alloc(size); n < 0 ? b.writeIntBE(n, 0, size) : b.writeUIntBE(n, 0, size); return b; };
  const s = t => Buffer.from(t, 'latin1'), block = b => Buffer.concat([be(b.length, 4), b]), long = version === 2 ? 8 : 4, wideBlock = b => Buffer.concat([Buffer.alloc(long - 4), block(b)]);
  const recs = [], datas = [];
  for (const l of layers) {
    const n = l.w * l.h, ch = l.section ? [] : [[-1, l.a || Array(n).fill(255)], ...[0, 1, 2].map(i => [i, Array(n).fill(l.rgb[i])])];
    if (l.mask) ch.push([-2, l.mask.px]);
    const enc = ch.map(([id, px], i) => { // 채널마다 무압축과 RLE를 번갈아 쓴다
      const cw = id === -2 ? l.mask.w : l.w;
      if (i % 2) return [id, Buffer.concat([be(0, 2), Buffer.from(px)])];
      const rows = []; for (let y = 0; y < px.length; y += cw) { const r = px.slice(y, y + cw); rows.push(r.every(v => v === r[0]) && cw > 1 ? Buffer.from([257 - cw, r[0]]) : Buffer.from([cw - 1, ...r])); }
      return [id, Buffer.concat([be(1, 2), ...rows.map(r => be(r.length, long / 2)), ...rows])];
    });
    const name = s('old'), uni = Buffer.concat([be(l.name.length, 4), ...[...l.name].map(c => be(c.charCodeAt(0), 2))]);
    const info = (k, b) => Buffer.concat([s('8BIM' + k), block(b)]);
    const mask = l.mask ? Buffer.concat([be(l.mask.top, 4), be(l.mask.left, 4), be(l.mask.top + l.mask.h, 4), be(l.mask.left + l.mask.w, 4), Buffer.from([0, 0, 0, 0])]) : Buffer.alloc(0);
    const extra = Buffer.concat([block(mask), block(Buffer.alloc(0)), Buffer.from([3]), name, info('luni', uni), l.section ? info('lsct', be(l.section, 4)) : Buffer.alloc(0), l.id ? info('lyid', be(l.id, 4)) : Buffer.alloc(0)]);
    recs.push(Buffer.concat([be(l.top || 0, 4), be(l.left || 0, 4), be((l.top || 0) + (l.h || 0), 4), be((l.left || 0) + (l.w || 0), 4), be(enc.length, 2), ...enc.flatMap(([id, b]) => [be(id, 2), Buffer.alloc(long - 4), be(b.length, 4)]),
      s('8BIM' + (l.blend || 'norm')), Buffer.from([l.opacity ?? 255, l.clipped ? 1 : 0, l.hidden ? 2 : 0, 0]), block(extra)]));
    datas.push(...enc.map(e => e[1]));
  }
  const b = Buffer.concat([s('8BPS'), be(version, 2), Buffer.alloc(6), be(3, 2), be(50, 4), be(40, 4), be(depth, 2), be(3, 2), be(0, 4), block(s('12345')), wideBlock(wideBlock(Buffer.concat([be(-layers.length, 2), ...recs, ...datas])))]);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
}
const psd = P.parse(makePsd([
  { name: '바닥', top: 5, left: -2, w: 3, h: 2, rgb: [10, 20, 30], a: [0, 50, 100, 150, 200, 250] },
  { name: '경계', section: 3 }, { name: '폴더 안', w: 2, h: 2, rgb: [1, 2, 3], blend: 'mul ', opacity: 128 }, { name: '선화', w: 1, h: 1, rgb: [1, 2, 3] }, { name: '폴더', section: 1, opacity: 51, mask: { top: 0, left: 0, w: 1, h: 2, px: [255, 51] } },
  { name: '경계', section: 3 }, { name: '숨긴 폴더 안', w: 2, h: 2, rgb: [1, 2, 3] }, { name: '숨김', section: 2, hidden: true },
  { name: '마스크', w: 2, h: 2, rgb: [9, 9, 9], mask: { top: 0, left: 1, w: 1, h: 2, px: [255, 51] } }, { name: '꺼짐', w: 1, h: 1, rgb: [0, 0, 0], hidden: true }, { name: '선화', w: 1, h: 1, rgb: [1, 2, 3] },
]));
const all = [...psd.layers];
assert.deepEqual([psd.w, psd.h, psd.count, all.map(l => l.name)], [40, 50, 7, ['바닥', '폴더 안', '폴더 선화', '숨긴 폴더 안', '마스크', '꺼짐', '선화']]);
assert.deepEqual(all.filter(l => l.hidden).map(l => l.name), ['숨긴 폴더 안', '꺼짐']); assert.deepEqual(all[1].groups, ['폴더']); assert.deepEqual(all[0].groups, []);
psd.layers = [all[0], all[1], all[4]];
assert.deepEqual([...psd.layers[0].rgba.slice(4, 12)], [10, 20, 30, 50, 10, 20, 30, 100]); assert.deepEqual([psd.layers[0].left, psd.layers[0].top], [-2, 5]);
assert.equal(psd.layers[1].blend, 'mul '); near(psd.layers[1].opacity, .1, .01); // 폴더의 불투명도 20%가 곱해진다
assert.deepEqual([3, 7, 11, 15].map(i => all[1].rgba[i]), [255, 0, 51, 0]); // 폴더 마스크
assert.deepEqual([3, 7, 11, 15].map(i => psd.layers[2].rgba[i]), [0, 255, 0, 51]);
const mergedLayers = P.parse(makePsd([
  { name: '얼굴', w: 2, h: 1, rgb: [200, 100, 50], a: [255, 128] }, { name: '그림자', left: 1, w: 2, h: 1, rgb: [127.5, 0, 255], blend: 'mul ', clipped: true },
  { name: '숨긴 그림자', w: 2, h: 1, rgb: [0, 0, 0], clipped: true, hidden: true },
  { name: '숨긴 밑색', w: 1, h: 1, rgb: [1, 1, 1], hidden: true }, { name: '숨긴 밑색의 그림자', w: 1, h: 1, rgb: [2, 2, 2], clipped: true },
])).layers, merged = [...mergedLayers];
assert.deepEqual([merged.length, [...merged[0].rgba], [...merged[1].rgba], merged[1].hidden], [2, [200, 100, 50, 255, 100, 0, 50, 128], [2, 2, 2, 255], true]);
assert.throws(() => P.parse(makePsd([], { depth: 16 })), /8비트/); assert.deepEqual([...[...P.parse(makePsd([{ name: '큰 파일', w: 2, h: 1, rgb: [7, 8, 9] }], { version: 2 })).layers][0].rgba], [7, 8, 9, 255, 7, 8, 9, 255]); assert.throws(() => P.parse(new ArrayBuffer(40)), /PSD/);

// ── 편집 함수 (core.js) ──
const C = require('./core.js'), Enc = require('./encode.js'), { inflateSync } = require('node:zlib'), { decodePng, encodePng } = require('./raster.js'), { Project, OPS } = require('./project.js');
const close = (a, b, e = 1e-4) => { assert.equal(a.length, b.length); a.forEach((v, i) => near(v, b[i], e)); };
const quad = (image, o) => ({ image, x: 0, y: 0, rot: 0, sx: 1, sy: 1, ...o }), slotOf = (name, b) => ({ name, bone: b, att: name, color: [1, 1, 1, 1], blend: 'normal' });
const rig = () => { const d = C.blank(); Object.assign(d, doc([bone('root', null), bone('팔', 'root', { x: 20, y: 30, rot: 40, sx: 1.2 }), bone('손', '팔', { x: 50, rot: -20, shx: 10 })], { images: { 그림: { w: 10, h: 20 } }, slots: [slotOf('팔', '팔'), slotOf('손', '손')], skins: { default: { 팔: { 팔: quad('그림') }, 손: { 손: quad('그림', { x: 25 }) } } } })); return d; };
const artOf = d => { const w = B.setupWorld(d); return d.slots.map(s => B.worldVerts(d, w, w, s, B.attachment(d, 'default', s.name, s.att), undefined)).map(v => [...v]); };
{ // 메시 안쪽의 선: 아무 데나 그어도 변으로 남고, 넓이와 외곽선은 그대로다. 막힌 선은 못 긋는다
  let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648, area = (p, t) => { let s = 0; for (let i = 0; i < t.length; i += 3) { const [a, b, c] = [p[t[i]], p[t[i + 1]], p[t[i + 2]]], v = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); assert(v > 0); s += v; } return s; };
  const cross = (p, q, r, s) => { const t = (a, b, c) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])); return t(p, q, r) !== t(p, q, s) && t(r, s, p) !== t(r, s, q); };
  for (let round = 0; round < 40; round++) {
    const pts = [...Array.from({ length: 16 }, (_, i) => [100 + 95 * Math.cos(i * Math.PI / 8), 100 + 95 * Math.sin(i * Math.PI / 8)]), ...Array.from({ length: 60 }, () => [50 + 100 * rnd(), 50 + 100 * rnd()])], lines = [];
    for (let k = 0; k < 40; k++) { const l = [Math.floor(rnd() * pts.length), Math.floor(rnd() * pts.length)]; if (l[0] !== l[1] && !lines.some(m => m.some(i => l.includes(i)) || cross(...l.map(i => pts[i]), ...m.map(i => pts[i])))) lines.push(l); }
    const plain = G.triangulate(pts, 16), t = G.triangulate(pts, 16, lines); assert(lines.length > 3); near(area(pts, t), area(pts, plain)); assert.equal(t.length, plain.length); for (const l of lines) assert(G.joined(pts, t, ...l), '선이 사라졌다');
  }
  const p = new Project(); p.srcs.원 = 'data:image/png;base64,'; p.doc.images = { 원: { w: 200, h: 200 } }; p.doc.bones = [bone('뿌리', null, { x: 40, rot: 25, len: 10 }), bone('돌림', '뿌리', { len: 60 })];
  p.doc.slots = [slotOf('원', '뿌리')]; p.doc.skins = { default: { 원: { 원: { ...quad('원', { x: 12, rot: -10, sx: 1.2 }), ...G.gridMesh(6, 6, 200, 200) } } } }; const at = () => p.doc.skins.default.원.원, home = () => { const g = at(), w = B.setupWorld(p.doc); return B.worldVerts(p.doc, w, w, p.doc.slots[0], g); }, v = home(), mid = [0, 1].map(k => { const a = [...v].filter((_, i) => i % 2 === k); return (Math.min(...a) + Math.max(...a)) / 2; });
  const up = [mid[0] + 7, mid[1] - 60], down = [mid[0] - 9, mid[1] + 55], there = () => { const g = at(), w = home(), P = i => [w[i * 2], w[i * 2 + 1]]; for (const l of g.lines) assert(G.joined(Array.from({ length: w.length / 2 }, (_, i) => P(i)), g.tris, ...l)); return g.lines.flat().map(P); };
  p.edit([{ op: 'bind', slots: '원', bones: ['뿌리', '돌림'] }, { op: 'line', slots: '원', points: [up, down], gap: 15 }]); const n = at().lines.length; assert(n > 5);
  for (const q of there()) assert(G.distSeg(...q, ...up, ...down) < 5); // 가까운 정점을 빌려 쓴 만큼만 벗어난다
  for (const b in at().weights) assert.equal(at().weights[b].length, at().uvs.length / 2);
  const was = JSON.stringify(p.doc); assert.throws(() => p.edit([{ op: 'line', slots: '원', points: [[mid[0] - 50, mid[1] + 3], [mid[0] + 50, mid[1] + 3]], gap: 500 }]), /막혀/); assert.equal(JSON.stringify(p.doc), was); assert.throws(() => p.edit([{ op: 'line', slots: '원', points: [mid, [mid[0] + 900, mid[1]]] }]), /밖으로/);
  const E = C.edit(() => p.doc), c = E.attOf('원'); E.deleteVertices(c, [at().lines[2][0]]); assert.equal(at().lines.length, n - 2); there(); B.validate(p.doc); // 지운 점에 닿은 선만 없어지고 번호가 맞는다
  p.edit([{ op: 'bind', slots: '원', bones: ['뿌리', '돌림'] }]); there(); assert(!C.plan(p.doc, 'x').json.includes('"lines"')); // 다시 연결하며 정점이 늘고 번호가 바뀌어도 남는다. 게임 파일에는 넣지 않는다
  p.edit([{ op: 'line', slots: '원', clear: true }]); assert(!at().lines && at().tris.length); }
{ // 본의 색: 이어진 마디는 같고, 갈라진 것끼리는 다르다. 자세를 바꿔 잡아도 남의 색은 그대로다
  const d = C.blank(); d.bones = [bone('몸', null, { len: 100 }), bone('위팔', '몸', { x: 80, y: 30, len: 50 }), bone('아래팔', '위팔', { x: 50, len: 40 }), bone('소매', '위팔', { x: 50, len: 20 }), bone('다리', '몸', { y: -20, len: 60 }), ...Array.from({ length: 12 }, (_, i) => bone('가닥' + i, '몸', { x: 10 + i, y: 40, len: 30 }))];
  const c = C.boneColors(d), far = (a, b) => Math.hypot(...c[a].map((v, i) => v - c[b][i])); assert(d.bones.every(b => c[b.name].length === 3 && c[b.name].every(v => v >= 0 && v <= 255)));
  assert.deepEqual(c.아래팔, c.위팔); for (const [a, b] of [['위팔', '몸'], ['소매', '위팔'], ['다리', '위팔'], ...Array.from({ length: 11 }, (_, i) => ['가닥' + i, '가닥' + (i + 1)])]) assert(far(a, b) > 80, `${a}과 ${b}의 색이 비슷하다`);
  d.bones[2].x = 70; const moved = C.boneColors(d); assert.deepEqual([moved.위팔, moved.다리, moved.가닥5], [c.위팔, c.다리, c.가닥5]); assert.notDeepEqual(moved.아래팔, c.위팔); }
{ // 본만 옮기기: 본을 어떻게 바꿔도 그림과 자식 본은 제자리
  const d = rig(), E = C.edit(() => d), art = artOf(d), hand = B.setupWorld(d).손;
  E.alone('팔', b => Object.assign(b, { x: 5, rot: 110, sx: 2 }));
  artOf(d).forEach((v, i) => close(v, art[i])); close(B.setupWorld(d).손, hand); near(E.bone('팔').rot, 110);
  E.moveSlotTo('손', 'root'); artOf(d).forEach((v, i) => close(v, art[i])); assert.equal(E.slot('손').bone, 'root');
  E.reparent('손', 'root'); close(B.setupWorld(d).손, hand); assert.throws(() => E.reparent('root', '팔'));
}
{ // 좌우 뒤집어 복제: 화면에서 정확히 좌우 대칭
  const d = rig(), E = C.edit(() => d), [arm, hand] = E.duplicateMirror('팔'), w = B.setupWorld(d);
  for (const [a, b] of [['팔', arm], ['손', hand]]) { near(w[a][4], -w[b][4]); near(w[a][5], w[b][5]); }
  const tip = n => B.apply(w[n], 50, 0); near(tip('손')[0], -tip(hand)[0]); near(tip('손')[1], tip(hand)[1]);
}
{ // 이름을 바꾸거나 지우면 애니메이션과 제약도 따라간다
  const d = rig(), E = C.edit(() => d), k = E.createIk('손', 2);
  d.anims.a = {}; E.putKey(d.anims.a, 0, 'bones', '손', 'rotate', [10]); E.putKey(d.anims.a, .5, 'bones', '손', 'rotate', [20]);
  E.rename('bone', '손', '손목'); assert.deepEqual([Object.keys(d.anims.a.bones), k.bones, E.slot('손').bone], [['손목'], ['팔', '손목'], '손목']);
  assert.throws(() => E.rename('bone', '손목', '팔')); E.remove('bone', '손목'); assert.deepEqual([d.ik.length, d.slots.map(s => s.name), d.anims.a.bones?.손목], [0, ['팔'], undefined]);
  const bytes = Buffer.from(C.write(d, { 그림: 'data:image/png;base64,AA' }).join('')), r = C.read(bytes); assert.deepEqual([r.doc.bones.map(b => b.name), r.doc.slots, Object.keys(r.srcs)], [d.bones.map(b => b.name), d.slots, ['그림']]);
  assert.throws(() => C.read(bytes.subarray(0, bytes.length - 3)), /잘린|열 수 없는/);
}
// ── 실행기: 겹치기, 부모 따르기, 판정 영역 ──
{
  const d = doc([bone('a', null, { rot: 30, sx: 2 }), bone('b', 'a', { x: 10, rot: 5, noRot: true, noScale: true })], { anims: { 기본: { bones: { b: { rotate: [{ t: 0, v: [10] }, { t: 1, v: [10] }] } } }, 겹: { bones: { a: { rotate: [{ t: 0, v: [40] }, { t: 1, v: [40] }] } } } } });
  C.edit(() => d).createBox('s', 'a', [[0, 0], [10, 0], [10, 10], [0, 10]]);
  const w = B.setupWorld(d).b; near(Math.atan2(w[1], w[0]) / B.RAD, 5); near(Math.hypot(w[0], w[1]), 1);
  const p = new B.Player(d); p.play('기본', 0, true); p.play('겹', 0, true, 1); p.update(.2);
  near(p.pose.bones.b.rot, 15); near(p.pose.bones.a.rot, 70); // 위 트랙은 자기 키가 있는 값만 바꾼다
  const m = p.world.a, inside = B.apply(m, 5, 5), out = B.apply(m, 15, 5); assert.deepEqual([p.hit(...inside), p.hit(...out)], [['s'], []]);
}
// ── 그림과 영상 파일 ──
const pic = (w, h, f) => ({ w, h, rgba: Uint8ClampedArray.from({ length: w * h * 4 }, (_, i) => f(i / 4 % w | 0, i / 4 / w | 0, i % 4)) });
{
  const im = pic(37, 21, (x, y, c) => [x * 6, y * 12, 99, x < 5 ? 0 : 255][c]), back = decodePng(encodePng(im)); assert.deepEqual([back.w, back.h, Buffer.compare(Buffer.from(back.rgba), Buffer.from(im.rgba))], [37, 21, 0]);
  const z = Buffer.from(Enc.zip([{ name: '한글.txt', data: Buffer.from('안녕') }])); assert.equal(z.readUInt32LE(0), 0x04034b50); assert(z.includes(Buffer.from('한글.txt')) && z.includes(Buffer.from('안녕')));
  const a = Buffer.from(Enc.apng([encodePng(im), encodePng(im), encodePng(im)], .1)); assert.deepEqual([a.includes('acTL'), a.toString('latin1').split('fcTL').length - 1, a.toString('latin1').split('fdAT').length - 1], [true, 3, 2]);
}
{ // GIF: 압축을 직접 풀어 색과 투명이 그대로인지 본다
  const f = [0, 1].map(n => pic(30, 20, (x, y, c) => x < 4 ? 0 : c === 3 ? 255 : c === n ? 250 : 5)), g = new Enc.Gif(30, 20, false); f.forEach(p => g.learn(p.rgba)); f.forEach(p => g.add(p.rgba, .1));
  const b = Buffer.from(g.end()); let i = 13, frames = [], clear = -1; const pal = 3 * (2 << (b[10] & 7)), table = b.subarray(i, i + pal); i += pal;
  assert.equal(b.toString('latin1', 0, 6), 'GIF89a');
  while (b[i] !== 0x3b) {
    if (b[i] === 0x21) { if (b[i + 1] === 0xf9) clear = b[i + 3] & 1 ? b[i + 6] : -1; i += 2; while (b[i]) i += b[i] + 1; i++; continue; }
    assert.equal(b[i], 0x2c); const [x0, y0, w, h] = [1, 3, 5, 7].map(o => b.readUInt16LE(i + o)), local = b[i + 9] & 128 ? 3 * (2 << (b[i + 9] & 7)) : 0, colors = local ? b.subarray(i + 10, i + 10 + local) : table; i += 10 + local;
    const min = b[i++], data = []; while (b[i]) { data.push(...b.subarray(i + 1, i + 1 + b[i])); i += b[i] + 1; } i++;
    let size = min + 1, at = 0, dict, prev = null; const px = [], reset = () => { dict = Array.from({ length: (1 << min) + 2 }, (_, k) => [k]); size = min + 1; prev = null; }; reset();
    for (;;) { let code = 0; for (let k = 0; k < size; k++, at++) code |= (data[at >> 3] >> (at & 7) & 1) << k; if (code === 1 << min) { reset(); continue; } if (code === (1 << min) + 1) break; const e = dict[code] ?? [...prev, prev[0]]; px.push(...e); if (prev && dict.length < 4096) { dict.push([...prev, e[0]]); if (dict.length === 1 << size && size < 12) size++; } prev = e; }
    assert.equal(px.length, w * h); frames.push({ x0, y0, w, at: (x, y) => { const c = px[(y - y0) * w + x - x0]; return c === clear ? null : [...colors.subarray(c * 3, c * 3 + 3)]; } });
  }
  assert.equal(frames.length, 2); frames.forEach((fr, n) => { const c = fr.at(20, 10); assert(Math.abs(c[n] - 250) < 9 && c[n ^ 1] < 14, String(c)); assert.equal(fr.x0 > 0 ? null : fr.at(1, 1), null); });
}
// ── 작업을 망가뜨리던 것들이 다시 생기지 않는지 ──
{ // 스킨에서만 옮긴 그림을 다른 본에 달아도 값이 깨지지 않는다
  const d = rig(), E = C.edit(() => d), art = () => { const w = B.setupWorld(d), s = E.slot('손'); return B.worldVerts(d, w, w, s, B.attachment(d, '옷', '손', '손')); };
  d.skins.옷 = {}; d.images.옷 = { w: 10, h: 20 }; E.setAttImage(E.attOf('손', '옷'), '옷', '옷'); E.place(E.attOf('손', '옷'), { x: 40 });
  const was = art(); E.moveSlotTo('손', 'root'); close(art(), was); E.alone('root', b => { b.x = 7; b.rot = 30; }); close(art(), was); assert(Object.values(d.skins.옷.손.손).every(v => v === '옷' || Number.isFinite(v)));
}
{ // 클리핑이 끝나는 슬롯을 지우거나 합쳐도 앞에 있는 그림까지 잘리지 않는다
  const make = () => { const d = rig(); for (const n of ['몸', '얼굴', '머리카락']) { d.slots.push(slotOf(n, 'root')); d.skins.default[n] = { [n]: quad('그림') }; } const E = C.edit(() => d); return [d, E, E.createClip(E.attOf('몸')).name]; };
  let [d, E, c] = make(); const end = () => d.skins.default[c].클리핑.end; end(); d.skins.default[c].클리핑.end = '얼굴';
  E.remove('slot', '얼굴'); assert.equal(end(), '몸'); E.remove('slot', '몸'); assert.equal(end(), c); C.check(d, { 그림: 'data:image/png;base64,AA' });
  [d, E, c] = make(); E.merge(['몸', '얼굴'], { name: '합', w: 10, h: 20, at: [0, 0] }); assert.equal(end(), '합');
  [d, E, c] = make(); d.slots.find(s => s.name === '몸').blend = 'multiply'; assert.throws(() => E.merge(['몸', '얼굴'], { name: '합', w: 1, h: 1, at: [0, 0] }), /밑그림/);
  E.gather(['팔', '손']); assert.throws(() => E.merge(['팔', '얼굴'], { name: '합', w: 1, h: 1, at: [0, 0] }), /바꿔 끼울/);
}
{ // 좌우로 뒤집힌 본의 포즈를 뒤집어도 셋업의 부호를 유지한다
  const d = rig(); d.bones[1].sx = -1.2; const v = C.edit(() => d).mirrorPose(B.samplePose(d, null, 0)).팔; near(v.sx, -1.2); near(v.sy, 1); near(v.rot, 40);
}
// 레이어를 배열로 받아 PSD를 거쳐 문서에 넣는다
const arriveAll = (d, layers, file) => { const E = C.edit(() => d), p = P.parse(makePsd(layers)), { names, shift, notes } = E.arrive(p.list, file); return { notes, ...(({ notes: said, ...r }) => ({ said: said.join(), ...r }))(E.addImages([...p.layers].map(l => { const f = E.fit({ name: names.get(l.name), w: l.w, h: l.h, at: l.at.map((v, k) => v - shift[k]) }), on = (x, y) => x >= 0 && y >= 0 && x < l.w && y < l.h ? l.rgba[(y * l.w + x) * 4 + 3] : 0; return { name: names.get(l.name), ...f, psd: l.psd, groups: l.groups, mask: C.maskOf(f.w, f.h, i => on(i % f.w - f.dx, Math.floor(i / f.w) - f.dy)) }; }))) }; };
const L = (name, o) => ({ name, w: 10, h: 10, rgb: [1, 2, 3], ...o }), end = { name: '경계', section: 3 }, group = (name, ...list) => [end, ...list, { name, section: 1 }];
{ // 이름이 같은 레이어가 늘어도 그림이 다른 슬롯으로 가지 않는다
  const d = C.blank(); arriveAll(d, [L('선', { id: 3, left: 1 }), L('선', { id: 4, left: 20 }), ...group('왼', L('눈', { id: 5, left: 5 }))]);
  assert.deepEqual(Object.keys(d.images), ['선', '선-2', '눈']);
  arriveAll(d, [L('선', { id: 9, left: 30 }), L('선', { id: 3, left: 1 }), L('선', { id: 4, left: 20 }), ...group('왼', L('눈', { id: 5, left: 5 })), ...group('오른', L('눈', { id: 6, left: 25 }))]);
  assert.deepEqual(Object.entries(d.images).map(([n, i]) => [n, i.psd.id, i.at[0]]), [['선', 3, -14], ['선-2', 4, 5], ['눈', 5, -10], ['선-3', 9, 15], ['오른 눈', 6, 10]]);
  const e = C.blank(); arriveAll(e, [L('선'), L('선')]); assert.match(arriveAll(e, [L('선'), L('선'), L('선')]).notes.join(), /서로 바뀌었을/); // 번호를 안 적는 프로그램
}
{ // 이름이 같은 폴더가 다른 폴더 안에 있으면 본도 따로
  const d = C.blank(), both = [...group('왼팔', ...group('명암', L('a', { id: 1 }))), ...group('오른팔', ...group('명암', L('b', { id: 2 })))]; arriveAll(d, both);
  assert.deepEqual(d.slots.map(s => [s.bone, d.bones.find(b => b.name === s.bone).parent]), [['명암', '왼팔'], ['명암-2', '오른팔']]); arriveAll(d, both); assert.equal(d.bones.length, 5);
}
{ // 다시 넣기: 캔버스가 밀려도 제자리, 그림만 옮기면 메시째로, 더 크게 그리면 알려 준다
  const d = C.blank(), E = C.edit(() => d), one = o => [L('몸', { id: 1, ...o }), L('팔', { id: 2, left: 20 }), L('발', { id: 3, left: 30, top: 5 })]; arriveAll(d, one());
  E.setMesh(E.attOf('몸'), G.gridMesh(2, 2, 10, 10)); const uv = [...E.attOf('몸').att.uvs], place = () => { const a = E.attOf('몸').att; return [a.x, a.y]; }, was = place();
  let r = arriveAll(d, one().map(l => ({ ...l, left: (l.left || 0) - 8, top: (l.top || 0) + 3 }))); close(place(), was); assert.match(r.notes.join(), /캔버스/); assert.deepEqual([E.attOf('몸').att.uvs, r.said], [uv, '']);
  r = arriveAll(d, one({ left: 4 })); close(place(), [was[0] + 4, was[1]]); assert.deepEqual([E.attOf('몸').att.uvs, r.said], [uv, '']);
  const mesh = () => B.worldVerts(d, B.setupWorld(d), B.setupWorld(d), E.slot('몸'), E.attOf('몸').att), shape = mesh();
  r = arriveAll(d, one({ left: 4, h: 20 })); assert.match(r.said, /메시 밖.*몸/); close(mesh(), shape); r = arriveAll(d, one({ left: 6, top: 2, w: 3, h: 4 })); close(mesh(), shape); assert.equal(r.said, ''); // 지웠다가
  arriveAll(d, one({ left: 5, top: 2, w: 3, h: 4 })); close(mesh(), shape.map((v, i) => i % 2 ? v : v - 1)); arriveAll(d, one({ left: 4 })); close(mesh(), shape.map((v, i) => i % 2 ? v : v - 1)); assert.deepEqual(d.images.몸.art.at, [-11, 45]); // 다시 그려도 메시는 그대로
  d.skins.겨울 = {}; E.setAttImage(E.attOf('몸', '겨울'), '팔', '겨울'); const tall = d.images.몸.h; r = arriveAll(d, one({ left: 4, h: 30 })); assert.match(r.said, /잘랐습니다/); assert.equal(d.images.몸.h, tall); // 스킨이 같이 쓰는 메시는 틀째로 그대로
  E.remove('slot', '발'); const c = E.attOf('몸'), was2 = c.att, foot = E.attOf('몸', 'default', E.addAttachment('몸', '발', 'default', c.att)).att; near(foot.x - was2.x, d.images.발.at[0] - d.images.몸.at[0]); near(foot.y - was2.y, d.images.발.at[1] - d.images.몸.at[1]); // 바꿔 끼울 그림은 PSD의 자리에
 C.check(d, Object.fromEntries(Object.keys(d.images).map(n => [n, 'data:image/png;base64,AA'])));
}
{ // 합친 그림: 다른 데서도 쓰는 레이어, 이번에 숨긴 레이어, 빠진 레이어
  const d = C.blank(), E = C.edit(() => d), flat = t => ({ w: 10, h: 10, at: [0, 0], drew: t.slots.filter(s => s.att).map(s => s.name) }); arriveAll(d, [L('색', { id: 1 }), L('선', { id: 2 })]); E.placeImage('선');
  E.merge(['색', '선'], { name: '합', w: 10, h: 10, at: [0, 0] }); delete d.images.색; const it = (name, o) => ({ name, w: 10, h: 10, at: [0, 0], psd: { path: [name] }, ...o }), lost = [];
  const r = E.remerge([it('색'), it('선', { hidden: true })], flat, lost); assert.deepEqual([r.map(i => i.name), r.at(-1).drew, lost], [['선', '합'], ['색', '선'], []]);
  E.remerge([it('색')], flat, lost); assert.deepEqual(lost, ['선']); assert.equal(E.remerge([{ name: '색', w: 9, h: 9 }], flat).length, 1); // PNG 한 장으로는 합친 그림을 바꾸지 않는다
}
{ // 레이어 이름만 겹치는 다른 PSD는 따로, 고친 PSD는 파일 이름이 달라도 그 자리에
  const d = C.blank(), body = o => group('몸', L('선화', { left: 3, ...o }), L('채색', { w: 12 })), at = n => d.images[n].at.join(); arriveAll(d, body(), 'body.psd'); const was = at('선화');
  const r = arriveAll(d, group('몸', L('선화', { w: 5 }), L('채색', { w: 4 })), 'weapon.psd'); assert.match(r.notes.join(), /다른 그림으로 보고.*body\.psd/); assert.deepEqual([Object.keys(d.images), at('선화'), new Set(d.slots.map(s => s.bone)).size], [['선화', '채색', '선화-2', '채색-2'], was, 2]);
  arriveAll(d, group('몸', L('선화', { w: 6 }), L('채색', { w: 7 })), 'weapon.psd'); assert.deepEqual([d.images['선화-2'].w, d.images.선화.w], [6, 10]); arriveAll(d, body({ left: 9 }), 'body_v2.psd'); assert.deepEqual([d.images.선화.at[0], d.slots.length], [-6, 4]);
  assert.match(arriveAll(d, group('몸', L('선화', { left: 9 })), 'body.psd').notes.join(), /이번 PSD에 없는.*채색/);
}
{ // 새 레이어는 PSD에서의 앞뒤 순서대로 들어간다
  const d = C.blank(), order = () => d.slots.map(s => s.name); arriveAll(d, [L('몸'), L('앞머리')]); d.anims.a = {}; C.edit(() => d).putKey(d.anims.a, 0, 'draw', 'all', 'order', ['앞머리', '몸']);
  arriveAll(d, [L('뒷머리'), L('그늘'), L('몸'), L('얼굴'), L('앞머리'), L('모자'), L('깃털')]); assert.deepEqual(order(), ['뒷머리', '그늘', '몸', '얼굴', '앞머리', '모자', '깃털']); assert.deepEqual(d.anims.a.draw.all.order[0].v, ['얼굴', '앞머리', '뒷머리', '그늘', '몸', '모자', '깃털']);
}
{ // 메시를 같이 쓰는 스킨 그림이 잘렸으면 몇 번을 넣어도 알리고, 메시를 풀면 다 들어간다
  const d = C.blank(), E = C.edit(() => d), big = [L('셔츠'), L('코트', { w: 20, h: 20 })]; arriveAll(d, [L('셔츠'), L('코트')]); E.setMesh(E.attOf('셔츠'), G.gridMesh(1, 1, 10, 10)); d.skins.겨울 = {}; E.setAttImage(E.attOf('셔츠', '겨울'), '코트', '겨울'); E.remove('slot', '코트');
  for (let i = 0; i < 2; i++) { assert.match(arriveAll(d, big).said, /잘랐습니다/); assert.equal(d.images.코트.w, 10); } E.setMesh(E.attOf('셔츠'), null); assert.equal(arriveAll(d, big).said, ''); assert.equal(d.images.코트.w, 20);
}
{ // 메시를 다시 만들면 같은 본들에 다시 연결한다. 클리핑에는 그림을 끼울 수 없다
  const d = rig(), E = C.edit(() => d), c = () => E.attOf('손'); E.setMesh(c(), G.gridMesh(2, 2, 10, 20)); E.bind(c(), ['팔', '손목'].filter(n => E.bone(n))); const names = Object.keys(c().att.weights); const r = E.setMesh(c(), G.gridMesh(3, 3, 10, 20));
  assert.deepEqual([r.bound, Object.keys(c().att.weights)], [true, names]); assert.equal(c().att.weights[names[0]].length, c().att.uvs.length / 2); assert.match(C.meshNote([r, E.setMesh(c(), null)]), /다시 연결.*없어졌/); assert.equal(E.setMesh(c(), G.gridMesh(1, 1, 10, 20)).bound, null);
  const clip = E.createClip(c()); assert.throws(() => E.setAttImage(E.attOf(clip.name), '그림'), /클리핑/);
}
// ── 프로젝트: 가져오기, 편집, 다시 가져오기, 내보내기 ──
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { execFileSync, spawnSync } = require('node:child_process');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bone-')), at = n => path.join(tmp, n), cli = (...a) => spawnSync(process.execPath, [path.join(__dirname, 'cli.js'), ...a], { encoding: 'utf8' });
try {
  fs.writeFileSync(at('a.psd'), Buffer.from(makePsd([{ name: '몸', top: 10, left: 5, w: 30, h: 30, rgb: [200, 50, 50] }, { name: '경계', section: 3 }, { name: '눈', top: 12, left: 10, w: 8, h: 8, rgb: [20, 30, 40] }, { name: '얼굴', section: 1 }])));
  let r = cli('import', at('p.bones.json'), at('a.psd')); assert.equal(r.status, 0, r.stderr);
  const p = Project.open(at('p.bones.json')); assert.deepEqual([p.doc.slots.map(s => `${s.name}@${s.bone}`), p.doc.bones.map(b => b.name)], [['몸@root', '눈@얼굴'], ['root', '얼굴']]);
  const before = JSON.stringify(p.doc);
  assert.throws(() => p.edit([{ op: 'bone', name: '척추', from: [0, 0], to: [0, 30] }, { op: 'slotBone', slots: '없음', bone: '척추' }]), /2번째 명령/); assert.equal(JSON.stringify(p.doc), before); // 하나라도 틀리면 그대로
  assert.throws(() => p.edit([{ op: 'setSlot', name: '몸', blend: 'add' }]), /없는 값/); for (const o of Object.values(OPS)) assert(o.help);
  assert.throws(() => p.edit([{ op: 'keys', anim: 'a', bone: 'root', slot: '몸', rotate: [[0, 0]] }]), /하나만/); p.edit([{ op: 'anim', name: 'a' }, { op: 'keys', anim: 'a', order: [[0, null], [.5, { slots: '몸', above: '눈' }]] }, { op: 'keys', anim: 'a', slot: '몸', color: [[0, 1, 1, 1, 1], [1, 1, 1, 1, 0]] }]);
  assert.deepEqual(p.doc.anims.a.draw.all.order.map(k => k.v), [['몸', '눈'], ['눈', '몸']]); p.edit([{ op: 'rename', type: 'slot', name: '누*'.replace('누', '눈'), to: '눈동자' }, { op: 'rename', type: 'slot', name: '눈동자', to: '눈' }]); assert.throws(() => p.edit([{ op: 'rename', type: 'slot', name: '*', to: 'x' }]), /하나씩/);
  const seen = o => { const { im } = p.render({ slots: ['몸'], size: 32, ...o }); return im.rgba[(16 * im.w + 16) * 4 + 3]; }; assert.equal(seen({}), 255); near(seen({ anim: 'a', t: .5 }), 128, 3); p.edit([{ op: 'anim', name: 'b' }, { op: 'keys', anim: 'b', bone: 'root', translate: [[0, 500, 0], [1, 500, 0]] }]); { const q = p.posed({ layers: ['a', 'b'], t: .5 }); near(q.pose.slots.몸.color[3], .5); near(q.world.root[4] - p.posed({}).world.root[4], 500); } p.edit([{ op: 'remove', type: 'anim', names: ['a', 'b'] }]); // 겹친 레이어는 모두 살아 있다
  // slots를 골라도 애니메이션대로 그린다
  p.edit([{ op: 'bone', name: '척추', from: [0, 10], to: [0, 25] }, { op: 'bone', name: '목', parent: '척추', from: [0, 25], to: [0, 40] }, { op: 'slotBone', slots: '몸', bone: '척추' }, { op: 'bind', slots: '몸', gap: 6 }, { op: 'keys', anim: '흔들', bone: '목', rotate: [[0, 0], [.5, 30], [1, 0]], curve: '부드럽게' }]);
  assert.deepEqual(Object.keys(p.doc.skins.default.몸.몸.weights).sort(), ['목', '척추'].sort());
  { // 가중치 붓: 가운데는 정한 값, 반지름 밖은 그대로, 합은 언제나 1
    const was = structuredClone(p.doc), geo = () => p.doc.skins.default.몸.몸, v = B.worldVerts(p.doc, B.setupWorld(p.doc), B.setupWorld(p.doc), p.doc.slots.find(s => s.name === '몸'), geo()), old = geo().weights.목.slice();
    p.edit([{ op: 'weight', slots: '몸', bone: '목', at: [v[0], v[1]], r: 8, value: .7 }]); const w = geo().weights; near(w.목[0], .7, .001);
    w.목.forEach((k, i) => { near(k + w.척추[i], 1, .001); if (Math.hypot(v[i * 2] - v[0], v[i * 2 + 1] - v[1]) >= 8) near(k, old[i], 1e-9); });
    p.edit([{ op: 'weight', slots: '몸', bone: 'root', at: [-50, 0], to: [50, 0], r: 200 }]); assert(geo().weights.root.every(k => k > .5), '처음 쓰는 본도 붙고, to까지 이은 선을 따라 칠해진다');
    for (const [bad, why] of [[{ r: 0 }, /반지름/], [{ value: 2 }, /0부터 1/], [{ slots: '눈' }, /메시가 아닙니다/], [{ bone: '없음' }, /없음/]]) assert.throws(() => p.edit([{ op: 'weight', slots: '몸', bone: '목', at: [0, 0], r: 5, ...bad }]), why);
    p.doc = was;
  }
  p.save(at('p.bones.json')); const mesh = JSON.stringify(Project.open(at('p.bones.json')).doc.skins.default.몸.몸.weights);
  { // 폴더째 합쳐도 그림이 같다: 밑그림 밖까지 칠한 곱하기 레이어는 따로 남는다. 이름이 같은 레이어도 다시 넣을 때 바뀌지 않는다
    const one = (name, left, top, w, rgb, blend) => ({ name, left, top, w, h: w, rgb, blend }), shot = q => [...q.render({ box: [-20, 0, 20, 50], size: 50 }).im.rgba], far = (a, b) => a.reduce((m, v, i) => Math.max(m, Math.abs(v - b[i])), 0);
    fs.writeFileSync(at('f.psd'), Buffer.from(makePsd([one('밑', 0, 0, 40, [200, 180, 160]), ...group('팔', one('선', 5, 5, 20, [250, 200, 100]), one('선', 8, 8, 10, [100, 200, 250], 'mul '), one('번짐', 15, 15, 20, [90, 90, 200], 'mul '), one('점', 12, 12, 5, [0, 0, 0]), one('끝', 14, 14, 5, [255, 0, 0]))])));
    const a = new Project(), b = new Project(); a.add([at('f.psd')]); b.add([at('f.psd')], { mergeFolders: true }); assert.deepEqual(b.doc.slots.map(s => s.name), ['밑', '팔', '번짐', '팔-2']); assert(far(shot(a), shot(b)) < 3);
    b.add([at('f.psd')]); assert(far(shot(a), shot(b)) < 3); assert.equal(b.doc.slots.length, 4);
    // 옮기고 줄이고 흐리게 만든 뒤 합친 그림도, 또 합친 그림도, 같은 PSD를 다시 넣으면 그대로다
    const thin = { op: 'setSlot', slots: '점', color: [1, .5, 1, .5] }, one2 = { op: 'merge', slots: ['점', '끝'], name: '합' };
    for (const ops of [[{ op: 'setBone', name: 'root', x: 5, y: 4, sx: .5, sy: .5, rot: 10 }, thin, one2], [{ op: 'setBone', name: 'root', x: 5, y: 4 }, one2, { op: 'setBone', name: 'root', x: 9, y: 1 }, { op: 'merge', slots: ['밑', '합'], name: '합2' }]]) {
      const c = new Project(); c.add([at('f.psd')]); c.edit(ops); const was = shot(c); c.add([at('f.psd')]); assert(far(was, shot(c)) < 3);
    }
    fs.writeFileSync(at('g.psd'), Buffer.from(makePsd([one('밑', 0, 0, 10, [1, 2, 3]), one('점', 0, 0, 9, [9, 9, 9])]))); const e = new Project(); e.add([at('f.psd'), at('g.psd')]); assert.equal(e.doc.slots.length, 8); // 한꺼번에 넣어도 서로 덮지 않는다
  }
  { // 모양 애니메이션을 값으로 따라가기: 어느 시간에나 '그 값의 모양'과 같다. 중간 모양을 지나가도, 커브가 있어도
    const q = new Project(); q.add([at('a.psd')]); q.edit([{ op: 'keys', anim: '모양', bone: 'root', translate: [[0, 0, 0], [.3, 9, -4], [1, 2, 30]] }, { op: 'keys', anim: '모양', slot: '몸', att: [[0, '몸'], [.5, null]] }]);
    for (const curve of ['선형', '부드럽게', '가속', '감속', '튕김', [.1, .7, .2, 1]]) {
      const value = [[0, .1], [.4, .9], [.5, .9], [1.3, 0], [2, 1]]; q.edit([{ op: 'param', anim: '말', from: '모양', value, curve }]);
      const c = Array.isArray(curve) ? curve : C.CURVES[curve], now = t => { const i = Math.min(3, value.findLastIndex(k => k[0] <= t)), [[t0, a], [t1, b]] = value.slice(i); return a + (b - a) * B.ease(c, (t - t0) / (t1 - t0)); };
      for (let t = 0; t <= 2; t += .013) { const v = now(t); if (curve === '튕김' && (v > 1 || v < 0 || t < .5)) continue; B.sample(q.doc.anims.말.bones.root.translate, t).forEach((x, i) => assert(Math.abs(x - B.sample(q.doc.anims.모양.bones.root.translate, v)[i]) < .02, `${curve} ${t}초`)); if (Math.abs(v - .5) > .01) assert.equal(B.sample(q.doc.anims.말.slots.몸.att, t), v < .5 ? '몸' : null); }
    }
    for (const op of [{ from: '없음', value: [[0, 0]] }, { from: '모양', value: [[0, 0], [0, 1]] }, { from: '모양', anim: '모양', value: [[0, 0]] }, { from: '모양' }]) assert.throws(() => q.edit([{ op: 'param', anim: '말', ...op }]));
  }
  { // 파라미터로 정한 모양은 값의 키만 들어가고, 움직임은 모양을 옮겨 적은 것과 같다
    const q = new Project(), value = [[0, .5], [.4, .9], [1.3, 0], [2, 1]], at0 = (n, t) => { const p = new B.Player(q.doc); p.play(n).t = t; p.update(0); return p.pose.bones.root; }; q.add([at('a.psd')]);
    q.edit([{ op: 'keys', anim: '모양', bone: 'root', translate: [[0, -9, 4], [.5, 0, 0], [2, 2, 30]] }, { op: 'param', anim: '옮김', from: '모양', value, curve: '부드럽게' }, { op: 'addParam', anim: '모양', name: '옆' }, { op: 'param', anim: '값', from: '모양', value, curve: '부드럽게' }]);
    const [p] = q.doc.params; near(p.min, -1 / 3); assert.deepEqual([p.max, p.value, Object.keys(q.doc.anims.값)], [1, [0], ['params']]); for (let t = 0; t <= 2; t += .05) { const a = at0('옮김', t), b = at0('값', t); near(a.x, b.x, .02); near(a.y, b.y, .1); }
    q.edit([{ op: 'addParam', anim: '옮김', name: '위', min: 0, max: 10, value: 0 }, { op: 'keys', anim: '값', param: '위', value: [[0, 0], [1, 5]] }, { op: 'corner', at: { 옆: 1, 위: 10 } }, { op: 'rename', type: 'param', name: '옆', to: '고개' }, { op: 'rename', type: 'anim', name: '모양', to: '고개 모양' }]);
    assert.deepEqual([q.doc.params[0].anim, Object.keys(q.doc.anims.값.params).sort(), q.doc.corners], ['고개 모양', ['고개', '위'], [{ anim: '옆+위 보정', at: { 고개: 1, 위: 10 } }]]); assert.match(q.info(), /파라미터 '위': 0부터 10까지/);
    assert.equal(q.posed({ params: { 위: 5 } }).pose.params.위.value[0], 5); assert.throws(() => q.posed({ params: { 없음: 1 } }), /파라미터 '없음'/);
    assert.throws(() => q.edit([{ op: 'keys', anim: '값', param: '위', value: [[0, 11]] }]), /0부터 10까지/); assert.throws(() => q.edit([{ op: 'remove', type: 'anim', name: '고개 모양' }]), /파라미터를 먼저/); assert.throws(() => q.edit([{ op: 'addParam', anim: '값' }]), /다른 파라미터/);
    q.save(at('값가.bones.json')); const [j] = Project.join([at('값가.bones.json'), at('값가.bones.json')]); assert.deepEqual(j.doc.params.map(p => [p.name, p.anim]).slice(0, 3), [['값가 고개', '값가 고개 모양'], ['값가 위', '값가 옮김'], [j.doc.params[2].name, j.doc.params[2].anim]]); assert.equal(new Set(j.doc.params.map(p => p.anim)).size, 4); assert.equal(j.doc.corners.length, 2); assert(j.doc.anims.값);
    q.edit([{ op: 'remove', type: 'param', name: '위' }]); assert.deepEqual([q.doc.corners, Object.keys(q.doc.anims.값.params), q.doc.anims['옆+위 보정']], [[], ['고개'], undefined]);
  }
  { // 컨트롤러: 파라미터를 끄는 손잡이. 이름을 바꾸고, 합치고, 지워도 파라미터와 본을 따라다닌다
    const q = new Project(); q.add([at('a.psd')]); q.edit(['옆', '위'].flatMap((n, i) => [{ op: 'keys', anim: n, bone: '얼굴', translate: [[0, i ? 0 : -9, i ? -9 : 0], [1, 0, 0], [2, i ? 0 : 9, i ? 9 : 0]] }, { op: 'addParam', anim: n }]));
    q.edit([{ op: 'setBone', name: '얼굴', rot: 90, sx: 2, sy: 2 }]); const [, , , , bx, by] = B.setupWorld(q.doc).얼굴; q.edit([{ op: 'control', params: ['옆', '위'], at: [bx, by + 20], name: '고개', bone: '얼굴' }, { op: 'control', params: [null, '위'], at: [0, 0] }]);
    const [a, b] = q.doc.controls; near(a.x, 10, .01); near(a.y, 0, .01); near(a.size, 30, .01); assert.deepEqual([b.name, b.bone, b.params, b.size], ['위 컨트롤러', q.doc.bones[0].name, [null, '위'], 60]); assert.match(q.info(), /컨트롤러 '고개' @얼굴: .*가로 옆, 세로 위/);
    for (const op of [{ params: [] }, { params: ['옆', '옆'] }, { params: ['없음'] }, { params: ['옆'], size: 0 }, { params: '옆' }, { params: ['옆'], at: [1] }]) assert.throws(() => q.edit([{ op: 'control', at: [0, 0], ...op }])); assert.equal(q.doc.controls.length, 2);
    q.edit([{ op: 'rename', type: 'param', name: '옆', to: '좌우' }, { op: 'rename', type: 'bone', name: '얼굴', to: '머리' }, { op: 'rename', type: 'control', name: '고개', to: '얼굴' }]); assert.deepEqual(q.doc.controls.map(c => [c.name, c.bone, c.params[0]]), [['얼굴', '머리', '좌우'], ['위 컨트롤러', q.doc.bones[0].name, null]]);
    q.save(at('손잡이.bones.json')); const [j] = Project.join([at('손잡이.bones.json'), at('손잡이.bones.json')]); assert.equal(j.doc.controls.length, 4); assert(j.doc.controls.every(c => j.doc.bones.some(b => b.name === c.bone) && c.params.every(n => !n || j.doc.params.some(p => p.name === n)))); B.validate(JSON.parse(JSON.stringify(j.doc)));
    { const bad = structuredClone(q.doc); bad.controls[0].params = ['없음', null]; assert.throws(() => B.validate(bad)); const old = structuredClone(q.doc); delete old.controls; assert.deepEqual(B.upgrade(old).controls, []); }
    q.edit([{ op: 'remove', type: 'param', name: '위' }]); assert.deepEqual(q.doc.controls.map(c => c.params), [['좌우', null]], '남은 파라미터가 없는 컨트롤러는 같이 지운다'); q.edit([{ op: 'remove', type: 'control', name: '얼굴' }]); assert.deepEqual(q.doc.controls, []);
  }
  { // 격자: 만들고, 밀고, 점의 수를 바꾸고, 본을 따로 옮기고, 이름을 바꾸고, 합치고, 지워도 휜 그림이 그대로다
    const q = new Project(); q.add([at('a.psd')]); q.edit([{ op: 'grid', slots: '몸', cols: 6, rows: 6 }, { op: 'lattice', bone: 'root', name: '휨' }, { op: 'lattice', bone: '얼굴', cols: 3, rows: 4 }, { op: 'deform', anim: '대기', lattice: '휨', t: .5, at: [0, 20], r: 30, move: [4, 2] }, { op: 'deform', anim: '대기', lattice: '얼굴 격자', t: 0, at: [0, 20], r: 60, scale: 1.2, rotate: 8 }]);
    const art = () => { const f = q.posed({ anim: '대기', t: .5 }); return q.doc.slots.flatMap(s => [...B.worldVerts(q.doc, f.setup, f.world, s, B.attachment(q.doc, 'default', s.name, s.att), f.pose)]); }, was = art(), same = e => art().forEach((v, i) => near(v, was[i], e)), l = n => q.doc.lattices.find(l => l.name === n);
    const flat = B.worldVerts(q.doc, B.setupWorld(q.doc), B.setupWorld(q.doc), q.doc.slots[0], B.attachment(q.doc, 'default', '몸', '몸')); assert(flat.some((v, i) => Math.abs(v - was[i]) > 2)); assert(q.doc.skins.default.눈.눈.uvs); assert.match(q.info(), /격자 '얼굴 격자' @얼굴: .*점 3×4/);
    q.edit([{ op: 'setLattice', name: '휨', cols: 9, rows: 9 }]); same(.25); assert.equal(l('휨').points.length, 162); q.edit([{ op: 'setLattice', name: '휨', cols: 5, rows: 5 }]); same(.25);
    was.splice(0, Infinity, ...art()); q.edit([{ op: 'moveBone', name: '얼굴', from: [3, 9], to: [20, 30] }]); same(1e-3);
    q.edit([{ op: 'setLattice', name: '얼굴 격자', slots: '눈' }, { op: 'rename', type: 'slot', name: '눈', to: '눈동자' }, { op: 'rename', type: 'bone', name: '얼굴', to: '머리' }, { op: 'rename', type: 'lattice', name: '얼굴 격자', to: '머리 휨' }]); same(1e-3); assert.deepEqual([l('머리 휨').bone, l('머리 휨').slots], ['머리', ['눈동자']]);
    for (const [op, why] of [[{ op: 'lattice', bone: 'root', cols: 1 }, /2개부터/], [{ op: 'lattice', bone: 'root', cols: 4, box: [0, 0, 0, 1] }, /box/], [{ op: 'setLattice', name: '휨', w: 0 }, /0보다/], [{ op: 'keys', anim: '대기', lattice: '휨', points: [[0, 1, 2]] }, /숫자 50개/], [{ op: 'deform', anim: '대기', lattice: '휨', slots: '몸', t: 0, at: [0, 0], r: 1 }, /함께/]]) assert.throws(() => q.edit([op]), why);
    q.save(at('휨.bones.json')); const [j] = Project.join([at('휨.bones.json'), at('휨.bones.json')]); assert.deepEqual(j.doc.lattices.map(l => [l.name, l.bone, l.slots[0]]).slice(0, 2), [['휨 휨', '휨 root', undefined], ['휨 머리 휨', '휨 머리', '휨 눈동자']]); assert.equal(Object.keys(j.doc.anims.대기.lattices).length, 4);
    q.edit([{ op: 'remove', type: 'slot', name: '눈동자' }]); assert.deepEqual([q.doc.lattices.map(l => l.name), Object.keys(q.doc.anims.대기.lattices)], [['휨'], ['휨']]); q.edit([{ op: 'remove', type: 'lattice', name: '휨' }]); assert.deepEqual(q.doc.lattices, []);
  }
  { // 따로 만든 배경과 캐릭터 둘을 합쳐도 저마다 혼자일 때와 똑같이 움직인다
    const make = (file, dur, ...ops) => { const q = new Project(); q.add([at('a.psd')]); q.edit([{ op: 'keys', anim: '대기', bone: '얼굴', rotate: [[0, 0], [dur / 4, 20], [dur, 0]], translate: [[dur / 2, 3, 1]], curve: '부드럽게' }, { op: 'keys', anim: '대기', event: '발', fire: [[dur / 2, '쿵']] }, ...ops]); q.save(at(file)); return q; };
    const solo = { 방: make('방.bones.json', 4, { op: 'clip', slot: '몸' }, { op: 'place', image: '눈', bone: 'root' }), 미쿠: make('미쿠-parts.bones.json', 2, { op: 'bind', slots: '몸', bones: ['root', '얼굴'] }, { op: 'setBone', name: '얼굴', len: 20 }, { op: 'physics', bone: '얼굴' }, { op: 'keys', anim: '대기', order: [[0, { slots: '눈', below: '몸' }], [1, null]] }), 루카: make('루카.bones.json', 3, { op: 'keys', anim: '인사', bone: 'root', rotate: [[0, 0], [1, 9]] }) };
    let r = cli('join', at('장면.bones.json'), at('방.bones.json'), at('미쿠-parts.bones.json'), at('루카.bones.json')); assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /미쿠은\(는\) 2초라 2번/); assert.match(r.stdout, /루카은\(는\) 3초에 끝나고/);
    const all = Project.open(at('장면.bones.json')), d = all.doc, A = d.anims.대기;
    assert.deepEqual([Object.keys(d.anims), d.bones.map(b => b.name).slice(0, 4), d.physics.map(k => k.bones[0])], [['대기', '인사'], ['방 root', '방 얼굴', '미쿠 root', '미쿠 얼굴'], ['미쿠 얼굴']]);
    for (const t of [0, .4, 1.1, 1.9, 2, 2.4, 3.1, 3.9]) for (const [tag, q] of Object.entries(solo)) {
      const T = tag === '미쿠' ? t % 2 : t, a = B.samplePose(d, A, t), b = B.samplePose(q.doc, q.doc.anims.대기, T); for (const k of ['x', 'y', 'rot']) near(a.bones[`${tag} 얼굴`][k], b.bones.얼굴[k], 1e-3);
      const own = a.order.filter(n => n.startsWith(`${tag} `)); assert.deepEqual(own, (b.order || q.doc.slots.map(s => s.name)).map(n => `${tag} ${n}`)); assert.equal(a.order.indexOf(own[0]), Object.keys(solo).slice(0, Object.keys(solo).indexOf(tag)).reduce((n, k) => n + solo[k].doc.slots.length, 0));
    }
    assert.deepEqual([A.events['방 발'].fire, A.events['미쿠 발'].fire].map(l => l.map(k => k.t)), [[2], [1, 3]]);
    const ends = Object.values(d.skins.default).flatMap(Object.values).filter(a => a.clip).map(a => a.end); assert(ends.length === 1 && ends[0].startsWith('방 ')); // 끝을 안 정한 클리핑은 제 프로젝트 안에서 끝난다
    const look = q => q.render({ anim: '대기', t: 0, box: [-60, -20, 60, 80], size: 120 }).im.rgba, want = new Float64Array(120 * 100 * 4), got = look(all); // 그림도 하나씩 그려 포갠 것과 같다
    for (const q of Object.values(solo)) { const im = look(q); for (let i = 0; i < im.length; i += 4) { const a = im[i + 3] / 255; for (let k = 0; k < 3; k++) want[i + k] = im[i + k] * a + want[i + k] * (1 - a); want[i + 3] = a * 255 + want[i + 3] * (1 - a); } }
    let off = 0; for (let i = 0; i < got.length; i += 4) for (let k = 0; k < 4; k++) off = Math.max(off, Math.abs((k < 3 ? got[i + k] * got[i + 3] / 255 : got[i + 3]) - want[i + k])); assert(off < 4, `합친 그림이 ${off} 다르다`);
    r = cli('join', at('방.bones.json'), at('방.bones.json'), at('루카.bones.json'), '--overwrite'); assert.equal(r.status, 1); assert.match(r.stderr, /다른 이름으로/); r = cli('join', at('장면.bones.json'), at('방.bones.json'), at('루카.bones.json')); assert.match(r.stderr, /이미 있는/); assert.throws(() => Project.join([at('방.bones.json')]), /두 개 이상/);
  }
  { // 이벤트의 키를 다 지운 애니메이션도 재생된다
    const q = new Project(); q.add([at('a.psd')]); q.edit([{ op: 'keys', anim: 'a', event: '발', fire: [[0, 'x']] }, { op: 'keys', anim: 'a', event: '발', fire: [] }]); assert.deepEqual(q.doc.anims.a.events, {});
    q.doc.anims.a.events = { 발: {} }; const p = new B.Player(q.doc); p.onevent = () => {}; p.play('a'); p.update(.1);
    for (const [op, why] of [[{ op: 'physics', bone: '얼굴', damping: 1.5 }, /0부터 1/], [{ op: 'remove', type: 'slots', name: '몸' }, /종류/], [{ op: 'deform', anim: 'a', slots: '몸', t: 1 }, /메시가 아닙니다|반지름/], [{ op: 'keys', anim: 'a', bone: 'root', rotate: [0, 1] }, /모양이어야/]]) assert.throws(() => q.edit([{ op: 'setBone', name: '얼굴', len: 5 }, op]), why);
  }
  fs.writeFileSync(at('a.psd'), Buffer.from(makePsd([{ name: '몸', top: 10, left: 5, w: 30, h: 30, rgb: [0, 250, 0] }])));
  r = cli('import', at('p.bones.json'), at('a.psd')); assert.equal(r.status, 0, r.stderr); // 같은 이름의 레이어는 그림만 바뀌고 메시와 가중치는 그대로
  const q = Project.open(at('p.bones.json')); assert.deepEqual([JSON.stringify(q.doc.skins.default.몸.몸.weights), q.doc.slots.length], [mesh, 2]); assert(fs.existsSync(at('p.bones.json.bak')));
  for (const out of ['t.png', 'm.gif', 'm.png', 'm.zip']) { r = cli(out === 't.png' ? 'render' : 'movie', at('p.bones.json'), at(out), '--anim', '흔들', '--size', '64'); assert.equal(r.status, 0, r.stderr); assert(fs.statSync(at(out)).size > 100); }
  const shot = decodePng(fs.readFileSync(at('t.png'))); let green = 0; for (let i = 0; i < shot.rgba.length; i += 4) green += shot.rgba[i + 3] > 200 && shot.rgba[i + 1] > 200 && shot.rgba[i] < 60; assert(green > 500, `초록 ${green}`);
  r = cli('movie', at('p.bones.json'), at('m.gif'), '--anim', '흔들'); assert.equal(r.status, 1); assert.match(r.stderr, /이미 있는/);
  if (!spawnSync('ffmpeg', ['-version']).error) { // 홀수 크기의 mp4: 늘린 줄이 검게 나오지 않는다
    r = cli('movie', at('p.bones.json'), at('홀수.mp4'), '--anim', '흔들', '--size', '63', '--box=0,0,63,63', '--background', '#c8ccd4'); assert.equal(r.status, 0, r.stderr);
    const px = spawnSync('ffmpeg', ['-v', 'error', '-i', at('홀수.mp4'), '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'gray', '-']).stdout; assert.equal(px.length, 64 * 64); assert(px[63] > 150 && px[64 * 63] > 150, '끝줄이 검다'); }
  r = cli('export', at('p.bones.json'), at('game')); assert.equal(r.status, 0, r.stderr); const out = fs.readdirSync(at('game')); assert(out.some(f => f.endsWith('.json')) && out.some(f => f.endsWith('.png')));
  const game = JSON.parse(fs.readFileSync(at('game/' + out.find(f => f.endsWith('.json'))))); assert.equal(Object.keys(new B.Player(game).world ?? B.setupWorld(game)).length || game.bones.length, 4); assert(!JSON.stringify(game.bones).includes('folder'));
  // 뷰어: 화면이 부르는 파일이 다 오고, 프로젝트를 읽는다. 없는 파일을 새로 만들지 않는다
  r = cli('view', at('없음.bones.json')); assert.equal(r.status, 1); assert(!fs.existsSync(at('없음.bones.json')));
  const viewer = JSON.parse(execFileSync(process.execPath, ['-e', `const { serve } = require(process.argv[1]); (async () => { const { url } = await serve(process.argv[2], { browser: false, page: 'viewer.html' }); const html = await (await fetch(url)).text(), out = []; for (const f of ['project', ...[...html.matchAll(/script src="([^"]+)"/g)].map(m => m[1])]) out.push([f, (await fetch(new URL(f, url))).status]); console.log(JSON.stringify({ url, out })); process.exit(); })()`, path.join(__dirname, 'serve.js'), at('p.bones.json')], { encoding: 'utf8' }));
  assert.match(viewer.url, /viewer\.html#project$/); assert(viewer.out.length >= 4 && viewer.out.every(([, code]) => code === 200), JSON.stringify(viewer.out));
  // MCP
  const ask = [{ id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } }, { method: 'notifications/initialized' }, { id: 2, method: 'tools/list' }, { id: 3, method: 'tools/call', params: { name: 'project_info', arguments: { file: at('p.bones.json') } } }, { id: 4, method: 'tools/call', params: { name: 'render_image', arguments: { file: at('p.bones.json'), size: 64 } } }, { id: 5, method: 'tools/call', params: { name: 'edit_project', arguments: { file: 'x.json', ops: [] } } }];
  const said = execFileSync(process.execPath, [path.join(__dirname, 'cli.js'), 'mcp'], { input: ask.map(a => JSON.stringify({ jsonrpc: '2.0', ...a })).join('\n') + '\n', encoding: 'utf8' }).trim().split('\n').map(l => JSON.parse(l)), by = id => said.find(s => s.id === id);
  assert.equal(said.length, 5); assert(by(2).result.tools.length >= 7); assert.match(by(3).result.content[0].text, /척추/); assert(by(4).result.content.some(c => c.type === 'image')); assert(by(5).result.isError);
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
{ // 영상의 틀: 처음에 숨어 있다가 나타나는 그림(입 안)이 있어도 움직임이 닿는 곳을 다 담는다
  const { Project } = require('./project.js'), { frameBox } = require('./core.js'), q = new Project(), pic = { image: 'i', x: 0, y: 0, rot: 0, sx: 1, sy: 1 }, slot = (name, b, a) => ({ name, bone: b, att: 'i', color: [1, 1, 1, a] });
  const d = doc([bone('가', null), bone('나', null)], { slots: [slot('몸', '가', 1), slot('입', '나', 0)], images: { i: { w: 10, h: 10 } }, skins: { default: { 몸: { i: pic }, 입: { i: pic } } } }); q.doc = d; q.srcs = { i: 'data:image/png;base64,' };
  q.edit([{ op: 'keys', anim: 'a', bone: '가', translate: [[0, 0, 0], [1, 50, 0]] }, { op: 'keys', anim: 'a', slot: '입', color: [[0, 1, 1, 1, 0], [.5, 1, 1, 1, 1], [1, 1, 1, 1, 1]] }]); const [x0, , x1] = frameBox(q.doc, { anim: 'a' }); assert(x0 === -5 && x1 > 50, `틀 ${x0} ${x1}`); }
console.log('전부 통과');
