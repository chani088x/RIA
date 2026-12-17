/* 뼈대 런타임. 의존성 없음. 에디터도 이 파일로 그린다.

   const data = await (await fetch('hero.json')).json();
   const player = new Bone2D.Player(data);
   const renderer = new Bone2D.Renderer(canvas);
   await renderer.load(data, './');           // 아틀라스 PNG가 있는 폴더
   player.skin = 'default';
   player.play('idle');
   player.play('walk', 0.2);                  // 0.2초 동안 블렌딩하며 전환
   player.play('blink', 0.1, true, 1);        // 1번 트랙: 키가 있는 값만 걷기 위에 겹친다
   player.play(null, 0.2, true, 1);           // 1번 트랙을 0.2초 동안 걷어 낸다
   player.set('각도X', x);                    // 파라미터를 직접 정한다(마우스 따라보기, 마이크 입 모양). set('각도X', x, 0.5)는 동작의 값과 반씩, set('각도X', null)은 놓아 준다
   // play가 돌려주는 것: t(초), dur, speed, alpha(0~1 세기), add(true면 덮지 않고 더한다)
   // 매 프레임:
   player.onevent = (name, text) => {};       // 이벤트 키를 지날 때 불린다
   player.update(dt);
   player.move(dx, dy);                       // 게임에서 캐릭터를 옮겼다면 호출: 흔들림이 따라온다
   player.hit(x, y);                          // 이 점이 들어 있는 판정 영역의 슬롯 이름들, 앞에 있는 것부터
   player.at('손');                           // 본의 {x, y, rot}
   renderer.begin(Bone2D.camera(canvas, x, y, zoom));
   renderer.drawPlayer(player);

   그림이 휘는 순서: 메시의 변형 → 본과 가중치 → 안쪽 본의 격자 → 바깥쪽 본의 격자.
   격자(lattices)는 본에 달린 네모의 점 cols×rows개다. 점마다 옮긴 거리를 왼쪽 위부터 한 줄씩 적고, 점 사이는 3차 곡면으로 잇는다.
*/
(function (root, make) {
  if (typeof module === 'object') module.exports = make(); else root.Bone2D = make();
})(this, function () {
'use strict';

const RAD = Math.PI / 180;
const wrap = d => ((d + 180) % 360 + 360) % 360 - 180;
const lerp = (a, b, k) => a + (b - a) * k;
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));

// 행렬 [a,b,c,d,x,y]: X = a*x + c*y + tx, Y = b*x + d*y + ty. y축은 위쪽, 각도는 도 단위. shx, shy는 두 축을 따로 기울이는 각도.
function mat(o) {
  const u = (o.rot + (o.shx || 0)) * RAD, v = (o.rot + 90 + (o.shy || 0)) * RAD;
  return [Math.cos(u) * o.sx, Math.sin(u) * o.sx, Math.cos(v) * o.sy, Math.sin(v) * o.sy, o.x, o.y];
}
// mat의 반대. 기울기는 shy로만 나온다.
function parts(m) {
  const rot = dirOf(m), flip = det(m) < 0;
  const shy = wrap(Math.atan2(m[3], m[2]) / RAD + (flip ? 180 : 0) - rot - 90);
  return { x: m[4], y: m[5], rot, sx: Math.hypot(m[0], m[1]) || 1e-6, sy: (flip ? -1 : 1) * (Math.hypot(m[2], m[3]) || 1e-6), shx: 0, shy: Math.abs(shy) < 1e-7 ? 0 : shy };
}
const mul = (p, l) => [
  p[0] * l[0] + p[2] * l[1], p[1] * l[0] + p[3] * l[1],
  p[0] * l[2] + p[2] * l[3], p[1] * l[2] + p[3] * l[3],
  p[0] * l[4] + p[2] * l[5] + p[4], p[1] * l[4] + p[3] * l[5] + p[5]];
const det = m => m[0] * m[3] - m[1] * m[2];
function inv(m) {
  const d = det(m) || 1e-12;
  return [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d,
    (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d];
}
const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const IDENT = [1, 0, 0, 1, 0, 0];

// ── 키프레임 ──
// 키 {t, v, c}. c는 다음 키까지의 곡선: 없음=선형, 'step', [x1,y1,x2,y2]=베지어
const bez = (a, b, s) => 3 * (1 - s) * (1 - s) * s * a + 3 * (1 - s) * s * s * b + s * s * s;
function ease(c, u) {
  if (!c) return u;
  if (c === 'step') return 0;
  let lo = 0, hi = 1, s = u;
  for (let i = 0; i < 24; i++) {
    if (bez(c[0], c[2], s) < u) lo = s; else hi = s;
    s = (lo + hi) / 2;
  }
  return bez(c[1], c[3], s);
}
// 첫 키 이전은 첫 키 값, 마지막 키 이후는 마지막 키 값을 유지한다.
function sample(keys, t) {
  if (!keys || !keys.length) return null;
  if (t <= keys[0].t) return keys[0].v;
  let i = keys.length - 1;
  while (keys[i].t > t) i--;
  const a = keys[i], b = keys[i + 1];
  if (!b || !Array.isArray(a.v) || typeof a.v[0] === 'string') return a.v; // 이름 목록(그리는 순서)은 섞지 않는다
  const k = ease(a.c, (t - a.t) / (b.t - a.t));
  return a.v.map((n, j) => lerp(n, b.v[j], k));
}
// 제약, 파라미터, 격자마다 키를 넣을 수 있는 값. 문서에도 같은 이름의 배열로 들어 있다.
const CHANNELS = { ik: ['mix'], transform: ['mix'], path: ['position', 'spacing', 'mix'], physics: ['mix'], params: ['value'], lattices: ['points'] };
// draw는 {all: {order: 키}} 하나뿐이고, events는 {이벤트 이름: {fire: 키}}
const GROUPS = ['bones', 'slots', 'deform', ...Object.keys(CHANNELS), 'draw', 'events'];
function* tracks(anim) {
  for (const group of GROUPS) for (const name in anim[group] || {})
    for (const prop in anim[group][name]) yield { group, name, prop, keys: anim[group][name][prop] };
}
function duration(anim) {
  let d = 0;
  for (const tr of tracks(anim)) if (tr.keys.length) d = Math.max(d, tr.keys[tr.keys.length - 1].t);
  return d;
}

// ── 포즈 ──
// rotate/translate 키는 셋업 값에 더하고 scale 키는 곱한다. anim이 null이면 셋업 포즈.
function samplePose(data, anim, t) {
  const pose = { bones: {}, slots: {}, deform: {}, order: sample(anim?.draw?.all?.order, t) };
  for (const b of data.bones) {
    const tr = anim?.bones?.[b.name] || {};
    const p = sample(tr.translate, t) || [0, 0], r = sample(tr.rotate, t) || [0], s = sample(tr.scale, t) || [1, 1], h = sample(tr.shear, t) || [0, 0];
    pose.bones[b.name] = { x: b.x + p[0], y: b.y + p[1], rot: b.rot + r[0], sx: b.sx * s[0], sy: b.sy * s[1], shx: (b.shx || 0) + h[0], shy: (b.shy || 0) + h[1] };
  }
  for (const s of data.slots) {
    const tr = anim?.slots?.[s.name] || {};
    const att = tr.att?.length ? sample(tr.att, t) : s.att;
    pose.slots[s.name] = { att, color: sample(tr.color, t) || s.color };
    const v = sample(anim?.deform?.[s.name]?.[att], t);
    if (v) pose.deform[s.name] = v;
  }
  for (const g in CHANNELS) {
    pose[g] = {};
    for (const k of data[g]) pose[g][k.name] = Object.fromEntries(CHANNELS[g].map(p => [p, sample(anim?.[g]?.[k.name]?.[p], t) || k[p]]));
  }
  return pose;
}
function mixPose(a, b, k) {
  const out = { bones: {}, slots: {}, deform: {}, order: b.order };
  for (const n in b.bones) {
    const p = a.bones[n], q = b.bones[n];
    out.bones[n] = { x: lerp(p.x, q.x, k), y: lerp(p.y, q.y, k), rot: p.rot + wrap(q.rot - p.rot) * k,
      sx: lerp(p.sx, q.sx, k), sy: lerp(p.sy, q.sy, k), shx: lerp(p.shx, q.shx, k), shy: lerp(p.shy, q.shy, k) };
  }
  for (const n in b.slots) {
    const p = a.slots[n], q = b.slots[n];
    out.slots[n] = { att: q.att, color: q.color.map((c, i) => lerp(p.color[i], c, k)) };
    const from = p.att === q.att ? a.deform[n] : null, to = b.deform[n];
    if (from && to && from.length === to.length) out.deform[n] = to.map((v, i) => lerp(from[i], v, k));
    else if (to) out.deform[n] = to.map(v => v * k);
    else if (from) out.deform[n] = from.map(v => v * (1 - k));
  }
  for (const g in CHANNELS) {
    out[g] = {};
    for (const n in b[g]) out[g][n] = Object.fromEntries(CHANNELS[g].map(p => [p, b[g][n][p].map((v, i) => lerp(a[g][n][p][i], v, k))]));
  }
  return out;
}

const has = (anim, group, name, prop) => anim[group]?.[name]?.[prop]?.length > 0;
// 포즈 위에 anim의 키가 있는 값만 덮는다. weight(종류, 이름, 값)은 0~1 세기이고, add면 덮는 대신 셋업에서 달라진 만큼을 더한다.
// 섞을 수 없는 것(이미지, 그리는 순서)은 세기가 절반이 넘으면 바뀐다. add면 셋업과 같은 것은 달라진 것이 없으므로 그대로 둔다.
function overlay(data, pose, anim, t, weight, add) {
  const by = list => Object.fromEntries(list.map(o => [o.name, o])), bones = by(data.bones), slots = by(data.slots);
  for (const { group, name, prop, keys } of tracks(anim)) {
    const w = weight(group, name, prop);
    if (!keys.length || group === 'events' || !w) continue;
    const v = sample(keys, t), over = (now, want, rest) => now.map((n, i) => add ? n + (want[i] - rest[i]) * w : lerp(n, want[i], w));
    if (group === 'bones') {
      const b = bones[name], p = pose.bones[name];
      if (prop === 'translate') [p.x, p.y] = over([p.x, p.y], [b.x + v[0], b.y + v[1]], [b.x, b.y]);
      else if (prop === 'shear') { const r = [b.shx || 0, b.shy || 0]; [p.shx, p.shy] = over([p.shx, p.shy], [r[0] + v[0], r[1] + v[1]], r); }
      else if (prop === 'rotate') p.rot += add ? v[0] * w : wrap(b.rot + v[0] - p.rot) * w;
      else if (add) { p.sx *= 1 + (v[0] - 1) * w; p.sy *= 1 + (v[1] - 1) * w; } else [p.sx, p.sy] = over([p.sx, p.sy], [b.sx * v[0], b.sy * v[1]]);
    } else if (group === 'slots') {
      const s = pose.slots[name];
      if (prop === 'color') s.color = over(s.color, v, slots[name].color);
      else if (w >= .5 && s.att !== v && !(add && v === slots[name].att)) { s.att = v; delete pose.deform[name]; }
    } else if (group === 'deform') {
      if (pose.slots[name].att !== prop) continue;
      const zero = v.map(() => 0), at = pose.deform[name];
      pose.deform[name] = over(at?.length === v.length ? at : zero, v, zero);
    } else if (group === 'draw') { if (w >= .5 && !(add && v.every((n, i) => n === data.slots[i].name))) pose.order = v; }
    else pose[group][name][prop] = over(pose[group][name][prop], v, data[group].find(k => k.name === name)[prop]);
  }
}

// ── 파라미터 ──
// 값 하나로 고르는 모양(고개 각도, 눈 감기). 모양은 애니메이션(anim)이고 min이 0초, max가 끝이다. value는 원래 값이며, 그때의 모양은 원래 그림과 같아야 한다.
// 동작에는 값만 들어 있고 모양은 여기서 더한다: 동작과 트랙을 다 섞은 뒤, 본과 제약을 풀기 전에 부른다.
// corners는 대각선 보정이다: 여러 값이 함께 at에 닿을수록 anim의 0초 모양을 더한다. 파라미터마다 만든 모양을 더하기만 한 것과 실제로 비스듬히 돌린 모습의 차이를 메운다.
const shapeTime = (data, p, v) => (clamp(v, p.min, p.max) - p.min) / (p.max - p.min) * duration(data.anims[p.anim]);
// skip(모양 이름): 그 모양을 애니메이션으로 바로 재생하거나 고치는 중인지. 이미 포즈에 들어 있어서 두 번 더하지 않는다
function applyParams(data, pose, skip) {
  for (const p of data.params) if (!skip(p.anim)) overlay(data, pose, data.anims[p.anim], shapeTime(data, p, pose.params[p.name].value[0]), () => 1, true);
  for (const c of data.corners) {
    let w = skip(c.anim) ? 0 : 1;
    for (const p of data.params) if (p.name in c.at) w *= clamp((pose.params[p.name].value[0] - p.value[0]) / (c.at[p.name] - p.value[0]), 0, 1);
    if (w) overlay(data, pose, data.anims[c.anim], 0, () => w, true);
  }
  return pose;
}

// ── 월드 변환과 제약 ──
const pos = m => [m[4], m[5]];
const angle = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]) / RAD;
const dirOf = m => Math.atan2(m[1], m[0]) / RAD;
const dist = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
// 위치는 두고 방향만 d도 돌린다
function spun(m, d) {
  const c = Math.cos(d * RAD), s = Math.sin(d * RAD);
  return [c * m[0] - s * m[1], s * m[0] + c * m[1], c * m[2] - s * m[3], s * m[2] + c * m[3], m[4], m[5]];
}
// 부모의 회전(noRot)이나 크기(noScale)를 물려받지 않는 본이 보는 부모 행렬. 좌우로 뒤집힌 것은 물려받는다.
function frame(p, b) {
  if (b.noScale) { const l = Math.hypot(p[0], p[1]) || 1, x = p[0] / l, y = p[1] / l, s = det(p) < 0 ? -1 : 1; p = [x, y, -y * s, x * s, p[4], p[5]]; }
  return b.noRot ? spun(p, -(det(p) < 0 ? dirOf([-p[0], -p[1]]) : dirOf(p))) : p;
}
// 본 b의 월드 행렬 = join(부모의 월드, 로컬), 로컬 행렬 = split(부모의 월드, 월드). 위치는 언제나 부모를 그대로 따라간다.
const moveTo = (m, q) => [m[0], m[1], m[2], m[3], q[0], q[1]];
const join = (p, l, b) => b.noRot || b.noScale ? moveTo(mul(frame(p, b), l), apply(p, l[4], l[5])) : mul(p, l);
const split = (p, m, b) => b.noRot || b.noScale ? moveTo(mul(inv(frame(p, b)), m), apply(inv(p), m[4], m[5])) : mul(inv(p), m);
// 점들을 지나는 부드러운 곡선(Catmull-Rom). 점 사이를 16조각으로 나눈다.
const STEPS = 16;
function spline(xy, closed) {
  const n = xy.length / 2, out = [], at = (i, k) => xy[(closed ? (i + n) % n : clamp(i, 0, n - 1)) * 2 + k];
  for (let s = 0; s < (closed ? n : n - 1); s++) for (let j = 0; j < STEPS; j++) {
    const u = j / STEPS;
    out.push([0, 1].map(k => {
      const [a, b, c, d] = [at(s - 1, k), at(s, k), at(s + 1, k), at(s + 2, k)];
      return .5 * (2 * b + (c - a) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (3 * b - a - 3 * c + d) * u * u * u);
    }));
  }
  out.push(closed ? out[0] : [at(n - 1, 0), at(n - 1, 1)]);
  return out;
}
// 곡선을 따라 d만큼 간 위치를 주는 함수. 열린 곡선은 양 끝에서 직선으로 이어진다.
function along(line, closed) {
  const p = line.filter((q, i) => !i || dist(q, line[i - 1]) > 1e-6), sum = [0];
  for (let i = 1; i < p.length; i++) sum.push(sum[i - 1] + dist(p[i - 1], p[i]));
  const total = sum[sum.length - 1];
  const at = d => {
    if (p.length < 2) return p[0];
    if (closed) d = (d % total + total) % total;
    let i = 0;
    while (i < p.length - 2 && sum[i + 1] < d) i++;
    const k = (d - sum[i]) / (sum[i + 1] - sum[i]);
    return [lerp(p[i][0], p[i + 1][0], k), lerp(p[i][1], p[i + 1][1], k)];
  };
  return Object.assign(at, { total });
}

// 바람결: 화면 왼쪽에서 오른쪽으로 지나가는 바람의 세기(-1~1). dur를 주면 그 길이로 되풀이되어 반복 동작의 끝과 처음이 이어진다
const GUSTS = [[.2, .5], [.42, .3], [.85, .2]], GUST_SPEED = 700; // [1초에 몇 번, 세기], 1초에 가는 픽셀
const gust = (t, dur, x) => GUSTS.reduce((s, [f, a]) => s + a * Math.sin(2 * Math.PI * (dur ? Math.max(1, Math.round(f * dur)) / dur : f) * (t - x / GUST_SPEED)), 0);

// 본의 월드 행렬을 구한다. 제약은 IK → 본 따라가기 → 경로 → 흔들림 순서로 건다.
// phys를 주면 그 안에 흔들림 상태를 쌓으면서 dt초만큼 진행한다. air는 바람결의 [시각, 되풀이 길이]이고, 없으면 바람과 중력을 뺀다. hold는 손으로 잡고 있어서 흔들지 않을 본. bare면 제약 없이 구한다.
// shortcut: 제약 순서는 고정이다. 순서를 바꿔야 하는 캐릭터가 나오면 제약마다 순번을 둔다.
// shortcut: IK는 본에 비균등 스케일이 있으면 끝이 살짝 어긋난다. 필요해지면 반복 풀이로 바꾼다.
function solve(data, pose, { skin = 'default', phys = null, dt = 0, air = null, hold = null, bare = false } = {}) {
  const local = {}, world = {}, by = {};
  for (const b of data.bones) { by[b.name] = b; local[b.name] = mat(pose.bones[b.name]); }
  const up = () => { for (const b of data.bones) world[b.name] = b.parent ? join(world[b.parent], local[b.name], b) : local[b.name]; };
  const above = n => by[n].parent ? world[by[n].parent] : IDENT;
  const place = (n, m) => { local[n] = split(above(n), m, by[n]); up(); };
  up();
  if (bare) return { world };
  let bind;
  const setup = () => bind ||= setupWorld(data);

  for (const k of data.ik) {
    const [mix] = pose.ik[k.name].mix;
    if (!mix) continue;
    const [p, c] = k.bones, T = pos(world[k.target]), P0 = pos(world[p]), sp = det(above(p)) < 0 ? -1 : 1;
    if (!c) local[p] = spun(local[p], wrap(angle(P0, T) - dirOf(world[p])) * mix * sp);
    else {
      const P1 = pos(world[c]), tip = apply(world[c], by[c].len, 0);
      const L1 = dist(P0, P1), L2 = dist(P1, tip), D = Math.max(dist(P0, T), 1e-6);
      if (L1 < 1e-6 || L2 < 1e-6) continue;
      const A = Math.acos(clamp((L1 * L1 + D * D - L2 * L2) / (2 * L1 * D), -1, 1)) / RAD;
      const want = angle(P0, T) + A * k.bend * sp;
      const N = [P0[0] + L1 * Math.cos(want * RAD), P0[1] + L1 * Math.sin(want * RAD)];
      const dp = wrap(want - angle(P0, P1));
      const dc = wrap(angle(N, T) - angle(P1, tip) - dp);
      local[c] = spun(local[c], dc * mix * (det(world[p]) < 0 ? -1 : 1));
      local[p] = spun(local[p], dp * mix * sp);
    }
    up();
  }

  // 본 따라가기: 셋업 때의 상대 위치를 유지하며 타깃에 붙어 움직인다. 회전·이동·크기를 따로 섞는다. 음수면 반대로 간다.
  // local: 타깃에 붙지 않고, 타깃이 스스로 움직인 만큼(부모를 따라간 것은 빼고)을 제자리에서 더한다. 멀리 둔 컨트롤 본을 돌려도 그 둘레로 휩쓸리지 않는다.
  for (const k of data.transform) {
    const [mr, mt, ms] = pose.transform[k.name].mix;
    if (!mr && !mt && !ms) continue;
    const T = world[k.target], rest = setup()[k.target];
    if (k.local) {
      const up = by[k.target].parent, still = up ? join(world[up], split(setup()[up], rest, by[k.target]), by[k.target]) : rest;
      const turn = wrap(dirOf(T) - dirOf(still)) * mr, [sx, sy] = [0, 2].map(i => lerp(1, Math.hypot(T[i], T[i + 1]) / (Math.hypot(still[i], still[i + 1]) || 1), ms));
      for (const n of k.bones) { const r = spun(world[n], turn); place(n, [r[0] * sx, r[1] * sx, r[2] * sy, r[3] * sy, r[4] + (T[4] - still[4]) * mt, r[5] + (T[5] - still[5]) * mt]); }
      continue;
    }
    const moved = mul(T, inv(rest));
    for (const n of k.bones) {
      const want = mul(moved, setup()[n]), m = world[n], r = spun(m, wrap(dirOf(want) - dirOf(m)) * mr);
      const size = i => lerp(1, Math.hypot(want[i], want[i + 1]) / (Math.hypot(m[i], m[i + 1]) || 1), ms), sx = size(0), sy = size(2);
      place(n, [r[0] * sx, r[1] * sx, r[2] * sy, r[3] * sy, lerp(m[4], want[4], mt), lerp(m[5], want[5], mt)]);
    }
  }

  // 경로: 본들을 곡선 위에 길이만큼 차례로 늘어놓고, 각 본이 다음 자리를 바라보게 한다
  for (const k of data.path) {
    const { position: [start], spacing: [gap], mix: [mr, mt] } = pose.path[k.name];
    const slot = data.slots.find(s => s.name === k.slot), att = attachment(data, skin, k.slot, pose.slots[k.slot].att);
    if (!att?.path || (!mr && !mt)) continue;
    const at = along(spline(worldVerts(data, setup(), world, slot, att, pose), att.closed), att.closed);
    let d = start * at.total;
    for (const n of k.bones) {
      const m = world[n], L = Math.hypot(m[0], m[1]) * by[n].len, a = at(d), r = spun(m, wrap(angle(a, at(d + Math.max(L, 1))) - dirOf(m)) * mr);
      place(n, [r[0], r[1], r[2], r[3], lerp(m[4], a[0], mt), lerp(m[5], a[1], mt)]);
      d += L + gap;
    }
  }

  // 흔들림: 본 끝에 용수철로 매단 추를 달고, 본이 그 추를 바라보게 한다
  if (phys) for (const k of data.physics) for (const n of k.bones) {
    if (n === hold) { delete phys[n]; continue; }
    const m = world[n], o = pos(m), L = Math.hypot(m[0], m[1]) * by[n].len, rest = apply(m, by[n].len, 0);
    if (L < 1e-6) continue;
    const s = phys[n] ||= { p: rest, v: [0, 0], rest };
    // 관성 1이면 본이 움직일 때 끝이 제자리에 남으려 하고, 0이면 그대로 따라간다
    s.p = s.p.map((v, i) => v + (rest[i] - s.rest[i]) * (1 - k.inertia));
    // 움직이는 쪽과 빠르기(0~1). 1초에 300픽셀이면 절반이고 아무리 빨라도 1을 넘지 않아서, 순간이동해도 머리카락이 뒤집히지 않는다
    const dash = [0, 1].map(i => (rest[i] - s.rest[i]) / (dist(rest, s.rest) + 300 * Math.min(dt, .25) || 1));
    s.rest = rest;
    const steps = Math.ceil(Math.min(dt, .25) * 60 - 1e-6), h = Math.min(dt, .25) / steps, keep = (1 - k.damping) ** (h * 60), push = air ? [k.wind, -k.gravity] : [0, 0];
    // 끌림, 바람결, 매달림은 본의 길이만큼 먹는다: 같은 길이의 머리카락은 마디 수가 달라도 똑같이 휘어서 이웃한 가닥이 벌어지지 않는다. 관성은 마디가 짧을수록 크게 돈다
    const per = k.strength * L * L / 100;
    if (k.drag) for (const i of [0, 1]) push[i] -= dash[i] * k.drag * RAD * per;
    if (air && k.gust) push[0] += gust(...air, o[0]) * k.gust * RAD * per;
    if (k.hang) { // 그린 자세에서 이미 균형이 잡힌 중력. 몸이 기울어서 어긋난 만큼만 끌어내린다
      const s0 = setup()[n], a = dirOf(m) * RAD, b = dirOf(s0) * RAD, flip = det(m) * det(s0) < 0 ? -1 : 1;
      push[0] += k.hang * per * (Math.cos(a) * Math.sin(b) - Math.sin(a) * Math.cos(b) * flip);
      push[1] += k.hang * per * (Math.sin(a) * Math.sin(b) + Math.cos(a) * Math.cos(b) * flip - 1);
    }
    for (let i = 0; i < steps; i++) {
      s.v = s.v.map((v, j) => (v + ((rest[j] - s.p[j]) * k.strength + push[j]) * h) * keep);
      s.p = s.p.map((v, j) => v + s.v[j] * h);
      const d = dist(o, s.p) || 1, u = [(s.p[0] - o[0]) / d, (s.p[1] - o[1]) / d], out = s.v[0] * u[0] + s.v[1] * u[1];
      s.p = [o[0] + u[0] * L, o[1] + u[1] * L];
      s.v = [s.v[0] - u[0] * out, s.v[1] - u[1] * out];
    }
    const bent = wrap(angle(o, s.p) - dirOf(m)); // 한계에 가까워질수록 덜 휜다. 딱 멈추면 부딪힌 것처럼 보인다
    place(n, spun(m, (k.limit ? k.limit * Math.tanh(bent / k.limit) : bent) * pose.physics[k.name].mix[0]));
  }
  return { world };
}
const setupWorld = data => solve(data, samplePose(data, null, 0), { bare: true }).world;

// ── 어태치먼트 ──
// 이미지 조각과 메시는 같은 구조다. uvs가 없으면 네 모서리짜리 사각형.
// 경로(path), 클리핑(clip), 판정 영역(box)도 같은 구조인데 이미지 대신 자기 크기 w, h를 갖는다.
// 정점 위치는 저장하지 않는다: uv를 이미지 크기와 어태치먼트 변환에 통과시킨 값이 셋업 위치.
const QUAD = { uvs: [0, 1, 1, 1, 1, 0, 0, 0], tris: [0, 1, 2, 0, 2, 3] };
// 다른 스킨의 항목은 바뀐 값(주로 image)만 갖고, 나머지 모양과 가중치는 기본 스킨에서 물려받는다.
function attachment(data, skin, slot, att) {
  const own = data.skins[skin]?.[slot]?.[att], base = data.skins.default[slot]?.[att];
  return own && base && own !== base ? { ...base, ...own } : own || base || null;
}

const sizeOf = (data, att) => att.image ? data.images[att.image] : att;
function bindVerts(data, att) {
  const uv = att.uvs || QUAD.uvs, im = sizeOf(data, att), m = mat(att), out = new Array(uv.length);
  for (let i = 0; i < uv.length; i += 2) {
    const p = apply(m, (uv[i] - .5) * im.w, (.5 - uv[i + 1]) * im.h);
    out[i] = p[0]; out[i + 1] = p[1];
  }
  return out;
}
// 정점 번호 → 슬롯 본 공간에서 월드로 가는 행렬
function skinner(setup, world, slot, att) {
  const base = world[slot.bone];
  if (!att.weights) return () => base;
  const names = Object.keys(att.weights);
  const ms = names.map(n => mul(mul(world[n], inv(setup[n])), setup[slot.bone]));
  return i => {
    const out = [0, 0, 0, 0, 0, 0];
    for (let b = 0; b < names.length; b++) {
      const w = att.weights[names[b]][i];
      if (w) for (let j = 0; j < 6; j++) out[j] += ms[b][j] * w;
    }
    return out;
  };
}
// 정점의 월드 위치. 메시의 변형 → 본 → 격자 순서로 옮긴다. pose를 안 주면 변형도 격자도 없는 모습이다
function worldVerts(data, setup, world, slot, att, pose) {
  const v = bindVerts(data, att), at = skinner(setup, world, slot, att), own = pose?.deform[slot.name];
  const d = own && own.length === v.length ? own : null;
  for (let i = 0; i < v.length; i += 2) {
    const p = apply(at(i / 2), v[i] + (d ? d[i] : 0), v[i + 1] + (d ? d[i + 1] : 0));
    v[i] = p[0]; v[i + 1] = p[1];
  }
  if (pose) for (const c of chain(data, pose)) {
    if (!c.on || c.l.slots.length && !c.l.slots.includes(slot.name)) continue;
    const w = att.weights && Object.keys(att.weights).filter(n => c.below.has(n)).map(n => att.weights[n]);
    if (w ? w.length : c.below.has(slot.bone)) warp(c, world, v, w && (i => w.reduce((n, k) => n + k[i], 0)));
  }
  return v;
}

// ── 격자 ──
// 본에 달린 네모에 가로 cols개, 세로 rows개의 점을 놓고, 점을 옮기면 그 본과 아래 본을 따라가는 그림이 같이 휜다(Live2D의 워프 디포머). slots가 있으면 그 그림만 휜다.
// points는 점마다 옮긴 거리 [dx, dy]이고 왼쪽 위 점부터 오른쪽으로 적는다. 점 사이는 이웃한 점들로 손잡이를 정한 3차 베지어 곡면이라서 그림이 점을 정확히 따라온다. 네모 밖은 가장 가까운 가장자리만큼 옮긴다.
// 안쪽 본의 격자부터 건다. 여러 본에 나눠 묶인 정점은 격자 아래에 있는 본의 가중치만큼만 휜다. 본 자체는 옮기지 않는다.
const gridMat = l => mat({ x: l.x, y: l.y, rot: l.rot, sx: 1, sy: 1 });
const chains = new WeakMap(); // 포즈 → 격자들. 그림마다 다시 찾지 않게 둔다
function chain(data, pose) {
  let list = chains.get(pose);
  if (!list) {
    const at = Object.fromEntries(data.bones.map((b, i) => [b.name, i]));
    chains.set(pose, list = [...data.lattices].sort((a, b) => at[b.bone] - at[a.bone]).map(l => {
      const points = pose.lattices[l.name].points, on = points.some(v => v), below = new Set([l.bone]);
      if (on) for (const b of data.bones) if (below.has(b.parent)) below.add(b.name);
      return { l, points, on, below };
    }));
  }
  return list;
}
// 칸 안의 자리 u(0~1) → 둘레 네 점의 비율. 가장자리 칸의 바깥 점은 안쪽 세 점을 지나는 포물선 위에 있다고 본다(점이 둘뿐이면 직선)
function cubic(w, u, i, n) {
  const q = u * u, c = q * u, far = n > 2 ? 3 : 2, more = n > 2 ? 1 : 0;
  w[0] = (2 * q - u - c) / 2; w[1] = (2 - 5 * q + 3 * c) / 2; w[2] = (u + 4 * q - 3 * c) / 2; w[3] = (c - q) / 2;
  if (i === 0) { const k = w[0]; w[0] = 0; w[1] += far * k; w[2] -= (far - 1 + more) * k; w[3] += more * k; }
  if (i === n - 2) { const k = w[3]; w[3] = 0; w[2] += far * k; w[1] -= (far - 1 + more) * k; w[0] += more * k; }
}
const WX = new Float64Array(4), WY = new Float64Array(4);
// 격자 공간의 (x, y)가 옮겨 가는 거리
function bend({ cols, rows, w, h }, points, x, y) {
  const u = clamp(x / w + .5, 0, 1) * (cols - 1), v = clamp(.5 - y / h, 0, 1) * (rows - 1), i = Math.min(cols - 2, Math.floor(u)), j = Math.min(rows - 2, Math.floor(v));
  let dx = 0, dy = 0;
  cubic(WX, u - i, i, cols); cubic(WY, v - j, j, rows);
  for (let r = 0; r < 4; r++) if (WY[r]) for (let c = 0; c < 4; c++) if (WX[c]) {
    const k = ((j + r - 1) * cols + i + c - 1) * 2, s = WX[c] * WY[r];
    dx += points[k] * s; dy += points[k + 1] * s;
  }
  return [dx, dy];
}
// 월드의 점들 v를 격자 하나만큼 휜다. share(정점 번호)는 휘는 비율이고, 없으면 모두 1
function warp({ l, points }, world, v, share) {
  const m = mul(world[l.bone], gridMat(l)), to = inv(m);
  for (let i = 0; i < v.length; i += 2) {
    const k = share ? share(i / 2) : 1;
    if (!k) continue;
    const p = apply(to, v[i], v[i + 1]), d = bend(l, points, p[0], p[1]);
    v[i] += (m[0] * d[0] + m[2] * d[1]) * k; v[i + 1] += (m[1] * d[0] + m[3] * d[1]) * k;
  }
}
// 격자 점들의 원래 자리(격자 공간)
const gridRest = l => Array.from({ length: l.cols * l.rows }, (_, i) => [(i % l.cols / (l.cols - 1) - .5) * l.w, (.5 - Math.floor(i / l.cols) / (l.rows - 1)) * l.h]).flat();
// 격자 공간의 자리들(안 주면 격자 점들)이 휜 뒤의 월드 위치. 바깥쪽 격자가 휘는 것까지 들어 있다
function gridVerts(data, world, l, pose, spots = gridRest(l)) {
  const list = chain(data, pose), at = list.findIndex(c => c.l === l), m = mul(world[l.bone], gridMat(l)), v = [...spots];
  for (let i = 0; i < v.length; i += 2) { const d = bend(l, list[at].points, v[i], v[i + 1]); [v[i], v[i + 1]] = apply(m, v[i] + d[0], v[i + 1] + d[1]); }
  for (const c of list.slice(at + 1)) if (c.on && c.below.has(l.bone) && (!c.l.slots.length || l.slots.some(n => c.l.slots.includes(n)))) warp(c, world, v);
  return v;
}

// 점이 다각형 [x0, y0, x1, y1, …] 안에 있는지
function inside(xy, x, y) {
  let on = false;
  for (let i = 0, j = xy.length - 2; i < xy.length; j = i, i += 2)
    if (xy[i + 1] > y !== xy[j + 1] > y && x < (xy[j] - xy[i]) * (y - xy[i + 1]) / (xy[j + 1] - xy[i + 1]) + xy[i]) on = !on;
  return on;
}

// ── 재생 ──
// 트랙 0이 몸 전체의 자세를 정하고, 1번부터는 자기 키가 있는 값만 차례로 그 위에 겹친다.
class Player {
  constructor(data) {
    this.data = upgrade(data);
    this.skin = 'default';
    this.setup = setupWorld(data);
    this.tracks = [];
    this.phys = {};
    this.clock = 0;
    this.held = {};
    this.onevent = null;
    this.update(0);
  }
  get entry() { return this.tracks[0] || null; }
  // name이 null이면 그 트랙을 비운다
  play(name, fade = 0, loop = true, track = 0) {
    const anim = name == null ? {} : this.data.anims[name];
    if (!anim) throw new Error(`애니메이션 '${name}'이(가) 없습니다`);
    return this.tracks[track] = { anim, loop, t: 0, dur: duration(anim), from: fade > 0 ? this.tracks[track] : null, fade, age: 0, seen: -1, speed: 1, alpha: 1, add: false };
  }
  // 파라미터를 코드에서 정한다(마우스 따라보기, 마이크 입 모양). weight는 동작이 정한 값 대신 이 값을 쓰는 비율이고, value가 null이면 놓아 준다
  set(name, value, weight = 1) {
    if (!this.data.params.some(p => p.name === name)) throw new Error(`파라미터 '${name}'이(가) 없습니다`);
    if (value == null) delete this.held[name]; else this.held[name] = [value, weight];
  }
  update(dt) {
    const step = e => {
      e.t += dt * e.speed; e.age += dt;
      if (e.from && e.age >= e.fade) e.from = null;
      if (e.from) step(e.from);
    };
    const base = e => {
      const pose = samplePose(this.data, e.anim, this.timeOf(e));
      return e.from ? mixPose(base(e.from), pose, e.age / e.fade) : pose;
    };
    // left(값): 이 트랙이 아직 차지하는 비율. 사라지는 쪽과 나타나는 쪽이 같은 값을 움직이면 둘의 합이 1이 되게 나눈다.
    const lay = (e, left) => {
      const k = e.fade > 0 ? Math.min(1, e.age / e.fade) : 1;
      if (e.from) lay(e.from, (...p) => left(...p) * (1 - k) / (has(e.anim, ...p) && !e.add ? 1 - left(...p) * k * e.alpha : 1));
      overlay(this.data, this.pose, e.anim, this.timeOf(e), (...p) => left(...p) * k * e.alpha, e.add);
    };
    for (const e of this.tracks) if (e) step(e);
    this.clock += dt;
    this.pose = this.entry ? base(this.entry) : samplePose(this.data, null, 0);
    for (const e of this.tracks.slice(1)) if (e) lay(e, () => 1);
    for (const n in this.held) { const p = this.pose.params[n], [v, w] = this.held[n]; p.value = [lerp(p.value[0], v, w)]; }
    const on = new Set(this.tracks.map(e => e?.anim));
    applyParams(this.data, this.pose, n => on.has(this.data.anims[n]));
    this.world = solve(this.data, this.pose, { skin: this.skin, phys: this.phys, dt, air: this.entry?.loop && this.entry.dur ? [this.time, this.entry.dur] : [this.clock, 0] }).world;
    for (const e of this.tracks) if (e) this.fire(e);
  }
  // 지난번 이후로 지나간 이벤트를 시간 순서대로 알린다. 사라지는 중인 이전 애니메이션은 알리지 않는다.
  fire(e) {
    const from = e.seen, hit = [];
    e.seen = e.t;
    if (!this.onevent) return;
    for (const name in e.anim.events || {}) for (const k of e.anim.events[name].fire || [])
      for (let n = e.loop && e.dur ? Math.max(0, Math.floor(from / e.dur)) : 0; ; n++) {
        const t = n * e.dur + k.t;
        if (t > e.t) break;
        if (t > from) hit.push({ t, n, name, text: k.v });
        if (!e.loop || !e.dur) break;
      }
    for (const h of hit.sort((a, b) => a.t - b.t || a.n - b.n)) this.onevent(h.name, h.text);
  }
  // 게임에서 캐릭터 자체를 옮긴 거리. 흔들리는 본의 끝이 그만큼 뒤처진다.
  move(dx, dy) {
    for (const k of this.data.physics) for (const n of k.bones) {
      const s = this.phys[n];
      if (s) for (const v of [s.p, s.rest]) { v[0] -= dx; v[1] -= dy; } // 다음 update가 관성과 끌림으로 푼다
    }
  }
  timeOf(e) { return !e || !e.dur ? 0 : e.loop ? (e.t % e.dur + e.dur) % e.dur : clamp(e.t, 0, e.dur); }
  get time() { return this.timeOf(this.entry); }
  at(bone) {
    const m = this.world[bone];
    if (!m) throw new Error(`본 '${bone}'이(가) 없습니다`);
    return { x: m[4], y: m[5], rot: dirOf(m) };
  }
  // 지금 켜져 있는 판정 영역. 앞에 있는 것부터 {slot, name, xy}
  boxes() {
    return drawOrder(this.data, this.pose).flatMap(s => {
      const name = this.pose.slots[s.name].att, att = attachment(this.data, this.skin, s.name, name);
      return att?.box ? [{ slot: s.name, name, xy: worldVerts(this.data, this.setup, this.world, s, att, this.pose).slice(0, att.hull * 2) }] : [];
    }).reverse();
  }
  hit(x, y) { return this.boxes().filter(b => inside(b.xy, x, y)).map(b => b.slot); }
}

// 뒤에서 앞으로 그릴 슬롯 목록
function drawOrder(data, pose) {
  if (!pose.order) return data.slots;
  const by = Object.fromEntries(data.slots.map(s => [s.name, s]));
  return pose.order.map(n => by[n]);
}

// ── WebGL ──
// 화면 중앙에 월드 (x, y)를 두는 카메라
const camera = (canvas, x, y, zoom) => {
  const a = 2 * zoom / canvas.width, d = 2 * zoom / canvas.height;
  return [a, 0, 0, d, -x * a, -y * d];
};
// img.decode()는 탭이 가려져 있으면 끝나지 않아서 onload를 쓴다
const loadImage = src => new Promise((ok, no) => {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => ok(img);
  img.onerror = () => no(new Error('이미지를 읽을 수 없습니다. 파일이 깨졌는지 확인해 주세요'));
  img.src = src;
});
class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    const opts = { premultipliedAlpha: true, stencil: true };
    this.gl = canvas.getContext('webgl2', opts) || canvas.getContext('webgl', opts);
    if (!this.gl) throw new Error('이 브라우저에서 WebGL을 쓸 수 없습니다');
    this.sources = {};
    this.init();
    canvas.addEventListener('webglcontextlost', e => e.preventDefault());
    canvas.addEventListener('webglcontextrestored', () => {
      this.init();
      for (const k in this.sources) this.setTexture(k, this.sources[k]);
      this.onrestore?.();
    });
  }
  init() {
    const gl = this.gl, prog = gl.createProgram();
    const add = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(prog, s); };
    add(gl.VERTEX_SHADER, `attribute vec2 p; attribute vec2 t; attribute vec4 c; uniform vec3 X; uniform vec3 Y;
      varying vec2 uv; varying vec4 col;
      void main(){ uv = t; col = c; gl_Position = vec4(dot(X, vec3(p, 1.)), dot(Y, vec3(p, 1.)), 0., 1.); }`);
    // H는 오버레이에서만 .5: 투명한 곳이 '바꾸지 않음'인 회색이 된다
    add(gl.FRAGMENT_SHADER, `precision mediump float; varying vec2 uv; varying vec4 col; uniform sampler2D s; uniform float H;
      void main(){ vec4 c = texture2D(s, uv) * col; gl_FragColor = c + H * (1. - c.a); }`);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(prog));
    gl.useProgram(prog);
    this.X = gl.getUniformLocation(prog, 'X'); this.Y = gl.getUniformLocation(prog, 'Y'); this.H = gl.getUniformLocation(prog, 'H');
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    for (const [n, size, off] of [['p', 2, 0], ['t', 2, 8], ['c', 4, 16]]) {
      const l = gl.getAttribLocation(prog, n);
      gl.enableVertexAttribArray(l);
      gl.vertexAttribPointer(l, size, gl.FLOAT, false, 32, off);
    }
    gl.enable(gl.BLEND);
    this.tex = {};
    this.setTexture('@white', new ImageData(new Uint8ClampedArray([255, 255, 255, 255]), 1, 1));
  }
  setTexture(key, source) {
    const gl = this.gl;
    this.sources[key] = source;
    gl.bindTexture(gl.TEXTURE_2D, this.tex[key] ||= gl.createTexture());
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    if (!gl.TEXTURE_MAX_LEVEL) return; // WebGL 1은 크기가 2의 거듭제곱이 아닌 그림의 축소본을 만들지 못한다
    // 큰 그림을 줄여 그려도 선이 지글거리지 않게 한다. 아틀라스는 이웃 그림이 번지지 않는 단계까지만 쓴다.
    if (key[0] === '@') gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, 2);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  }
  async load(data, base = '') {
    await Promise.all(data.pages.map(async (p, i) => {
      this.setTexture('@' + i, await loadImage(base + p.file));
    }));
  }
  begin(view, bg = [0, 0, 0, 0]) {
    const gl = this.gl;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.disable(gl.STENCIL_TEST);
    gl.clearColor(...bg); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform3f(this.X, view[0], view[2], view[4]);
    gl.uniform3f(this.Y, view[1], view[3], view[5]);
  }
  // color(정점 번호) → [r,g,b,a]
  draw(key, xy, uv, tris, color, blend) {
    const gl = this.gl, n = xy.length / 2, buf = new Float32Array(n * 8);
    if (!this.tex[key] || !tris.length) return;
    for (let i = 0, j = 0; i < n; i++) {
      const c = color(i), a = c[3];
      buf[j++] = xy[i * 2]; buf[j++] = xy[i * 2 + 1]; buf[j++] = uv[i * 2]; buf[j++] = uv[i * 2 + 1];
      buf[j++] = c[0] * a; buf[j++] = c[1] * a; buf[j++] = c[2] * a; buf[j++] = a;
    }
    gl.uniform1f(this.H, blend === 'overlay' ? .5 : 0);
    // shortcut: 오버레이는 2*밑그림*색으로 근사한다. 어두운 쪽은 정확하고 밝은 쪽은 조금 더 밝다. 똑같아야 하면 화면을 읽는 셰이더로 바꾼다.
    if (blend === 'overlay') gl.blendFuncSeparate(gl.DST_COLOR, gl.SRC_COLOR, gl.ZERO, gl.ONE);
    else if (blend === 'add') gl.blendFunc(gl.ONE, gl.ONE);
    else if (blend === 'multiply') gl.blendFunc(gl.DST_COLOR, gl.ONE_MINUS_SRC_ALPHA);
    else if (blend === 'screen') gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_COLOR);
    else gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindTexture(gl.TEXTURE_2D, this.tex[key]);
    gl.bufferData(gl.ARRAY_BUFFER, buf, gl.STREAM_DRAW);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(tris), gl.STREAM_DRAW);
    gl.drawElements(gl.TRIANGLES, tris.length, gl.UNSIGNED_SHORT, 0);
  }
  drawSkeleton(data, setup, world, pose, skin) {
    let until = null; // 클리핑이 끝나는 슬롯
    for (const slot of drawOrder(data, pose)) {
      const s = pose.slots[slot.name], att = attachment(data, skin, slot.name, s.att);
      if (att?.clip) { this.clip(worldVerts(data, setup, world, slot, att, pose), att); until = att.end; }
      else if (att?.image && s.color[3] > 0) this.drawAttachment(data, setup, world, pose, slot, att);
      if (until === slot.name) { this.gl.disable(this.gl.STENCIL_TEST); until = null; }
    }
    this.gl.disable(this.gl.STENCIL_TEST);
  }
  // 이 모양 안쪽에만 그려지게 한다
  clip(xy, att) {
    const gl = this.gl;
    gl.enable(gl.STENCIL_TEST);
    gl.clear(gl.STENCIL_BUFFER_BIT);
    gl.colorMask(false, false, false, false);
    gl.stencilFunc(gl.ALWAYS, 1, 255); gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
    this.draw('@white', xy, att.uvs, att.tris, () => [1, 1, 1, 1], 'normal');
    gl.colorMask(true, true, true, true);
    gl.stencilFunc(gl.EQUAL, 1, 255); gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
  }
  drawAttachment(data, setup, world, pose, slot, att) {
    const s = pose.slots[slot.name], im = data.images[att.image], xy = worldVerts(data, setup, world, slot, att, pose);
    let uv = att.uvs || QUAD.uvs, key = att.image;
    if (im.page != null) {
      const pg = data.pages[im.page];
      uv = uv.map((v, i) => i & 1 ? (im.y + v * im.h) / pg.h : (im.x + v * im.w) / pg.w);
      key = '@' + im.page;
    }
    this.draw(key, xy, uv, att.tris || QUAD.tris, () => s.color, slot.blend);
  }
  drawPlayer(p) { this.drawSkeleton(p.data, p.setup, p.world, p.pose, p.skin); }
}

// ── 파일 ──
// 예전 버전 파일을 지금 구조로 맞춘다
function upgrade(d) {
  if (d?.version === 1) {
    for (const k of d.ik || []) if (!Array.isArray(k.mix)) k.mix = [k.mix];
    Object.assign(d, { version: 2, transform: [], path: [], physics: [] });
  }
  if (d?.version === 2) Object.assign(d, { version: 3, params: [], corners: [] });
  if (d?.version === 3) { d.lattices ||= []; d.controls ||= []; for (const k of d.physics || []) for (const p of ['drag', 'hang', 'gust', 'limit']) k[p] ??= 0; }
  return d;
}
// 깨진 파일을 열어서 작업 중인 내용을 망치지 않도록 먼저 확인한다
function validate(d) {
  const need = (ok, msg) => { if (!ok) throw new Error(msg); };
  need(d && [1, 2, 3].includes(d.version), '이 에디터의 파일이 아니거나 버전이 다릅니다');
  need([d.bones, d.slots, d.ik].every(Array.isArray) && d.skins?.default && d.anims && d.images, '필수 항목이 빠져 있습니다');
  upgrade(d);
  const names = { bones: new Set(), slots: new Set(), draw: new Set(['all']) };
  for (const b of d.bones) {
    need(typeof b.name === 'string' && !names.bones.has(b.name), `본 이름이 겹칩니다: ${b.name}`);
    need(!b.parent || names.bones.has(b.parent), `본 '${b.name}'의 부모가 없거나 순서가 잘못됐습니다`);
    need([b.x, b.y, b.rot, b.sx, b.sy, b.len, b.shx || 0, b.shy || 0].every(Number.isFinite), `본 '${b.name}'의 값이 숫자가 아닙니다`);
    names.bones.add(b.name);
  }
  for (const s of d.slots) {
    need(names.bones.has(s.bone) && !names.slots.has(s.name), `슬롯 '${s.name}'이(가) 잘못됐습니다`);
    need(Array.isArray(s.color) && s.color.length === 4, `슬롯 '${s.name}'의 색이 잘못됐습니다`);
    names.slots.add(s.name);
  }
  const size = { ik: { mix: 1 }, transform: { mix: 3 }, path: { position: 1, spacing: 1, mix: 2 }, physics: { mix: 1 }, params: { value: 1 } };
  for (const g in size) {
    need(Array.isArray(d[g]), '필수 항목이 빠져 있습니다');
    names[g] = new Set();
    for (const k of d[g]) {
      if (g !== 'params') need(k.bones?.length && k.bones.every(b => names.bones.has(b)), `제약 '${k.name}'의 본이 없습니다`);
      need(g === 'path' ? names.slots.has(k.slot) : g === 'physics' || g === 'params' || names.bones.has(k.target), `제약 '${k.name}'의 대상이 없습니다`);
      need(CHANNELS[g].every(p => k[p]?.length === size[g][p] && k[p].every(Number.isFinite)), `${g === 'params' ? '파라미터' : '제약'} '${k.name}'의 값이 잘못됐습니다`);
      need(g !== 'physics' || [k.inertia, k.strength, k.damping, k.gravity, k.wind, k.drag, k.hang, k.gust, k.limit].every(Number.isFinite), `제약 '${k.name}'의 값이 잘못됐습니다`);
      names[g].add(k.name);
    }
  }
  need([d.corners, d.lattices, d.controls].every(Array.isArray), '필수 항목이 빠져 있습니다');
  names.lattices = new Set();
  for (const l of d.lattices) {
    need(typeof l.name === 'string' && !names.lattices.has(l.name) && names.bones.has(l.bone) && Array.isArray(l.slots) && l.slots.every(n => names.slots.has(n)), `격자 '${l.name}'의 본이나 슬롯이 없습니다`);
    need([l.x, l.y, l.rot, l.w, l.h].every(Number.isFinite) && l.w > 0 && l.h > 0 && [l.cols, l.rows].every(n => Number.isInteger(n) && n > 1) && l.points?.length === l.cols * l.rows * 2 && l.points.every(Number.isFinite), `격자 '${l.name}'의 값이 잘못됐습니다`);
    names.lattices.add(l.name);
  }
  for (const c of d.controls) need(typeof c.name === 'string' && names.bones.has(c.bone) && [c.x, c.y, c.size].every(Number.isFinite) && c.size > 0 && c.params?.length === 2 && c.params.some(Boolean) && c.params.every(n => n === null || names.params.has(n)), `컨트롤러 '${c.name}'의 값이 잘못됐습니다`);
  for (const p of d.params) need(p.min <= p.value[0] && p.value[0] <= p.max && p.min < p.max, `파라미터 '${p.name}'의 범위가 잘못됐습니다`);
  for (const c of d.corners) need(Object.keys(c.at || {}).length > 1 && Object.entries(c.at).every(([n, v]) => d.params.some(p => p.name === n && p.min <= v && v <= p.max && v !== p.value[0])), `대각선 보정 '${c.anim}'의 값이 잘못됐습니다`);
  for (const { anim } of [...d.params, ...d.corners]) need(d.anims[anim] && !Object.keys(d.anims[anim].params || {}).length, `파라미터의 모양 '${anim}'이(가) 없거나, 다른 파라미터를 움직입니다`);
  for (const sk in d.skins) for (const s in d.skins[sk]) for (const a in d.skins[sk][s]) {
    const at = attachment(d, sk, s, a), n = at.uvs ? at.uvs.length / 2 : 4;
    if (at.clip || at.path || at.box) need(n >= (at.path ? 2 : 3) && at.w > 0 && at.h > 0 && (!at.end || names.slots.has(at.end)), `'${a}'의 모양이 잘못됐습니다`);
    else need(d.images[at.image], `어태치먼트 '${a}'의 이미지 '${at.image}'이(가) 없습니다`);
    need([at.x, at.y, at.rot, at.sx, at.sy, at.shx || 0, at.shy || 0].every(Number.isFinite), `어태치먼트 '${a}'의 값이 숫자가 아닙니다`);
    need((at.tris || []).every(i => i < n), `메시 '${a}'의 삼각형이 잘못됐습니다`);
    need((at.lines || []).every(l => l.length === 2 && l[0] !== l[1] && l.every(i => Number.isInteger(i) && i >= 0 && i < n)), `메시 '${a}'의 선이 잘못됐습니다`);
    for (const b in at.weights || {}) need(names.bones.has(b) && at.weights[b].length === n, `메시 '${a}'의 가중치가 잘못됐습니다`);
  }
  names.deform = names.slots;
  for (const a in d.anims) for (const tr of tracks(d.anims[a])) {
    need(tr.group === 'events' || names[tr.group].has(tr.name), `애니메이션 '${a}'이(가) 없는 대상 '${tr.name}'을(를) 움직입니다`);
    need(Array.isArray(tr.keys) && tr.keys.every((k, i) => Number.isFinite(k.t) && (!i || k.t > tr.keys[i - 1].t)),
      `애니메이션 '${a}'의 키 순서가 잘못됐습니다`);
    if (tr.group === 'lattices') need(tr.keys.every(k => k.v.length === d.lattices.find(l => l.name === tr.name).points.length), `애니메이션 '${a}'의 격자 '${tr.name}' 키가 점의 수와 맞지 않습니다`);
    if (tr.group === 'draw') need(tr.keys.every(k => k.v.length === d.slots.length && new Set(k.v).size === d.slots.length && k.v.every(n => names.slots.has(n))),
      `애니메이션 '${a}'의 그리는 순서가 슬롯과 맞지 않습니다`);
  }
  return d;
}

return { RAD, IDENT, QUAD, STEPS, CHANNELS, parts, frame, join, split, inside, overlay, sizeOf, spline, along, drawOrder, upgrade, wrap, lerp, clamp, mat, mul, inv, det, apply, dist, ease, sample, tracks, duration, samplePose, mixPose, shapeTime, applyParams,
  solve, setupWorld, attachment, bindVerts, skinner, worldVerts, gridMat, gridRest, gridVerts, bend, Player, Renderer, camera, loadImage, validate };
});
