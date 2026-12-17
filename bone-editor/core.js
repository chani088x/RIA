/* 문서 편집과 파일 형식. 화면 없이도 돌아가서 에디터, 명령줄(cli.js), MCP(mcp.js)가 같이 쓴다. */
(function (root, make) {
  if (typeof module === 'object') module.exports = make(require('./runtime.js'), require('./geom.js')); else root.Core = make(root.Bone2D, root.Geom);
})(this, function (Bone2D, Geom) {
'use strict';
const { IDENT, RAD, frame, mat, mul, inv, det, apply, wrap, clamp, parts, split, samplePose, solve, setupWorld, attachment, bindVerts, worldVerts, sizeOf, drawOrder, tracks, duration, sample, gridMat, gridRest, bend, CHANNELS } = Bone2D;
const FPS = 30;
const CONS = Object.keys(CHANNELS).filter(g => !['params', 'lattices'].includes(g)); // 제약 종류: ik, transform(본 따라가기), path(경로), physics(흔들림)
const blank = () => ({ version: 3, bones: [], slots: [], ik: [], transform: [], path: [], physics: [], params: [], corners: [], lattices: [], controls: [], skins: { default: {} }, anims: {}, images: {} });
const round5 = (k, v) => typeof v === 'number' ? Math.round(v * 1e5) / 1e5 : v;
const CURVES = { 선형: null, 계단: 'step', 부드럽게: [.42, 0, .58, 1], 가속: [.42, 0, 1, 1], 감속: [0, 0, .58, 1], 튕김: [.34, 1.56, .64, 1] };
function uniq(base, taken) {
  let n = base;
  for (let i = 2; taken.includes(n); i++) n = `${base}-${i}`;
  return n;
}
const fail = msg => { throw new Error(msg); };
const orderKeys = a => a.draw?.all?.order || [];
const rekey = (o, a, b) => { if (!o || !(a in o)) return; const e = Object.entries(o); for (const [k] of e) delete o[k]; for (const [k, v] of e) o[k === a ? b : k] = v; };
// 행렬 m이 되도록 본이나 어태치먼트의 값을 바꾼다
function settle(o, m) {
  const { shx, shy, ...p } = parts(m);
  Object.assign(o, p);
  delete o.shx;
  if (shy) o.shy = shy; else delete o.shy;
}

// 스킨의 그림은 바꾼 값만 갖고 나머지는 기본 스킨을 따른다. 위치를 바꾸기 전에 빠진 값을 채워야 계산이 된다.
const PLACE = ['x', 'y', 'rot', 'sx', 'sy', 'shx', 'shy'];
const fill = (a, base) => { for (const k of PLACE) a[k] ??= base?.[k] ?? { sx: 1, sy: 1 }[k] ?? 0; };
// 그림의 불투명한 곳을 긴 쪽 200칸으로 줄인 표. alphaAt(i)는 i번째 픽셀의 알파
function maskOf(w, h, alphaAt) {
  const k = Math.min(1, 200 / Math.max(w, h)), W = Math.max(1, Math.round(w * k)), H = Math.max(1, Math.round(h * k)), on = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) on[y * W + x] = alphaAt(Math.floor((y + .5) * h / H) * w + Math.floor((x + .5) * w / W)) > 100;
  return { w: W, h: H, on };
}
// 불투명한 곳 중에서 메시 밖에 있어 보이지 않는 비율
function outside({ uvs, tris }, { w, h, on }) {
  const left = on.slice();
  for (let i = 0; i < tris.length; i += 3) {
    const [ax, ay, bx, by, cx, cy] = [0, 1, 2].flatMap(k => [uvs[tris[i + k] * 2] * w - .5, uvs[tris[i + k] * 2 + 1] * h - .5]), area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (!area) continue;
    for (let y = Math.max(0, Math.floor(Math.min(ay, by, cy))); y <= Math.min(h - 1, Math.ceil(Math.max(ay, by, cy))); y++) for (let x = Math.max(0, Math.floor(Math.min(ax, bx, cx))); x <= Math.min(w - 1, Math.ceil(Math.max(ax, bx, cx))); x++) {
      const p = ((bx - x) * (cy - y) - (by - y) * (cx - x)) / area, q = ((cx - x) * (ay - y) - (cy - y) * (ax - x)) / area;
      if (p > -.1 && q > -.1 && p + q < 1.1) left[y * w + x] = 0;
    }
  }
  const sum = a => a.reduce((n, v) => n + v, 0);
  return sum(left) / (sum(on) || 1);
}

// PSD의 합성 모드 → 실행기의 합성 모드. ROUGH에 있는 것은 비슷하게만 보인다.
const BLENDS = { 'mul ': 'multiply', scrn: 'screen', lddg: 'add', over: 'overlay', sLit: 'overlay', hLit: 'overlay', idiv: 'multiply', lbrn: 'multiply', dark: 'multiply', 'div ': 'add', lite: 'screen' };
const exact = blend => ['norm', 'mul ', 'scrn', 'lddg', 'over', 'pass'].includes(blend);

// 이름에서 왼쪽과 오른쪽을 바꾼 것들. '왼팔' → '오른팔', 'arm_L' → 'arm_R'
const SIDES = [['왼', '오른'], ['좌', '우'], ['left', 'right'], ['Left', 'Right'], ['LEFT', 'RIGHT']];
function flips(name) {
  const out = [];
  for (const pair of SIDES) for (const [a, b] of [pair, [...pair].reverse()]) if (name.includes(a)) out.push(name.replace(a, b));
  const letter = name.replace(/(^|[ _.-])([lrLR])(?=$|[ _.\-\d])/, (_, p, c) => p + { l: 'r', r: 'l', L: 'R', R: 'L' }[c]);
  return letter === name ? out : [...out, letter];
}

// 메시를 바꾸면서 사라지거나 달라진 것을 알리는 글
function meshNote(list) {
  const lost = list.reduce((n, r) => n + r.lost, 0), again = list.filter(r => r.bound).length, cut = list.filter(r => r.bound === false).length;
  return [lost && `정점이 달라져서 변형 키 ${lost}개를 지웠습니다`, again && `본에 연결돼 있던 그림 ${again}개는 같은 본들에 자동으로 다시 연결했습니다. 손으로 칠한 가중치는 다시 칠해야 합니다`, cut && `그림 ${cut}개는 본 연결도 없어졌습니다`].filter(Boolean).join('. ');
}

// 외곽선 메시의 정점 간격. 큰 그림에 촘촘한 간격을 쓰면 정점이 수만 개가 된다.
const leastGap = im => Math.max(4, Math.ceil(Math.max(im.w, im.h) / 60));
const autoGap = im => Math.max(leastGap(im), 25, Math.round(Math.max(im.w, im.h) / 20));

// ── 편집 ── D()는 지금 문서를 돌려준다. 할 수 없는 일이면 문서를 건드리기 전에 이유를 throw한다.
function edit(D) {
  const bone = n => D().bones.find(b => b.name === n);
  const slot = n => D().slots.find(s => s.name === n);
  const con = (type, n) => D()[type].find(k => k.name === n);
  const anims = () => Object.values(D().anims);
  const namesOf = type => type === 'anim' ? Object.keys(D().anims) : type === 'skin' ? Object.keys(D().skins)
    : type === 'event' ? [...new Set(anims().flatMap(a => Object.keys(a.events || {})))]
    : D()[{ bone: 'bones', slot: 'slots', param: 'params', lattice: 'lattices', control: 'controls' }[type] || type].map(o => o.name);
  function* eachAtt() { for (const sk of Object.values(D().skins)) for (const sl of Object.values(sk)) yield* Object.values(sl); }

  // ── 본 ──
  function addBone(o) {
    const b = { name: uniq(o.base || 'bone', namesOf('bone')), parent: o.parent ?? null, x: o.x || 0, y: o.y || 0, rot: o.rot || 0, sx: 1, sy: 1, len: o.len || 0 };
    D().bones.push(b);
    return b;
  }
  function descendants(name) {
    const set = new Set([name]);
    for (const b of D().bones) if (set.has(b.parent)) set.add(b.name); // 부모가 항상 앞에 있다
    return set;
  }
  function unbind(att, name) {
    if (!att.weights?.[name]) return;
    const n = att.weights[name].length;
    delete att.weights[name];
    if (!Object.keys(att.weights).length) delete att.weights;
    else for (let i = 0; i < n; i++) Geom.normalize(att.weights, i);
  }
  function remove(type, name) {
    const d = D();
    if (type === 'bone') {
      const gone = descendants(name);
      for (const s of d.slots.filter(s => gone.has(s.bone))) remove('slot', s.name);
      for (const l of d.lattices.filter(l => gone.has(l.bone))) remove('lattice', l.name);
      d.controls = d.controls.filter(c => !gone.has(c.bone));
      d.bones = d.bones.filter(b => !gone.has(b.name));
      pruneCons();
      for (const n of gone) { for (const a of eachAtt()) unbind(a, n); for (const a of anims()) delete a.bones?.[n]; }
    } else if (type === 'slot') {
      const i = d.slots.findIndex(s => s.name === name);
      for (const sk of Object.values(d.skins)) {
        delete sk[name];
        // 여기까지 자르던 클리핑은 바로 뒤 슬롯까지로 줄인다. 끝을 비우면 앞에 있는 그림이 전부 잘린다. 자기 자신이 끝이면 아무것도 자르지 않는다.
        for (const s in sk) for (const a of Object.values(sk[s])) if (a.end === name) a.end = d.slots[Math.max(i - 1, d.slots.findIndex(o => o.name === s))].name;
      }
      for (const l of d.lattices.filter(l => l.slots.includes(name))) { l.slots = l.slots.filter(n => n !== name); if (!l.slots.length) remove('lattice', l.name); } // 목록이 비면 본에 달린 그림을 모두 휘게 된다
      d.slots.splice(i, 1);
      for (const a of anims()) { delete a.slots?.[name]; delete a.deform?.[name]; for (const k of orderKeys(a)) k.v = k.v.filter(n => n !== name); }
      pruneCons();
    } else if (type === 'event') { for (const a of anims()) delete a.events?.[name]; }
    else if (type === 'anim') {
      const p = d.params.find(p => p.anim === name);
      if (p) fail(`'${name}'은(는) 파라미터 '${p.name}'의 모양이라 지울 수 없습니다. 파라미터를 먼저 지워 주세요`);
      d.corners = d.corners.filter(c => c.anim !== name);
      delete d.anims[name];
    } else if (type === 'param') {
      for (const c of d.corners.filter(c => name in c.at)) remove('anim', c.anim); // 보정은 혼자서는 쓸모가 없다. 모양 애니메이션은 남긴다
      d.params = d.params.filter(p => p.name !== name);
      for (const c of d.controls) c.params = c.params.map(n => n === name ? null : n);
      d.controls = d.controls.filter(c => c.params.some(Boolean));
      for (const a of anims()) delete a.params?.[name];
    } else if (type === 'skin') { if (name === 'default') fail('기본 스킨은 지울 수 없습니다'); delete d.skins[name]; }
    else if (type === 'control') d.controls = d.controls.filter(c => c.name !== name);
    else if (type === 'lattice') { d.lattices = d.lattices.filter(l => l.name !== name); for (const a of anims()) delete a.lattices?.[name]; }
    else {
      d[type] = d[type].filter(k => k.name !== name);
      for (const a of anims()) delete a[type]?.[name];
    }
  }
  // 없어진 본이나 슬롯을 쓰던 제약을 정리한다
  function pruneCons() {
    for (const g of CONS) for (const k of [...D()[g]]) {
      const left = k.bones.filter(bone);
      if ((g === 'ik' ? left.length < k.bones.length : !left.length) || k.target && !bone(k.target) || k.slot && !slot(k.slot)) remove(g, k.name);
      else k.bones = left;
    }
  }
  function rename(type, old, raw) {
    const name = raw.trim(), d = D();
    if (name === old) return name;
    if (!name || name === '__proto__') fail('이름을 입력해 주세요');
    if (namesOf(type).includes(name)) fail(`'${name}'은(는) 이미 쓰는 이름입니다`);
    const swap = n => n === old ? name : n;
    if (type === 'bone') {
      for (const b of d.bones) { b.name = swap(b.name); b.parent = swap(b.parent); }
      for (const s of d.slots) s.bone = swap(s.bone);
      for (const g of CONS) for (const k of d[g]) { k.bones = k.bones.map(swap); if (k.target) k.target = swap(k.target); }
      for (const o of [...d.lattices, ...d.controls]) o.bone = swap(o.bone);
      for (const a of eachAtt()) rekey(a.weights, old, name);
      for (const a of anims()) rekey(a.bones, old, name);
    } else if (type === 'slot') {
      slot(old).name = name;
      for (const sk of Object.values(d.skins)) rekey(sk, old, name);
      for (const a of anims()) { rekey(a.slots, old, name); rekey(a.deform, old, name); for (const k of orderKeys(a)) k.v = k.v.map(swap); }
      for (const k of d.path) k.slot = swap(k.slot);
      for (const l of d.lattices) l.slots = l.slots.map(swap);
      for (const a of eachAtt()) if (a.end) a.end = swap(a.end);
    } else if (CONS.includes(type)) {
      con(type, old).name = name;
      for (const a of anims()) rekey(a[type], old, name);
    } else if (type === 'event') { for (const a of anims()) rekey(a.events, old, name); }
    else if (type === 'anim') { rekey(d.anims, old, name); for (const o of [...d.params, ...d.corners]) o.anim = swap(o.anim); }
    else if (type === 'param') {
      con('params', old).name = name;
      for (const a of anims()) rekey(a.params, old, name);
      for (const c of d.corners) rekey(c.at, old, name);
      for (const c of d.controls) c.params = c.params.map(swap);
    }
    else if (type === 'control') con('controls', old).name = name;
    else if (type === 'lattice') { con('lattices', old).name = name; for (const a of anims()) rekey(a.lattices, old, name); }
    else if (type === 'skin') { if (old === 'default') fail('기본 스킨의 이름은 바꿀 수 없습니다'); rekey(d.skins, old, name); }
    return name;
  }
  // 타깃이 자기가 움직이는 본 아래에 있으면 안 되고, 두 본 IK는 부모-자식이어야 한다
  const conOk = (g, k) => !(k.target && k.bones.some(b => descendants(b).has(k.target))) && !(g === 'ik' && k.bones[1] && bone(k.bones[1]).parent !== k.bones[0]);
  // 화면에서의 위치를 유지한 채 부모를 바꾼다. 더는 성립하지 않아 지운 제약의 이름들을 돌려준다.
  function reparent(name, parent) {
    if (parent && descendants(name).has(parent)) fail(`'${parent}'은(는) '${name}' 아래에 있는 본이라 부모가 될 수 없습니다`);
    const w = setupWorld(D()), b = bone(name);
    settle(b, split(parent ? w[parent] : IDENT, w[name], b));
    b.parent = parent || null;
    const out = [], visit = b => { if (out.includes(b)) return; if (b.parent) visit(bone(b.parent)); out.push(b); };
    D().bones.forEach(visit);
    D().bones = out;
    const gone = [];
    for (const g of CONS) for (const k of [...D()[g]]) {
      k.bones = D().bones.map(b => b.name).filter(n => k.bones.includes(n)); // 부모부터 풀어야 한다
      if (!conOk(g, k)) { remove(g, k.name); gone.push(k.name); }
    }
    return gone;
  }
  // 슬롯의 그림과 변형 키를 행렬 m만큼 옮긴다
  function carry(slotName, m) {
    const { default: main, ...others } = D().skins, base = main[slotName] || {}, mine = Object.values(others).flatMap(sk => Object.entries(sk[slotName] || {})).filter(([n, a]) => !base[n] || PLACE.some(k => a[k] !== undefined));
    for (const [n, a] of mine) fill(a, base[n]);
    for (const a of [...Object.values(base), ...mine.map(([, a]) => a)]) settle(a, mul(m, mat(a)));
    for (const [n, a] of mine) if (base[n]) for (const k of ['shx', 'shy']) a[k] ??= 0; // 비워 두면 기본 스킨의 기울기를 따른다
    for (const a of anims()) for (const keys of Object.values(a.deform?.[slotName] || {})) for (const k of keys)
      for (let i = 0; i < k.v.length; i += 2) { const [x, y] = [k.v[i], k.v[i + 1]]; k.v[i] = m[0] * x + m[2] * y; k.v[i + 1] = m[1] * x + m[3] * y; }
  }
  // 그림의 위치, 각도, 크기를 바꾼다. 지금 스킨의 그림이면 그 스킨에서만.
  function place(c, v) { if (c.own !== D().skins.default[c.slot.name]?.[c.name]) fill(c.own, c.att); Object.assign(c.own, v); }
  // change(b)로 본 하나만 바꾸고, 거기 달린 그림과 자식 본은 제자리에 둔다
  function alone(name, change) {
    const was = setupWorld(D());
    change(bone(name));
    const is = setupWorld(D())[name];
    for (const k of D().bones) if (k.parent === name) settle(k, split(is, was[k.name], k));
    for (const s of D().slots) if (s.bone === name) carry(s.name, mul(inv(is), was[name]));
    for (const l of D().lattices) if (l.bone === name) {
      const p = parts(mul(mul(inv(is), was[name]), gridMat(l))), k = [p.sx, Math.abs(p.sy)];
      Object.assign(l, { x: p.x, y: p.y, rot: p.rot, w: l.w * k[0], h: l.h * k[1] });
      for (const key of latticeKeys(l.name)) key.v = key.v.map((v, i) => v * k[i % 2]);
    }
  }
  // 본의 시작과 끝을 월드 좌표로 정한다
  function aim(b, from, to) {
    const p = b.parent ? setupWorld(D())[b.parent] : IDENT;
    [b.x, b.y] = apply(inv(p), ...from);
    if (!to) return;
    const f = inv(frame(p, b)), [x, y] = apply([f[0], f[1], f[2], f[3], 0, 0], to[0] - from[0], to[1] - from[1]);
    b.rot = Math.atan2(y, x) / RAD - (b.shx || 0) + (b.sx < 0 ? 180 : 0);
    b.len = Math.hypot(x, y) / Math.abs(b.sx || 1);
  }
  // 본과 그 아래를 좌우로 뒤집어 하나 더 만든다. 이름에 왼쪽/오른쪽이 있으면 바꾼다.
  function duplicateMirror(name) {
    const d = D(), w = setupWorld(d), axis = w[d.bones[0].name][4], M = [-1, 0, 0, 1, 2 * axis, 0], taken = namesOf('bone'), to = {};
    const list = d.bones.filter(b => descendants(name).has(b.name));
    for (const b of list) { const free = flips(b.name).find(n => !taken.includes(n)); if (flips(b.name).length && !free) fail(`'${flips(b.name)[0]}'이(가) 이미 있습니다`); to[b.name] = uniq(free || `${b.name} 반대`, taken); taken.push(to[b.name]); }
    const made = {};
    for (const b of list) {
      const up = to[b.parent] || (b.parent && flips(b.parent).find(bone)) || b.parent, m = mul(mul(M, w[b.name]), [1, 0, 0, -1, 0, 0]), c = { ...b, name: to[b.name], parent: up };
      settle(c, split(up ? made[up] || w[up] : IDENT, m, c));
      made[c.name] = m;
      d.bones.push(c);
    }
    return list.map(b => to[b.name]);
  }
  // 포즈를 좌우로 뒤집은 본 값. 셋업에서 달라진 만큼을 뒤집어 반대쪽 본에 준다.
  function mirrorPose(pose) {
    const d = D(), s = setupWorld(d), w = solve(d, pose, { bare: true }).world, axis = s[d.bones[0].name][4], M = [-1, 0, 0, 1, 2 * axis, 0], world = {}, out = {};
    for (const b of d.bones) {
      const from = flips(b.name).find(bone) || b.name;
      world[b.name] = mul(mul(mul(mul(M, w[from]), inv(s[from])), M), s[b.name]);
      const v = parts(split(b.parent ? world[b.parent] : IDENT, world[b.name], b)), shx = b.shx || 0;
      if (b.sx < 0) { v.sx *= -1; v.sy *= -1; v.rot += 180; } // 행렬을 나누면 sx가 늘 양수로 나온다. 셋업의 부호를 유지해야 키 사이에서 찌그러지지 않는다
      v.rot -= shx; v.shy += shx; v.shx = shx; // 셋업의 기울기를 유지해서 회전에 섞이지 않게 한다
      v.rot = b.rot + wrap(v.rot - b.rot);
      out[b.name] = v;
    }
    return out;
  }

  // ── 제약 ──
  function createIk(name, count) {
    const b = bone(name), chain = count === 2 ? [b.parent, name] : [name];
    if (!b.len) fail('길이가 있는 본에만 IK를 만들 수 있습니다');
    if (count === 2 && !bone(b.parent)?.len) fail('부모 본에도 길이가 있어야 두 본 IK를 만들 수 있습니다');
    if (D().ik.some(k => k.bones.some(n => chain.includes(n)))) fail('이미 IK가 움직이는 본입니다');
    const w = setupWorld(D()), tip = apply(w[name], b.len, 0), top = D().bones[0].name, root = chain.includes(top) ? null : top;
    const L = apply(inv(root ? w[root] : IDENT), ...tip), P = w[chain[0]], C = w[name];
    const side = (C[4] - P[4]) * (tip[1] - P[5]) - (C[5] - P[5]) * (tip[0] - P[4]); // 지금 꺾인 방향을 유지한다
    const up = bone(chain[0]).parent, flip = up && det(w[up]) < 0 ? -1 : 1;
    const t = addBone({ base: `${name}-target`, parent: root, x: L[0], y: L[1] });
    return addCon('ik', `${name}-ik`, { bones: chain, target: t.name, bend: (side < 0 ? 1 : -1) * flip, mix: [1] });
  }
  function addCon(type, base, o) {
    const k = { name: uniq(base, namesOf(type)), ...o };
    D()[type].push(k);
    return k;
  }
  function createFollow(name, target) {
    if (descendants(name).has(target)) fail(`'${target}'은(는) '${name}' 아래에 있어서 따라갈 수 없습니다`);
    return addCon('transform', `${name} 따라가기`, { bones: [name], target, mix: [1, 1, 1], local: false });
  }
  function createPhysics(name) {
    const bones = [...descendants(name)].filter(n => bone(n).len > 0 && !D().physics.some(k => k.bones.includes(n)));
    if (!bones.length) fail('흔들 수 있는 본이 없습니다. 길이가 있고 아직 흔들림이 없는 본이어야 합니다');
    const k = addCon('physics', `${name} 흔들림`, { bones, inertia: .3, strength: 120, damping: .25, gravity: 0, wind: 0, drag: 0, hang: .2, gust: 0, limit: 0, mix: [1] }), at = k => D().bones.findIndex(b => k.bones.includes(b.name));
    D().physics.sort((a, b) => at(a) - at(b)); // 위의 본부터 흔든다: 끝부터 만들어도 아래 마디가 위 마디를 따라 흔들린다
    return k;
  }
  // 본에서 시작해 이어진 본들의 관절을 지나는 경로를 만든다. 그래서 만든 직후에는 자세가 바뀌지 않는다.
  function createPath(name) {
    const parent = bone(name).parent, chain = [name];
    if (!parent || !bone(name).len) fail('부모가 있고 길이가 있는 본에만 경로를 만들 수 있습니다');
    for (let b; (b = D().bones.find(b => b.parent === chain.at(-1) && b.len > 0));) chain.push(b.name);
    if (D().path.some(k => k.bones.some(n => chain.includes(n)))) fail('이미 경로를 따라가는 본입니다');
    const w = setupWorld(D()), to = inv(w[parent]), last = chain.at(-1);
    const pts = [...chain.map(n => [w[n][4], w[n][5]]), apply(w[last], bone(last).len, 0)].map(p => apply(to, ...p));
    const s = uniq(`${name} 경로`, namesOf('slot'));
    insertSlot({ name: s, bone: parent, att: '경로', color: [1, 1, 1, 1], blend: 'normal' });
    D().skins.default[s] = { 경로: shape(pts, { path: true, closed: false }) };
    return addCon('path', `${name} 경로`, { slot: s, bones: chain, position: [0], spacing: [0], mix: [1, 1] });
  }

  // ── 슬롯과 어태치먼트 ──
  // before 바로 뒤쪽(먼저 그려지는 자리)에 넣는다. 그리는 순서 키에도 같이 넣는다.
  function insertSlot(s, before) {
    const put = (list, item, nameOf) => { const i = list.findIndex(o => nameOf(o) === before); list.splice(i < 0 ? list.length : i, 0, item); };
    put(D().slots, s, o => o.name);
    for (const a of anims()) for (const k of orderKeys(a)) put(k.v, s.name, n => n);
    return s;
  }
  // 이미지 대신 모양만 있는 어태치먼트. pts는 슬롯 본 공간의 점들.
  function shape(pts, kind) {
    const a = { ...kind, w: 100, h: 100, x: 0, y: 0, rot: 0, sx: 1, sy: 1, uvs: pts.flatMap(([x, y]) => [x / 100 + .5, .5 - y / 100]), tris: [], hull: pts.length };
    if (!a.path) retriangulate(a);
    return a;
  }
  const corners = c => { const v = bindVerts(D(), c.att), X = v.filter((_, i) => !(i & 1)), Y = v.filter((_, i) => i & 1), [a, b, e, f] = [Math.min(...X), Math.max(...X), Math.min(...Y), Math.max(...Y)]; return [[a, e], [b, e], [b, f], [a, f]]; };
  // 슬롯을 감싸는 사각형으로 시작하는 클리핑. 이 슬롯까지만 자르게 만들고, 범위는 나중에 바꾼다.
  function createClip(c, pts = corners(c)) {
    const s = insertSlot({ name: uniq(`${c.slot.name} 클리핑`, namesOf('slot')), bone: c.slot.bone, att: '클리핑', color: [1, 1, 1, 1], blend: 'normal' }, c.slot.name);
    D().skins.default[s.name] = { 클리핑: shape(pts, { clip: true, end: c.slot.name }) };
    return s;
  }
  // 그리지 않고 눌렀는지만 보는 영역. 맨 앞에 놓인다.
  function createBox(name, boneName, pts) {
    const s = insertSlot({ name: uniq(name, namesOf('slot')), bone: boneName, att: '판정', color: [1, 1, 1, 1], blend: 'normal' });
    D().skins.default[s.name] = { 판정: shape(pts, { box: true }) };
    return s;
  }
  function placeImage(image, { bone: to = D().bones[0].name, at = [0, 0], skin = 'default', before } = {}) {
    const name = uniq(image, namesOf('slot')), w = setupWorld(D())[to];
    const s = insertSlot({ name, bone: to, att: image, color: [1, 1, 1, 1], blend: 'normal' }, before);
    const a = D().skins[skin][name] = { [image]: { image } };
    settle(a[image], mul(inv(w), [1, 0, 0, 1, ...at]));
    return s;
  }
  // 이미지들을 문서에 넣는다. items: {name, w, h, at(그림 가운데의 월드 위치), slot(color, blend), hidden, groups(PSD 폴더 이름들)}
  // 같은 이름의 이미지가 이미 있으면 그림만 바꾸고 본·메시·가중치·키는 그대로 둔다.
  function addImages(items, { bone: to, skin } = {}) {
    const d = D(), made = [];
    let replaced = 0;
    if (!d.bones.length) addBone({ base: 'root' });
    const fresh = [], bare = new Set(), cut = new Set(); // 새로 만든 폴더 본, 새 그림이 메시 밖으로 나간 슬롯, 메시를 같이 써서 틀을 넓히지 못한 슬롯
    const boneFor = (groups, file = '') => {
      let parent = to || d.bones[0].name, key = file; // 다른 PSD에 같은 이름의 폴더가 있어도 본은 따로
      for (const g of groups) {
        key += '/' + g;
        let b = d.bones.find(b => b.folder === key); // 다른 폴더 안에 같은 이름의 폴더가 있을 수 있어 경로로 찾는다
        if (!b) { b = addBone({ base: g || '폴더', parent }); b.folder = key; fresh.push(b.name); }
        parent = b.name;
      }
      return parent;
    };
    // 나중에 더한 레이어도 PSD에서의 앞뒤 순서대로 끼운다: 바로 위에 있던 레이어의 뒤, 없으면 바로 아래 레이어의 앞
    const had = new Set(Object.keys(d.images)), fileOf = i => (i.psd || i.from?.[0].psd)?.file, slotsOf = i => { const s = new Set(usersOf(i.name).map(u => u.slot)); return d.slots.filter(o => s.has(o.name)); };
    const spot = i => {
      const it = items[i], near = list => list.filter(o => fileOf(o) === fileOf(it)), over = it.psd && near(items.slice(i + 1)).filter(o => had.has(o.name)).map(slotsOf).find(l => l.length), under = it.psd && near(items.slice(0, i)).map(slotsOf).findLast(l => l.length);
      return over ? over[0].name : under && d.slots[d.slots.indexOf(under.at(-1)) + 1]?.name;
    };
    for (const [i, it] of items.entries()) {
      if (d.images[it.name]) {
        replaceImage(it); replaced++;
        for (const { slot: s, att } of usersOf(it.name)) if (it.cut) cut.add(s); else if (it.mask && att.image === it.name && att.uvs && outside(att, it.mask) > .01) bare.add(s);
        continue;
      }
      const before = spot(i);
      d.images[it.name] = { w: it.w, h: it.h, ...(it.at && { at: it.at }), ...(it.psd && { psd: it.psd }) };
      const s = placeImage(it.name, { bone: boneFor(it.groups || [], it.psd?.file), at: it.at, skin, before });
      Object.assign(s, it.slot);
      if (it.hidden) s.att = null;
      made.push(s.name);
    }
    // 폴더로 만든 본은 그 안에 있는 그림들의 가운데에 둔다
    for (const n of fresh) {
      const inBone = descendants(n), boxes = made.map(slot).filter(s => inBone.has(s.bone)).map(s => items.find(i => i.name === Object.keys(d.skins[skin || 'default'][s.name])[0]));
      if (!boxes.length) continue;
      const lo = k => Math.min(...boxes.map(b => b.at[k] - (k ? b.h : b.w) / 2)), hi = k => Math.max(...boxes.map(b => b.at[k] + (k ? b.h : b.w) / 2));
      alone(n, b => aim(b, [(lo(0) + hi(0)) / 2, (lo(1) + hi(1)) / 2]));
    }
    const some = s => [...s].slice(0, 5).join(', ') + (s.size > 5 ? ` 외 ${s.size - 5}개` : ''), notes = [];
    if (bare.size) notes.push(`새 그림이 메시 밖으로 나가 일부가 보이지 않습니다. 메시를 다시 만들거나 정점을 옮겨 주세요: ${some(bare)}`);
    if (cut.size) notes.push(`스킨끼리 메시를 같이 쓰고 있어서 새 그림 중 전의 크기를 넘는 부분을 잘랐습니다. 넓히려면 메시를 해제하고 다시 넣어 주세요: ${some(cut)}`);
    return { made, replaced, notes };
  }
  // PSD의 레이어들이 전에 넣은 어느 그림인지 찾는다. list는 Psd.parse의 list. 레이어를 더하거나 빼면 '선', '선-2' 같은 번호가 밀리므로 레이어 번호와 폴더를 먼저 본다.
  // file은 PSD의 이름, busy는 같이 넣는 다른 파일이 벌써 쓴 이름들. 어느 PSD에서 왔는지를 레이어마다 psd.file에 적어 둔다.
  // names: 레이어 이름 → 쓸 이미지 이름. shift: 캔버스를 늘리거나 잘라서 그림 전체가 밀린 거리. 이만큼 빼고 넣어야 제자리에 온다.
  function arrive(list, file = '', busy = []) {
    const known = Object.entries(D().images).flatMap(([name, im]) => im.from || [{ name, ...im, ...im.art }]).filter((k, i, all) => all.findIndex(o => o.name === k.name) === i), names = new Map(), notes = [];
    const raw = o => o.psd?.path.at(-1), same = (a, b) => a && b && a.join('\n') === b.join('\n');
    const match = tag => {
      const pairs = [], pool = known.filter(k => !k.psd?.file || k.psd.file === tag), got = new Set();
    for (const fits of [(k, m) => m.psd.id && k.psd?.id === m.psd.id && raw(k) === raw(m), (k, m) => k.name === m.name && same(k.psd?.path, m.psd.path), (k, m) => same(k.psd?.path, m.psd.path), (k, m) => k.name === m.name])
        for (const m of list) if (!got.has(m)) { const k = pool.find(k => !got.has(k) && fits(k, m)); if (k) { pairs.push([k, m]); got.add(k).add(m); } }
      return { tag, pool, pairs, still: pairs.filter(([k, m]) => k.w === m.w && k.h === m.h) };
    };
    // 이름이 같은 파일은 그 PSD를 고친 것이다. 이름이 다르면 'hero_v2.psd'처럼 고친 것일 수도, 레이어 이름만 겹치는 다른 그림일 수도 있어서 크기가 그대로인 레이어가 넷 중 하나는 있어야 고친 것으로 본다
    // shortcut: 이름도 크기도 비슷한 다른 그림은 구별하지 못한다. 실제로 겪으면 픽셀까지 견준다
    const tags = [...new Set(known.map(k => k.psd?.file))];
    let { tag, pool, pairs, still } = (tags.includes(file) ? [file] : tags.length ? tags : [file]).map(match).sort((a, b) => b.still.length - a.still.length || b.pairs.length - a.pairs.length)[0];
    if (tag && tag !== file && pairs.length && !(still.length && still.length * 4 >= pairs.length)) {
      notes.push(`레이어 이름이 '${tag}'와(과) 겹치지만 다른 그림으로 보고 따로 넣었습니다. '${tag}'을(를) 고친 파일이라면 되돌린 뒤 파일 이름을 '${tag}'(으)로 맞춰 다시 넣어 주세요`);
      pool = []; pairs = []; still = [];
    }
    for (const [k, m] of pairs) names.set(m.name, k.name);
    for (const m of list) m.psd.file = pairs.length && tag || file;
    const taken = [...Object.keys(D().images), ...known.map(k => k.name), ...busy];
    for (const m of list) if (!names.has(m.name)) { names.set(m.name, uniq(m.name, taken)); taken.push(names.get(m.name)); }
    const moves = {};
    still = still.filter(([k]) => k.at);
    for (const [k, m] of still) { const key = [m.at[0] - k.at[0], m.at[1] - k.at[1]].join(); moves[key] = (moves[key] || 0) + 1; }
    const [way, n] = Object.entries(moves).sort((a, b) => b[1] - a[1])[0] || [], shift = still.length > 1 && n > still.length / 2 ? way.split(',').map(Number) : [0, 0];
    if (shift[0] || shift[1]) notes.push('캔버스 크기가 바뀌어서 그림 전체를 전에 있던 자리에 맞췄습니다');
    const unsure = new Set(list.filter(m => !m.psd.id).map(raw).filter(r => { const was = pool.filter(k => raw(k) === r).length, is = list.filter(m => raw(m) === r).length; return was && was !== is && Math.max(was, is) > 1; }));
    if (unsure.size) notes.push(`이름이 같은 레이어의 수가 바뀌어 그림이 서로 바뀌었을 수 있습니다. 확인해 주세요: ${[...unsure].slice(0, 5).join(', ')}`);
    const left = pairs.length ? pool.filter(k => k.psd && D().images[k.name] && !pairs.some(p => p[0] === k) && usersOf(k.name).length).map(k => k.name) : [];
    if (left.length) notes.push(`이번 PSD에 없는 레이어의 그림은 그대로 두었습니다. 필요 없으면 지워 주세요: ${left.slice(0, 5).join(', ')}${left.length > 5 ? ` 외 ${left.length - 5}장` : ''}`);
    return { names, shift, notes };
  }
  // 전에 합친 레이어들이 items에 다시 들어왔으면 같은 방법으로 합쳐서 한 장으로 바꾼다. flatten(문서)는 그 문서를 한 장으로 그린다.
  // 이번에 없어서 빠진 레이어의 이름은 lost에 담는다.
  function remerge(items, flatten, lost = []) {
    const used = new Set(), made = new Map(); // made: 합친 레이어 중 맨 앞의 것 → 새로 합친 그림. 순서를 지키려고 그 자리에 넣는다
    for (const [name, im] of Object.entries(D().images)) {
      const list = (im.from || []).map(f => [f, items.find(i => i.name === f.name)]).filter(p => p[1]);
      if (!list.length || !list.some(p => p[1].psd) && list.length < im.from.length) continue; // PNG 한 장만 넣었으면 합친 그림을 건드리지 않는다
      const tmp = blank(), T = edit(() => tmp), now = new Map();
      T.addBone({ base: 'root' });
      for (const [f, i] of list) {
        const at = i.psd ? i.at : f.at, art = i.art || { w: i.w, h: i.h, at }, move = to => nudge(f.m, to[0] - f.at[0], to[1] - f.at[1]);
        tmp.images[i.name] = { w: i.w, h: i.h };
        const s = Object.assign(T.placeImage(i.name), { color: f.color, blend: f.blend });
        settle(tmp.skins.default[s.name][i.name], move(at));
        now.set(f, { ...f, ...art, ...(i.psd && { psd: i.psd }), m: move(art.at) });
      }
      const front = items.findLast(i => list.some(p => p[1] === i));
      made.set(front, [...(made.get(front) || []), { name, ...flatten(tmp), from: im.from.map(f => now.get(f) || f) }]);
      lost.push(...im.from.filter(f => !now.has(f)).map(f => f.name));
      for (const [, i] of list) if (!D().images[i.name]) used.add(i); // 다른 슬롯에서 따로도 쓰는 그림은 그것대로 바꾼다
    }
    return items.flatMap(i => [...(used.has(i) ? [] : [i]), ...(made.get(i) || [])]);
  }
  const nudge = (m, dx, dy) => mul(m, [1, 0, 0, 1, dx, dy]);
  // 슬롯 하나가 합친 그림에 남기는 기록. m은 그림 가운데가 (0, 0)인 픽셀 좌표 → 합칠 때의 월드. 그림을 옮기거나 줄인 뒤 합쳤어도 다시 넣을 때 같은 모습이 나온다.
  function partsOf(s, w) {
    const a = attachment(D(), 'default', s.name, attNames(s.name, 'default')[0]), im = D().images[a?.image];
    if (!im) return [];
    const m = mul(w[s.bone], mat(a)), at = im.at || [0, 0], art = im.art || { w: im.w, h: im.h, at };
    // shortcut: 합친 그림을 또 합치면 불투명도와 합성을 낱장에 나눠 준다. 반투명으로 만든 합친 그림을 다시 합친 경우에만 조금 다르다
    if (im.from) return im.from.map(f => ({ ...f, m: mul(nudge(m, -at[0], -at[1]), f.m), color: f.color.map((v, k) => v * s.color[k]), blend: s.blend === 'normal' ? f.blend : s.blend }));
    return [{ name: a.image, ...art, ...(im.psd && { psd: im.psd }), m: nudge(m, art.at[0] - at[0], art.at[1] - at[1]), color: [...s.color], blend: s.blend }];
  }
  // 그림의 크기나 자리가 바뀌었으면, 메시가 그림의 같은 곳을 가리키도록 uv와 위치를 맞춘다
  // 이 이미지를 쓰는 그림들의 합본. shared는 다른 그림을 쓰는 스킨과 메시를 같이 쓰는지
  const usersOf = name => Object.entries(D().skins).flatMap(([k, sk]) => Object.entries(sk).flatMap(([s, sl]) => Object.keys(sl).map(n => {
    const base = D().skins.default[s]?.[n], att = attachment(D(), k, s, n);
    return { slot: s, att, base, shared: k !== 'default' && base?.uvs && !sl[n].uvs && att.image !== base.image };
  }))).filter(u => u.att.image === name || u.shared && u.base.image === name);
  // 다시 넣는 그림을 담을 틀. 크기가 바뀌었으면 메시가 닿는 곳까지 투명하게 넓혀서, 일부를 지웠다가 다시 그려도 메시가 찌그러지지 않는다.
  // 그림은 틀의 왼쪽 위에서 (dx, dy)에 그린다. art: 틀에 담기 전의 크기와 자리, moved: 크기는 그대로고 자리만 옮겼다, cut: 틀 밖이 잘린다
  function fit(it) {
    const old = D().images[it.name], plain = { w: it.w, h: it.h, at: it.at, dx: 0, dy: 0 };
    if (!old?.at || !it.at) return plain;
    const art = old.art || old, box = o => [o.at[0] - o.w / 2, o.at[1] + o.h / 2, o.at[0] + o.w / 2, o.at[1] - o.h / 2], [l, t, r, b] = box(it), users = usersOf(it.name), o = box(old);
    const framed = (w, h, dx, dy, at, more) => w === it.w && h === it.h && !dx && !dy ? { ...plain, ...more } : { w, h, dx, dy, at, art: { w: it.w, h: it.h, at: it.at }, ...more };
    const a = box(art), inside = q => q[0] > o[0] - .01 && q[1] < o[1] + .01 && q[2] < o[2] + .01 && q[3] > o[3] - .01;
    if (art.w === it.w && art.h === it.h && inside(a)) { // 전에 잘린 그림이면 같은 그림이어도 새로 맞춘다
      return framed(old.w, old.h, a[0] - o[0], o[1] - a[1], old.at.map((v, k) => v + it.at[k] - art.at[k]), { moved: true });
    }
    if (users.some(u => u.shared)) return framed(old.w, old.h, l - o[0], o[1] - t, old.at, { cut: !inside([l, t, r, b]) });
    const pad = [0, 0, 0, 0], grow = (k, v) => { pad[k] = Math.max(pad[k], Math.ceil(v - .001)); };
    for (const { att: { uvs } } of users) if (uvs) for (let i = 0; i < uvs.length; i += 2) { const x = o[0] + uvs[i] * old.w, y = o[1] - uvs[i + 1] * old.h; grow(0, l - x); grow(1, y - t); grow(2, x - r); grow(3, b - y); }
    return framed(it.w + pad[0] + pad[2], it.h + pad[1] + pad[3], pad[0], pad[1], [(l - pad[0] + r + pad[2]) / 2, (t + pad[1] + b - pad[3]) / 2], { moved: false });
  }
  function replaceImage({ name, w, h, at, psd, from, art, moved = D().images[name].w === w && D().images[name].h === h }) {
    const old = D().images[name], shift = at && old.at ? [at[0] - old.at[0], at[1] - old.at[1]] : [0, 0], resized = old.w !== w || old.h !== h, { art: _, ...keep } = old;
    D().images[name] = { ...keep, w, h, ...(art && { art }), ...(at && { at }), ...(psd && { psd }), ...(from && { from }) };
    if (!resized && !shift[0] && !shift[1]) return;
    const { default: main, ...others } = D().skins;
    for (const sk of Object.values(others)) for (const s in sk) for (const n in sk[s]) if (sk[s][n].image === name || main[s]?.[n]?.image === name) fill(sk[s][n], main[s]?.[n]); // 기본 스킨을 따르던 위치가 같이 밀리지 않게
    for (const a of eachAtt()) {
      if (a.image !== name) continue;
      if (a.uvs && !moved && at && old.at) for (let i = 0; i < a.uvs.length; i += 2) {
        a.uvs[i] = clamp(((a.uvs[i] - .5) * old.w - shift[0]) / w + .5, 0, 1);
        a.uvs[i + 1] = clamp(((a.uvs[i + 1] - .5) * old.h + shift[1]) / h + .5, 0, 1);
      }
      if (a.uvs) retriangulate(a);
      const m = mat(a);
      a.x += m[0] * shift[0] + m[2] * shift[1]; a.y += m[1] * shift[0] + m[3] * shift[1];
    }
  }
  const attNames = (s, skin) => [...new Set([skin, 'default'].flatMap(k => Object.keys(D().skins[k]?.[s] || {})))];
  // 슬롯의 어태치먼트. att는 읽기용 합본, own은 위치·이미지를 쓸 곳, geo는 메시·가중치를 쓸 곳.
  function attOf(name, skin = 'default', attName = slot(name).att ?? attNames(name, skin)[0]) {
    const att = attachment(D(), skin, name, attName);
    if (!att) return null;
    const own = D().skins[skin]?.[name]?.[attName], base = D().skins.default[name]?.[attName];
    return { slot: slot(name), name: attName, att, own: own || base, geo: base || own };
  }
  // from 그림이 있던 자리에 to 그림을 끼울 때 옮길 거리. 둘 다 PSD에서 왔으면 그려 둔 자리를 지킨다. 뜬 눈과 감은 눈은 높이가 다르다.
  function offset(att, to) {
    // PSD에서의 자리. 합친 그림은 합칠 때의 자리를 갖고 있어서 첫 레이어를 기준으로 되돌린다
    const [a, b] = [att?.image, to].map(n => D().images[n]).map(i => { const f = i?.from?.[0]; return f?.psd ? apply(inv(nudge(f.m, -f.at[0], -f.at[1])), ...i.at) : i?.psd && i.at; });
    if (!a || !b) return [0, 0];
    const m = mat(att), dx = b[0] - a[0], dy = b[1] - a[1];
    return [m[0] * dx + m[2] * dy, m[1] * dx + m[3] * dy];
  }
  function addAttachment(name, image, skin = 'default', like) {
    const at = uniq(image, Object.values(D().skins).flatMap(k => Object.keys(k[name] || {})));
    const { x, y, rot, sx, sy, shx, shy } = like || { x: 0, y: 0, rot: 0, sx: 1, sy: 1 }, [dx, dy] = offset(like, image);
    (D().skins[skin][name] ||= {})[at] = { image, x: x + dx, y: y + dy, rot, sx, sy, ...(shx && { shx }), ...(shy && { shy }) };
    return at;
  }
  function setAttImage(c, image, skin = 'default') {
    if (!c?.att.image) fail('클리핑, 경로, 판정 영역이거나 비어 있는 슬롯이라 그림을 바꿀 수 없습니다');
    const { x, y } = c.att, [dx, dy] = offset(c.att, image);
    if (skin !== 'default' && c.own === D().skins.default[c.slot.name]?.[c.name]) c = { ...c, own: (D().skins[skin][c.slot.name] ||= {})[c.name] = {} };
    c.own.image = image;
    if (dx || dy) place(c, { x: x + dx, y: y + dy });
  }
  // 그림이 화면에서 제자리에 있도록 어태치먼트 위치를 새 본 기준으로 옮긴다
  function moveSlotTo(name, to) {
    const w = setupWorld(D()), s = slot(name);
    if (s.bone !== to) carry(name, mul(inv(w[to]), w[s.bone]));
    s.bone = to;
  }
  // 여러 슬롯을 그림 한 장짜리 슬롯 하나로 바꾼다. im은 다 합쳐 그린 이미지 {name, w, h, at}. 맨 앞 슬롯의 자리와 본을 쓴다.
  function merge(names, im, want) {
    const d = D(), list = d.slots.filter(s => names.includes(s.name)), top = list.at(-1), was = new Set(list.flatMap(s => attNames(s.name, 'default').map(n => d.skins.default[s.name]?.[n]?.image)));
    const keyed = o => o && Object.keys(o).length;
    if (list.some(s => anims().some(a => keyed(a.slots?.[s.name]) || keyed(a.deform?.[s.name])))) fail('키가 있는 슬롯은 합칠 수 없습니다. 움직임을 만들기 전에 합쳐 주세요');
    const rich = list.find(s => Object.entries(d.skins).some(([k, sk]) => Object.keys(sk[s.name] || {}).length > (k === 'default' ? 1 : 0)));
    if (rich) fail(`'${rich.name}'에는 바꿔 끼울 그림이나 스킨 그림이 있어서 합칠 수 없습니다. 합치면 그 그림들이 사라집니다`);
    if (list[0].blend !== 'normal') fail(`맨 뒤의 '${list[0].name}'이(가) 보통 합성이 아니라서 합칠 수 없습니다. 그 아래에 있는 밑그림도 같이 골라 주세요`);
    const spans = d.slots.slice(d.slots.indexOf(list[0]), d.slots.indexOf(top)).filter(s => !list.includes(s) && s.att).map(s => s.name), mixed = list.some(s => s.blend !== 'normal');
    const notes = [spans.length && `사이에 있던 ${spans.slice(0, 5).join(', ')}${spans.length > 5 ? ` 외 ${spans.length - 5}장` : ''}보다 앞에 그려집니다`, mixed && '곱하기 같은 합성은 같이 합친 밑그림 위에만 남습니다'].filter(Boolean);
    const w = setupWorld(d);
    d.images[im.name] = { w: im.w, h: im.h, at: im.at, from: list.flatMap(s => partsOf(s, w)) };
    const s = placeImage(im.name, { bone: top.bone, at: im.at, before: d.slots[d.slots.indexOf(top) + 1]?.name });
    for (const a of eachAtt()) if (names.includes(a.end)) a.end = s.name;
    for (const l of d.lattices) if (l.slots.some(n => names.includes(n))) l.slots.push(s.name);
    for (const n of names) remove('slot', n);
    const keep = want && !namesOf('slot').includes(want) ? rename('slot', s.name, want) : s.name;
    return { slot: slot(keep), notes, unused: [...was].filter(n => n && ![...eachAtt()].some(a => a.image === n)) };
  }
  // 여러 슬롯의 그림을 첫 슬롯에 모아서 바꿔 끼울 수 있게 한다. 그림들은 화면에서 제자리에 있다.
  function gather(names, want) {
    const [first, ...rest] = names, w = setupWorld(D());
    if (!rest.length) fail('슬롯을 둘 이상 골라 주세요');
    for (const l of D().lattices) if (!l.slots.includes(first) && l.slots.some(n => rest.includes(n))) l.slots.push(first);
    for (const n of rest) {
      if (anims().some(a => Object.keys(a.slots?.[n] || {}).length)) fail(`'${n}'에 키가 있어서 모을 수 없습니다`);
      carry(n, mul(inv(w[slot(first).bone]), w[slot(n).bone]));
      for (const [sk, slots] of Object.entries(D().skins)) for (const [at, a] of Object.entries(slots[n] || {})) {
        const to = (D().skins[sk][first] ||= {}), name = uniq(at, Object.keys(to));
        to[name] = a;
        for (const an of anims()) if (an.deform?.[n]?.[at]) (an.deform[first] ||= {})[name] = an.deform[n][at];
      }
      slot(first).att ??= slot(n).att;
      if (namesOf('slot').indexOf(first) > namesOf('slot').indexOf(n)) for (const a of eachAtt()) if (a.end === n) a.end = first;
      remove('slot', n);
    }
    return want ? rename('slot', first, want) : first;
  }
  // 그리는 순서에서 name들을 other 바로 앞(위)이나 뒤(아래)로 옮긴다
  function reorder(order, names, other, above) {
    const rest = order.filter(n => !names.includes(n)), i = rest.indexOf(other);
    if (i < 0) fail(`순서의 기준이 될 슬롯 '${other}'이(가) 없습니다`);
    return rest.toSpliced(i + (above ? 1 : 0), 0, ...order.filter(n => names.includes(n)));
  }

  // ── 메시 ──
  function* deformKeys(slotName, att) { for (const a of anims()) yield* a.deform?.[slotName]?.[att] || []; }
  // 메시를 바꾼다(null이면 없앤다). 본에 연결된 메시였으면 같은 본들에 다시 연결한다. 결과는 meshNote로 알린다.
  function setMesh(c, mesh) {
    const lost = [...deformKeys(c.slot.name, c.name)].length, bones = c.geo.weights && Object.keys(c.geo.weights);
    for (const a of anims()) if (a.deform?.[c.slot.name]) delete a.deform[c.slot.name][c.name];
    for (const k of ['uvs', 'tris', 'hull', 'lines', 'weights']) delete c.geo[k];
    if (mesh) Object.assign(c.geo, mesh);
    if (mesh && bones) bind({ ...c, att: { ...c.att, uvs: c.geo.uvs } }, bones);
    return { lost, bound: bones ? !!mesh : null };
  }
  function outline(c, alpha, gap) {
    const im = D().images[c.att.image];
    return setMesh(c, Geom.outlineMesh(alpha, im.w, im.h, Math.max(leastGap(im), gap ?? autoGap(im))));
  }
  function retriangulate(geo) {
    if (geo.path) return;
    const im = sizeOf(D(), geo), pts = [];
    for (let i = 0; i < geo.uvs.length; i += 2) pts.push([geo.uvs[i] * im.w, geo.uvs[i + 1] * im.h]);
    geo.tris = Geom.triangulate(pts, geo.hull, geo.lines);
    return pts;
  }
  // 기존 정점들의 비율 mix([[번호, 비율], ...])로 새 정점을 at 자리에 끼운다. 변형 키와 가중치도 같이 늘린다.
  function insertVertex(c, at, mix, onHull) {
    const g = c.geo, n = g.uvs.length;
    const pair = a => [0, 1].map(k => mix.reduce((s, [i, w]) => s + a[i * 2 + k] * w, 0));
    for (const k of deformKeys(c.slot.name, c.name)) if (k.v.length === n) k.v.splice(at * 2, 0, ...pair(k.v));
    for (const b in g.weights) g.weights[b].splice(at, 0, mix.reduce((s, [i, w]) => s + g.weights[b][i] * w, 0));
    g.uvs.splice(at * 2, 0, ...pair(g.uvs));
    if (onHull) g.hull++;
    if (g.lines) g.lines = g.lines.map(l => l.map(i => i >= at ? i + 1 : i));
    if (mix.length === 2) Geom.cutLine(g, ...mix.map(([i]) => i >= at ? i + 1 : i), at); // 그은 선 위에 찍은 점
    retriangulate(g);
  }
  // 점들을 차례로 선으로 잇는다. 메시를 다시 나눠도 이 선은 변으로 남는다. 이미 다 이어져 있으면 지우고 false를 돌려준다
  function linkVertices(c, ids) {
    const g = c.geo, old = g.lines || [], same = (p, q) => p.includes(q[0]) && p.includes(q[1]), pairs = ids.slice(1).map((b, i) => [ids[i], b]), rest = old.filter(l => !pairs.some(p => same(p, l)));
    const put = lines => { if (lines.length) g.lines = lines; else delete g.lines; return retriangulate(g); };
    if (pairs.every(p => old.some(l => same(p, l)))) { put(rest); return false; }
    const pts = put([...rest, ...pairs]);
    if (!g.lines.every(l => Geom.joined(pts, g.tris, ...l))) { put(old); fail('그림의 가장자리나 먼저 그은 선에 막혀 이을 수 없습니다. 만나는 자리에 점을 찍고 나눠서 이어 주세요'); }
    return true;
  }
  // 그림 위의 점들(월드 좌표)을 지나는 선을 메시 안쪽에 긋는다. 선을 따라 gap마다 정점을 넣고, 가까이 있던 정점은 그대로 쓴다
  function drawLine(c, points, gap) {
    if (!c.att.uvs || !c.att.image) fail(`'${c.slot.name}'은(는) 메시가 아닙니다. 메시로 먼저 바꿔 주세요`);
    const { w, h } = sizeOf(D(), c.att), to = inv(mul(setupWorld(D())[c.slot.bone], mat(c.att))), px = points.map(p => { const [x, y] = apply(to, ...p); return [x + w / 2, h / 2 - y]; });
    const path = px.flatMap((b, i) => { if (!i) return [b]; const a = px[i - 1], n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / gap)); return Array.from({ length: n }, (_, k) => [0, 1].map(q => a[q] + (b[q] - a[q]) * (k + 1) / n)); });
    const ids = path.map(p => {
      const xy = c.geo.uvs.map((v, i) => v * (i & 1 ? h : w)), n = xy.length / 2, d = i => Math.hypot(xy[i * 2] - p[0], xy[i * 2 + 1] - p[1]);
      const near = Array.from({ length: n }, (_, i) => i).reduce((a, b) => d(b) < d(a) ? b : a);
      if (d(near) < gap / 4) return near;
      const hit = Geom.locate(xy, c.geo.tris, p) || fail(`선이 '${c.slot.name}' 그림 밖으로 나갑니다`);
      insertVertex(c, n, hit, false); return n;
    }).filter((v, i, a) => v !== a[i - 1]);
    if (ids.length < 2) fail('선이 너무 짧습니다');
    for (let i = 1; i < ids.length; i++) if (!(c.geo.lines || []).some(l => l.includes(ids[i - 1]) && l.includes(ids[i]))) linkVertices(c, [ids[i - 1], ids[i]]);
    return ids.length;
  }
  function deleteVertices(c, ids) {
    const g = c.geo, hullLeft = g.hull - ids.filter(i => i < g.hull).length;
    if (hullLeft < (g.path ? 2 : 3)) fail(g.path ? '경로에는 점이 두 개 이상 있어야 합니다' : '외곽선 정점은 세 개 이상 있어야 합니다');
    for (const i of [...ids].sort((a, b) => b - a)) {
      const n = g.uvs.length;
      for (const k of deformKeys(c.slot.name, c.name)) if (k.v.length === n) k.v.splice(i * 2, 2);
      for (const b in g.weights) g.weights[b].splice(i, 1);
      g.uvs.splice(i * 2, 2);
    }
    g.hull = hullLeft;
    if (g.lines) { g.lines = g.lines.filter(l => !l.some(i => ids.includes(i))).map(l => l.map(i => i - ids.filter(k => k < i).length)); if (!g.lines.length) delete g.lines; }
    retriangulate(g);
  }
  // 본들에 자동으로 연결한다. 매끄럽게 휘도록 관절 주변에 더 넣은 정점 수를 돌려준다.
  function autoWeight(c, names, cap) {
    const w = setupWorld(D()), to = inv(w[c.slot.bone]), at = (n, x) => apply(to, ...apply(w[n], x, 0));
    const n = c.geo.uvs.length, m = mat(c.geo), keys = [...deformKeys(c.slot.name, c.name)].map(k => k.v).filter(v => v.length === n);
    Geom.bind(c.geo, sizeOf(D(), c.geo), (x, y) => apply(m, x, y), names.map(n => ({ name: n, a: at(n, 0), b: at(n, bone(n).len) })), keys, cap);
    return (c.geo.uvs.length - n) / 2;
  }
  // names를 안 주면 슬롯의 본과 그 아래에서 길이가 있는 본들을 쓴다
  function bind(c, names, cap) {
    if (!c.att.uvs) fail(`'${c.slot.name}'은(는) 메시가 아닙니다. 메시로 먼저 바꿔 주세요`);
    if (!names?.length) { names = [...descendants(c.slot.bone)].filter(n => bone(n).len > 0); if (!names.length) names = [c.slot.bone]; }
    const more = autoWeight(c, names, cap);
    for (const n of names) if (c.geo.weights[n]?.every(v => !v)) delete c.geo.weights[n]; // 이 그림에 닿지 않는 본은 뺀다
    return more;
  }

  // ── 격자 ──
  const gridSize = (...n) => { if (!n.every(k => Number.isInteger(k) && k >= 2 && k <= 20)) fail('격자의 점은 가로와 세로 모두 2개부터 20개까지입니다'); };
  const latticeKeys = name => anims().flatMap(a => a.lattices?.[name]?.points || []);
  // 본에 격자를 단다. slots를 주면 그 그림만, 안 주면 그 본과 아래 본을 따라가는 그림을 모두 휜다. 네모는 box(월드의 [왼쪽, 아래, 오른쪽, 위])를 그 가운데에서 rot도 돌린 것이고, box를 안 주면 그 그림들을 조금 넉넉하게 감싼다
  function createLattice(bone, { name = `${bone} 격자`, slots = [], cols = 5, rows = 5, rot = 0, box } = {}) {
    gridSize(cols, rows);
    const d = D(), w = setupWorld(d), below = descendants(bone), turn = mat({ x: 0, y: 0, rot, sx: 1, sy: 1 }), back = inv(turn), middle = b => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
    let at = box && middle(box);
    if (!box) {
      const X = [], Y = [];
      for (const s of d.slots) if (!slots.length || slots.includes(s.name)) for (const n of attNames(s.name, 'default')) {
        const att = attachment(d, 'default', s.name, n), v = worldVerts(d, w, w, s, att), on = att.weights && Object.keys(att.weights).filter(b => below.has(b));
        for (let i = 0; i < v.length; i += 2) if (on ? on.reduce((k, b) => k + att.weights[b][i / 2], 0) > .1 : below.has(s.bone)) { const [x, y] = apply(back, v[i], v[i + 1]); X.push(x); Y.push(y); }
      }
      if (!X.length) fail(slots.length ? `고른 그림이 본 '${bone}'이나 그 아래 본에 달려 있지 않습니다` : `본 '${bone}'과(와) 그 아래에 그림이 없습니다`);
      const lo = a => a.reduce((m, v) => Math.min(m, v)), hi = a => a.reduce((m, v) => Math.max(m, v)), [l, b, r, t] = [lo(X), lo(Y), hi(X), hi(Y)], px = (r - l) * .03 + 1, py = (t - b) * .03 + 1;
      box = [l - px, b - py, r + px, t + py]; at = apply(turn, ...middle(box));
    }
    const p = parts(mul(inv(w[bone]), [turn[0], turn[1], turn[2], turn[3], at[0], at[1]]));
    const l = { name: uniq(name, namesOf('lattice')), bone, slots: [...slots], x: p.x, y: p.y, rot: p.rot, w: (box[2] - box[0]) * p.sx, h: (box[3] - box[1]) * Math.abs(p.sy), cols, rows, points: Array(cols * rows * 2).fill(0) };
    d.lattices.push(l);
    return l;
  }
  // 격자가 휘는 그림 중에 메시가 아닌 것들. 네 귀퉁이만 움직여서 휘지 않으므로 메시로 바꿔야 한다
  function flatIn(l) {
    const below = descendants(l.bone);
    return D().slots.filter(s => below.has(s.bone) && (!l.slots.length || l.slots.includes(s.name))).flatMap(s => attNames(s.name, 'default').map(n => attOf(s.name, 'default', n))).filter(c => c.att.image && !c.att.uvs);
  }
  // 격자의 값을 바꾼다. 점의 수가 바뀌면 키를 새 점의 자리에서 다시 읽어서 휜 모양이 그대로 남는다
  function setLattice(name, v) {
    const l = con('lattices', name), n = { ...l, ...v };
    gridSize(n.cols, n.rows);
    if (!(n.w > 0 && n.h > 0 && [n.x, n.y, n.rot].every(Number.isFinite))) fail('격자의 너비와 높이는 0보다 커야 합니다');
    if (n.cols !== l.cols || n.rows !== l.rows) {
      const spots = gridRest({ ...l, cols: n.cols, rows: n.rows });
      for (const k of latticeKeys(name)) { const old = k.v; k.v = spots.flatMap((x, i) => i % 2 ? [] : bend(l, old, x, spots[i + 1])); }
      n.points = Array(n.cols * n.rows * 2).fill(0);
    }
    Object.assign(l, n);
  }

  // ── 파라미터 ──
  // 모양 애니메이션에서 원래 그림과 가장 가까운 때. 안 보이는 그림의 변형은 치지 않는다
  function restTime(a) {
    const list = [...tracks(a)].filter(t => t.keys.length && ['bones', 'slots', 'deform', 'lattices'].includes(t.group)), far = (v, rest) => v.reduce((n, x, i) => n + Math.abs(x - (rest?.[i] ?? 0)), 0);
    const att = (n, t) => { const keys = a.slots?.[n]?.att; return keys?.length ? sample(keys, t) : slot(n).att; };
    const off = t => list.reduce((n, { group, name, prop, keys }) => n + (prop === 'att' ? (att(name, t) === slot(name).att ? 0 : 1e9) : group === 'deform' && att(name, t) !== prop ? 0 : far(sample(keys, t), group === 'slots' ? slot(name).color : BONE_KEYS[prop]?.rest)), 0);
    return [...new Set(list.flatMap(t => t.keys.map(k => k.t)))].sort((x, y) => x - y).reduce((best, t) => off(t) < best[0] - 1e-6 ? [off(t), t] : best, [Infinity, 0])[1];
  }
  // 애니메이션 하나를 값으로 고르는 모양으로 쓴다. 원래 그림과 가장 가까운 때가 0이고, 더 먼 끝이 1(왼쪽이 더 멀면 -1)이다
  function createParam(anim, name = anim) {
    const a = D().anims[anim] || fail(`애니메이션 '${anim}'이(가) 없습니다`), dur = duration(a);
    if (!dur) fail(`'${anim}'에는 시간이 다른 키가 두 개 이상 있어야 합니다. 0초에 한쪽 끝, 마지막에 다른 쪽 끝의 모습을 만드세요`);
    if (Object.keys(a.params || {}).length) fail(`'${anim}'은(는) 다른 파라미터를 움직이고 있어서 모양으로 쓸 수 없습니다`);
    const rest = restTime(a), long = Math.max(rest, dur - rest), p = { name: uniq(name, namesOf('param')), anim, min: -rest / long || 0, max: (dur - rest) / long, value: [0] };
    D().params.push(p);
    return p;
  }
  function setRange(name, v) {
    const p = con('params', name), n = { ...p, ...v };
    if (!(n.min < n.max && n.min <= n.value[0] && n.value[0] <= n.max)) fail(`파라미터 '${name}'의 범위가 잘못됐습니다. 최소 ≤ 원래 값 ≤ 최대여야 합니다`);
    if (D().corners.some(({ at }) => name in at && !(at[name] >= n.min && at[name] <= n.max && at[name] !== n.value[0]))) fail(`대각선 보정이 '${name}'의 다른 범위를 쓰고 있습니다. 보정을 먼저 지워 주세요`);
    Object.assign(p, v);
  }
  const isShape = anim => [...D().params, ...D().corners].some(o => o.anim === anim);
  // 여러 파라미터가 함께 at {이름: 값}에 닿았을 때만 더하는 모양. 돌려준 이름의 애니메이션 0초에 키를 넣어 다듬는다
  function createCorner(at, name = `${Object.keys(at).join('+')} 보정`) {
    const anim = uniq(name, namesOf('anim'));
    D().anims[anim] = {};
    D().corners.push({ anim, at });
    return anim;
  }

  // ── 컨트롤러 ──
  // 화면에서 끄는 손잡이. 가로로 끌면 params[0], 세로로 끌면 params[1]의 값이 바뀐다(없으면 null). x, y, size(끝까지 가는 거리)는 본 공간이라 본을 따라다닌다.
  // 에디터에만 있다: 동작에는 파라미터의 값만 키로 남아서 재생기는 컨트롤러를 모른다.
  function setControl(name, v) {
    const n = { ...con('controls', name), ...v }, used = n.params.filter(Boolean);
    if (!used.length || new Set(used).size < used.length || !used.every(p => con('params', p))) fail('컨트롤러에는 서로 다른 파라미터가 하나나 둘 있어야 합니다');
    if (!(n.size > 0 && [n.x, n.y].every(Number.isFinite) && bone(n.bone))) fail('컨트롤러의 크기는 0보다 커야 하고, 따라다닐 본이 있어야 합니다');
    Object.assign(con('controls', name), n);
  }
  function createControl(params, { name = `${params.find(Boolean)} 컨트롤러`, bone = D().bones[0]?.name, x = 0, y = 0, size = 60 } = {}) {
    const c = { name: uniq(name, namesOf('control')), bone, x, y, size, params: [params[0] || null, params[1] || null] };
    D().controls.push(c);
    try { setControl(c.name, {}); } catch (e) { D().controls.pop(); throw e; }
    return c;
  }

  // ── 키 ──
  // 트랙의 첫 키를 0초가 아닌 곳에 만들면, 0초에 원래 값(rest)을 같이 넣어서 그 사이가 움직이게 한다.
  // 키끼리 배열을 같이 쓰면 하나를 고칠 때 둘 다 바뀌므로 복사해서 넣는다.
  function putKey(anim, t, group, name, prop, value, rest) {
    const keys = ((anim[group] ||= {})[name] ||= {})[prop] ||= [], v = structuredClone(value);
    if (!keys.length && t > 1e-4 && rest !== undefined) keys.push({ t: 0, v: structuredClone(rest) });
    let k = keys.find(k => Math.abs(k.t - t) < 1e-4);
    if (k) k.v = v; else { keys.push(k = { t, v }); keys.sort((a, b) => a.t - b.t); }
    return k;
  }

  return { bone, slot, con, namesOf, eachAtt, addBone, descendants, unbind, remove, rename, conOk, reparent, carry, place, alone, aim, duplicateMirror, mirrorPose, createIk, addCon, createFollow, createPhysics, createPath,
    insertSlot, shape, corners, createClip, createBox, placeImage, addImages, arrive, fit, remerge, replaceImage, attNames, attOf, addAttachment, setAttImage, moveSlotTo, merge, gather, reorder, deformKeys, linkVertices, drawLine, setMesh, outline, retriangulate, insertVertex, deleteVertices, autoWeight, bind, createParam, setRange, isShape, createCorner, createLattice, flatIn, setLattice, createControl, setControl, putKey };
}
// 본 값 → 키 값
const BONE_KEYS = {
  translate: { rest: [0, 0], of: (b, v) => [v.x - b.x, v.y - b.y] },
  rotate: { rest: [0], of: (b, v) => [v.rot - b.rot] },
  scale: { rest: [1, 1], of: (b, v) => [v.sx / (b.sx || 1), v.sy / (b.sy || 1)] },
  shear: { rest: [0, 0], of: (b, v) => [(v.shx || 0) - (b.shx || 0), (v.shy || 0) - (b.shy || 0)] },
};

// ── 저장 파일 ── 그림은 한 줄에 하나씩 쓴다. 큰 일러스트는 전체가 문자열 하나의 한계(약 5억 글자)를 넘어서 나눠 쓰고 나눠 읽어야 한다.
const MARK = ',"srcs":{\n';
const write = (doc, srcs) => [JSON.stringify(doc, round5).slice(0, -1), MARK, ...Object.entries(srcs).flatMap(([n, s], i) => [i ? ',\n' : '', JSON.stringify(n), ':', JSON.stringify(s)]), '\n}}'];
function read(bytes) {
  const text = (a, b) => new TextDecoder().decode(bytes.subarray(a, b));
  let raw;
  try {
    let at = bytes.indexOf(10) + 1;
    if (!at || !text(0, at).endsWith(MARK)) raw = JSON.parse(text(0)); // 예전 버전이 저장한 파일
    else {
      raw = JSON.parse(text(0, at - MARK.length) + '}');
      raw.srcs = {};
      for (let end; (end = bytes.indexOf(10, at)) > 0; at = end + 1) if (end > at) Object.assign(raw.srcs, JSON.parse(`{${text(at, end).replace(/,$/, '')}}`));
      if (text(at) !== '}}') fail('파일 끝이 잘려 있습니다');
    }
  } catch (e) { throw new Error('열 수 없는 파일입니다. JSON이 아니거나 저장하다 잘린 파일입니다', { cause: e }); }
  if (raw?.pages) fail('게임용으로 내보낸 파일은 다시 열 수 없습니다. 저장 버튼으로 만든 .bones.json을 여세요');
  const { srcs = {}, ...doc } = raw || {};
  // 예전 버전은 스킨 그림을 옮긴 뒤 본을 바꾸면 위치를 null로 저장했다. 지우면 기본 스킨의 위치를 따른다.
  for (const sk of Object.values(doc.skins || {})) for (const sl of Object.values(sk || {})) for (const a of Object.values(sl || {})) for (const k of PLACE) if (a?.[k] === null) delete a[k];
  return { doc: check(doc, srcs), srcs };
}
function check(doc, srcs) {
  Bone2D.validate(doc);
  for (const n in doc.images) if (!srcs[n]?.startsWith('data:image/')) fail(`이미지 '${n}'의 그림이 파일에 없습니다`);
  return doc;
}

// ── 게임용으로 내보내기 ── scale: 그림만 줄인다. 위치와 페이지 크기는 원래 배율로 적으므로 실행기는 바뀌는 것이 없다.
// put은 페이지마다 그릴 것 [{name, x, y, w, h}]. 그림은 부르는 쪽이 그린다.
function plan(doc, file, scale = 1) {
  const used = new Set();
  for (const sk of Object.values(doc.skins)) for (const sl of Object.values(sk)) for (const a of Object.values(sl)) if (a.image) used.add(a.image);
  if (!used.size) fail('내보낼 이미지가 없습니다');
  const items = [...used].map(name => ({ name, w: doc.images[name].w, h: doc.images[name].h }));
  const { pages, pos } = Geom.pack(items.map(({ name, w, h }) => ({ name, w: Math.ceil(w * scale), h: Math.ceil(h * scale) })));
  const out = { ...doc, images: Object.fromEntries(items.map(({ name, w, h }) => [name, { w, h, page: pos[name].page, x: pos[name].x / scale, y: pos[name].y / scale }])),
    bones: doc.bones.map(({ folder, ...b }) => b), pages: pages.map((p, i) => ({ file: `${file}${i ? `-${i + 1}` : ''}.png`, w: p.w / scale, h: p.h / scale })) };
  return { json: JSON.stringify(out, (k, v) => k === 'lines' && Array.isArray(v) ? undefined : round5(k, v)), pages: pages.map((p, i) => ({ ...p, file: out.pages[i].file, put: items.filter(it => pos[it.name].page === i).map(it => ({ name: it.name, x: pos[it.name].x, y: pos[it.name].y, w: it.w * scale, h: it.h * scale })) })) };
}

// ── 영상으로 내보내기 ──
// 애니메이션을 한 장면씩 보여 준다. 흔들림이 있으면 먼저 몇 바퀴 돌려서 처음과 끝이 이어지게 한다.
// layers는 위 트랙에 겹칠 애니메이션 이름들. seconds를 안 주면 한 바퀴.
function film(doc, { anim, layers = [], skin = 'default', fps = FPS, seconds } = {}) {
  const p = new Bone2D.Player(doc), dur = seconds || (anim ? Bone2D.duration(doc.anims[anim] || fail(`애니메이션 '${anim}'이(가) 없습니다`)) : 0) || 1 / fps;
  const count = Math.max(1, Math.round(dur * fps)), dt = dur / count;
  function* frames() {
    p.skin = skin; p.phys = {}; p.tracks = [];
    if (anim) p.play(anim);
    layers.forEach((n, i) => p.play(n, 0, true, i + 1));
    p.update(0);
    if (doc.physics.length && anim) for (let i = Math.ceil(2 / dur) * count; i--;) p.update(dt);
    for (let i = 0; i < count; i++) { yield p; p.update(dt); }
  }
  return { count, dt, frames, player: p };
}
// 그림이 차지하는 범위 [x0, y0, x1, y1]
function bounds(p, into = [Infinity, Infinity, -Infinity, -Infinity]) {
  for (const s of p.data.slots) {
    const { att: name, color } = p.pose.slots[s.name], att = attachment(p.data, p.skin, s.name, name);
    if (!att?.image || color[3] <= 0) continue;
    const v = worldVerts(p.data, p.setup, p.world, s, att, p.pose);
    for (let i = 0; i < v.length; i += 2) { into[0] = Math.min(into[0], v[i]); into[2] = Math.max(into[2], v[i]); into[1] = Math.min(into[1], v[i + 1]); into[3] = Math.max(into[3], v[i + 1]); }
  }
  return into;
}
// 영상에 담을 범위. 화면 전체를 덮고 움직이지 않는 배경이 있으면 그 크기, 없으면 움직이는 동안 그림이 닿는 곳 전부.
function frameBox(doc, opt = {}) {
  const area = b => (b[2] - b[0]) * (b[3] - b[1]), only = (p, s) => ({ data: { ...doc, slots: [s] }, pose: p.pose, skin: p.skin, setup: p.setup, world: p.world });
  const still = new Bone2D.Player(doc);
  still.skin = opt.skin || 'default'; still.update(0);
  const set = bounds(still), all = [...set], back = [];
  for (const s of doc.slots) { const b = bounds(only(still, s)); if (Number.isFinite(b[0]) && area(b) > area(set) * .95) back.push({ s, size: area(b), b }); }
  for (const p of film(doc, opt).frames()) { bounds(p, all); for (const k of back) bounds(only(p, k.s), k.b); }
  if (!Number.isFinite(all[0])) fail('화면에 보이는 그림이 없습니다');
  return back.some(k => area(k.b) < k.size * 1.01) ? set : all;
}

// 본을 알아보는 색 {이름: [r, g, b]}. 끝에 이어 붙은 마디는 같은 색이고, 갈라져 나온 팔다리와 가닥은 저마다 다른 색이다
function boneColors(doc) {
  const hue = {}, out = {}, born = {}, next = new Set(), byName = new Map(doc.bones.map(b => [b.name, b]));
  for (const b of doc.bones) { // 부모가 늘 앞에 있다
    const p = byName.get(b.parent);
    if (p && !next.has(p.name) && Math.hypot(b.x - p.len, b.y) < .5 + p.len * .02) { next.add(p.name); hue[b.name] = hue[p.name]; out[b.name] = out[p.name]; continue; }
    const k = born[b.parent] = (born[b.parent] || 0) + 1, h = hue[b.name] = ((p ? hue[p.name] : 70) + 137.5 * k) % 360, l = k % 2 ? .5 : .68, a = .85 * Math.min(l, 1 - l); // 137.5도씩 돌리면 형제끼리 색이 겹치지 않는다
    out[b.name] = [0, 8, 4].map(n => { const t = (n + h / 30) % 12; return Math.round(255 * (l - a * Math.max(-1, Math.min(t - 3, 9 - t, 1)))); });
  }
  return out;
}
const ends = (b, world, spot) => [spot(world[b.name].slice(4)), spot(apply(world[b.name], b.len, 0))];
// 캔버스(cx)에 본을 그린다. spot: 월드 점 → 화면 점, pick: 고른 본, near: 마우스 밑의 본(둘은 맨 위에 이름과 함께), ink: 고른 본의 색
function paintBones(cx, doc, world, spot, { pick, near, ink = '#1c5fcc' } = {}) {
  const color = boneColors(doc), targets = new Set([...doc.ik, ...doc.transform].map(k => k.target)), lit = b => b.name === pick || b.name === near;
  for (const b of [...doc.bones.filter(b => !lit(b)), ...doc.bones.filter(lit)]) {
    const [a, t] = ends(b, world, spot), L = Math.hypot(t[0] - a[0], t[1] - a[1]), on = b.name === pick, aim = targets.has(b.name);
    cx.beginPath();
    if (L > 4) {
      const u = [(t[0] - a[0]) / L, (t[1] - a[1]) / L], w = Math.min(7, 3 + L * .05), m = Math.min(L * .2, 14), p = [a[0] + u[0] * m, a[1] + u[1] * m];
      cx.moveTo(...a); cx.lineTo(p[0] - u[1] * w, p[1] + u[0] * w); cx.lineTo(...t); cx.lineTo(p[0] + u[1] * w, p[1] - u[0] * w); cx.closePath();
    }
    cx.moveTo(a[0] + (aim ? 8 : 3.5), a[1]); cx.arc(...a, aim ? 8 : 3.5, 0, 7);
    if (aim) { cx.moveTo(a[0] - 12, a[1]); cx.lineTo(a[0] + 12, a[1]); cx.moveTo(a[0], a[1] - 12); cx.lineTo(a[0], a[1] + 12); }
    if (lit(b)) { cx.lineWidth = 5; cx.strokeStyle = '#fff'; cx.stroke(); }
    cx.fillStyle = on ? ink : `rgba(${color[b.name]},.8)`; cx.fill();
    cx.lineWidth = lit(b) ? 2 : 1.2; cx.strokeStyle = lit(b) ? ink : 'rgba(20,24,29,.85)'; cx.stroke();
    if (lit(b)) {
      cx.font = '12px "Malgun Gothic", sans-serif'; cx.lineWidth = 3; cx.strokeStyle = 'rgba(255,255,255,.85)'; cx.fillStyle = '#14181d';
      cx.strokeText(b.name, a[0] + 10, a[1] - 9); cx.fillText(b.name, a[0] + 10, a[1] - 9);
    }
  }
}
// 화면의 점 at에서 가장 가까운 본(8픽셀 안)
function boneAt(doc, world, spot, at) {
  let best = null, m = 8;
  for (const b of doc.bones) { const [a, t] = ends(b, world, spot), d = Geom.distSeg(...at, ...a, ...t); if (d < m) { m = d; best = b; } }
  return best;
}

return { FPS, CONS, CURVES, BLENDS, BONE_KEYS, exact, blank, round5, uniq, orderKeys, settle, flips, edit, autoGap, leastGap, write, read, check, plan, film, bounds, frameBox, boneColors, paintBones, boneAt, maskOf, outside, meshNote };
});
