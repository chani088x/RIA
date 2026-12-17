/* 모든 기능을 섞은 문서를 무작위로 만들고, runtime.js로 재생한 결과를 적는다. Program.cs가 C# 결과와 비교한다.
   node unity/test/make.js > unity/test/cases.json && dotnet run --project unity/test */
const B = require('../../runtime.js');
let seed = 1;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const num = (a, b) => +(a + (b - a) * rnd()).toFixed(3), pick = a => a[Math.floor(rnd() * a.length)], list = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const keys = (f, c = true) => { let t = rnd() < .5 ? 0 : num(0, .2); return list(1 + Math.floor(rnd() * 4), () => { const k = { t: +t.toFixed(3), v: f() }, r = rnd(); t += num(.05, .4); if (c && r < .3) k.c = 'step'; else if (c && r < .7) k.c = [num(0, 1), num(-.5, 1.5), num(0, 1), num(-.5, 1.5)]; return k; }); };
const some = (names, f) => Object.fromEntries(names.filter(() => rnd() < .7).map(n => [n, f(n)]));

function makeDoc() {
  const bones = [{ name: 'b0', parent: null, x: 0, y: 0, rot: num(-30, 30), sx: 1, sy: 1, len: 20 }];
  for (let i = 1; i < 12; i++) bones.push({ name: 'b' + i, parent: i < 4 ? 'b' + (i - 1) : 'b' + Math.floor(rnd() * i), x: num(-60, 60), y: num(-60, 60), rot: num(-180, 180),
    sx: rnd() < .2 ? -1 : num(.6, 1.5), sy: rnd() < .2 ? -1 : num(.6, 1.5), len: rnd() < .15 ? 0 : num(10, 60),
    ...(rnd() < .3 ? { shx: num(-30, 30), shy: num(-30, 30) } : {}), ...(rnd() < .2 ? { noRot: true } : {}), ...(rnd() < .2 ? { noScale: true } : {}) });
  const names = bones.map(b => b.name), child = bones.find(b => b.parent && b.parent !== 'b0'), w = n => { const a = list(3, () => list(n, () => rnd() < .3 ? 0 : rnd())); for (let i = 0; i < n; i++) { const s = a.reduce((t, r) => t + r[i], 0) || 1; a.forEach(r => r[i] /= s); } return Object.fromEntries([1, 4, 7].map((b, j) => ['b' + b, a[j]])); };
  const tf = () => ({ x: num(-20, 20), y: num(-20, 20), rot: num(-90, 90), sx: num(.5, 1.5), sy: num(-1.5, 1.5) }), uvs = n => list(n * 2, () => num(0, 1));
  const atts = { quad: { q: { image: 'A', ...tf() }, r: { image: 'B', ...tf() } }, mesh: { m: { image: 'B', ...tf(), uvs: uvs(5), tris: [0, 1, 2, 2, 3, 4], hull: 5, weights: w(5) } },
    clip: { c: { clip: true, end: pick(['quad', null]), w: 50, h: 40, ...tf(), uvs: uvs(4), tris: [0, 1, 2, 0, 2, 3], hull: 4 } },
    box: { b: { box: true, w: 200, h: 200, ...tf(), uvs: [0, 0, 1, 0, 1, 1, 0, 1, .5, .5], tris: [0, 1, 4], hull: 4, ...(rnd() < .5 ? { weights: w(5) } : {}) } },
    way: { p: { path: true, closed: rnd() < .5, w: 100, h: 80, ...tf(), uvs: uvs(5), tris: [], hull: 5, ...(rnd() < .5 ? { weights: w(5) } : {}) } } };
  const slots = Object.keys(atts).map(name => ({ name, bone: pick(names), att: Object.keys(atts[name])[0], color: list(4, () => num(0, 1)), blend: pick(['normal', 'add', 'multiply', 'screen', 'overlay']) })), sn = slots.map(s => s.name);
  const ik = [{ name: 'i1', bones: [pick(names)], target: pick(names), bend: 1, mix: [num(0, 1)] }, { name: 'i2', bones: [child.parent, child.name], target: pick(names), bend: pick([1, -1]), mix: [1] }];
  const transform = ['t', 'u'].map(name => ({ name, bones: [pick(names), pick(names)], target: pick(names), mix: [num(-1.2, 1.2), num(-1.2, 1.2), num(0, 1)], ...(name === 'u' && { local: true }) }));
  const path = [{ name: 'p', slot: 'way', bones: ['b5', 'b6'], position: [num(-.2, 1.2)], spacing: [num(-5, 20)], mix: [num(0, 1), num(0, 1)] }];
  const physics = [{ name: 'h', bones: ['b8', 'b9', 'b10'], inertia: num(0, 1), strength: num(0, 300), damping: num(0, .5), gravity: num(-300, 300), wind: num(-100, 100), drag: num(0, 30), hang: num(0, 1), gust: num(0, 20), limit: pick([0, num(5, 40)]), mix: [num(0, 1)] }];
  const shuffled = () => [...sn].sort(() => rnd() - .5);
  const params = list(3, i => ({ name: 'w' + i, anim: '모양' + i, min: num(-1, -.2), max: num(.5, 2), value: [rnd() < .5 ? 0 : num(-.1, .4)] })), corners = [{ anim: '모양3', at: { w0: 1, w1: 1 } }, { anim: '모양4', at: { w2: -.2, w0: .45 } }].map(c => ({ ...c, at: Object.fromEntries(Object.entries(c.at).map(([n, v]) => [n, Math.min(v, params.find(p => p.name === n).max)])) }));
  const lattices = list(3, i => { const cols = pick([2, 3, 5]), rows = pick([2, 3, 4]); return { name: 'l' + i, bone: i ? pick(names) : 'b0', slots: rnd() < .3 ? [pick(sn), pick(sn)] : [], x: num(-30, 30), y: num(-30, 30), rot: num(-180, 180), w: num(40, 300), h: num(40, 300), cols, rows, points: Array(cols * rows * 2).fill(0) }; });
  const shape = () => { const { params, ...a } = anim(); for (const g in a) if (rnd() < .4) delete a[g]; return a; };
  const anim = () => ({
    bones: some(names, () => ({ rotate: keys(() => [num(-200, 200)]), translate: keys(() => [num(-30, 30), num(-30, 30)]), scale: keys(() => [num(-1.5, 1.5), num(.5, 1.5)]), ...(rnd() < .4 ? { shear: keys(() => [num(-30, 30), num(-30, 30)]) } : {}) })),
    slots: some(sn, n => ({ att: keys(() => pick([...Object.keys(atts[n]), null]), false), color: keys(() => list(4, () => num(0, 1))) })),
    deform: { mesh: { m: keys(() => list(10, () => num(-10, 10))) }, quad: { q: keys(() => list(8, () => num(-10, 10))) } },
    ik: { i1: { mix: keys(() => [num(0, 1)]) } }, transform: { t: { mix: keys(() => [num(-1.2, 1.2), num(-1.2, 1.2), num(0, 1)]) } },
    path: { p: { position: keys(() => [num(-.5, 1.5)]), spacing: keys(() => [num(0, 20)]), mix: keys(() => [num(0, 1), num(0, 1)]) } }, physics: { h: { mix: keys(() => [num(0, 1)]) } }, params: some(params.map(p => p.name), () => ({ value: keys(() => [num(-1.4, 2.4)]) })), lattices: some(lattices.map(l => l.name), n => ({ points: keys(() => lattices.find(l => l.name === n).points.map(() => num(-15, 15))) })),
    draw: { all: { order: keys(shuffled, false) } }, events: { '발소리 "왼"\n': { fire: keys(() => pick(['', 'A']), false) }, b: { fire: keys(() => 'B', false) }, 빈것: {} },
  });
  return B.validate({ version: 3, bones, slots, ik, transform, path, physics, params, corners, lattices, anims: { x: anim(), y: anim(), z: {}, ...Object.fromEntries(list(5, i => ['모양' + i, shape()])) }, skins: { default: atts, alt: { quad: { q: { image: 'B' } }, mesh: { n: { image: 'A', ...tf() } } } },
    images: { A: { w: 64, h: 32, page: 0, x: 2, y: 40 }, B: { w: 30, h: 70, page: 1, x: 10, y: 5 } }, pages: [{ file: 'a.png', w: 128, h: 100 }, { file: 'a-1.png', w: 64, h: 90 }] });
}
const one = () => {
  const doc = makeDoc(), data = JSON.parse(JSON.stringify(doc)), p = new B.Player(data), got = [];
  p.onevent = (n, t) => got.push(n + ':' + t);
  const steps = list(40, i => {
    const s = { dt: pick([0, 1 / 60, 1 / 60, .05, .3, 1.1]), skin: pick(['default', 'alt', 'default', '없는 스킨']) };
    const play = track => [pick(track ? ['x', 'y', 'z', null, '모양0'] : ['x', 'y', 'z']), pick([0, .1, .4]), rnd() < .6, track, pick([1, 1, 2, .5, 0, -1]), track ? pick([1, 1, .7, .3]) : 1, track > 0 && rnd() < .3];
    s.play = [...(!i || rnd() < .15 ? [play(0)] : []), ...(rnd() < .15 ? [play(1)] : []), ...(rnd() < .1 ? [play(2)] : [])];
    s.point = [num(-150, 150), num(-150, 150)];
    if (rnd() < .2) s.move = [num(-50, 50), num(-50, 50)];
    p.skin = s.skin;
    for (const [n, fade, loop, track, speed, alpha, add] of s.play) Object.assign(p.play(n, fade, loop, track), { speed, alpha, add });
    if (rnd() < .3) { s.set = [pick(['w0', 'w1', 'w2']), pick([null, num(-1.2, 2.2), num(-1.2, 2.2)]), pick([1, 1, .4])]; p.set(...s.set); }
    if (s.move) p.move(...s.move);
    got.length = 0;
    p.update(s.dt);
    s.events = [...got]; s.hit = p.hit(...s.point);
    s.world = data.bones.flatMap(b => p.world[b.name]);
    s.slots = B.drawOrder(data, p.pose).map(slot => {
      const pose = p.pose.slots[slot.name], att = B.attachment(data, p.skin, slot.name, pose.att), im = att?.image && data.images[att.image], pg = im && data.pages[im.page];
      return { name: slot.name, color: pose.color, verts: att && B.worldVerts(data, p.setup, p.world, slot, att, p.pose), page: im ? im.page : -1,
        uv: im && (att.uvs || B.QUAD.uvs).map((v, j) => j & 1 ? 1 - (im.y + v * im.h) / pg.h : (im.x + v * im.w) / pg.w) };
    });
    return s;
  });
  return { doc: JSON.stringify(doc), steps };
};
// 납작하게 눌린 본이 겹치면 값이 수백만까지 튀어서 두 언어의 반올림 차이만 남는다. 그런 문서는 다시 뽑는다
const cases = list(60, () => { let c; do c = one(); while (c.steps.some(s => s.world.some(v => Math.abs(v) > 1e4))); return c; });
process.stdout.write(JSON.stringify(cases));
