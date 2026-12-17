// 손질의 보기: 허리에 손을 얹고 선 여우 소녀(주름치마, 코르셋, 넓은 소매, 부츠). 숫자는 그 그림의 자리라서 그대로 쓸 수 없다. 무엇을 손질하는지와 그 방법을 본다.
// i2a parts와 i2a rig가 초벌을 만든 뒤 실행한다: node 다듬기.js <프로젝트> <bone-editor 폴더>
const path = require('path'), [, , file, BONE] = process.argv, tool = f => require(path.join(BONE, f)), { Project } = tool('project.js'), B2 = tool('runtime.js');
const p = Project.open(file), T = 8, r2 = v => Math.round(v * 100) / 100;
const blink = p.doc.anims.눈깜빡임, look = p.doc.anims.둘러보기, SIDES = [['오른', -1], ['왼', 1]]; // 화면 왼쪽이 캐릭터의 오른쪽
const has = n => p.doc.slots.some(s => s.name === n), lerp = (a, b, k) => a + (b - a) * k, unit = k => Math.max(0, Math.min(1, k)), soft = k => (k = unit(k), k * k * (3 - 2 * k));

// 도구가 넣은 간단한 옷 흔들림은 걷어낸다. 이 옷은 아래에서 주름과 천의 성질에 맞춰 본을 더 잘게 심는다. 신발과 눈동자 자르기는 도구가 한 그대로 쓴다
p.edit([{ op: 'unmesh', slots: ['하의*', '상의-옷깃', '오른팔', '왼팔'] }, { op: 'slotBone', slots: '상의-지퍼고리', bone: '몸통' }, ...SIDES.map(([s]) => ({ op: 'slotBone', slots: `${s}다리-고리`, bone: `${s}다리1` })),
  { op: 'remove', type: 'bone', names: p.doc.bones.map(b => b.name).filter(n => /^치마 본|^(하의|상의)-.+ 본|다리-고리 본$|팔 소매 본$/.test(n)) }]);
for (const k of p.doc.physics) if (/머리 본/.test(k.name)) Object.assign(k, { inertia: .6, strength: 45, damping: .12 }); // 고개를 조금만 돌리는 그림이라 머리카락은 도구의 값보다 느긋하게 둔다

// ══ 본 ══
const geo = slot => { const s = p.doc.slots.find(q => q.name === slot); return [s, p.doc.skins.default[slot][s.att]]; };
const spots = slot => { const [s, g] = geo(slot), m = B2.setupWorld(p.doc)[s.bone], v = B2.bindVerts(p.doc, g); return Array.from({ length: v.length / 2 }, (_, i) => B2.apply(m, v[i * 2], v[i * 2 + 1])); };
const center = slot => { const [a, b, c, d] = box(slot); return [r2((a + c) / 2), r2((b + d) / 2)]; };
const rig = [], add = (name, parent, from, to) => rig.push({ op: 'bone', name, parent, from, to });
const chain = (name, parent, pts) => pts.slice(1).map((to, i) => { add(`${name}-${i + 1}`, i ? `${name}-${i}` : parent, pts[i], to); return `${name}-${i + 1}`; });
// 척추: 골반 → 허리 → 몸통(가슴). 숨과 기울기를 두 마디가 나눠 가진다
add('허리', '골반', [24, 2421.6], [16, 2600]); rig.push({ op: 'reparent', name: '몸통', parent: '허리' }, { op: 'moveBone', name: '몸통', from: [16, 2600] });
// 겹친 트랙은 같은 본의 값을 덮어쓴다. 둘러보기는 '고개' 본만 돌려서, 대기가 움직이는 목과 머리에 더해지게 한다
const HEAD = p.posed({}).world.머리.slice(4).map(r2);
add('고개', '목', HEAD, [HEAD[0], HEAD[1] + 120]); rig.push({ op: 'reparent', name: '머리', parent: '고개' });
// 팔: 어깨 → 윗팔 → 아래팔 → 손. 손은 골반에 붙어 있어서 상체가 오르내려도 허리에 그대로 있다
const ARM = { 오른: [[-120, 2880], [-250, 2874], [-548, 2520], [-296, 2322], [-165, 2395]], 왼: [[100, 2876], [226, 2868], [512, 2520], [282, 2334], [140, 2400]] };
for (const [s] of SIDES) { const [neck, shoulder, elbow, wrist, finger] = ARM[s];
  add(`${s}어깨`, '몸통', neck, shoulder); rig.push({ op: 'moveBone', name: `${s}팔1`, from: shoulder, to: elbow }, { op: 'moveBone', name: `${s}팔2`, from: elbow, to: wrist }, { op: 'reparent', name: `${s}팔1`, parent: `${s}어깨` });
  add(`${s}손`, '골반', wrist, finger); rig.push({ op: 'ik', bone: `${s}팔2`, count: 2 }, { op: 'reparent', name: `${s}팔2-target`, parent: '골반' }); }
// 귀: 뿌리는 머리에 붙고 끝만 쫑긋한다
for (const [s, root, mid, tip] of [['오른', [-165, 3365], [-205, 3450], [-285, 3645]], ['왼', [125, 3385], [150, 3470], [205, 3675]]]) { add(`${s}귀 본1`, '머리', root, mid); add(`${s}귀 본2`, `${s}귀 본1`, mid, tip); }

// ══ 옷 본 ══
const SKIRT = [[[-215, 2335], [-312, 1850]], [[-130, 2340], [-155, 1830]], [[-20, 2340], [-20, 1818]], [[90, 2340], [175, 1880]], [[185, 2340], [490, 1985]]]; // 주름을 따라 다섯 줄: 허리 → 밑단
const FLAP = [[[-268, 2300], [-425, 1935]], [[-235, 2300], [-345, 1890]]]; // 트임 뒤 자락 두 줄
const three = ([a, b]) => [0, .34, .67, 1].map(k => [0, 1].map(i => r2(lerp(a[i], b[i], k)))); // 세 마디로 나눈다
const skirt = SKIRT.map((c, i) => chain(`치마 본${i + 1}`, '골반', three(c))), flap = FLAP.map((c, i) => chain(`뒤자락 본${i + 1}`, '골반', three(c)));
// 안감: 왼쪽 끝은 다리 뒤에 붙고 오른쪽 끝은 치마 끝을 따라간다. 그래야 다리와 안감 사이가 벌어지지 않는다
add('안감 본1', '왼다리1', [350, 1860], [350, 1800]); add('안감 본2', '치마 본5-3', [470, 1900], [545, 1955]);
// 소매: 천이 모이는 네 곳. 이름, 부모, 뿌리, 끝, 힘이 미치는 가운데, 반지름, 가장 큰 힘
const SLEEVE = { 오른: [['겨드랑', '팔1', [-365, 2720], [-265, 2620], [-262, 2625], 135, .75], ['팔꿈치', '팔2', [-500, 2555], [-606, 2560], [-596, 2560], 150, .75], ['자루', '팔2', [-430, 2430], [-490, 2268], [-450, 2275], 235, .9], ['소맷부리', '팔2', [-395, 2345], [-275, 2325], [-315, 2325], 105, .7]],
  왼: [['겨드랑', '팔1', [340, 2720], [236, 2630], [228, 2640], 135, .75], ['팔꿈치', '팔2', [470, 2555], [592, 2545], [580, 2550], 150, .75], ['자루', '팔2', [405, 2430], [440, 2248], [420, 2262], 235, .9], ['소맷부리', '팔2', [380, 2350], [250, 2345], [290, 2340], 105, .7]] };
for (const [s] of SIDES) for (const [n, par, from, to] of SLEEVE[s]) add(`${s}소매 ${n}`, `${s}${par}`, from, to);
add('셔츠단', '허리', [-20, 2490], [80, 2490]); // 코르셋에 가려진 셔츠 아랫단
const COLLAR = { 오른: [[-78, 2985], [-112, 2862]], 왼: [[88, 2985], [86, 2838]] }, STRAP = { 오른: [[-185, 2930], [-212, 2830], [-250, 2690], [-190, 2575]], 왼: [[172, 2925], [195, 2790], [200, 2690], [150, 2570]] };
for (const [s] of SIDES) { add(`${s}옷깃 본`, '몸통', ...COLLAR[s]); add(`${s}멜빵 본1`, `${s}어깨`, STRAP[s][0], STRAP[s][1]); add(`${s}멜빵 본2`, '몸통', STRAP[s][1], STRAP[s][2]); }
add('지퍼 본', '허리', [-25, 2574], [-25, 2502]);
const GARTER = { 오른: [[-266, 1845], [-286, 1772], [-292, 1712]], 왼: [[253, 1900], [246, 1768], [244, 1706]] }; // 띠 위, 고리 위, 고리 아래
for (const [s] of SIDES) if (has(`${s}다리-고리`)) { add(`${s}고리 본1`, `${s}다리1`, GARTER[s][0], GARTER[s][1]); add(`${s}고리 본2`, `${s}고리 본1`, GARTER[s][1], GARTER[s][2]); }
for (const [s] of SIDES) { const [x, y] = center(`${s}눈동자-빛`); add(`${s}눈빛 본`, `${s}시선`, [x, y], [x + 20, y]); } // 반사광: 눈동자보다 덜 움직인다
const SHINE = center('앞머리-엔젤링'); add('엔젤링 본', '앞머리 본', SHINE, [SHINE[0] + 60, SHINE[1]]);
rig.push({ op: 'remove', type: 'anim', names: Object.keys(p.doc.anims).filter(n => !['입모양', '말하기'].includes(n)) });
p.edit(rig);

// ══ 메시와 가중치 ══ 자동 연결은 가까운 본을 고르게 나눌 뿐이라, 옷은 어디가 붙고 어디가 늘어지는지 직접 정한다
const mesh = (slot, bone, gap) => p.edit([{ op: 'slotBone', slots: slot, bone }, { op: 'unmesh', slots: slot }, { op: 'mesh', slots: slot, gap }]);
const weigh = (slot, f) => { const g = geo(slot)[1], list = spots(slot).map(([x, y]) => f(x, y)), w = {}; // f(x, y) → { 본: 힘 }
  list.forEach((o, i) => { const sum = Object.values(o).reduce((a, b) => a + b, 0); for (const [n, v] of Object.entries(o)) if (v > 1e-4) (w[n] ||= Array(list.length).fill(0))[i] = v / sum; }); g.weights = w; };
const pull = (slot, bone, [cx, cy], r, max) => { const g = geo(slot)[1], at = spots(slot); at.forEach(([x, y], i) => { const k = max * soft(1 - Math.hypot(x - cx, y - cy) / r); if (!k) return; for (const n in g.weights) g.weights[n][i] *= 1 - k; (g.weights[bone] ||= Array(at.length).fill(0))[i] += k; }); }; // 한 곳을 중심으로 힘을 옮긴다
const along = (names, t) => { const v = unit((t * (names.length - 1) + .5) / (names.length - 1 + .5)) * (names.length - 1), i = Math.min(names.length - 2, Math.floor(v)), k = soft(v - i); return { [names[i]]: 1 - k, [names[i + 1]]: k }; }; // t 0 → 1을 본 목록에 부드럽게 나눈다
const cloth = (slot, base, lines, chains) => weigh(slot, (x, y) => { // 허리에서 밑단으로 갈수록 끝마디를, 좌우로는 이웃한 두 줄을 섞어서 따른다
  const at = lines.map(([a, b]) => a[0] + (b[0] - a[0]) * unit((a[1] - y) / (a[1] - b[1]))), n = at.findIndex(v => v > x), j = n < 0 ? at.length - 1 : n, i = n < 0 ? j : Math.max(0, j - 1), k = i === j ? 0 : soft((x - at[i]) / (at[j] - at[i])), out = {};
  for (const [c, w] of [[i, 1 - k], [j, k]]) { const [a, b] = lines[c], t = (a[1] - y) / (a[1] - b[1]); for (const [bone, v] of Object.entries(t <= -.17 ? { [base]: 1 } : along([base, ...chains[c]], t))) out[bone] = (out[bone] || 0) + v * w; }
  return out; });
mesh('하의', '골반', 24); cloth('하의', '골반', SKIRT, skirt);
mesh('하의-뒤자락', '골반', 18); cloth('하의-뒤자락', '골반', FLAP, flap);
p.edit([{ op: 'slotBone', slots: '하의-안감', bone: '골반' }, { op: 'bind', slots: '하의-안감', bones: ['안감 본1', '안감 본2'], gap: 11 }]);
for (const [s] of SIDES) {
  mesh(`${s}팔`, `${s}팔1`, 22); p.edit([{ op: 'bind', slots: `${s}팔`, bones: [`${s}팔1`, `${s}팔2`] }]);
  for (const [n, , , , c, r, max] of SLEEVE[s]) pull(`${s}팔`, `${s}소매 ${n}`, c, r, max);
  p.edit([{ op: 'unmesh', slots: `${s}팔-손` }, { op: 'slotBone', slots: `${s}팔-손`, bone: `${s}손` }]);
  if (has(`${s}다리-고리`)) { mesh(`${s}다리-고리`, `${s}다리1`, 12); const cut = GARTER[s][1][1]; weigh(`${s}다리-고리`, (x, y) => ({ [`${s}고리 본1`]: soft((y - cut + 8) / 16), [`${s}고리 본2`]: 1 - soft((y - cut + 8) / 16) })); } // 금속은 휘지 않는다
  p.edit([{ op: 'slotBone', slots: `${s}귀`, bone: `${s}귀 본1` }, { op: 'bind', slots: `${s}귀`, bones: [`${s}귀 본1`, `${s}귀 본2`] }]);
}
// 셔츠: 어깨는 어깨를, 아랫단은 코르셋 속의 셔츠단을 따른다
mesh('상의', '몸통', 28); weigh('상의', (x, y) => { const low = soft((2610 - y) / 70); return { 몸통: 1 - low, 셔츠단: low }; });
for (const [s] of SIDES) pull('상의', `${s}어깨`, ARM[s][1], 190, .9);
// 코르셋: 아래 끝은 골반에 물리고 나머지는 허리와 한 덩어리로 움직인다
mesh('상의-코르셋', '허리', 26); weigh('상의-코르셋', (x, y) => ({ 골반: 1 - soft((y - 2395) / 60), 허리: soft((y - 2395) / 60) }));
p.edit([{ op: 'slotBone', slots: '상의-지퍼고리', bone: '지퍼 본' }]);
mesh('상의-옷깃', '몸통', 14); weigh('상의-옷깃', (x, y) => ({ 몸통: 1 - .95 * soft((2985 - y) / 110), [`${x < 0 ? '오른' : '왼'}옷깃 본`]: .95 * soft((2985 - y) / 110) }));
mesh('상의-멜빵', '몸통', 14); weigh('상의-멜빵', (x, y) => { const s = x < 0 ? '오른' : '왼', buckle = STRAP[s][1][1] - 45, top = soft((y - buckle + 30) / 60), end = soft((2640 - y) / 80); return { [`${s}멜빵 본1`]: top, [`${s}멜빵 본2`]: (1 - top) * (1 - end), 허리: end }; }); // 버클까지는 한 덩어리
mesh('목', '몸통', 26); weigh('목', (x, y) => along(['몸통', '목', '고개'], (y - 2870) / 200));
// 얼굴: 턱은 고개를 다 따라 돌고 이마와 가장자리는 덜 움직인다
mesh('얼굴', '얼굴 본', 34); weigh('얼굴', (x, y) => { const k = lerp(.35, 1, soft((3330 - y) / 250)) * (1 - .35 * soft((Math.abs(x + 20) - 70) / 90)); return { '얼굴 본': k, 머리: 1 - k }; });
// 머리끈의 뿔과 구슬은 휘지 않는다. 장식 가운데의 힘을 장식 전체가 똑같이 나눠 갖는다
const stiff = (slot, [x0, y0, x1, y1], fade) => { const g = geo(slot)[1], at = spots(slot), near = at.map(([x, y], i) => [Math.hypot(x - (x0 + x1) / 2, y - (y0 + y1) / 2), i]).sort((a, b) => a[0] - b[0]).slice(0, 4).map(q => q[1]);
  for (const n in g.weights) { const w = g.weights[n], hold = near.reduce((a, i) => a + w[i], 0) / near.length; g.weights[n] = w.map((v, i) => { const [x, y] = at[i], k = soft(1 - Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(y0 - y, 0, y - y1)) / fade); return lerp(v, hold, k); }); } };
pull('앞머리-엔젤링', '엔젤링 본', SHINE, 1e5, .5); // 반은 머리카락을 따르고 반은 빛을 따라 미끄러진다
stiff('오른옆머리', [-190, 2872, -96, 2945], 40); stiff('왼옆머리', [238, 2945, 324, 3026], 40);
// 앞머리의 양옆 가닥은 옆머리 밑에 깔려 있다. 깔린 곳은 위를 덮은 옆머리와 똑같이 움직여야 고개를 돌릴 때 끝이 삐져나오지 않는다
const under = (slot, over, full, fade) => { const g = geo(slot)[1], o = geo(over)[1], top = spots(over), at = spots(slot); at.forEach(([x, y], i) => {
  const near = top.map((q, j) => [Math.hypot(q[0] - x, q[1] - y), j]).sort((a, b) => a[0] - b[0]).slice(0, 3), k = soft(1 - (near[0][0] - full) / fade); if (!k) return;
  const sum = near.reduce((a, [d]) => a + 1 / (d + 1), 0); for (const n in g.weights) g.weights[n][i] *= 1 - k;
  for (const [d, j] of near) for (const n in o.weights) { const v = o.weights[n][j] * k / (d + 1) / sum; if (v) (g.weights[n] ||= Array(at.length).fill(0))[i] += v; } }); };
for (const [s] of SIDES) under('앞머리', `${s}옆머리`, 22, 45);
for (const [s] of SIDES) p.edit([{ op: 'slotBone', slots: `${s}눈동자-빛`, bone: `${s}눈빛 본` }]);
function box(slot) { const v = spots(slot); return [Math.min(...v.map(q => q[0])), Math.min(...v.map(q => q[1])), Math.max(...v.map(q => q[0])), Math.max(...v.map(q => q[1]))]; }

// ══ 흔들림(물리) ══ 끝마디일수록 무르고 관성이 크다. 감쇠는 없애는 비율이다
const shake = (bone, inertia, strength, damping) => p.doc.physics.push({ name: `${bone} 흔들림`, bones: [bone], inertia, strength, damping, gravity: 0, wind: 0, mix: [1] });
for (const c of skirt) c.forEach((b, j) => shake(b, [.35, .42, .5][j], [110, 85, 60][j], [.22, .19, .16][j])); // 두꺼운 치마
for (const c of flap) c.forEach((b, j) => shake(b, [.4, .5, .6][j], [90, 65, 45][j], [.2, .17, .14][j]));
for (const [s] of SIDES) {
  for (const [n] of SLEEVE[s]) shake(`${s}소매 ${n}`, .62, 45, .15); // 얇은 천
  shake(`${s}옷깃 본`, .3, 100, .22); shake(`${s}멜빵 본2`, .25, 110, .22);
  if (has(`${s}다리-고리`)) { shake(`${s}고리 본1`, .3, 110, .2); shake(`${s}고리 본2`, .7, 70, .2); }
}
shake('지퍼 본', .8, 60, .18); // 금속

// ══ 움직임 도구 ══
const ops = [], bone = n => p.doc.bones.find(b => b.name === n);
const up = n => { let a = 0; for (let b = bone(n); (b = bone(b.parent));) a += b.rot || 0; return a * Math.PI / 180; };
const move = (n, dx, dy) => { const a = -up(n); return [r2(dx * Math.cos(a) - dy * Math.sin(a)), r2(dx * Math.sin(a) + dy * Math.cos(a))]; };
const sin = (t, per, late = 0) => Math.sin(2 * Math.PI * (t - late) / per), ease = k => k * k * (3 - 2 * k), mix = (a, b, k) => a + (b - a) * k, F = 1 / 30;
const at = (list, t) => { t = (t % T + T) % T; const i = list.findIndex(k => k[0] > t), [a, b] = [list[i - 1], list[i]]; return mix(a[1], b[1], ease((t - a[0]) / (b[0] - a[0]))); };
const flow = (anim, name, prop, f, n = 64) => ops.push({ op: 'keys', anim, bone: name, [prop]: Array.from({ length: n + 1 }, (_, i) => [Math.round(T * i / n * 1000) / 1000, ...[f(i === n ? 0 : T * i / n)].flat().map(r2)]) });

// ── 대기 (트랙 0) ── 숨 두 번에 체중 이동 한 번. 눈에는 키를 넣지 않는다. 늦는 정도는 골반 0 → 가슴 2 → 어깨 5 → 머리 6 → 머리카락 8장부터
const BREATH = [[0, 0], [1.7, 1], [4, 0], [5.7, 1], [8, 0]], breath = t => at(BREATH, t); // 들이쉬기 42%, 내쉬기 58%
// 체중: 0이면 그림의 원래 자세(화면 오른쪽 다리에 실림), 1이면 화면 왼쪽 다리에 실림. 내쉬면서 옮기고, 조금 지나쳤다가 자리를 잡는다
const weight = t => at([[0, 0], [1.9, -.04], [3.5, 1.05], [4.3, 1], [5.9, 1.03], [7.4, -.05], [8, 0]], t);
// 다리: 골반을 흔들고 무릎을 맡겨 두면 두 무릎이 같이 벌어진다. 그래서 무릎을 얼마나 굽힐지 먼저 정하고(받치는 다리는 펴고 쉬는 다리는 푼다), 두 발이 바닥에 붙은 채 그렇게 되는 골반 자리를 찾는다
const legs = [['오른', 9, 5.5], ['왼', 3, 7]].map(([s, rest, shifted]) => ({ hip: bone(`${s}다리1`), foot: bone(`${s}다리2-target`), a: bone(`${s}다리1`).len, b: bone(`${s}다리2`).len, rest, shifted }));
const pelvis = t => {
  const w = weight(t), tilt = mix(.4, -1.8, w), r = (bone('골반').rot + tilt) * Math.PI / 180, soft = 1.2 * Math.sin(Math.PI * Math.min(1, Math.max(0, w))) + .6 * (1 - breath(t)); // 옮기는 중간과 숨을 내쉰 때에는 두 무릎이 조금 풀린다
  const goal = legs.map(l => { const bend = (mix(l.rest, l.shifted, w) + soft) * Math.PI / 180;
    return [l.foot.x - l.hip.x * Math.cos(r) + l.hip.y * Math.sin(r), l.foot.y - l.hip.x * Math.sin(r) - l.hip.y * Math.cos(r), Math.sqrt(l.a ** 2 + l.b ** 2 + 2 * l.a * l.b * Math.cos(bend))]; });
  let { x, y } = bone('골반');
  for (let i = 0; i < 12; i++) { // 두 원이 만나는 점
    const [[a, b, e], [c, d, g]] = goal.map(([cx, cy, R]) => { const D = Math.hypot(x - cx, y - cy); return [(x - cx) / D, (y - cy) / D, R - D]; }), det = a * d - b * c;
    x += (e * d - b * g) / det; y += (a * g - e * c) / det;
  }
  return { x: x - bone('골반').x, y: y - bone('골반').y, tilt };
};
flow('대기', '골반', 'translate', t => { const q = pelvis(t); return [q.x, q.y]; });
flow('대기', '골반', 'rotate', t => pelvis(t).tilt);
for (const [n, d] of [['허리', 7], ['몸통', 17]]) ops.push({ op: 'keys', anim: '대기', bone: n, translate: BREATH.map(([t, k]) => [t, ...move(n, 0, d * k)]), curve: '부드럽게' }); // 숨: 커지지 않고 위아래로만 간다
flow('대기', '허리', 'rotate', t => -.6 * pelvis(t - 2 * F).tilt); flow('대기', '몸통', 'rotate', t => -pelvis(t - 5 * F).tilt); // 어깨선은 골반과 반대로 기울어 균형을 잡는다
for (const [s, dx] of SIDES) flow('대기', `${s}어깨`, 'translate', t => move(`${s}어깨`, dx * 2 * breath(t - 5 * F), 9 * breath(t - 5 * F))); // 어깨. 손은 허리에 붙어 있으니 팔꿈치가 따라 벌어졌다 모인다
flow('대기', '목', 'rotate', t => .7 * pelvis(t - 8 * F).tilt - .5 * breath(t - 6 * F));
flow('대기', '머리', 'rotate', t => .7 * pelvis(t - 11 * F).tilt + 1.1 * breath(t - 9 * F));
// 머리카락: 끝으로 갈수록 크게, 한 마디에 4장씩 늦게. 물결은 시작하고 1초 뒤가 정점이라 .7을 더해야 숨의 정점(1.7초)보다 늦다. 정점이 겹치면 온몸이 한순간에 멈춘다
for (const { name } of p.doc.bones) { const m = name.match(/^(앞|뒷|옆)머리 본(\d)-(\d)$/); if (!m) continue;
  const [, kind, i, j] = m, amp = (kind === '옆' ? .8 : kind === '뒷' ? .9 : .55) * 1.35 ** j, late = .7 + (8 + 4 * j) * F + .16 * i;
  flow('대기', name, 'rotate', t => amp * (sin(t, 4, late) + .45 * sin(t, 8, late + .6))); }

// ── 옷 ── 몸이 먼저, 천은 뿌리에서 끝으로 늦게. 4초 물결에 8초 물결을 섞어 두 번의 숨이 똑같아 보이지 않게 한다
const sway = (late, k = .4) => t => sin(t, 4, .7 + late * F) + k * sin(t, 8, 1.3 + late * F);
// 치마: 골반보다 허리 4장, 마디마다 5장, 옆 줄로 5장씩 늦어서 밑단에 물결이 왼쪽에서 오른쪽으로 지나간다. 끝마디는 길이도 조금 변해 앞뒤로 들리는 것처럼 보인다. 늘 원래보다 길어서 속바지 끝이 비치지 않는다
const hang = (c, i, amp) => c.forEach((b, j) => { const w = sway(4 + 5 * j + 5 * i); flow('대기', b, 'rotate', t => amp * [.75, 1.4, 2.2][j] * w(t)); if (j) { const up = sway(12 + 5 * j + 5 * i); flow('대기', b, 'scale', t => [1 + .016 * j * (2.1 + .6 * up(t)), 1]); } });
skirt.forEach((c, i) => hang(c, i, [1.15, 1, .95, 1.05, 1.25][i])); flap.forEach((c, i) => hang(c, i - 1, 1.5));
ops.push({ op: 'keys', anim: '대기', bone: '안감 본1', translate: [[0, .8, -14]] }); // 다리 뒤로 14px 밀어 넣어 둔다(아래로 뻗은 왼다리1 기준이라 -y가 화면 왼쪽)
// 소매: 어깨가 오르내린 뒤 겨드랑 → 팔꿈치 → 자루 → 소맷부리 순으로 천이 따라오며 처졌다 올라온다. 크기는 바꾸지 않는다(숨 쉴 때 커 보이면 안 된다)
const FOLD = { 겨드랑: [2.4, 3], 팔꿈치: [2.2, 5], 자루: [3, 8], 소맷부리: [1.2, 11] };
for (const [s, dir] of SIDES) for (const [n, [amp, late]] of Object.entries(FOLD)) { const w = sway(5 + late + (dir > 0 ? 3 : 0)); flow('대기', `${s}소매 ${n}`, 'rotate', t => dir * amp * w(t)); }
// 옷깃과 멜빵: 몸에 붙어 있으니 아주 조금만
for (const [s, dir] of SIDES) { flow('대기', `${s}옷깃 본`, 'rotate', t => dir * .9 * sway(5)(t)); flow('대기', `${s}멜빵 본2`, 'rotate', t => dir * .45 * sway(3)(t)); }
ops.push({ op: 'keys', anim: '대기', bone: '셔츠단', scale: [[0, .9, 1]] }, { op: 'keys', anim: '대기', bone: '셔츠단', translate: [[0, ...move('셔츠단', 0, 24)]] }); // 셔츠 아랫단이 코르셋 밖으로 보이지 않게 좁혀서 올려 둔다
// 금속 고리: 체중을 옮길 때 밀렸다가 추처럼 흔들리며 잦아든다. 휘지 않고 돌기만 한다
const ring = (hits, per, fade) => t => hits.reduce((a, [t0, amp]) => { const x = ((t - t0) % T + T) % T; return a + amp * Math.exp(-x / fade) * Math.sin(2 * Math.PI * x / per); }, 0);
const tag = (b, hits, per, fade, idle) => { const f = ring(hits, per, fade); flow('대기', b, 'rotate', t => f(t) + idle * sin(t, 4, 1.1), 240); };
tag('지퍼 본', [[2.35, 7], [6.35, -6], [.5, 2], [4.5, 2]], .8, .9, 1);
for (const [s, dir] of SIDES) if (has(`${s}다리-고리`)) { flow('대기', `${s}고리 본1`, 'rotate', t => .5 * sway(6)(t)); tag(`${s}고리 본2`, [[2.45 + .08 * dir, dir > 0 ? 7 : 4], [6.45 + .08 * dir, dir > 0 ? -6 : -3.5]], .62, .7, .5); }
// 빛: 엔젤링은 고개가 기우는 반대쪽으로 미끄러지고 숨에 따라 살짝 오르내린다(반만 따르므로 두 배로 준다). 눈의 반사광은 아주 조금 떨린다
flow('대기', '엔젤링 본', 'translate', t => move('엔젤링 본', 5 * pelvis(t - 11 * F).tilt, -7 * breath(t - 9 * F) + 3));
for (const [s, dir] of SIDES) flow('대기', `${s}눈빛 본`, 'translate', t => move(`${s}눈빛 본`, .5 * sin(t, 4, .9) + .25 * dir * sin(t, 1, 0), .6 * sin(t, 2, .4)), 128);
// 귀: 평소에는 고개를 늦게 따라가고, 한 번씩 쫑긋한다
const flick = (t, when) => { const k = t - when; return k < 0 || k > .55 ? 0 : at([[0, 0], [.07, 1], [.16, -.25], [.25, .8], [.4, -.12], [.55, 0], [T, 0]], k); };
for (const [s, when, dir] of [['오른', 1.2, 1], ['왼', 5.3, -1]]) {
  flow('대기', `${s}귀 본1`, 'rotate', t => .7 * sin(t, 4, .7 + 10 * F) + dir * 3 * flick(t, when), 240);
  flow('대기', `${s}귀 본2`, 'rotate', t => 1 * sin(t, 4, .7 + 14 * F) + dir * 8 * flick(t, when + F), 240);
}

// ── 둘러보기 (트랙 2) ── 눈이 먼저 툭 옮겨 가고, 고개가 4장 뒤에 따라온다. 고개가 도착하면 눈은 가운데로 조금 돌아온다
const K = .6, LOOK = [[2, 0, -1], [4.5, -1, .7], [6.5, .7, 0]]; // [언제, 어디서, 어디로]
const head = t => { let v = 0; for (const [s, a, b] of LOOK) { const k = t - s - 4 * F; if (k > 0) v = mix(a, b, at([[0, 0], [.12, -.04], [.62, 1.05], [.85, 1], [T, 1]], k)); } return v; };
const gaze = t => { let v = 0; for (const [s, a, b] of LOOK) { const k = t - s; if (k > 0) v = k < 4 * F ? mix(.55 * a, b, 1 - (1 - k / (4 * F)) ** 2) : mix(b, .55 * b, ease(Math.min(1, Math.max(0, (k - .3) / .5)))); } return v; };
flow('둘러보기', '고개', 'rotate', t => -4.5 * head(t), 120);
for (const [s] of SIDES) { const f = t => head(t - 2 * F); flow('둘러보기', `${s}귀 본1`, 'translate', t => move(`${s}귀 본1`, -22 * .4 * K * f(t), 0), 120); } // 귀는 얼굴 뒤에 있어서 반대로 간다
flow('둘러보기', '엔젤링 본', 'scale', t => [1 - .05 * Math.abs(head(t - 5 * F)), 1], 120); // 고개를 돌리면 옆으로 조금 눌린다
for (const [s] of SIDES) flow('둘러보기', `${s}눈빛 본`, 'scale', t => { const v = Math.abs(gaze(t)); return [1 + .06 * v, 1 - .06 * v]; }, 240);
const V = { 이목구비: 1, '얼굴 본': 1, 왼눈자리: 1, 오른눈자리: 1, 왼시선: 0, 오른시선: 0, '앞머리 본': 3, '옆머리 본': 4, '뒷머리 본': 4 }; // 몇 장 늦는지
for (const [n, late] of Object.entries(V)) for (const prop of ['translate', 'scale']) {
  const keys = look.bones[n]?.[prop]; if (!keys) continue;
  const rest = prop === 'scale' ? 1 : 0, peak = [keys[4].v, keys[8].v], f = late ? t => head(t - late * F) : gaze; // peak: 왼쪽을 볼 때와 오른쪽을 볼 때의 값
  flow('둘러보기', n, prop, t => { const v = f(Math.max(0, t)), to = peak[v < 0 ? 0 : 1]; return to.map(x => rest + (x - rest) * Math.abs(v) * K); }, late ? 120 : 240);
}

// ── 눈깜빡임 (트랙 1) ── 한 번에 15장: 빠르게 감고(5장), 눌린 채 머물고(2장), 살짝 더 떴다가(5장) 자리를 잡는다(3장). 시선을 옮길 때 한 번, 마지막에는 두 번 이어서
const START = [1, 4.47, 7, 7.5], SHAPE = [[0, 0, '가속'], [5, 1, '부드럽게'], [7, 1, '감속'], [12, -.05, '부드럽게'], [15, 0, '부드럽게']]; // [몇 장째, 감긴 정도, 다음 키까지의 커브]
const blinkKeys = (target, prop, f, only = SHAPE) => { for (const curve of ['부드럽게', '가속', '감속']) ops.push({ op: 'keys', anim: '눈깜빡임', ...target, curve, merge: curve !== '부드럽게',
  [prop]: [...(curve === '부드럽게' ? [[0, ...f(0, 0)], [T, ...f(0, 0)]] : []), ...START.flatMap(s => only.filter(k => k[2] === curve).map(k => [Math.round((s + k[0] * F) * 1000) / 1000, ...f(k[1], k[0])]))].sort((a, b) => a[0] - b[0]) }); };
for (const [n, tracks] of Object.entries(blink.bones)) for (const [prop, keys] of Object.entries(tracks)) { const open = keys[0].v, shut = keys.find(k => k.t > 1.35 && k.t < 1.45).v; blinkKeys({ bone: n }, prop, k => open.map((v, i) => r2(mix(v, shut[i], k)))); }
for (const n of Object.keys(blink.slots)) blinkKeys({ slot: n }, 'color', k => [1, 1, 1, 1 - Math.max(0, k)], [[0, 0, '부드럽게'], [3, 0, '부드럽게'], [5, 1, '부드럽게'], [7, 1, '부드럽게'], [9, 0, '부드럽게']]);
for (const s of ['왼', '오른']) blinkKeys({ bone: `${s}시선` }, 'scale', (k, f) => f === 5 || f === 12 ? [1.04, .96] : [1, 1]); // 감기고 뜨는 충격에 눈동자가 살짝 눌린다

// ── 입움직임 (트랙 3) ── '입모양'의 시간이 벌어진 정도다(0 다문 입, 1 크게 벌린 입). 벌린 입은 숨을 내쉴 때 다물고 다음 숨을 들이쉬며 다시 벌어진다. 두 번째 숨에는 반쯤만 다문다. 다물 때는 조금 넓어지고 벌릴 때는 좁아진다
if (p.doc.anims.입모양) ops.push({ op: 'param', anim: '입움직임', from: '입모양', curve: '부드럽게', value: [[0, 1], [2.1, 1], [2.5, 0], [3.95, 0], [4.45, 1], [6.4, 1], [6.8, .45], [7.2, .5], [7.6, 1], [T, 1]] },
  { op: 'keys', anim: '입움직임', bone: '입 본', curve: '부드럽게', scale: [[0, 1], [2.1, 1], [2.5, 1.05], [3.95, 1.05], [4.45, .97], [4.8, 1], [6.4, 1], [6.8, 1.03], [7.6, .99], [T, 1]].map(([t, v]) => [t, v, 1]) });
console.log(p.edit(ops).join('\n')); p.save(file);
