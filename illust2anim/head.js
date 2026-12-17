// 비대칭 얼굴의 고개 돌리기: 그림에서 얼굴의 십자선을 재고, 그 선에 맞춘 덩어리로 각도X(좌우)와 각도Y(위아래)를 만든다.
// 순서는 .agents/skills/live2d-asymmetric-game-rigging과 같다. 기운 머리를 두 눈꼬리가 수평이 되게 돌려 놓고, 중심선(미간 → 코 → 입 → 턱)에 맞춘 뒤, 똑바로 선 얼굴처럼 돌린다.
'use strict';
const path = require('path'), B = require(path.join(__dirname, '..', 'bone-editor', 'runtime.js')), turner = require('./turn.js');
const RAD = Math.PI / 180, r2 = v => Math.round(v * 100) / 100, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), mid = (a, b, k = .5) => a.map((v, i) => v + (b[i] - v) * k);

// 십자선. 부위마다 화면 좌표의 범위(l, r, t, b, cx, cy)와 불투명한 점을 훑는 each가 있어야 한다. eyes: 화면 왼쪽 눈부터 둘, hair: 앞머리
// 돌려주는 것: 눈선 [왼쪽 눈꼬리, 오른쪽 눈꼬리], 중심선 [미간, 코, 입, 턱](없는 것은 빠진다), 머리 [눈높이에서 머리의 왼쪽 끝, 오른쪽 끝]
function measure({ eyes, nose, mouth, face, hair }) {
  const solid = q => { // 떨어진 티끌을 뺀 범위. 나눈 그림에 점 몇 개만 남아 있어도 레이어의 네모는 몇 배로 커진다
    const pts = []; q.each((x, y) => pts.push([x, y])); if (!pts.length) return q;
    const box = [0, 1].map(i => { const v = pts.map(p => p[i]).sort((a, b) => a - b), at = k => v[Math.floor((v.length - 1) * k)], more = .5 * (at(.9) - at(.1)) + 1; return [at(.1) - more, at(.9) + more]; }), keep = pts.filter(p => p.every((v, i) => v >= box[i][0] && v <= box[i][1]));
    const [[l, r], [b, t]] = [0, 1].map(i => [Math.min(...keep.map(p => p[i])), Math.max(...keep.map(p => p[i]))]); return { l, r, b, t, cx: (l + r) / 2, cy: (b + t) / 2, each: f => keep.forEach(p => f(...p)) }; };
  eyes = eyes.map(solid); nose &&= solid(nose); mouth &&= solid(mouth);
  const [L, R] = eyes, th = Math.atan2(R.cy - L.cy, R.cx - L.cx), c = Math.cos(th), s = Math.sin(th), flat = (x, y) => [x * c + y * s, y * c - x * s], back = (u, v) => [u * c - v * s, u * s + v * c];
  const ends = (q, f = () => true) => { const list = []; q.each((x, y) => { const p = flat(x, y); if (f(p)) list.push(p); }); return list; }, far = (list, i, k) => list.map(p => p[i]).sort((a, b) => a - b)[Math.floor((list.length - 1) * k)];
  const [a, b] = [ends(L), ends(R)], [l0, l1, r0, r1] = [far(a, 0, .01), far(a, 0, .99), far(b, 0, .01), far(b, 0, .99)], eyeV = (flat(L.cx, L.cy)[1] + flat(R.cx, R.cy)[1]) / 2, gap = r0 - l1, wide = r1 - l0;
  const glabella = [(l1 + r0) / 2, eyeV + .12 * gap], N = nose && flat(nose.cx, nose.cy), M = mouth && flat(mouth.cx, mouth.t), under = face ? ends(face, ([u, v]) => v < eyeV - .3 * wide && Math.abs(u - glabella[0]) < .5 * wide) : [];
  const bottom = under.length ? far(under, 1, 0) : NaN, tip = under.filter(p => p[1] < bottom + .03 * wide), chin = tip.length ? [tip.reduce((n, p) => n + p[0], 0) / tip.length, bottom] : null; // 턱 끝: 얼굴에서 가장 낮은 곳의 가운데
  const band = ends(hair || face, ([, v]) => Math.abs(v - eyeV) < .35 * wide), side = band.length ? [far(band, 0, .01), far(band, 0, .99)] : [l0 - .2 * wide, r1 + .2 * wide];
  return { 눈선: [back(l0, eyeV), back(r1, eyeV)], 중심선: [glabella, N, M, chin].filter(Boolean).map(p => back(...p)), 머리: [back(Math.min(side[0], l0), eyeV), back(Math.max(side[1], r1), eyeV)] };
}
// 십자선 → turn.js에 넣을 덩어리. top: 정수리의 높이(모자는 빼고). 코는 얼굴 면에서 튀어나온 것이라 중심선의 치우침을 잴 때 뺀다
function volume({ 눈선: [a, b], 중심선, 머리: [l, r] }, top, { yaw = 30, pitch = 18 } = {}) {
  const tilt = Math.atan2(b[1] - a[1], b[0] - a[0]), at = mid(l, r), w = Math.hypot(r[0] - l[0], r[1] - l[1]) / 2, u = ([x, y]) => (x - at[0]) * Math.cos(tilt) + (y - at[1]) * Math.sin(tilt), skin = 중심선.length > 3 ? 중심선.filter((_, i) => i !== 1) : 중심선;
  return { at, face: 1.15 * Math.hypot(b[0] - a[0], b[1] - a[1]), w, h: Math.max(top - at[1], .8 * w), tilt, lean: clamp(skin.reduce((n, p) => n + u(p), 0) / skin.length, -.5 * w, .5 * w), yaw: yaw * RAD, pitch: pitch * RAD };
}

// 고개(와 몸) 돌리기를 만드는 도구. box: volume의 결과. base: 돌려도 자리를 지키는 본. 깊이 f: turn.js의 form이거나 숫자(얼굴 폭 단위)
// ride: 본을 휘지 않고 통째로 옮긴다. 위의 본이 이미 옮겨졌으면 모자란 만큼만 옮긴다. lift: 격자가 휘는 것 위에서 얼굴보다 앞뒤로 나온 만큼만 더 옮긴다
// bend: 그림들을 덮는 격자로 앞뒤 깊이대로 휜다. 본이 base가 아니면 그 본도 같이 옮기고 격자는 나머지만 휜다(머리카락은 본이 움직여야 흔들림이 따라온다)
function head(p, box, base = '머리') {
  const { shift, flat, form, turned } = turner(box), home = B.setupWorld(p.doc), at = n => home[n].slice(4), list = [], moved = {}, up = n => p.doc.bones.find(b => b.name === n).parent;
  const own = (n, [dx, dy]) => { const m = home[up(n)] || [1, 0, 0, 1], det = m[0] * m[3] - m[1] * m[2]; return [r2((dx * m[3] - dy * m[2]) / det), r2((dy * m[0] - dx * m[1]) / det)]; }; // 화면에서의 이동을 부모 본의 좌표로
  const ride = (n, f) => { let on = up(n); while (on && !moved[on]) on = up(on); const on_ = moved[on] || (() => [0, 0]), go = moved[n] = way => shift(...at(n), way, f); list.push({ bone: n, prop: 'translate', f: way => { const [a, b] = [go(way), on_(way)]; return own(n, [a[0] - b[0], a[1] - b[1]]); } }); return api; };
  const lift = (n, out) => { if (out) list.push({ bone: n, prop: 'translate', f: way => { const [a, b] = [out, 0].map(z => shift(...at(n), way, z)); return own(n, [a[0] - b[0], a[1] - b[1]]); } }); return api; };
  const bend = (name, bone, slots, f, rows) => {
    const c = Math.cos(box.tilt), s = Math.sin(box.tilt), e = [Infinity, Infinity, -Infinity, -Infinity]; // 그림들의 범위를 얼굴의 기울기에 맞춰 잰다
    for (const n of slots) { const o = p.doc.slots.find(q => q.name === n), a = p.doc.skins.default[n]?.[o.att]; if (!a || a.clip) continue; const v = B.worldVerts(p.doc, home, home, o, a); for (let i = 0; i < v.length; i += 2) { const q = [v[i] * c + v[i + 1] * s, v[i + 1] * c - v[i] * s]; for (const k of [0, 1]) { e[k] = Math.min(e[k], q[k]); e[k + 2] = Math.max(e[k + 2], q[k]); } } }
    const [w, h] = [e[2] - e[0], e[3] - e[1]], x = (e[0] + e[2]) / 2 * c - (e[1] + e[3]) / 2 * s, y = (e[0] + e[2]) / 2 * s + (e[1] + e[3]) / 2 * c, many = v => clamp(Math.round(v / (.2 * box.face)) + 1, 4, 9); // 점 사이는 얼굴 폭의 1/5쯤
    p.edit([{ op: 'lattice', bone, name, slots, cols: many(w), rows: rows || many(h), box: [x - w / 2, y - h / 2, x + w / 2, y + h / 2], rot: box.tilt / RAD }]);
    const l = p.doc.lattices.find(l => l.name === name), m = B.mul(home[bone], B.gridMat(l)), to = B.inv(m), rest = B.gridRest(l), spots = rest.flatMap((x, i) => i % 2 ? [] : [B.apply(m, x, rest[i + 1])]);
    if (bone !== base && !moved[bone]) ride(bone, f);
    list.push({ lattice: name, prop: 'points', f: way => { const o = moved[bone] ? moved[bone](way) : [0, 0]; return spots.flatMap(([x, y]) => { const d = shift(x, y, way, f), dx = d[0] - o[0], dy = d[1] - o[1]; return [r2(to[0] * dx + to[2] * dy), r2(to[1] * dx + to[3] * dy)]; }); } });
    return api;
  };
  // get: [옆, 위]마다의 값을 주는 함수를 키에 넣을 값들로 바꾼다. null이면 넣지 않는다
  const fill = (anim, times, get) => { const ops = list.flatMap(({ f, prop, ...who }) => { const v = get(f); return v ? [{ op: 'keys', anim, ...who, [prop]: v.map((q, i) => [times[i], ...q]) }] : []; }); if (ops.length) p.edit(ops); };
  // 파라미터 각도X와 각도Y(-1~1), 그리고 비스듬히 볼 때의 보정 넷을 만든다. free(v): 옆으로 v만큼 돌리라고 할 때 실제로 도는 양
  const five = [-1, -.5, 0, .5, 1], param = anim => { fill(anim, [0, .5, 1, 1.5, 2], f => five.map(v => f([v, 0]))); p.edit([{ op: 'addParam', anim }]); }; // 좌우로만 돌리는 파라미터 하나
  const params = (free = v => v) => {
    for (const [anim, way] of [['각도X', v => [free(v), 0]], ['각도Y', v => [0, v]]]) fill(anim, [0, .5, 1, 1.5, 2], f => five.map(v => f(way(v))));
    p.edit(['각도X', '각도Y'].map(anim => ({ op: 'addParam', anim })));
    for (const x of [-1, 1]) for (const y of [-1, 1]) { // 옆으로 돌린 것과 위로 돌린 것을 더하기만 하면 비스듬히 돌린 얼굴과 조금 다르다. 그 차이를 둘이 함께 움직인 만큼 더한다
      const name = `고개 보정 ${x < 0 ? '왼쪽' : '오른쪽'} ${y < 0 ? '아래' : '위'}`; p.edit([{ op: 'corner', at: { 각도X: x, 각도Y: y }, name }]);
      fill(name, [0], f => { const [both, side, tall] = [[free(x), y], [free(x), 0], [0, y]].map(f), v = both.map((q, i) => r2(q - side[i] - tall[i])); return v.some(q => Math.abs(q) > .3) && [v]; });
    }
  };
  const api = { ride, lift, bend, params, param, form, flat, turned }; return api;
}

// 고개의 움직임을 넣는다. keys: [[초, [옆 -1~1, 위 -1~1, 몸 -1~1(없어도 된다)]], ...]. 동작에는 파라미터의 값만 들어가고 모양은 실행할 때 더해진다
function look(p, anim, keys, { curve = '선형' } = {}) {
  const names = ['각도X', '각도Y', ...(keys[0][1].length > 2 ? ['몸각도X'] : [])]; for (const n of names) if (!p.doc.anims[n]) throw new Error(`'${n}'이(가) 없습니다. 설계도의 '얼굴'이 있는 그림만 고개를 돌릴 수 있습니다`);
  p.edit([...names.filter(n => !p.doc.params.some(q => q.anim === n)).map(n => ({ op: 'addParam', anim: n })), ...names.map((n, i) => ({ op: 'keys', anim, param: n, value: keys.map(([t, way]) => [t, clamp(way[i], -1, 1)]), curve }))]); // 예전에 만든 프로젝트에는 파라미터가 없다
}
module.exports = { measure, volume, head, look };
