// 2.5D 돌림 본: 끄는 본 '<이름>돌림' 하나와 똑같이 반대로 가는 '<이름>반전' 하나로 그림에 앞뒤를 만든다. 옮긴 만큼 앞은 따라오고 가장자리와 뒤는 반대로 간다.
// 비율은 손으로 칠하지 않고 앞뒤 깊이에서 계산한다. 얼굴은 그림에서 이미 돌아간 각도를 재어, 정면이면 윤곽을 반대로 밀고 돌아가 있을수록 같이 가게 한다.
// 쓰는 법은 .agents/skills/turn-bones-25d. 다듬기.js에서는 turnPair(p, 설계), 명령줄에서는 node turnpair.js <프로젝트> <설계.json>
'use strict';
const path = require('path'), ROOT = path.join(__dirname, '..', 'bone-editor'), B = require(path.join(ROOT, 'runtime.js')), Geom = require(path.join(ROOT, 'geom.js')), turner = require('./turn.js'), { measure, volume } = require('./head.js');
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), mix = (a, b, k) => a + (b - a) * k, slope = (v, a, b) => { const k = clamp((v - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); }, r3 = v => Math.round(v * 1e3) / 1e3;
const FRONT = .48, EDGE = .3, BACK = -.18; // turn.js의 깊이(얼굴 폭 단위): 얼굴 가운데, 얼굴 윤곽, 긴 뒷머리 끝

// 슬롯들에 보이는 그림의 범위와 점. head.js의 measure가 받는 모양
function pixels(p, home, names) {
  const pts = [names].flat().flatMap(name => {
    const s = p.doc.slots.find(s => s.name === name), a = s && p.doc.skins.default[name]?.[s.att]; if (!a?.image) throw new Error(`'${name}' 슬롯에 그림이 없습니다`);
    const { w, h } = p.doc.images[a.image], on = p.alpha(a.image), m = B.mul(home[s.bone], B.mat(a)), step = Math.max(1, Math.round(Math.max(w, h) / 200)), seen = [];
    for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) if (on[y * w + x] > 128) seen.push(B.apply(m, x - w / 2, h / 2 - y));
    return seen;
  });
  if (!pts.length) throw new Error(`'${names}'에 보이는 그림이 없습니다`);
  const [l, r, b, t] = [0, 1].flatMap(i => [Math.min, Math.max].map(f => pts.reduce((v, q) => f(v, q[i]), pts[0][i])));
  return { l, r, b, t, cx: (l + r) / 2, cy: (b + t) / 2, each: f => pts.forEach(q => f(...q)) };
}
// 그려진 각도(도)에 따라 얼굴 윤곽이 따라가는 비율. 정면이면 push만큼 반대로, 25도 넘게 돌아가 있으면 거의 같이 간다(그때 윤곽을 밀면 볼이 함몰돼 보인다)
const edgeRatio = (angle, push = .15) => mix(-push, .6, slope(Math.abs(angle), 5, 25));
// 깊이 → 돌림 본을 따라가는 비율. 음수면 반대로 간다
const ratio = (z, edge, front) => clamp(z >= EDGE ? mix(edge, front, z < FRONT ? 1 - (1 - (z - EDGE) / (FRONT - EDGE)) ** (4 / 3) : 1 + (z - FRONT) / (FRONT - EDGE)) : mix(-.5, edge, (z - BACK) / (EDGE - BACK)), -.5, 1);

function turnPair(p, { 이름: name, 본: base, 얼굴: face, 둥근것: round, 그림: pics = {}, 따라가기: rides = {}, 선: lines = [], 앞: front = .8, 윤곽: push = .15, 거리: reach, 조종판: pad }) {
  const home = B.setupWorld(p.doc), bone = n => p.doc.bones.find(b => b.name === n) || (() => { throw new Error(`본 '${n}'이(가) 없습니다`); })(), turn = `${name}돌림`, back = `${name}반전`; bone(base);
  if (!face === !round) throw new Error("'얼굴'이나 '둥근것' 하나를 정해 주세요");
  let at, size, angle = 0, depth, limit = [1, 1], edge = -push;
  if (face) {
    if (face.눈) { const of = n => n && pixels(p, home, n), hair = of(face.앞머리), [L, R] = face.눈.map(of).sort((a, b) => a.cx - b.cx); face = { 각도: face.각도, ...measure({ eyes: [L, R], nose: of(face.코), mouth: of(face.입), face: of(face.얼굴), hair }), 정수리: hair?.t }; }
    const box = volume(face, face.정수리 ?? -Infinity); if (face.각도 !== undefined) box.lean = .46 * box.face * Math.sin(face.각도 * Math.PI / 180); // 잰 각도가 눈으로 본 것과 다르면 적은 값을 쓴다. 화면 왼쪽을 보면 음수
    const [a, b] = [Math.cos(box.tilt), Math.sin(box.tilt)]; size = box.face; angle = turner(box).turned * 180 / Math.PI;
    at = [box.at[0] + box.lean * a, box.at[1] + box.lean * b]; const t = turner({ ...box, at, lean: 0 }); // 깊이의 꼭대기를 머리 가운데가 아니라 그려진 중심선에 둔다
    edge = edgeRatio(angle, push); if (Math.abs(angle) > 8) limit[angle > 0 ? 0 : 1] = .35; // 이미 돌아간 얼굴은 반대쪽으로 10도까지만: sin 10 / sin 30
    depth = (x, y, f, more) => ratio((typeof f === 'number' ? f : Math.max(f === '얼굴' ? EDGE : -1, (t.form[f]?.z || (() => { throw new Error(`깊이는 숫자나 얼굴, 앞머리, 귀, 뒷머리입니다: ${f}`); })())(((x - at[0]) * a + (y - at[1]) * b) / size, ((y - at[1]) * a - (x - at[0]) * b) / size))) + more, edge, front); // 얼굴은 윤곽보다 뒤로 가지 않는다: 먼 쪽 볼이 접힌다
  } else {
    const [rx, ry] = round.반지름; at = round.가운데; size = 2 * Math.min(rx, ry); // 공이나 통은 어느 쪽에서 보아도 윤곽이 같아서 각도를 잴 것이 없다
    depth = (x, y, f, more) => typeof f === 'number' ? clamp(f + more, -1, 1) : (q => q < 1 ? mix(-push, front, Math.sqrt(1 - q)) : -push * (1 - slope(q, 1, 3)))(((x - at[0]) / rx) ** 2 + (round.통 ? 0 : ((y - at[1]) / ry) ** 2)) + more; // 둥근 곳 밖으로 이어진 그림(손에 붙은 팔)은 서서히 그대로 둔다
  }
  p.edit([{ op: 'bone', name: turn, parent: base, from: at }, { op: 'bone', name: back, parent: base, from: at }, { op: 'follow', bone: back, target: turn, mix: [-1, -1, -1], local: true }]);
  // 따라가는 본: 위의 본이 이미 따라간 만큼을 빼고 나머지만 더한다. 위의 본부터 계산한다
  const gone = {}, lead = n => { for (; n; n = bone(n).parent) if (n in gone) return gone[n]; return 0; };
  for (const n in rides) bone(n);
  for (const b of p.doc.bones.filter(b => b.name in rides)) { const r = depth(...home[b.name].slice(4), rides[b.name], 0), m = r3(r - lead(b.parent)); gone[b.name] = r; if (m) p.edit([{ op: 'follow', bone: b.name, target: turn, mix: [0, m, 0], local: true }]); }
  const slots = Object.keys(pics), rows = [];
  for (const n of slots) if (!p.doc.skins.default[n]?.[p.doc.slots.find(s => s.name === n)?.att]?.uvs) p.edit([{ op: 'mesh', slots: n }]);
  for (const l of lines) p.edit([{ op: 'line', slots: l.그림, points: l.점, ...(l.간격 && { gap: l.간격 }) }]);
  for (const n of slots) {
    const s = p.doc.slots.find(s => s.name === n), g = p.doc.skins.default[n][s.att], v = B.worldVerts(p.doc, home, home, s, g), count = v.length / 2, W = g.weights ||= { [s.bone]: Array(count).fill(1) }, T = Array(count).fill(0), R = Array(count).fill(0), all = [];
    for (let i = 0; i < count; i++) {
      const [x, y] = [v[i * 2], v[i * 2 + 1]], near = l => Math.min(...l.점.slice(1).map((q, k) => Geom.distSeg(x, y, ...l.점[k], ...q))) / (.07 * size), more = lines.reduce((sum, l) => sum + (l.그림 === n && near(l) < 1 ? (l.깊이 ?? .06) * (1 - near(l) ** 2) ** 2 : 0), 0);
      const want = depth(x, y, pics[n], more), S = Object.keys(W).reduce((sum, b) => sum + W[b][i] * lead(b), 0), q = want > S ? (want - S) / (1 - S) : (want - S) / (1 + S); // 묶인 본들이 이미 따라간 만큼(S)을 빼고 모자란 만큼만 돌림 본이나 반전 본에 준다
      for (const b in W) W[b][i] *= 1 - Math.abs(q); (q > 0 ? T : R)[i] = Math.abs(q); all.push(want);
    }
    if (T.some(Boolean)) W[turn] = T; if (R.some(Boolean)) W[back] = R; rows.push([n, r3(Math.min(...all)), r3(Math.max(...all))]);
  }
  // 가운데가 윤곽보다 폭의 13% 넘게 더 가면 볼이 눌려 접힌다. 그래서 윤곽을 많이 밀수록 조금만 끈다
  // 값 둘(-1~1)로 끈다. 뷰어의 막대와 에디터의 조종판이 이 값을 움직인다
  const far = reach ?? Math.min(.3, .13 / Math.max(front - edge, .01)) * size, m = home[base], det = m[0] * m[3] - m[1] * m[2], own = (dx, dy) => [r3((dx * m[3] - dy * m[2]) / det), r3((dy * m[0] - dx * m[1]) / det)], [X, Y] = [`${name}X`, `${name}Y`];
  p.edit([{ op: 'keys', anim: X, bone: turn, translate: [[0, ...own(-far * limit[0], 0)], [1, 0, 0], [2, ...own(far * limit[1], 0)]] }, { op: 'keys', anim: Y, bone: turn, translate: [[0, ...own(0, -.6 * far)], [1, 0, 0], [2, ...own(0, .6 * far)]] }, { op: 'addParam', anim: X }, { op: 'addParam', anim: Y }, { op: 'control', params: [X, Y], name, at: pad || [at[0] + 1.5 * size, at[1]], bone: base }]);
  return { 각도: Math.round(angle), 가운데: at.map(Math.round), 폭: Math.round(size), 그림: rows, 본: Object.entries(gone).map(([n, r]) => [n, r3(r)]) };
}
module.exports = { turnPair, edgeRatio };

if (require.main === module) {
  const [file, spec] = process.argv.slice(2), { Project } = require(path.join(ROOT, 'project.js'));
  if (!spec) { console.error('쓰는 법: node turnpair.js <프로젝트.bones.json> <설계.json>'); process.exit(1); }
  const p = Project.open(file), list = [JSON.parse(require('fs').readFileSync(spec, 'utf8'))].flat();
  for (const s of list) { const r = turnPair(p, s); console.log(`${s.이름}: 이미 돌아간 각도 ${r.각도}도\n${[...r.그림.map(([n, a, b]) => `  그림 ${n}: ${a} ~ ${b}`), ...r.본.map(([n, v]) => `  본 ${n}: ${v}`)].join('\n')}`); }
  p.save(file);
}
