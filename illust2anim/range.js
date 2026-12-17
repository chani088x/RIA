// 움직임 범위: 설계도의 "범위"에 적은 만큼만 움직이는지 잰다. 레이어를 나누기 전에 그림을 보고 정한 값이라, 관절 속을 얼마나 더 그릴지와 동작을 얼마나 크게 할지가 여기서 나온다.
//   "범위": { "왼팔": [-10, 15], "구름": [0, 0, 30] }   [최소 각도, 최대 각도, 이동 px]
// 각도는 붙은 곳에 대해 잰다. 그린 자세가 0이고 +는 화면에서 시계 반대 방향이다. 본에 제한을 걸지 않고 재기만 한다: 한계에서 동작이 뚝 멈추지 않는다
'use strict';
const path = require('path'), BONE = path.join(__dirname, '..', 'bone-editor'), B = require(path.join(BONE, 'runtime.js')), Core = require(path.join(BONE, 'core.js'));

const ranges = plan => Object.entries(plan?.범위 || {}).map(([name, v]) => {
  if (!(Array.isArray(v) && [2, 3].includes(v.length) && v.every(Number.isFinite) && v[0] <= 0 && v[1] >= 0 && !(v[2] < 0))) throw new Error(`설계도: 범위의 '${name}'을(를) 읽을 수 없습니다. [최소 각도, 최대 각도]나 [최소 각도, 최대 각도, 이동 px]로 적습니다. 그린 자세가 0이라 최소는 0 이하, 최대는 0 이상입니다`);
  return [name, v];
});
// 부위나 본의 이름 → 본들: '왼팔' → '왼팔 본', '꼬리' → '꼬리 본1', '꼬리 본2' …
const bonesOf = (doc, name) => doc.bones.filter(b => b.name.startsWith(name) && /^( 본)?[\d-]*$/.test(b.name.slice(name.length)));
const shapes = doc => new Set([...doc.params, ...doc.corners].map(q => q.anim)); // 파라미터의 모양은 동작이 아니다

// 모든 동작에서 범위를 넘는 관절. layers는 anim 위에 겹쳐서 잰다
function over(doc, plan, anim, layers = []) {
  const list = ranges(plan), setup = B.setupWorld(doc), bad = []; if (!list.length) return bad;
  const spot = world => b => { const m = world[b.name], at = b.parent ? B.mul(B.inv(world[b.parent]), m) : m; return [Math.atan2(at[1], at[0]) * 180 / Math.PI, at[4], at[5]]; };
  const rest = spot(setup), joints = list.map(([name, v]) => ({ name, v, bones: bonesOf(doc, name).map(b => [b, rest(b)]), turn: [0, ''], far: [0, ''] }));
  for (const q of joints) if (!q.bones.length && !doc.slots.some(s => s.name === q.name)) bad.push(`범위의 '${q.name}': 그런 부위나 본이 없어서 검사하지 못했습니다`);
  const shape = shapes(doc), films = [[anim, layers], ...Object.keys(doc.anims).filter(n => n !== anim && !shape.has(n)).map(n => [n, []])];
  for (const [n, on] of films) for (const p of Core.film(doc, { anim: n, layers: on }).frames()) { const now = spot(p.world); for (const q of joints) for (const [b, r] of q.bones) {
    const s = now(b), a = B.wrap(s[0] - r[0]), d = Math.hypot(s[1] - r[1], s[2] - r[2]), past = v => Math.max(q.v[0] - v, v - q.v[1]);
    if (past(a) > Math.max(.5, q.turn[1] ? past(q.turn[0]) : 0)) q.turn = [a, n]; if (q.v[2] !== undefined && d > Math.max(q.v[2] + 1, q.far[0])) q.far = [d, n]; } }
  for (const { name, v, turn, far } of joints) {
    if (turn[1]) bad.push(`${name}: '${turn[1]}'에서 ${turn[0].toFixed(1)}도까지 돕니다(정한 범위는 ${v[0]}~${v[1]}도)`);
    if (far[1]) bad.push(`${name}: '${far[1]}'에서 ${far[0].toFixed(0)}px까지 옮겨집니다(정한 범위는 ${v[2]}px)`);
  }
  return bad;
}

// 끝까지 돌린 자세들: 관절마다 [최소, 그린 자세, 최대]. 축 둘레만 크게 본다. IK가 잡은 것(디딘 다리, 짚은 팔)은 제 힘으로 돌지 않으므로 뺀다
function extremes(p, plan, size) {
  const keep = p.doc, setup = B.setupWorld(keep), held = new Set(keep.ik.flatMap(k => k.bones));
  return ranges(plan).filter(([, v]) => v[0] || v[1]).map(([name, v]) => [name, v, bonesOf(keep, name).filter(b => !held.has(b.name))]).filter(([, , bones]) => bones.length).map(([name, v, bones]) => {
    const [, , , , x, y] = setup[bones[0].name], r = Math.max(.07 * Math.max(...Object.values(keep.images).map(im => im.h)), .9 * bones.reduce((s, b) => s + b.len, 0)), box = [x - r, y - r, x + r, y + r].map(Math.round);
    const shots = [v[0], 0, v[1]].map(a => { p.edit(bones.map(b => ({ op: 'keys', anim: '끝까지', bone: b.name, rotate: [[0, a]] }))); const { im } = p.render({ anim: '끝까지', size, box, background: [.78, .8, .83, 1] }); p.doc = keep; return im; });
    return { name, v, shots };
  });
}
module.exports = { ranges, over, extremes, bonesOf };
