// 만든 애니메이션을 숫자로 검사한다: 발이 미끄러지는지, 숨 쉴 때 몸이 커지는지, 천이 뒤집히는지, 반복되는 곳에서 튀는지, 입이 제자리에서 끊기지 않고 여닫히는지, 닿아 있던 부위가 떨어지는지.
// 흔들림을 끄고 한 번, 켜고 한 번 검사한다(stages). 끈 채로 걸리면 동작 탓이고, 켰을 때만 걸리면 흔들림 탓이다.
// node check.js <파일.bones.json> [애니메이션] 으로 따로 돌릴 수도 있다. i2a가 만들 때마다 돌린다.
'use strict';
const path = require('path'), BONE = path.join(__dirname, '..', 'bone-editor'), B = require(path.join(BONE, 'runtime.js')), Core = require(path.join(BONE, 'core.js')), { touch, pin } = require('./touch.js'), { guess } = require('./tree.js'), { over } = require('./range.js');

// 닿아 있던 부위들이 함께 움직이는지: 맞닿은 자리 가운데 벌어지지 않는 곳(관절)이 있으면 이어진 것이다. 이어진 것끼리 묶어서, 가장 큰 덩어리와 따로 노는 것들을 알린다
function apart(doc, anim, alpha, plan) {
  const setup = B.setupWorld(doc), xs = v => v.filter((_, i) => !(i % 2)), ys = v => v.filter((_, i) => i % 2);
  if (!plan && doc.slots.some(s => s.name === '배경')) return []; // 배경의 물건은 저마다 따로 논다
  const list = doc.slots.map(s => ({ s, a: doc.skins.default[s.name]?.[s.att] })).filter(({ s, a }) => a?.image && !/배경|눈|흰자|^코|^입/.test(s.name) && (plan?.부위?.[s.name]?.움직임 || guess(s.name)) !== '떠있음'); if (list.length < 2) return [];
  for (const q of list) { q.rest = B.worldVerts(doc, setup, setup, q.s, q.a); q.tris = q.a.uvs ? q.a.tris : [0, 1, 2, 0, 2, 3]; }
  const X = list.flatMap(q => xs(q.rest)), Y = list.flatMap(q => ys(q.rest)), range = v => v.reduce(([a, b], n) => [Math.min(a, n), Math.max(b, n)], [Infinity, -Infinity]), [l, r] = range(X), [b, t] = range(Y), mx = (l + r) / 2, big = Math.max(r - l, t - b);
  for (const q of list) q.each = f => { // 본을 심은 그대로의 자세에서 불투명한 점들
    const im = doc.images[q.a.image], on = alpha(q.a.image), c = B.worldVerts(doc, setup, setup, q.s, { ...q.a, uvs: undefined, weights: undefined }), step = Math.max(1, Math.round(Math.max(im.w, im.h) / 300)); // 모서리 순서: 왼쪽 아래, 오른쪽 아래, 오른쪽 위, 왼쪽 위
    for (let j = 0; j < im.h; j += step) for (let i = 0; i < im.w; i += step) if (on[j * im.w + i] > 100) { const u = (i + .5) / im.w, v = (j + .5) / im.h; f(c[6] + (c[4] - c[6]) * u + (c[0] - c[6]) * v - mx, c[7] + (c[5] - c[7]) * u + (c[1] - c[7]) * v - b); } };
  const T = touch(list, [r - l, t - b]), follow = (q, at) => { const { ids, w } = pin(q.rest, q.tris, at); return v => [0, 1].map(c => ids.reduce((n, k, i) => n + v[k * 2 + c] * w[i], 0)); };
  const line = i => plan?.부위?.[list[i].s.name], tied = (i, j) => line(i)?.붙은곳 === list[j].s.name || line(j)?.붙은곳 === list[i].s.name;
  const pairs = []; for (let i = 0; i < list.length; i++) for (let j = 0; j < i; j++) if (tied(i, j) || T.much(i, j) >= Math.max(3, .03 * Math.min(T.size[i], T.size[j]))) { // 고루 24곳과, 관절이 있을 두 본의 뿌리 가까이 12곳씩
    const all = T.shared(i, j).map(([x, y]) => [x + mx, y + b]), step = Math.ceil(all.length / 24), by = k => { const [, , , , x, y] = setup[list[k].s.bone], d = v => Math.hypot(v[0] - x, v[1] - y); return all.slice().sort((p, q) => d(p) - d(q)).slice(0, 12); };
    if (all.length) pairs.push({ i, j, spots: [...all.filter((_, k) => !(k % step)), ...by(i), ...by(j)].map(v => ({ a: follow(list[i], v), b: follow(list[j], v), far: 0 })) }); }
  let n = 0; for (const p of Core.film(doc, { anim }).frames()) { if (n++ % 4) continue; const V = list.map(q => B.worldVerts(doc, setup, p.world, q.s, q.a, p.pose)); for (const { i, j, spots } of pairs) for (const s of spots) { const [p, q] = [s.a(V[i]), s.b(V[j])]; s.far = Math.max(s.far, Math.hypot(p[0] - q[0], p[1] - q[1])); } }
  const up = list.map((_, i) => i), root = i => up[i] === i ? i : root(up[i]), sets = {}, far = p => Math.min(...p.spots.map(s => s.far)); // 땅을 디딘 다리는 휘지도 늘어나지도 않아서 숨 쉬는 몸과 조금 어긋난다. 윗옷과 아래옷도 숨 쉬는 만큼 어긋난다
  // 고개를 돌리면 얼굴과 그 위의 것들이 옷깃 위를 미끄러진다: 각도X와 각도Y가 그 본을 옮기거나 격자로 휘는 거리만큼은 벌어져도 된다
  const turn = list.map(({ s }) => { const up = []; for (let b = doc.bones.find(o => o.name === s.bone); b; b = doc.bones.find(o => o.name === b.parent)) up.push(b.name);
    return Math.max(0, ...['각도X', '각도Y'].flatMap(n => [...up.map(b => doc.anims[n]?.bones?.[b]?.translate), ...doc.lattices.filter(l => up.includes(l.bone) && (!l.slots.length || l.slots.includes(s.name))).map(l => doc.anims[n]?.lattices?.[l.name]?.points)]).flatMap(keys => keys || []).flatMap(k => k.v.map((x, i) => i % 2 ? 0 : Math.hypot(x, k.v[i + 1])))); });
  for (const p of pairs) if (far(p) - Math.max(turn[p.i], turn[p.j]) < ([p.i, p.j].some(i => line(i)?.움직임 === '딛기') || [p.i, p.j].map(i => list[i].s.bone).sort().join() === '골반,몸통' ? .008 : .004) * big) up[root(p.i)] = root(p.j);
  list.forEach((_, i) => (sets[root(i)] ||= []).push(i));
  return Object.values(sets).sort((a, b) => b.length - a.length)
    .slice(1).flatMap(set => { if (set.some(i => [null, '배경'].includes(line(i)?.붙은곳))) return []; // 바닥이나 배경에 저마다 놓인 것
      const gap = Math.min(...pairs.filter(p => set.includes(p.i) !== set.includes(p.j)).map(far)); return Number.isFinite(gap) ? [`${set.map(i => list[i].s.name).join(', ')}: 닿아 있던 부위에서 ${gap.toFixed(0)}px 떨어집니다. 붙은 곳과 축이 맞는지 보세요`] : []; });
}

// 메시가 접혀 뒤집힌 넓이의 비율. base: 그린 그대로의 점들
const area = (v, [i, j, k]) => ((v[j * 2] - v[i * 2]) * (v[k * 2 + 1] - v[i * 2 + 1]) - (v[k * 2] - v[i * 2]) * (v[j * 2 + 1] - v[i * 2 + 1])) / 2;
function folds(a, base) {
  const tris = Array.from({ length: a.tris.length / 3 }, (_, i) => a.tris.slice(i * 3, i * 3 + 3)).map(t => [t, area(base, t)]).filter(([, v]) => Math.abs(v) > 8), all = tris.reduce((n, [, v]) => n + Math.abs(v), 0) || 1;
  return v => tris.reduce((n, [t, w]) => n + (area(v, t) / w < 0 ? Math.abs(w) : 0), 0) / all;
}

// 컨트롤러를 끝까지 끌었을 때 입체로 보이는지: 앞에 있는 것은 많이, 뒤에 있는 것은 적게 가거나 반대로 가야 한다. 모두 같은 거리를 가면 종이를 미는 것과 같다. 끝에서 그림이 접히는지도 본다
function depth(doc) {
  const bad = [], p = new B.Player({ ...doc, physics: [] }), list = doc.slots.map(s => [s, doc.skins.default[s.name]?.[s.att]]).filter(([, a]) => a?.image);
  const see = at => { for (const q of doc.params) p.set(q.name, at[q.name] ?? q.value[0]); p.update(0); return list.map(([s, a]) => Float64Array.from(B.worldVerts(doc, p.setup, p.world, s, a, p.pose))); }, rest = see({}), fold = list.map(([, a], i) => a.uvs && folds(a, rest[i]));
  for (const c of doc.controls) {
    const ends = c.params.map(n => { const q = n && doc.params.find(q => q.name === n); return q ? [q.min, q.max].filter(v => v !== q.value[0]) : []; }), torn = {};
    c.params.forEach((n, k) => { for (const v of ends[k]) {
      const go = see({ [n]: v }).flatMap((now, i) => Array.from({ length: now.length / 2 }, (_, j) => [0, 1].map(x => now[j * 2 + x] - rest[i][j * 2 + x]))), most = Math.max(...go.map(d => Math.hypot(...d))), far = go.filter(d => Math.hypot(...d) > .05 * most).map(d => d[k]).sort((a, b) => a - b), at = x => far[Math.floor((far.length - 1) * x)];
      if (most < .5) bad.push(`컨트롤러 '${c.name}': ${n}을(를) ${v}까지 끌어도 움직이는 것이 없습니다`);
      else if (at(.97) - at(.03) < .15 * most) bad.push(`컨트롤러 '${c.name}': ${n}을(를) ${v}까지 끌면 모두 똑같이 ${most.toFixed(1)}px 갑니다. 앞에 있는 것은 많이, 뒤에 있는 것은 적게 가야 입체로 보입니다`);
    } });
    for (const x of [...ends[0], null]) for (const y of [...ends[1], null]) see({ ...(x === null ? {} : { [c.params[0]]: x }), ...(y === null ? {} : { [c.params[1]]: y }) }).forEach((v, i) => { const n = list[i][0].name, f = fold[i] ? fold[i](v) : 0; if (f > .002 && f > (torn[n]?.[0] || 0)) torn[n] = [f, [x, y].filter(q => q !== null).join(', ')]; });
    for (const [n, [f, at]] of Object.entries(torn)) bad.push(`컨트롤러 '${c.name}': ${at}까지 끌면 ${n}이(가) 접혀 뒤집힙니다(넓이의 ${(f * 100).toFixed(1)}%)`);
  }
  return bad;
}

function check(doc, anim = '대기', { alpha, plan } = {}) {
  if (!doc.anims[anim]) return [];
  const bad = [], setup = B.setupWorld(doc), big = Math.max(...Object.values(doc.images).map(im => Math.max(im.w, im.h))), dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
  const film = (layers, f) => { const out = []; for (const p of Core.film(doc, { anim, layers }).frames()) out.push(f(p)); return out; }; // 장마다 같은 물체를 고쳐 쓰므로 그 자리에서 값을 꺼낸다
  const size = w => [Math.hypot(w[0], w[1]), Math.hypot(w[2], w[3])], body = ['골반', '몸통', '머리'].filter(n => setup[n]);
  const solo = film([], p => body.map(n => size(p.world[n]))); // 숨은 대기만 보고 잰다. 둘러보기는 몸을 일부러 좁힌다
  body.forEach((n, i) => { const want = size(setup[n]), grow = Math.max(...solo.flatMap(f => f[i].map((v, k) => Math.abs(v / want[k] - 1)))); if (grow > .005) bad.push(`${n}: 숨 쉴 때 크기가 ${(grow * 100).toFixed(1)}% 바뀝니다`); });
  const feet = doc.ik.filter(k => k.bones.length > 1).map(k => doc.bones.find(b => b.name === k.bones.at(-1))).filter(b => /다리/.test(b.name)), meshes = doc.slots.map(s => [s, doc.skins.default[s.name]?.[s.att]]).filter(([, a]) => a?.image && a.uvs);
  const layers = ['눈깜빡임', '둘러보기'].filter(n => doc.anims[n]), hold = Object.keys(plan?.부위 || {}).filter(n => plan.부위[n].짚은곳 !== undefined && setup[`${n} 본-target`]).map(n => doc.bones.find(b => b.name === `${n} 본`));
  const full = film(layers, p => [feet.map(({ name, len }) => { const w = p.world[name]; return [w[0] * len + w[4], w[1] * len + w[5]]; }), meshes.map(([s, a]) => Float64Array.from(B.worldVerts(doc, setup, p.world, s, a, p.pose))), hold.map(({ name, len }) => { const w = p.world[name], t = p.world[`${name}-target`]; return dist([w[0] * len + w[4], w[1] * len + w[5]], [t[4], t[5]]); })]);
  feet.forEach(({ name }, i) => { const d = Math.max(...full.map(([at]) => dist(at[i], full[0][0][i]))); if (d > .001 * big) bad.push(`${name}: 발이 ${d.toFixed(1)}px 미끄러집니다`); });
  hold.forEach(({ name }, i) => { const n = name.slice(0, -2), d = Math.max(...full.map(f => f[2][i])); if (d > .003 * big) bad.push(`${n}: 손목이 짚은 자리에서 ${d.toFixed(1)}px 벌어집니다. 팔을 '${n} 위'와 '${n} 아래'로 나누면 팔꿈치가 굽어서 붙어 있습니다`); });
  bad.push(...over(doc, plan, anim, layers));
  doc.slots.reduce((on, s) => { const a = doc.skins.default[s.name]?.[s.att]; if (a?.clip && on) bad.push(`${on.name}: 끝(${on.end})까지 가기 전에 ${s.name}이(가) 시작해서 그 사이의 그림이 엉뚱한 모양으로 잘립니다`); return a?.clip ? { name: s.name, end: a.end } : on?.end === s.name ? null : on; }, null); // 클리핑은 한 번에 하나만 켜진다
  meshes.forEach(([s, a], m) => {
    const V = full.map(f => f[1][m]), at = (v, i) => [v[i * 2], v[i * 2 + 1]], flip = Math.max(...V.map(folds(a, B.worldVerts(doc, setup, setup, s, a)))); if (flip > .002) bad.push(`${s.name}: 천이 접혀 뒤집히는 곳이 있습니다(넓이의 ${(flip * 100).toFixed(1)}%)`);
    const steps = V.map((v, f) => { const w = V[(f + 1) % V.length]; let far = 0; for (let i = 0; i < v.length / 2; i++) far = Math.max(far, dist(at(v, i), at(w, i))); return far; }), seam = Math.max(steps.pop(), steps.shift()), most = Math.max(...steps); // 시간을 더하다 생긴 오차로 튐이 첫 장 다음에 오기도 한다
    if (seam > 1.5 * most + .001 * big) bad.push(`${s.name}: 반복되는 곳에서 ${seam.toFixed(1)}px 튑니다(다른 장은 최대 ${most.toFixed(1)}px)`);
  });
  const lips = Object.entries(doc.skins.default.입 || {}).filter(([, a]) => a.image), mouth = doc.slots.find(s => s.name === '입');
  if (lips.length > 1) { // 입의 본보기 그림: 가운데가 맞고 위아래로 겹쳐야 입이 제자리에서 여닫힌다. 다문 입은 점처럼 작을 수 있어서 가장 넓은 입과 얼굴 너비로 잰다
    const box = (s, a) => { const v = B.worldVerts(doc, setup, setup, s, a), x = v.filter((_, i) => !(i % 2)), y = v.filter((_, i) => i % 2), l = Math.min(...x), r = Math.max(...x); return { x: (l + r) / 2, w: r - l, b: Math.min(...y), t: Math.max(...y) }; };
    const all = lips.map(([n, a]) => [n, box(mouth, a)]), M = box(mouth, doc.skins.default.입[mouth.att]), W = Math.max(...all.map(([, q]) => q.w)), f = doc.slots.find(s => s.name === '얼굴'), F = f?.att && box(f, doc.skins.default.얼굴[f.att]);
    for (const [n, q] of all) {
      const dx = q.x - M.x, dy = Math.max(0, q.b - M.t) || Math.min(0, q.t - M.b); // dy: 위아래로 떨어진 만큼
      if (Math.abs(dx) > .2 * W || Math.abs(dy) > .1 * W) bad.push(`${n}: '${mouth.att}'과(와) 자리가 다릅니다(가로 ${Math.round(dx)}px, 세로 ${Math.round(dy)}px)`);
      if (F && q.w > .45 * F.w) bad.push(`${n}: 얼굴에 비해 너무 큽니다(얼굴 너비의 ${Math.round(q.w / F.w * 100)}%)`);
    }
    const tall = Math.max(...all.map(([, q]) => q.t - q.b)), LIPS = ['입-윗입술', '입-아랫입술'], open = doc.params.find(q => q.anim === '입모양');
    for (const [n, a] of Object.entries(doc.anims)) { // 입술이 한 장(30분의 1초) 사이에 너무 멀리 가거나 처음과 끝이 다르면 끊겨 보인다
      const value = open && a.params?.[open.name]?.value; if (n === '입모양' || !value && !LIPS.some(s => a.deform?.[s])) continue;
      const at = (s, t) => value ? B.sample(doc.anims.입모양.deform[s]?.[s], B.shapeTime(doc, open, B.sample(value, t)[0])) : B.sample(a.deform[s]?.[s], t), end = B.duration(a), shots = Array.from({ length: Math.round(end * 30) + 1 }, (_, i) => LIPS.map(s => at(s, Math.min(end, i / 30)))), gap = (p, q) => Math.max(...p.map((v, s) => v ? v.reduce((m, _, i) => i % 2 ? m : Math.max(m, Math.hypot(v[i] - q[s][i], v[i + 1] - q[s][i + 1])), 0) : 0));
      const jump = Math.max(...shots.slice(1).map((q, i) => gap(shots[i], q))), seam = gap(shots[0], shots.at(-1));
      if (jump > .4 * tall) bad.push(`${n}: 입술이 한 장 사이에 ${jump.toFixed(1)}px 움직여 끊겨 보입니다(벌린 입 높이의 ${Math.round(jump / tall * 100)}%). 벌리고 다무는 시간을 늘려 주세요`);
      if (seam > .02 * tall) bad.push(`${n}: 반복되는 곳에서 입 모양이 바뀝니다`);
    }
  }
  if (alpha) bad.push(...apart(doc, anim, alpha, plan));
  return bad;
}
// 컨트롤러, 흔들림을 끈 동작, 흔들림을 켠 동작. 켠 쪽에는 새로 생긴 것만 남긴다
function stages(doc, anim = '대기', opt) {
  const key = s => s.replace(/-?[\d.]+(?=px|%|도)/g, ''), 동작 = check({ ...doc, physics: [] }, anim, opt), seen = new Set(동작.map(key));
  return { 컨트롤러: depth(doc), 동작, 흔들림: doc.physics.length ? check(doc, anim, opt).filter(s => !seen.has(key(s))) : [] };
}
const report = ({ 컨트롤러, 동작, 흔들림 }) => [['4 컨트롤러', 컨트롤러], ['5 동작(흔들림을 끄고)', 동작], ['6 흔들림(켰을 때 새로 생긴 것)', 흔들림]].filter(([, l]) => l.length).map(([n, l]) => `움직임 검사에서 걸린 것, ${n}:\n  ${l.join('\n  ')}`).join('\n') || '움직임 검사 통과(컨트롤러의 깊이, 흔들림을 끈 동작, 흔들림을 켠 동작)';
module.exports = { check, stages, report, depth };
if (require.main === module) {
  const { Project } = require(path.join(BONE, 'project.js')), [file, anim] = process.argv.slice(2), sheet = path.join(path.dirname(file), '설계도.json'), p = Project.open(file), bad = stages(p.doc, anim, { alpha: n => p.alpha(n), plan: require('fs').existsSync(sheet) ? JSON.parse(require('fs').readFileSync(sheet, 'utf8')) : undefined });
  console.log(report(bad)); process.exitCode = Object.values(bad).flat().length ? 1 : 0;
}
