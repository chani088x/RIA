/* 캐릭터 화면: 그리기, 고르기, 도구(이동·회전·크기·본·메시·가중치) */
'use strict';
const glc = $('#gl'), ov = $('#ov'), stage = $('#stage'), cx = ov.getContext('2d'), ghosts = $('#ghosts'), gx = ghosts.getContext('2d');
const R = new Bone2D.Renderer(glc);
const STAGE = [.8, .82, .843, 1];
R.onrestore = redraw;

let drag = null, hover = null, mouse = null;
const ink = () => S.mode === 'anim' ? '#c62b38' : '#1c5fcc';
const toScreen = p => [ov.clientWidth / 2 + (p[0] - S.view.x) * S.view.z, ov.clientHeight / 2 - (p[1] - S.view.y) * S.view.z];
const toWorld = p => [(p[0] - ov.clientWidth / 2) / S.view.z + S.view.x, (ov.clientHeight / 2 - p[1]) / S.view.z + S.view.y];
function resizeCanvas(c) {
  const d = devicePixelRatio || 1;
  c.width = Math.max(1, Math.round(c.clientWidth * d)); c.height = Math.max(1, Math.round(c.clientHeight * d));
}
let stageH = 0;
new ResizeObserver(() => { // 타임라인이 열려 화면이 낮아지면 그만큼 축소해서 보이던 범위를 유지한다
  if (stageH && stage.clientHeight) S.view.z *= stage.clientHeight / stageH;
  stageH = stage.clientHeight || stageH;
  for (const c of [glc, ov, ghosts]) resizeCanvas(c);
  redraw();
}).observe(stage);

// 지금 화면에 보이는 포즈. raw는 파라미터의 모양을 더하기 전이라, 키로 넣을 값은 여기서 잰다
function now() {
  const pose = S.player ? S.player.pose : posed(S.t), raw = S.player ? pose : samplePose(S.doc, anim(), S.t);
  return { pose, raw, world: S.player ? S.player.world : solve(S.doc, pose, { skin: S.skin }).world, setup: setupWorld(S.doc) };
}
// 편집 중에 숨긴 슬롯은 투명한 것으로 친다
const seen = pose => S.hide.size ? { ...pose, slots: Object.fromEntries(Object.entries(pose.slots).map(([n, s]) => [n, S.hide.has(n) ? { ...s, color: [1, 1, 1, 0] } : s])) } : pose;
const vertsOf = (f, c) => worldVerts(S.doc, f.setup, f.world, c.slot, c.att, f.pose);
const tipOf = (f, b) => apply(f.world[b.name], b.len, 0);

// ── 그리기 ──
function heat(w) { // 0 남색 → 초록 → 노랑 → 1 빨강
  const c = [[.16, .2, .5], [.1, .6, .55], [.95, .8, .2], [.85, .15, .1]], k = clamp(w, 0, 1) * 3, i = Math.min(2, k | 0);
  return c[i].map((v, j) => v + (c[i + 1][j] - v) * (k - i));
}
function draw() {
  const f = now(), d = devicePixelRatio || 1, c = curAtt(f), cam = Bone2D.camera(glc, S.view.x, S.view.y, S.view.z * d), ghost = S.ghost > 0 && anim() && !S.player;
  gx.clearRect(0, 0, ghosts.width, ghosts.height);
  if (ghost) drawGhosts(cam);
  R.begin(cam, ghost ? [0, 0, 0, 0] : STAGE);
  R.drawSkeleton(S.doc, f.setup, f.world, seen(f.pose), S.skin);
  if (S.tool === 'weight' && c?.att.weights) {
    const w = c.att.weights[S.brush.bone];
    R.draw('@white', vertsOf(f, c), c.att.uvs, c.att.tris, i => [...heat(w ? w[i] : 0), .72], 'normal');
  }
  cx.setTransform(d, 0, 0, d, 0, 0);
  cx.clearRect(0, 0, ov.clientWidth, ov.clientHeight);
  drawGrid();
  if (S.showBones) { drawShapes(f); drawBones(f); drawControls(f); }
  if (c && (S.tool === 'mesh' || S.tool === 'weight')) drawMesh(f, c);
  else if (c) outline(vertsOf(f, c), c.att);
  for (const n of S.more) { const o = curAtt(f, n); if (o) outline(vertsOf(f, o), o.att); }
  const l = S.sel?.type === 'lattice' && con('lattices', S.sel.name);
  if (l) drawLattice(f, l);
  if (S.tool === 'mesh' && (c?.att.uvs || l && anim()) && S.soft && mouse) { cx.strokeStyle = 'rgba(20,24,29,.5)'; cx.lineWidth = 1; cx.beginPath(); cx.arc(...mouse, S.soft, 0, 7); cx.stroke(); }
  if (drag?.box) { const [a, b] = drag.box; cx.strokeStyle = ink(); cx.setLineDash([4, 3]); cx.strokeRect(a[0], a[1], b[0] - a[0], b[1] - a[1]); cx.setLineDash([]); }
  if (S.tool === 'weight' && c?.att.weights && mouse) { cx.strokeStyle = '#14181d'; cx.lineWidth = 1.5; cx.beginPath(); cx.arc(...mouse, S.brush.r, 0, 7); cx.stroke(); }
}
// 잔상: 앞 장면은 파랗게, 뒤 장면은 붉게. 몸 전체를 따로 그린 뒤 흐리게 겹친다.
// shortcut: 잔상을 켠 동안은 배경이 투명이라 배경색에 걸리는 곱하기·스크린이 조금 다르게 보인다. 거슬리면 따로 그린 화면을 합친다
function drawGhosts(cam) {
  const end = duration(anim());
  for (const n of [-2, 2, -1, 1]) {
    const t = S.t + n * S.ghost / FPS;
    if (t < -1e-6 || t > end + 1e-6) continue;
    const pose = posed(t);
    R.begin(cam);
    R.drawSkeleton(S.doc, setupWorld(S.doc), solve(S.doc, pose, { skin: S.skin }).world, seen(pose), S.skin);
    const c = drawGhosts.c ||= document.createElement('canvas'), x = c.getContext('2d');
    c.width = glc.width; c.height = glc.height;
    x.drawImage(glc, 0, 0); x.globalCompositeOperation = 'source-atop'; x.globalAlpha = .7; x.fillStyle = n < 0 ? '#1c5fcc' : '#c62b38'; x.fillRect(0, 0, c.width, c.height);
    gx.globalAlpha = Math.abs(n) === 1 ? .4 : .2; gx.drawImage(c, 0, 0);
  }
  gx.globalAlpha = 1;
}
function drawGrid() {
  const o = toScreen([0, 0]);
  cx.lineWidth = 1; cx.strokeStyle = 'rgba(43,49,56,.28)';
  cx.beginPath(); cx.moveTo(0, o[1]); cx.lineTo(ov.clientWidth, o[1]); cx.moveTo(o[0], 0); cx.lineTo(o[0], ov.clientHeight); cx.stroke();
}
function outline(xy, att, width = 1.5) {
  cx.beginPath();
  if (att.path) for (const p of spline(xy, att.closed)) cx.lineTo(...toScreen(p));
  else { for (let i = 0; i < (att.hull || 4); i++) cx.lineTo(...toScreen([xy[i * 2], xy[i * 2 + 1]])); cx.closePath(); }
  cx.strokeStyle = ink(); cx.lineWidth = width; cx.stroke();
}
// 화면에 그림이 없는 경로, 클리핑, 판정 영역은 선으로 보여 준다
function drawShapes(f) {
  for (const s of S.doc.slots) {
    const att = attachment(S.doc, S.skin, s.name, f.pose.slots[s.name].att);
    if (!att || att.image || S.hide.has(s.name)) continue;
    if (!att.path) cx.setLineDash(att.clip ? [6, 4] : [2, 3]);
    outline(worldVerts(S.doc, f.setup, f.world, s, att, f.pose), att, 1);
    cx.setLineDash([]);
  }
}
function drawBones(f) {
  const targets = new Set([...S.doc.ik, ...S.doc.transform].map(k => k.target)), col = ink();
  for (const b of S.doc.bones) {
    const a = toScreen([f.world[b.name][4], f.world[b.name][5]]), t = toScreen(tipOf(f, b)), L = dist(a, t);
    const on = S.sel?.type === 'bone' && S.sel.name === b.name;
    cx.lineWidth = on ? 2 : 1.3; cx.strokeStyle = on || hover === b.name ? col : 'rgba(30,36,43,.85)';
    cx.fillStyle = on ? col : 'rgba(255,255,255,.6)';
    cx.beginPath();
    if (L > 4) {
      const u = [(t[0] - a[0]) / L, (t[1] - a[1]) / L], w = Math.min(7, 3 + L * .05), m = Math.min(L * .2, 14);
      const p = [a[0] + u[0] * m, a[1] + u[1] * m];
      cx.moveTo(...a); cx.lineTo(p[0] - u[1] * w, p[1] + u[0] * w); cx.lineTo(...t); cx.lineTo(p[0] + u[1] * w, p[1] - u[0] * w); cx.closePath();
      cx.fill(); cx.stroke(); cx.beginPath();
    }
    cx.arc(...a, targets.has(b.name) ? 8 : 3.5, 0, 7);
    if (targets.has(b.name)) { cx.moveTo(a[0] - 12, a[1]); cx.lineTo(a[0] + 12, a[1]); cx.moveTo(a[0], a[1] - 12); cx.lineTo(a[0], a[1] + 12); }
    cx.fill(); cx.stroke();
    if (on || hover === b.name) {
      cx.font = '12px "Malgun Gothic", sans-serif'; cx.lineWidth = 3; cx.strokeStyle = 'rgba(255,255,255,.85)'; cx.fillStyle = '#14181d';
      cx.strokeText(b.name, a[0] + 10, a[1] - 9); cx.fillText(b.name, a[0] + 10, a[1] - 9);
    }
  }
}
// 컨트롤러의 자리와 손잡이. 값이 원래 값이면 가운데에 있고, 동작을 재생하면 값을 따라 움직인다. view: 화면에서의 거리로 바꾼 것
function controlSpot(f, c) {
  const m = f.world[c.bone], at = toScreen(apply(m, c.x, c.y)), r = c.size * Math.hypot(m[0], m[1]) * S.view.z;
  const axes = c.params.map(n => { if (!n) return null; const p = con('params', n), rest = p.value[0], far = Math.max(p.max - rest, rest - p.min), v = clamp(f.pose.params[n].value[0], p.min, p.max); return { p, rest, far, v, lo: (p.min - rest) / far * r, hi: (p.max - rest) / far * r, now: (v - rest) / far * r }; });
  return { at, r, axes, knob: [at[0] + (axes[0]?.now || 0), at[1] - (axes[1]?.now || 0)] };
}
function drawControls(f) {
  for (const c of S.doc.controls) {
    const { at, axes: [X, Y], knob } = controlSpot(f, c), on = S.sel?.type === 'control' && S.sel.name === c.name, w = 5; // w: 한쪽으로만 끄는 컨트롤러의 홈 너비
    const [l, r, t, b] = [at[0] + (X ? X.lo : -w), at[0] + (X ? X.hi : w), at[1] - (Y ? Y.hi : w), at[1] - (Y ? Y.lo : -w)];
    cx.lineWidth = on ? 2 : 1.3; cx.strokeStyle = on ? ink() : 'rgba(30,36,43,.85)'; cx.fillStyle = 'rgba(255,255,255,.55)';
    cx.beginPath(); cx.roundRect(l, t, r - l, b - t, 6); cx.fill(); cx.stroke();
    cx.strokeStyle = 'rgba(30,36,43,.35)'; cx.lineWidth = 1; cx.beginPath();
    if (X) { cx.moveTo(at[0], t); cx.lineTo(at[0], b); } if (Y) { cx.moveTo(l, at[1]); cx.lineTo(r, at[1]); }
    cx.stroke();
    cx.beginPath(); cx.arc(...knob, 8, 0, 7); cx.fillStyle = ink(); cx.strokeStyle = '#fff'; cx.lineWidth = 2; cx.fill(); cx.stroke();
    cx.font = '12px "Malgun Gothic", sans-serif'; cx.lineWidth = 3; cx.strokeStyle = 'rgba(255,255,255,.85)'; cx.fillStyle = '#14181d';
    cx.strokeText(c.name, l, t - 7); cx.fillText(c.name, l, t - 7);
  }
}
function drawMesh(f, c) {
  const xy = vertsOf(f, c), P = i => toScreen([xy[i * 2], xy[i * 2 + 1]]), t = c.att.tris;
  if (!t) return outline(xy, c.att);
  cx.beginPath();
  for (let i = 0; i < t.length; i += 3) { cx.moveTo(...P(t[i])); cx.lineTo(...P(t[i + 1])); cx.lineTo(...P(t[i + 2])); cx.closePath(); }
  cx.strokeStyle = 'rgba(20,24,29,.45)'; cx.lineWidth = .8; cx.stroke();
  outline(xy, c.att);
  if (S.tool !== 'mesh' && !c.att.path) return;
  const w = S.tool === 'weight' && c.att.weights?.[S.brush.bone]; // 경로는 칠할 면이 없어서 점을 색으로 보여 준다
  for (let i = 0; i < xy.length / 2; i++) {
    cx.beginPath(); cx.arc(...P(i), w ? 7 : 4, 0, 7);
    cx.fillStyle = w ? `rgb(${heat(w[i]).map(v => v * 255)})` : S.verts.has(i) ? ink() : '#fff'; cx.strokeStyle = '#14181d'; cx.lineWidth = 1.2; cx.fill(); cx.stroke();
  }
}
// 휜 격자. 셋업에서는 네모의 자리와 크기를, 애니메이션에서는 점을 끌어 고친다
function drawLattice(f, l) {
  const line = (...ends) => { const p = []; for (let i = 0; i <= 40; i++) p.push(...[0, 1].map(k => ends[0][k] + (ends[1][k] - ends[0][k]) * i / 40)); return p; }, X = l.w / 2, Y = l.h / 2;
  const lines = [...Array(l.cols).keys()].map(i => i / (l.cols - 1) * l.w - X).map(x => line([x, -Y], [x, Y])).concat([...Array(l.rows).keys()].map(i => i / (l.rows - 1) * l.h - Y).map(y => line([-X, y], [X, y])));
  for (const [color, width] of [['rgba(255,255,255,.75)', 3.5], [ink(), 1.4]]) { // 어두운 그림 위에서도 보이게 흰 선을 깐다
    cx.strokeStyle = color; cx.lineWidth = width; cx.beginPath();
    for (const spots of lines) { const v = gridVerts(S.doc, f.world, l, f.pose, spots); for (let i = 0; i < v.length; i += 2) cx[i ? 'lineTo' : 'moveTo'](...toScreen([v[i], v[i + 1]])); }
    cx.stroke();
  }
  const v = gridVerts(S.doc, f.world, l, f.pose);
  for (let i = 0; i < v.length / 2; i++) { cx.beginPath(); cx.arc(...toScreen([v[i * 2], v[i * 2 + 1]]), 5, 0, 7); cx.fillStyle = S.verts.has(i) ? ink() : '#fff'; cx.strokeStyle = '#14181d'; cx.lineWidth = 1.2; cx.fill(); cx.stroke(); }
}
function fit() {
  const f = now(), pts = S.doc.bones.flatMap(b => [[f.world[b.name][4], f.world[b.name][5]], tipOf(f, b)]);
  for (const s of S.doc.slots) {
    const att = attachment(S.doc, S.skin, s.name, f.pose.slots[s.name].att);
    if (att) { const v = worldVerts(S.doc, f.setup, f.world, s, att); for (let i = 0; i < v.length; i += 2) pts.push([v[i], v[i + 1]]); }
  }
  for (const { bone: b, x, y, size } of S.showBones ? S.doc.controls : []) for (const k of [-1, 1]) pts.push(apply(f.world[b], x + k * size, y + k * size));
  if (!pts.length) return;
  const X = pts.map(p => p[0]), Y = pts.map(p => p[1]), x0 = Math.min(...X), x1 = Math.max(...X), y0 = Math.min(...Y), y1 = Math.max(...Y);
  S.view = { x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: clamp(Math.min(ov.clientWidth / (x1 - x0 + 1), ov.clientHeight / (y1 - y0 + 1)) * .8, .05, 8) };
  redraw();
}

// ── 고르기 ──
function pickBone(sp, f) {
  let best = null, m = 8;
  if (S.showBones) for (const b of S.doc.bones) {
    const a = toScreen([f.world[b.name][4], f.world[b.name][5]]), t = toScreen(tipOf(f, b)), d = Geom.distSeg(...sp, ...a, ...t);
    if (d < m) { m = d; best = b; }
  }
  return best;
}
const pickControl = (sp, f) => S.showBones && [...S.doc.controls].reverse().find(c => dist(controlSpot(f, c).knob, sp) < 12);
// 셋업에서는 컨트롤러의 자리를, 애니메이션에서는 파라미터의 값을 끈다
function dragControl(c, f, wp, sp) {
  select({ type: 'control', name: c.name });
  const { r, axes } = controlSpot(f, c), back = inv(f.world[c.bone]), a = apply(back, ...wp), { x, y } = c;
  if (S.mode === 'setup') return { move(q) { const b = apply(back, ...q); Object.assign(c, { x: x + b[0] - a[0], y: y + b[1] - a[1] }); } };
  return { move(q, sq) { axes.forEach((o, k) => {
    if (!o) return;
    const v = o.v + (k ? sp[1] - sq[1] : sq[0] - sp[0]) / r * o.far;
    setParam(o.p.name, Math.abs(v - o.rest) < .05 * o.far ? o.rest : clamp(+v.toFixed(3), o.p.min, o.p.max)); // 가운데 가까이에서는 원래 값에 붙는다
  }); } };
}
// 점이 들어 있는 삼각형과 그 안에서의 비율
function locate(xy, tris, p) {
  for (let i = 0; i < tris.length; i += 3) {
    const [a, b, c] = [tris[i], tris[i + 1], tris[i + 2]], V = j => [xy[j * 2], xy[j * 2 + 1]], [A, B, C] = [V(a), V(b), V(c)];
    const D = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]);
    if (!D) continue;
    const v = ((p[0] - A[0]) * (C[1] - A[1]) - (p[1] - A[1]) * (C[0] - A[0])) / D, w = ((B[0] - A[0]) * (p[1] - A[1]) - (B[1] - A[1]) * (p[0] - A[0])) / D;
    if (v >= 0 && w >= 0 && v + w <= 1) return [[a, 1 - v - w], [b, v], [c, w]];
  }
  return null;
}
function pickSlot(wp, f) {
  const order = drawOrder(S.doc, f.pose), cut = new Set(); // cut: 이 자리에서는 클리핑에 가려진 슬롯
  let clip = null;
  for (const s of order) {
    const att = attachment(S.doc, S.skin, s.name, f.pose.slots[s.name].att);
    if (att?.clip) clip = { end: att.end, out: !locate(worldVerts(S.doc, f.setup, f.world, s, att, f.pose), att.tris, wp) };
    else if (clip?.out) cut.add(s);
    if (clip?.end === s.name) clip = null;
  }
  for (const s of [...order].reverse()) {
    if (cut.has(s)) continue;
    const att = attachment(S.doc, S.skin, s.name, f.pose.slots[s.name].att), im = att && cache[att.image];
    if (!im || f.pose.slots[s.name].color[3] <= 0 || S.hide.has(s.name)) continue;
    const hit = locate(worldVerts(S.doc, f.setup, f.world, s, att, f.pose), att.tris || Bone2D.QUAD.tris, wp);
    if (!hit) continue;
    const uv = att.uvs || Bone2D.QUAD.uvs, at = k => hit.reduce((n, [i, w]) => n + uv[i * 2 + k] * w, 0);
    const x = clamp(at(0) * im.w | 0, 0, im.w - 1), y = clamp(at(1) * im.h | 0, 0, im.h - 1);
    if (im.alpha[y * im.w + x] > 20) return { slot: s, att, hit };
  }
  return null;
}
function pick(sp, wp, f) {
  const b = pickBone(sp, f);
  if (b) return { type: 'bone', name: b.name };
  const h = pickSlot(wp, f);
  if (!h) return null;
  if (S.mode === 'setup') return { type: 'slot', name: h.slot.name };
  // 애니메이션에서는 그림을 누르면 그 자리를 가장 많이 움직이는 본을 잡는다
  let best = h.slot.bone, m = 0;
  for (const n in h.att.weights) { const w = h.hit.reduce((a, [i, k]) => a + h.att.weights[n][i] * k, 0); if (w > m) { m = w; best = n; } }
  return { type: 'bone', name: best };
}

// ── 도구 ── down이 {move, end}를 돌려주면 끄는 동안 이어진다
function grab(f) {
  let { type, name } = S.sel || {};
  if (!type) return null;
  if (type === 'slot' && S.mode === 'setup') {
    const c = curAtt(f);
    return c && { start: { ...c.att }, parent: f.world[c.slot.bone], write: (p, v) => E.place(c, v) };
  }
  if (type === 'slot') name = slot(name).bone;
  else if (type === 'ik' || type === 'transform') name = con(type, name).target;
  else if (type !== 'bone') return null;
  const b = bone(name), parent = b.parent ? f.world[b.parent] : IDENT;
  if (S.mode === 'setup') return { bone: b, start: { ...b }, parent, write: (p, v) => S.alone ? E.alone(name, b => Object.assign(b, v)) : Object.assign(b, v) };
  const start = { ...f.raw.bones[name] };
  return { bone: b, start, parent, write: (p, v) => keyBone(b, p, { ...start, ...v }) };
}
// 고른 슬롯들을 한꺼번에 끈다
function moveMany(wp, hit) {
  let at = wp;
  return {
    move(q) {
      const w = setupWorld(S.doc);
      for (const n of picked()) { const m = w[slot(n).bone]; E.carry(n, mul(mul(inv(m), [1, 0, 0, 1, q[0] - at[0], q[1] - at[1]]), m)); }
      at = q;
    },
    end(moved) { if (!moved) select(hit); },
  };
}
function transformTool(wp, sp, e) {
  const f = now(), tool = S.tool, c = pickControl(sp, f);
  if (c) return dragControl(c, f, wp, sp);
  if (e.ctrlKey || e.metaKey) { const h = pickSlot(wp, f); if (h) pickMore([h.slot.name]); return null; } // Ctrl을 누르고 그림을 누르면 여러 개를 고른다
  const hit = pick(sp, wp, f);
  if (S.more.size && S.mode === 'setup' && tool === 'move' && hit?.type === 'slot' && picked().includes(hit.name)) return moveMany(wp, hit);
  if (S.mode === 'setup' && tool === 'move' && S.sel?.type === 'bone') {
    const b = bone(S.sel.name);
    if (b.len && S.showBones && dist(toScreen(tipOf(f, b)), sp) < 8) { // 끝점을 끌면 길이와 각도를 함께 바꾼다
      const from = f.world[b.name].slice(4), turn = q => b => E.aim(b, from, q);
      return {
        move(q) { S.alone ? E.alone(b.name, turn(q)) : turn(q)(b); },
        end(moved) { if (!moved && hit) select(hit); },
      };
    }
  }
  if (hit) select(hit);
  const g = grab(f);
  if (!g) return null;
  const bound = tool !== 'scale' && g.bone && ['ik', 'transform', 'path'].flatMap(t => S.doc[t].map(k => [t, k])).find(([t, k]) => k.bones.includes(g.bone.name) && f.pose[t][k.name].mix.some(v => v > 0))?.[1];
  const iP = inv(g.parent), L0 = apply(iP, ...wp), o = apply(g.parent, g.start.x, g.start.y), sg = det(g.parent) < 0 ? -1 : 1;
  const ang = p => Math.atan2(p[1] - o[1], p[0] - o[0]) / RAD;
  let turn = 0, last = ang(wp), told = false;
  return {
    move(q, sq, e) {
      if (bound && !told) { told = true; toast(`이 본은 제약 '${bound.name}'이(가) 움직입니다. ${bound.target ? `본 '${bound.target}'` : `슬롯 '${bound.slot}'의 점`}을(를) 끌어 보세요`); }
      if (tool === 'move') { const L = apply(iP, ...q); g.write('translate', { x: g.start.x + L[0] - L0[0], y: g.start.y + L[1] - L0[1] }); }
      else if (tool === 'rotate') {
        const a = ang(q); turn += wrap(a - last); last = a;
        const r = g.start.rot + turn * sg;
        g.write('rotate', { rot: e.shiftKey ? Math.round(r / 15) * 15 : r });
      } else {
        const kx = Math.max(.01, 1 + (sq[0] - sp[0]) / 120), ky = e.shiftKey ? kx : Math.max(.01, 1 - (sq[1] - sp[1]) / 120);
        g.write('scale', { sx: g.start.sx * kx, sy: g.start.sy * ky });
      }
    },
    end(moved) { if (!moved && !hit) select(null); },
  };
}
function boneTool(wp) {
  const f = now(), parent = S.sel?.type === 'bone' ? S.sel.name : S.sel?.type === 'slot' ? slot(S.sel.name).bone : S.doc.bones[0]?.name ?? null;
  const iP = inv(parent ? f.world[parent] : IDENT), L = apply(iP, ...wp);
  const b = addBone({ base: parent ? 'bone' : 'root', parent, x: L[0], y: L[1] });
  select({ type: 'bone', name: b.name });
  return { move(q) { E.aim(b, wp, q); } };
}
function nearestVertex(xy, sp) {
  let best = -1, m = 9;
  for (let i = 0; i < xy.length / 2; i++) { const d = dist(toScreen([xy[i * 2], xy[i * 2 + 1]]), sp); if (d < m) { m = d; best = i; } }
  return best;
}
function meshSlot(wp, f) { // 메시/가중치 도구에서 아직 슬롯을 안 골랐으면 누른 그림을 고른다
  if (S.sel?.type !== 'slot') { const h = pickSlot(wp, f); if (h) select({ type: 'slot', name: h.slot.name }); return null; }
  return curAtt(f);
}
// 정점 v를 슬롯 본 공간의 점 p로 옮긴다. 이미지 메시는 그림 밖으로 나가지 않는다.
function setUv(c, v, p) {
  const { w, h } = sizeOf(S.doc, c.att), l = apply(inv(mat(c.att)), ...p), uv = [l[0] / w + .5, .5 - l[1] / h];
  for (const k of [0, 1]) c.geo.uvs[v * 2 + k] = c.att.image ? clamp(uv[k], 0, 1) : uv[k];
}
// 점을 골라 끈다. 메시의 정점과 격자의 점이 같이 쓴다. begin은 끌기 시작할 때 불러서, 점들이 움직인 거리 [번호, [dx, dy], 처음 자리]를 받아 적을 함수를 돌려준다
function dragPoints(xy, wp, sp, e, begin) {
  const i = nearestVertex(xy, sp);
  if (i < 0) {
    const keep = e.shiftKey ? [...S.verts] : [];
    const box = [sp, sp];
    S.verts = new Set(keep);
    return {
      box, free: true,
      move(q, sq) {
        box[1] = sq;
        const [x0, x1] = [sp[0], sq[0]].sort((a, b) => a - b), [y0, y1] = [sp[1], sq[1]].sort((a, b) => a - b);
        S.verts = new Set(keep);
        for (let v = 0; v < xy.length / 2; v++) { const p = toScreen([xy[v * 2], xy[v * 2 + 1]]); if (p[0] >= x0 && p[0] <= x1 && p[1] >= y0 && p[1] <= y1) S.verts.add(v); }
      },
    };
  }
  if (e.shiftKey && S.verts.has(i)) { S.verts.delete(i); return null; }
  if (!S.verts.has(i)) { if (!e.shiftKey) S.verts.clear(); S.verts.add(i); }
  const P = v => [xy[v * 2], xy[v * 2 + 1]], own = [...S.verts], mid = [0, 1].map(k => own.reduce((s, v) => s + P(v)[k], 0) / own.length), r = S.soft / S.view.z;
  const ids = [];
  for (let v = 0; v < xy.length / 2; v++) { // 고른 점에서 반경 안에 있는 점은 가까울수록 많이 따라온다
    const d = S.verts.has(v) ? 0 : r ? Math.min(...own.map(o => dist(P(o), P(v)))) / r : 1;
    if (d < 1) ids.push({ v, from: P(v), k: (1 - d * d) ** 2 });
  }
  const turn = own.length > 1 && (e.ctrlKey || e.metaKey), grow = own.length > 1 && e.altKey; // Ctrl: 고른 점들의 가운데를 축으로 돌리기, Alt: 키우고 줄이기
  const to = (q, p) => {
    const a = [wp[0] - mid[0], wp[1] - mid[1]], b = [q[0] - mid[0], q[1] - mid[1]], o = [p[0] - mid[0], p[1] - mid[1]];
    if (grow) { const s = Math.hypot(...b) / (Math.hypot(...a) || 1); return [o[0] * (s - 1), o[1] * (s - 1)]; }
    if (turn) { const t = Math.atan2(b[1], b[0]) - Math.atan2(a[1], a[0]), [c, s] = [Math.cos(t), Math.sin(t)]; return [o[0] * c - o[1] * s - o[0], o[0] * s + o[1] * c - o[1]]; }
    return [q[0] - wp[0], q[1] - wp[1]];
  };
  const put = begin();
  return put && { move(q) { put(ids.map(({ v, from, k }) => [v, to(q, from).map(n => n * k), from])); } };
}
// 움직인 거리만 m의 공간으로 바꾼다
const along = (m, [x, y]) => [m[0] * x + m[2] * y, m[1] * x + m[3] * y];
function meshTool(wp, sp, e) {
  if (S.sel?.type === 'lattice') return latticeTool(wp, sp, e);
  const f = now(), c = meshSlot(wp, f);
  if (!c) return null;
  if (!c.att.uvs) { toast('속성에서 메시로 바꾸면 정점을 움직일 수 있습니다'); return null; }
  const xy = vertsOf(f, c), n = c.slot.name;
  return dragPoints(xy, wp, sp, e, () => {
    if (f.raw.slots[n].att !== c.name) { toast('파라미터가 바꿔 끼운 그림입니다. 그 파라미터의 모양 애니메이션에서 고쳐 주세요'); return null; }
    const bind = bindVerts(S.doc, c.att), zero = bind.map(() => 0), own = g => g.deform[n]?.length === bind.length ? g.deform[n] : zero, d = [...own(f.raw)], start = [...d];
    // 정점마다 한 칸씩 밀어 보아 본과 격자를 지난 뒤 얼마나 움직이는지 잰다
    const [X, Y] = [0, 1].map(k => worldVerts(S.doc, f.setup, f.world, c.slot, c.att, { ...f.pose, deform: { ...f.pose.deform, [n]: own(f.pose).map((v, i) => v + (i % 2 === k)) } }).map((v, i) => v - xy[i]));
    return moved => {
      for (const [v, m] of moved) {
        const [x, y] = [v * 2, v * 2 + 1], L = along(inv([X[x], X[y], Y[x], Y[y], 0, 0]), m);
        if (S.mode === 'setup') setUv(c, v, [bind[x] + L[0], bind[y] + L[1]]); else { d[x] = start[x] + L[0]; d[y] = start[y] + L[1]; }
      }
      if (S.mode === 'setup') retriangulate(c.geo); else putKey('deform', n, c.name, [...d], zero);
    };
  });
}
// 애니메이션에서는 점을 끌어 휘고, 셋업에서는 가장자리 점으로 크기를, 안쪽으로 자리를, Ctrl로 각도를 고친다
function latticeTool(wp, sp, e) {
  const f = now(), l = con('lattices', S.sel.name), m = mul(f.world[l.bone], gridMat(l)), to = inv(m), xy = gridVerts(S.doc, f.world, l, f.pose);
  if (anim()) return dragPoints(xy, wp, sp, e, () => {
    const start = f.raw.lattices[l.name].points, d = [...start], zero = l.points;
    return moved => { for (const [v, q] of moved) along(to, q).forEach((n, k) => { d[v * 2 + k] = start[v * 2 + k] + n; }); putKey('lattices', l.name, 'points', [...d], zero); };
  });
  const i = nearestVertex(xy, sp), p = apply(to, ...wp), old = { ...l }, edge = (n, count) => n === 0 ? -1 : n === count - 1 ? 1 : 0, sx = edge(i % l.cols, l.cols), sy = -edge(Math.floor(i / l.cols), l.rows);
  if (i < 0 && (Math.abs(p[0]) > l.w / 2 || Math.abs(p[1]) > l.h / 2)) { select(null); return null; }
  const shift = (x, y) => { const c = apply(gridMat(old), x, y); return { x: c[0], y: c[1] }; };
  return {
    move(q, sq, ev) {
      const n = apply(to, ...q), dx = n[0] - p[0], dy = n[1] - p[1];
      if (ev.ctrlKey || ev.metaKey) E.setLattice(l.name, { ...old, rot: old.rot + wrap((Math.atan2(n[1], n[0]) - Math.atan2(p[1], p[0])) / RAD) });
      else if (i < 0 || !sx && !sy) E.setLattice(l.name, { ...old, ...shift(dx, dy) });
      else { const w = Math.max(1, old.w + sx * dx), h = Math.max(1, old.h + sy * dy); E.setLattice(l.name, { ...old, w, h, ...shift(sx * (w - old.w) / 2, sy * (h - old.h) / 2) }); }
    },
  };
}
function addVertexAt(wp, sp) {
  const f = now(), c = curAtt(f);
  if (S.mode !== 'setup' || !c?.att.uvs) return;
  const xy = vertsOf(f, c);
  if (nearestVertex(xy, sp) >= 0) return;
  if (c.att.path) return addPathPoint(f, c, xy, wp, sp);
  const P = i => toScreen([xy[i * 2], xy[i * 2 + 1]]);
  for (let i = 0; i < c.att.hull; i++) {
    const j = (i + 1) % c.att.hull, a = P(i), b = P(j), L2 = dist(a, b) ** 2;
    if (L2 && Geom.distSeg(...sp, ...a, ...b) < 8) {
      const k = clamp(((sp[0] - a[0]) * (b[0] - a[0]) + (sp[1] - a[1]) * (b[1] - a[1])) / L2, .05, .95);
      insertVertex(c, i + 1, [[i, 1 - k], [j, k]], true);
      S.verts = new Set([i + 1]);
      return commit();
    }
  }
  const hit = locate(xy, c.att.tris, wp);
  if (!hit) return;
  insertVertex(c, c.att.uvs.length / 2, hit, false);
  S.verts = new Set([c.geo.uvs.length / 2 - 1]);
  commit();
}
// 곡선 위면 그 사이에, 아니면 가까운 쪽 끝에 이어서 점을 넣는다
function addPathPoint(f, c, xy, wp, sp) {
  const n = xy.length / 2, line = spline(xy, c.att.closed).map(toScreen);
  let best = -1, m = 8;
  for (let i = 0; i + 1 < line.length; i++) { const d = Geom.distSeg(...sp, ...line[i], ...line[i + 1]); if (d < m) { m = d; best = i; } }
  const seg = Math.floor(best / Bone2D.STEPS), k = best / Bone2D.STEPS - seg;
  const front = dist(toScreen([xy[0], xy[1]]), sp) < dist(toScreen([xy[n * 2 - 2], xy[n * 2 - 1]]), sp);
  const at = best >= 0 ? seg + 1 : front ? 0 : n;
  insertVertex(c, at, best >= 0 ? [[seg, 1 - k], [(seg + 1) % n, k]] : [[front ? 0 : n - 1, 1]], true);
  const now2 = curAtt(f);
  setUv(now2, at, apply(inv(skinner(f.setup, f.world, now2.slot, now2.att)(at)), ...wp));
  S.verts = new Set([at]);
  commit();
}
function weightTool(wp, sp, e) {
  const f = now(), c = meshSlot(wp, f);
  if (!c) return null;
  if (!c.att.weights) { toast(c.att.uvs ? '속성에서 본 연결을 먼저 눌러 주세요' : '속성에서 메시로 먼저 바꿔 주세요'); return null; }
  const w = c.geo.weights, name = S.brush.bone;
  if (!w[name]) { toast('속성에서 칠할 본을 골라 주세요'); return null; }
  const near = Geom.neighbors(c.geo.tris, c.geo.uvs.length / 2);
  const move = (q, sq, ev) => {
    const xy = vertsOf(f, c), was = [...w[name]];
    for (let i = 0; i < was.length; i++) {
      const k = 1 - dist(toScreen([xy[i * 2], xy[i * 2 + 1]]), sq) / S.brush.r;
      if (k <= 0) continue;
      const amt = k * S.brush.power, mode = ev.altKey && S.brush.mode !== 'smooth' ? (S.brush.mode === 'add' ? 'sub' : 'add') : S.brush.mode;
      const avg = near[i].size ? [...near[i]].reduce((a, j) => a + was[j], 0) / near[i].size : was[i];
      const v = mode === 'add' ? was[i] + amt * .5 : mode === 'sub' ? was[i] - amt * .5 : was[i] + (avg - was[i]) * amt;
      Geom.setWeight(w, name, i, v);
    }
  };
  move(wp, sp, e);
  return { move };
}
const TOOLS = { move: transformTool, rotate: transformTool, scale: transformTool, bone: boneTool, mesh: meshTool, weight: weightTool };

// ── 포인터 ──
ov.addEventListener('pointerdown', guard(e => {
  if (drag) return;
  document.activeElement?.blur();
  const sp = [e.offsetX, e.offsetY], wp = toWorld(sp);
  if (e.button) {
    const v = { ...S.view };
    drag = { free: true, move: (q, sq) => { S.view.x = v.x - (sq[0] - sp[0]) / v.z; S.view.y = v.y + (sq[1] - sp[1]) / v.z; } };
  } else {
    stop();
    drag = TOOLS[S.tool](wp, sp, e);
    if (!drag) { if (S.tool === 'bone' || S.sel) refresh(); return; }
  }
  drag.sp = sp; drag.id = e.pointerId;
  ov.setPointerCapture(e.pointerId);
  refresh();
}));
ov.addEventListener('pointermove', e => {
  const sp = mouse = [e.offsetX, e.offsetY];
  if (drag?.id === e.pointerId) {
    if (!drag.moved && dist(sp, drag.sp) < 3) return;
    drag.moved = true;
    drag.move(toWorld(sp), sp, e);
    drag.free ? redraw() : refresh();
  } else if (!S.player) {
    const n = S.tool === 'weight' ? null : pickBone(sp, now())?.name ?? null;
    if (n !== hover || S.tool === 'weight' || S.tool === 'mesh' && S.soft) { hover = n; redraw(); }
  }
});
const endDrag = e => {
  if (drag?.id !== e.pointerId) return;
  const d = drag;
  drag = null;
  d.end?.(d.moved);
  if (!d.free) commit(); else refresh();
};
ov.addEventListener('pointerup', endDrag);
ov.addEventListener('pointercancel', endDrag);
ov.addEventListener('pointerleave', () => { mouse = null; redraw(); });
ov.addEventListener('contextmenu', e => e.preventDefault());
ov.addEventListener('dblclick', e => { if (S.tool === 'mesh') addVertexAt(toWorld([e.offsetX, e.offsetY]), [e.offsetX, e.offsetY]); });
ov.addEventListener('wheel', e => {
  e.preventDefault();
  const sp = [e.offsetX, e.offsetY], a = toWorld(sp);
  S.view.z = clamp(S.view.z * Math.exp(-e.deltaY * .0015), .05, 20);
  const b = toWorld(sp);
  S.view.x += a[0] - b[0]; S.view.y += a[1] - b[1];
  redraw();
}, { passive: false });
stage.addEventListener('dragover', e => e.preventDefault());
stage.addEventListener('drop', guard(async e => {
  e.preventDefault();
  const r = ov.getBoundingClientRect(), at = toWorld([e.clientX - r.left, e.clientY - r.top]), files = [...e.dataTransfer.files];
  if (!files.length) return;
  if (files.length === 1 && files[0].name.endsWith('.json')) await openProject(files[0]); else await addFiles(files, at);
}));
