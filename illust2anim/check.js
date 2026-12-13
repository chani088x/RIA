// 만든 애니메이션을 숫자로 검사한다: 발이 미끄러지는지, 숨 쉴 때 몸이 커지는지, 천이 뒤집히는지, 반복되는 곳에서 튀는지.
// node check.js <파일.bones.json> 으로 따로 돌릴 수도 있다. i2a가 만들 때마다 돌린다.
'use strict';
const path = require('path'), BONE = path.join(__dirname, '..', 'bone-editor'), B = require(path.join(BONE, 'runtime.js')), Core = require(path.join(BONE, 'core.js'));

function check(doc, anim = '대기') {
  if (!doc.anims[anim]) return [];
  const bad = [], setup = B.setupWorld(doc), big = Math.max(...Object.values(doc.images).map(im => Math.max(im.w, im.h))), dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
  const film = (layers, f) => { const out = []; for (const p of Core.film(doc, { anim, layers }).frames()) out.push(f(p)); return out; }; // 장마다 같은 물체를 고쳐 쓰므로 그 자리에서 값을 꺼낸다
  const size = w => [Math.hypot(w[0], w[1]), Math.hypot(w[2], w[3])], body = ['골반', '몸통', '머리'].filter(n => setup[n]);
  const solo = film([], p => body.map(n => size(p.world[n]))); // 숨은 대기만 보고 잰다. 둘러보기는 몸을 일부러 좁힌다
  body.forEach((n, i) => { const want = size(setup[n]), grow = Math.max(...solo.flatMap(f => f[i].map((v, k) => Math.abs(v / want[k] - 1)))); if (grow > .005) bad.push(`${n}: 숨 쉴 때 크기가 ${(grow * 100).toFixed(1)}% 바뀝니다`); });
  const feet = doc.ik.map(k => doc.bones.find(b => b.name === k.bones.at(-1))).filter(b => /다리/.test(b.name)), meshes = doc.slots.map(s => [s, doc.skins.default[s.name]?.[s.att]]).filter(([, a]) => a?.image && a.uvs);
  const full = film(['눈깜빡임', '둘러보기'].filter(n => doc.anims[n]), p => [feet.map(({ name, len }) => { const w = p.world[name]; return [w[0] * len + w[4], w[1] * len + w[5]]; }), meshes.map(([s, a]) => Float64Array.from(B.worldVerts(doc, setup, p.world, s, a, p.pose.deform[s.name])))]);
  feet.forEach(({ name }, i) => { const d = Math.max(...full.map(([at]) => dist(at[i], full[0][0][i]))); if (d > .001 * big) bad.push(`${name}: 발이 ${d.toFixed(1)}px 미끄러집니다`); });
  meshes.forEach(([s, a], m) => {
    const V = full.map(f => f[1][m]), at = (v, i) => [v[i * 2], v[i * 2 + 1]], area = (v, t) => { const [p, q, r] = t.map(i => at(v, i)); return ((q[0] - p[0]) * (r[1] - p[1]) - (r[0] - p[0]) * (q[1] - p[1])) / 2; };
    const base = B.worldVerts(doc, setup, setup, s, a), tris = Array.from({ length: a.tris.length / 3 }, (_, i) => a.tris.slice(i * 3, i * 3 + 3)).map(t => [t, area(base, t)]).filter(([, v]) => Math.abs(v) > 8), all = tris.reduce((n, [, v]) => n + Math.abs(v), 0) || 1;
    const flip = Math.max(...V.map(v => tris.reduce((n, [t, w]) => n + (area(v, t) / w < 0 ? Math.abs(w) : 0), 0))) / all; if (flip > .002) bad.push(`${s.name}: 천이 접혀 뒤집히는 곳이 있습니다(넓이의 ${(flip * 100).toFixed(1)}%)`);
    const steps = V.map((v, f) => { const w = V[(f + 1) % V.length]; let far = 0; for (let i = 0; i < v.length / 2; i++) far = Math.max(far, dist(at(v, i), at(w, i))); return far; }), seam = Math.max(steps.pop(), steps.shift()), most = Math.max(...steps); // 시간을 더하다 생긴 오차로 튐이 첫 장 다음에 오기도 한다
    if (seam > 1.5 * most + .001 * big) bad.push(`${s.name}: 반복되는 곳에서 ${seam.toFixed(1)}px 튑니다(다른 장은 최대 ${most.toFixed(1)}px)`);
  });
  return bad;
}
module.exports = { check };
if (require.main === module) { const { Project } = require(path.join(BONE, 'project.js')), bad = check(Project.open(process.argv[2]).doc); console.log(bad.join('\n') || '움직임 검사 통과'); process.exitCode = bad.length ? 1 : 0; }
