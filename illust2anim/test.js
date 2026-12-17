// node test.js : 작은 가짜 캐릭터로 자동 리깅을 검사한다 (GPU 없이)
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const { Project, encodePng } = require('../bone-editor/project.js'), B = require('../bone-editor/runtime.js'), { rig } = require('./rig.js'), { extremes } = require('./range.js'), { check, stages, report, depth } = require('./check.js');
const W = 200, H = 400, tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'i2a-')); let p = new Project(), parts = [];
const part = (name, tag, side, x0, y0, x1, y1, shape = () => true) => { // 화면 픽셀 범위의 네모. shape(x, y): 채울 곳(가로세로 0~1). 숫자를 돌려주면 그 밝기로 칠한다
  const w = x1 - x0, h = y1 - y0, f = path.join(tmp, name + '.png');
  fs.writeFileSync(f, encodePng({ w, h, rgba: Uint8Array.from({ length: w * h * 4 }, (_, i) => { const v = shape(((i >> 2) % w + .5) / w, (Math.floor((i >> 2) / w) + .5) / h); return v === false ? 0 : v === true || i % 4 === 3 ? 255 : v; }) }));
  p.add([f], { at: [(x0 + x1) / 2 - W / 2, H - (y0 + y1) / 2] }); parts.push({ name, tag, side, box: [x0, y0, x1, y1] });
};
part('뒷머리', 'back hair', '', 60, 10, 140, 200); part('왼팔', 'handwear', 'l', 130, 110, 150, 240); part('오른팔', 'handwear', 'r', 50, 110, 70, 240);
part('왼다리', 'legwear', 'l', 102, 230, 125, 390); part('왼팔-소매', 'handwear', 'l', 128, 108, 152, 200); parts.at(-1).wear = true; part('오른다리', 'legwear', 'r', 75, 230, 98, 390); part('왼신발', 'footwear', 'l', 100, 380, 130, 398); part('목', 'neck', '', 90, 80, 110, 115); part('하의', 'bottomwear', '', 70, 190, 130, 250); part('상의', 'topwear', '', 70, 105, 130, 200);
part('왼눈썹', 'eyebrow', 'l', 105, 40, 118, 43); // 일부러 얼굴 뒤에 둔다
part('얼굴', 'face', '', 75, 25, 125, 90); part('앞머리', 'front hair', '', 65, 12, 135, 130); part('앞머리-윤기', 'front hair', '', 85, 30, 115, 45); parts.at(-1).wear = true;
part('왼흰자', 'eyewhite', 'l', 105, 50, 119, 60); part('오른흰자', 'eyewhite', 'r', 81, 50, 95, 60); part('왼속눈썹', 'eyelash', 'l', 104, 48, 120, 52); part('왼눈동자', 'irides', 'l', 108, 51, 115, 59);
const notes = rig(p, parts, [W, H]);
const d = p.doc, bone = n => d.bones.find(b => b.name === n), slot = n => d.slots.find(s => s.name === n), order = d.slots.map(s => s.name);
for (const n of ['골반', '몸통', '목', '머리', '이목구비', '왼눈', '왼시선', '왼눈꺼풀', '오른눈', '왼팔1', '왼팔2', '앞머리 본', '뒷머리 본']) assert(bone(n), `본 '${n}'이 없다`);
assert.deepEqual([bone('머리').parent, bone('목').parent, bone('몸통').parent, bone('왼팔1').parent], ['목', '몸통', '골반', '몸통']);
assert.deepEqual([slot('얼굴').bone, slot('왼흰자').bone, slot('왼눈동자').bone, slot('왼속눈썹').bone, slot('왼신발').bone, slot('하의').bone], ['얼굴 본', '왼눈', '왼시선', '왼눈꺼풀', '왼발', '골반']);
assert(order.indexOf('왼눈썹') > order.indexOf('얼굴'), '눈썹이 얼굴 앞으로 나와야 한다');
const w = B.setupWorld(d), at = n => [w[n][4], w[n][5]];
assert(at('머리')[1] > at('목')[1] && at('목')[1] > at('몸통')[1] && at('몸통')[1] > at('골반')[1], '몸의 축은 아래에서 위로 이어진다');
assert(at('왼팔1')[1] > at('왼팔2')[1], '팔은 어깨에서 시작한다'); assert(at('왼팔1')[0] > 0 && at('오른팔1')[0] < 0, '왼쪽은 캐릭터 기준(화면 오른쪽)');
assert(at('왼다리1')[1] > at('왼다리2')[1] && bone('왼다리1').parent === '골반', '다리는 골반에서 내려간다'); assert.equal(d.ik.length, 2, '두 발은 IK로 땅에 붙는다');
{ const pl = new B.Player(d); pl.play('대기'); const foot = () => { const m = pl.world['왼다리2'], l = bone('왼다리2').len; return [m[0] * l + m[4], m[1] * l + m[5]]; }; pl.update(0); const a = foot(); pl.update(1); const b = foot(); assert(Math.hypot(a[0] - b[0], a[1] - b[1]) < 1, '골반이 움직여도 발은 제자리'); }
assert(!bone('왼팔-소매1') && d.slots.find(q => q.name === '왼팔-소매').bone === '왼팔1', '옷은 몸 부위의 본을 따라간다');
assert.deepEqual(Object.keys(d.anims).sort(), ['눈깜빡임', '대기', '둘러보기', '인사', '점프', '갸웃'].sort()); assert(d.physics.length >= 2, '머리카락 흔들림');
{ const used = n => Object.keys(d.skins.default[n][slot(n).att].weights || {}), own = new Set([slot('앞머리').bone, ...used('앞머리')]); assert(slot('앞머리-윤기').bone === slot('앞머리').bone && used('앞머리-윤기').every(b => own.has(b)), '머리카락 위의 윤기는 제 본을 만들지 않고 그 머리카락을 따른다'); }
{
  // 얼굴은 윤곽까지 함께 가고 가운데가 조금 더 간다(윤곽이 남으면 얼굴이 움푹 들어가 보인다). 머리끝은 반대로 가서 뒷머리가 드러나고, 모자의 통은 좁아지지 않는다
  const { shift, form } = require('./turn.js')({ at: [0, 0], face: 100, w: 70, h: 110, yaw: .5, pitch: .3 }), go = (x, y, f, way = [1]) => shift(x, y, way, f), front = [[0, 30], [-45, 0], [45, 0], [0, -20], [0, -60]].map(v => go(...v)[0]);
  assert(Math.min(...front) > 8 && Math.min(...front) > .4 * Math.max(...front), `얼굴은 함께 간다 ${front}`); assert(go(0, -20)[0] > go(45, 0)[0] + 3, '코는 윤곽보다 많이 간다'); for (const x of [-35, 0, 35]) assert(go(x + 7, 0)[0] - go(x - 7, 0)[0] > -.35 * 14, '눈 자리는 심하게 눌리지 않는다');
  assert(go(0, 100, form.뒷머리)[0] > 3 && go(0, -150, form.뒷머리)[0] < -5, '정수리는 따라가고 긴 머리끝은 반대로 간다'); { const hat = form.모자(-.8, .8, .4, 1.1), [l, m, r] = [-80, 0, 80].map(x => go(x, 70, hat)[0]); assert(Math.abs(l - r) < .5 && m > l + 8, '모자는 윤곽이 좁아지지 않고 앞의 휘장이 간다'); }
  assert(go(40, 0, undefined, [1, 1])[1] < go(-40, 0, undefined, [1, 1])[1], '돌린 채 위를 보면 먼 쪽 눈이 덜 올라간다'); assert(go(30, 40, form.얼굴, [0]).every(v => v === 0), '정면은 그림 그대로다');
}
B.validate(JSON.parse(JSON.stringify(d)));
for (const a in d.anims) { const pl = new B.Player(d); pl.play(a); for (let i = 0; i < 60; i++) { pl.update(.07); for (const n in pl.world) assert(pl.world[n].every(Number.isFinite), `${a}: ${n}`); } }
{ const pl = new B.Player(d); pl.play('눈깜빡임'); pl.update(1.43); assert(pl.pose.slots['왼흰자'].color[3] < .05, '감으면 흰자가 안 보인다'); }
assert(p.render({ size: 200 }).im.rgba.some(v => v), '그려진다');
assert.deepEqual(check(d), [], '움직임 검사');

// ── 신발, 눈, 옷: 앞자락이 나뉜 부츠, 반사광이 따로인 눈동자, 벌어진 치마와 늘어진 것들 ──
const dress = (name, lower) => {
  p = new Project(); parts = []; const wear = (...a) => { part(...a); parts.at(-1).wear = true; };
  part('뒷머리', 'back hair', '', 60, 10, 140, 120); part('왼신발', 'footwear', 'l', 100, 340, 130, 398); part('오른신발', 'footwear', 'r', 70, 340, 100, 398);
  part('왼다리', 'legwear', 'l', 104, 230, 125, 390); part('오른다리', 'legwear', 'r', 75, 230, 96, 390); wear('왼신발-앞', 'footwear', 'l', 100, 350, 130, 398); wear('오른신발-앞', 'footwear', 'r', 70, 350, 100, 398); wear('왼다리-고리', 'legwear', 'l', 112, 250, 117, 280);
  part('목', 'neck', '', 90, 80, 110, 115); part('상의', 'topwear', '', 70, 105, 130, 200); wear('상의-옷깃', 'topwear', '', 80, 100, 120, 125); wear('상의-지퍼고리', 'topwear', '', 98, 150, 102, 168);
  part('하의', 'bottomwear', '', 45, 190, 155, 280, lower); part('왼팔', 'handwear', 'l', 130, 110, 150, 240); part('얼굴', 'face', '', 75, 25, 125, 90);
  part('왼흰자', 'eyewhite', 'l', 103, 48, 121, 62); wear('왼눈동자-빛', 'irides', 'l', 109, 48, 112, 52); part('왼눈동자', 'irides', 'l', 107, 46, 117, 64); part('왼속눈썹', 'eyelash', 'l', 102, 44, 122, 50);
  const notes = rig(p, parts, [W, H]), d = p.doc; return { d, notes, bone: n => d.bones.find(b => b.name === n), slot: n => d.slots.find(s => s.name === n), order: d.slots.map(s => s.name) };
};
{ const { d, notes, bone, slot, order } = dress('치마', (x, y) => Math.abs(x - .5) < .28 + .22 * y), phys = n => d.physics.find(k => k.bones.includes(n)), att = n => d.skins.default[n][slot(n).att];
  assert.deepEqual([slot('왼신발').bone, slot('왼신발-앞').bone, bone('왼발').parent], ['왼발', '왼발', '왼다리2-target'], '신발은 안쪽도 앞자락도 땅에 붙은 발을 따른다'); assert(!notes.some(n => /덮습니다/.test(n)));
  { const a = att('왼신발-앞'), v = B.worldVerts(d, B.setupWorld(d), B.setupWorld(d), slot('왼신발-앞'), a), sole = [...v].flatMap((y, i) => i % 2 && y < 10 ? [(i - 1) / 2] : []); assert(sole.length && sole.every(i => a.weights.왼발[i] > .9), '밑창은 발만 따른다'); }
  assert(bone('치마 본1-1') && bone('치마 본3-2') && phys('치마 본1-1'), '치마는 여러 줄로 나뉘어 흔들린다'); assert(bone('상의-옷깃 본2-1') && !bone('상의-옷깃 본3-1'), '옷깃은 왼쪽과 오른쪽이 따로 움직인다');
  for (const [n, par] of [['상의-지퍼고리', '몸통'], ['왼다리-고리', '왼다리1']]) assert(bone(`${n} 본`).parent === par && phys(`${n} 본`) && !att(n).weights && slot(n).bone === `${n} 본`, `${n}: 휘지 않고 추처럼 흔들린다`);
  const cut = d.slots.find(s => s.name === '왼눈동자 클리핑'), q = d.skins.default[cut.name][cut.att]; assert.equal(cut.bone, '왼눈', '자르는 모양은 시선이 아니라 눈을 따른다'); assert.deepEqual(order.slice(order.indexOf(cut.name), order.indexOf(cut.name) + 3), [cut.name, '왼눈동자', '왼눈동자-빛'], '반사광도 눈동자와 같이 잘린다'); assert.equal(q.end, '왼눈동자-빛');
  B.validate(JSON.parse(JSON.stringify(d))); assert.deepEqual(check(d), [], '움직임 검사');
  // 검사가 정말 잡는지: 하나씩 망가뜨려 본다
  for (const [op, why] of [[{ bone: '몸통', scale: [[0, 1, 1], [2, 1.05, 1.05], [4, 1, 1]] }, /크기/], [{ bone: '왼다리2-target', translate: [[0, 0, 0], [2, 20, 0], [4, 0, 0]] }, /미끄러/], [{ bone: '치마 본2-1', rotate: [[0, 0], [2, 130], [4, 0]] }, /뒤집/], [{ bone: '골반', rotate: [[0, 0], [4, 12]] }, /튑니다/]])
  { p.doc = structuredClone(d); p.edit([{ op: 'keys', anim: '대기', ...op }]); assert(check(p.doc).some(s => why.test(s)), `검사가 ${why}을 놓쳤다`); }
}
{ const { bone } = dress('바지', (x, y) => Math.abs(x - .5) < .38 && (y < .35 || Math.abs(x - .5) > .06)); assert(!bone('치마 본1-1'), '바지는 흔들지 않는다'); }
{ p = new Project(); parts = []; part('얼굴', 'face', '', 75, 25, 125, 90); part('상의', 'topwear', '', 70, 105, 130, 200); for (const [s, n, x] of [['l', '왼', 102], ['r', '오른', 70]]) { part(`${n}다리`, 'legwear', s, x, 230, x + 23, 390); part(`${n}신발`, 'footwear', s, x, 330, x + 28, 398); } assert(rig(p, parts, [W, H]).some(n => /덮습니다/.test(n)), '한 장짜리 긴 신발이 다리를 덮으면 알린다'); }
{ // ── 입: 본보기 그림들의 윤곽을 이어서 메시로 여닫는다 ──
  const face = list => { p = new Project(); parts = []; for (const [n, ...box] of list) { part(n, 'mouth', '', ...box); if (n !== '입') parts.at(-1).wear = true; } part('얼굴', 'face', '', 75, 25, 125, 90); part('상의', 'topwear', '', 70, 105, 130, 200); return rig(p, parts, [W, H]); };
  const all4 = [['입-크게', 92, 70, 108, 84], ['입-다문', 93, 71, 107, 73], ['입', 92, 70, 108, 80], ['입-조금', 92, 70, 108, 75]], RIG = ['입 클리핑', '입-안', '입-아랫입술', '입-윗입술'];
  const pose = (anim, t) => { const q = new B.Player(p.doc); q.play(anim, 0, false); q.tracks[0].t = t; q.update(0); return q; }, shown = q => ['입', ...RIG].filter(n => q.pose.slots[n].att !== null);
  const box = (q, n) => { const s = p.doc.slots.find(o => o.name === n), v = B.worldVerts(p.doc, q.setup, q.world, s, p.doc.skins.default[n][q.pose.slots[n].att], q.pose), x = v.filter((_, i) => !(i % 2)), y = v.filter((_, i) => i % 2); return [Math.min(...x) + W / 2, H - Math.max(...y), Math.max(...x) + W / 2, H - Math.min(...y)]; }, near = (a, b, d, why) => a.forEach((v, i) => assert(Math.abs(v - b[i]) < d, `${why}: ${a.map(v => v.toFixed(1))} ≠ ${b}`));
  const said = face(all4), d = p.doc, order = d.slots.map(s => s.name); assert(said.some(n => /입, 입-크게, 입-다문, 입-조금의 윤곽/.test(n)), said.join()); assert.deepEqual(check(d), []);
  assert.deepEqual(order.filter(n => /^입/.test(n)), ['입', ...RIG]); assert(order.indexOf('입') > order.indexOf('얼굴'), '입은 얼굴 앞에 있다');
  assert.deepEqual(d.slots.filter(s => /^입/.test(s.name)).map(s => s.att), ['입', null, null, null, null], '움직이지 않을 때는 원본의 입이 그대로 보인다');
  { const w = B.setupWorld(d), s = d.slots.find(s => s.name === '입'); for (const [n, l, t, r, b] of all4) { const v = B.worldVerts(d, w, w, s, d.skins.default.입[n]); assert(Math.abs(Math.min(...v.filter((_, i) => !(i % 2))) - (l - W / 2)) < .1 && Math.abs(Math.max(...v.filter((_, i) => i % 2)) - (H - t)) < .1, `${n}: 그려 둔 자리에 있다`); } }
  let q = pose('입모양', 0); assert.deepEqual([shown(q), q.pose.slots.입.att], [['입'], '입-다문'], '다 다물면 다문 입 그림이 보인다');
  q = pose('입모양', 1); assert.deepEqual(shown(q), RIG); near([...box(q, '입-윗입술').slice(0, 3), box(q, '입-아랫입술')[3]], [92, 70, 108, 84], .6, '크게 벌린 모양');
  const at = d.anims.입모양.deform['입-윗입술']['입-윗입술'].map(k => k.t); assert(at.length === 4 && at[0] === 0 && at[3] === 1, '모양마다 키가 하나다'); q = pose('입모양', at[1]); near([...box(q, '입-윗입술').slice(0, 3), box(q, '입-아랫입술')[3]], [92, 70, 108, 75], 1.2, '조금 벌린 모양');
  q = pose('입모양', .021); { const c = box(q, '입 클리핑'); assert(c[3] - c[1] < 1, '다물기 직전에는 입안이 거의 보이지 않는다'); }
  { const low = Array.from({ length: 41 }, (_, i) => box(pose('입모양', .03 + .97 * i / 40), '입-아랫입술')[3]); low.slice(1).forEach((v, i) => assert(v >= low[i] - .01 && v - low[i] < 1, '값을 조금 올리면 입도 조금 더 벌어진다')); }
  assert.deepEqual([pose('입움직임', 0), pose('입움직임', 2.5), pose('말하기', 0)].map(q => q.pose.slots.입.att), [null, '입-다문', '입-다문'], '벌린 입은 벌린 채 시작해 잠깐 다물고, 말하기는 다문 입에서 시작한다');
  const break_ = value => { p.doc = structuredClone(d); p.edit([{ op: 'param', anim: '말하기', from: '입모양', value }]); return check(p.doc); };
  assert(break_([[0, 0], [.2, 0], [.23, 1], [1, 0]]).some(s => /말하기: 입술이 한 장 사이에.*끊겨/.test(s)), '끊기는 입을 놓쳤다'); assert(break_([[0, 0], [1, 1]]).some(s => /입 모양이 바뀝니다/.test(s)));
  for (const [x, y] of [[8, 0], [0, -9]]) { face(all4.map(([n, l, t, r, b]) => n === '입-조금' ? [n, l + x, t + y, r + x, b + y] : [n, l, t, r, b])); assert(check(p.doc).some(s => /입-조금.*자리/.test(s)), '자리가 다른 입 모양을 놓쳤다'); }
  face(all4.map(([n, l, t, r, b]) => n === '입-크게' ? [n, l - 8, t, r + 8, b] : [n, l, t, r, b])); assert(check(p.doc).some(s => /입-크게.*너무 큽니다/.test(s)), '크기가 다른 입 모양을 놓쳤다');
  face([['입', 99, 75, 102, 77], ['입-크게', 92, 70, 108, 82]]); assert.deepEqual([check(p.doc), shown(pose('입움직임', 0)), shown(pose('입움직임', 1.2))], [[], ['입'], RIG], '점처럼 작은 다문 입도 살짝 열린다');
  { // 조금 벌린 입은 입안까지 어두워 선이 두껍게 재진다. 그래도 크게 벌린 입의 선보다 두꺼워지면 안 된다(이와 혀가 선으로 빨려 들어간다)
    face([['입', 80, 73, 120, 75], ['입-조금', 80, 68, 120, 82, (x, y) => 200 - 380 * Math.min(y, 1 - y)], ['입-크게', 80, 60, 120, 92, (x, y) => Math.min(x * 40, 40 - x * 40, y * 32, 32 - y * 32) < 2 ? 20 : 220]]);
    const thick = t => { const q = pose('입모양', t), s = p.doc.slots.find(o => o.name === '입-윗입술'), v = B.worldVerts(p.doc, q.setup, q.world, s, p.doc.skins.default[s.name][s.name], q.pose); return v[75 * 2 + 1] - v[45 * 2 + 1]; }; // 28칸의 가운데에서 선의 바깥 끝과 안쪽 끝
    const t = p.doc.anims.입모양.deform['입-윗입술']['입-윗입술'][1].t; assert(thick(1) > .5 && thick(t) < thick(1) * 1.1, `조금 벌린 입의 선이 두껍다: ${thick(t)} / ${thick(1)}`); }
  for (const list of [[['입', 92, 70, 108, 80]], [['입', 92, 70, 108, 80], ['입-조금', 92, 70, 108, 75]]]) assert(face(list).some(n => /다문 입과 벌린 입이 다 있어야/.test(n)) && !p.doc.anims.말하기 && p.doc.slots.find(s => s.name === '입').att === '입', '다문 입이 없으면 여닫지 않는다');
}
{ // ── 설계도: 괴물, 사물, 배경도 초벌을 만들고, 고친 줄대로 다시 만든다 ──
  const make = (list, plan = {}, size = [W, H]) => { p = new Project(); parts = []; for (const [n, l, t, r, b, f, tag = 'objects', side = ''] of list) part(n, tag, side, l, t, r, b, f); const notes = rig(p, parts, size, { plan }); B.validate(JSON.parse(JSON.stringify(p.doc))); return { plan, notes, at: n => plan.부위[n]?.붙은곳, kind: n => plan.부위[n]?.움직임, d: p.doc, bad: () => check(p.doc, '대기', { plan, alpha: n => p.alpha(n) }) }; };
  const beast = [['꼬리', 8, 170, 58, 186], ['뒷다리 왼쪽', 60, 215, 76, 380], ['앞다리 왼쪽', 122, 215, 138, 380], ['몸', 50, 150, 150, 240], ['목', 130, 100, 152, 180], ['머리', 125, 60, 190, 112], ['눈', 160, 74, 170, 84], ['뿔', 135, 30, 145, 66], ['방울', 144, 118, 156, 138], ['구슬', 20, 20, 30, 30]];
  let r = make(beast); const first = structuredClone(r.plan);
  assert.deepEqual(['꼬리', '뒷다리 왼쪽', '몸', '목', '머리', '눈', '뿔', '방울'].map(r.at), ['몸', '몸', null, '몸', '목', '머리', '머리', '목'], '맞닿은 곳에 붙는다');
  assert.deepEqual(['꼬리', '뒷다리 왼쪽', '몸', '목', '눈', '뿔', '방울'].map(r.kind), ['휨', '딛기', '숨', '관절', '깜빡임', '고정', '매달림']); assert(r.d.anims.대기 && r.d.anims.눈깜빡임); assert.deepEqual(r.bad(), []);
  { const [near, far] = first.부위.꼬리.본.length > 2 ? [first.부위.꼬리.본[0], first.부위.꼬리.본.at(-1)] : []; assert(near[0] > 45 && far[0] < 20, '꼬리의 축은 몸 쪽이다'); }
  { const foot = first.부위['뒷다리 왼쪽'].본[0], q = new B.Player(r.d), ys = []; q.play('대기'); for (let i = 0; i < 40; i++) { q.update(.1); const v = B.worldVerts(r.d, q.setup, q.world, r.d.slots.find(s => s.name === '뒷다리 왼쪽'), r.d.skins.default['뒷다리 왼쪽']['뒷다리 왼쪽']); ys.push(Math.min(...v.filter((_, i) => i % 2))); } assert(foot[1] > 360 && Math.max(...ys) - Math.min(...ys) < 1.5, '디딘 발은 땅에 있다'); assert(!r.d.skins.default['뒷다리 왼쪽']['뒷다리 왼쪽'].weights, '다리는 휘지 않는다'); }
  // 고친 줄은 그대로 두고, 지운 본과 지운 줄만 다시 찾는다
  first.부위.방울.붙은곳 = '머리'; first.부위.목.본 = [[140, 170], [140, 105]]; delete first.부위.꼬리.본; delete first.부위.뿔; first.부위.꼬리.세기 = 2; const wide = Math.max(...r.d.anims.대기.bones['꼬리 본1'].rotate.map(k => Math.abs(k.v[0])));
  r = make(beast, structuredClone(first)); assert.deepEqual([r.at('방울'), r.plan.부위.목.본, r.at('뿔'), r.plan.부위.꼬리.본.length > 1], ['머리', [[140, 170], [140, 105]], '머리', true]); assert(Math.max(...r.d.anims.대기.bones['꼬리 본1'].rotate.map(k => Math.abs(k.v[0]))) > 1.5 * wide, '세기');
  // 떨어져 나가는 부위를 검사가 잡는다
  { const plan = structuredClone(first); plan.부위.머리.붙은곳 = '꼬리'; plan.부위.꼬리.세기 = 6; assert(make(beast, plan).bad().some(s => /머리.*떨어집니다/.test(s)), '엉뚱한 곳에 붙은 머리를 놓쳤다'); }
  for (const [why, edit] of [[/모르는 움직임|움직임/, p => { p.목.움직임 = '춤'; }], [/붙은곳|없는/, p => { p.목.붙은곳 = '없는부위'; }], [/돌고|돕니다|서로/, p => { p.몸.붙은곳 = '머리'; }], [/멉니다/, p => { p.목.본 = [[900, 900], [950, 950]]; }]]) { const plan = structuredClone(first); edit(plan.부위); assert.throws(() => make(beast, plan), e => /^설계도: /.test(e.message) && why.test(e.message)); }
  // 배경: 걸린 것은 매달리고, 벽과 가구는 가만히 있다
  r = make([['배경', 0, 0, 200, 400], ['구름', 20, 20, 70, 45], ['커튼', 10, 60, 60, 300], ['랜턴', 120, 80, 150, 140], ['냄비', 80, 270, 110, 302], ['탁자', 80, 300, 190, 380]]); assert.deepEqual(['배경', '구름', '커튼', '랜턴', '탁자'].map(r.kind), ['가만히', '떠있음', '휨', '매달림', '가만히']); assert(r.notes.some(n => /모르는 부위.*냄비/.test(n)), '이름으로 모르는 것은 모른다고 알린다'); assert.deepEqual(r.bad(), []);
  // 사람: 얼굴과 머리카락은 예전 규칙, 나머지는 설계도. 팔다리는 휘지 않는다
  const human = [['뒷머리', 60, 10, 140, 120, , 'back hair'], ['왼다리', 102, 230, 124, 390, , 'legwear', 'l'], ['오른다리', 76, 230, 98, 390, , 'legwear', 'r'], ['목', 90, 80, 110, 115, , 'neck'], ['제복', 70, 100, 130, 250], ['가방', 125, 210, 160, 260], ['왼팔', 126, 110, 146, 220, , 'handwear', 'l'], ['얼굴', 75, 25, 125, 90, , 'face'], ['앞머리', 70, 10, 130, 55, , 'front hair']];
  r = make(human); assert.deepEqual([r.at('제복'), r.kind('왼다리'), r.at('왼다리'), r.at('왼팔')], ['몸통', '딛기', '골반', '몸통']); for (const n of ['왼다리', '오른다리', '왼팔', '얼굴']) assert(!r.d.skins.default[n][n].weights, `${n}: 메시로 휘지 않는다`); assert.deepEqual(r.bad(), []); assert(!r.plan.부위.앞머리, '정해진 부위는 설계도에 없다');
  r = make([...human.filter(q => q[0] !== '왼팔'), ['왼팔 아래', 127, 155, 145, 225], ['왼팔 위', 126, 110, 146, 165]]); assert.equal(r.at('왼팔 아래'), '왼팔 위', '나눈 팔은 이어진다');
  { // 범위: 그린 자세에서 잰 각도와 이동을 넘으면 알린다. 멈추지는 않는다
    r = make(human, { 범위: { 왼팔: [-40, 40], 몸통: [-40, 40, 90] } }); assert.deepEqual(r.bad(), []); r = make(human, { 범위: { 왼팔: [0, 0], 몸통: [-40, 40, 0], 날개: [-1, 1] } }); for (const why of [/^왼팔: '대기'에서 .*도까지 돕니다/, /^몸통: .*px까지 옮겨집니다/, /'날개'.*검사하지 못했습니다/]) assert(r.bad().some(s => why.test(s)), `${why}: ${r.bad()}`);
    for (const v of [[5, 10], [-5], [-5, 5, -1], '크게']) assert.throws(() => make(human, { 범위: { 왼팔: v } }), /범위의 '왼팔'/);
    make(human); const [q] = extremes(p, { 범위: { 왼팔: [-20, 30], 왼다리: [-5, 5] } }, 60); assert.deepEqual([q.name, q.shots.length], ['왼팔', 3]); assert(q.shots[0].rgba.some((v, i) => v !== q.shots[2].rgba[i]) && !p.doc.anims.끝까지, '끝까지 돌린 그림만 뽑고 문서는 그대로 둔다'); }
  { // 짚은 손: 몸이 움직여도 손은 짚은 자리에 있다. 위팔과 아래팔을 나누면 팔꿈치가 굽어서 벌어지지도 않는다
    const far = (n, to) => { const b = r.d.bones.find(b => b.name === n), o = r.d.bones.find(b => b.name === to), at = q => { const m = q.world[b.name], w = B.mul(B.inv(q.world[o.name]), [1, 0, 0, 1, m[0] * b.len + m[4], m[1] * b.len + m[5]]); return [w[4], w[5]]; }, q = new B.Player(r.d); q.play('대기'); q.update(0); const s = at(q); let d = 0; for (let i = 0; i < 40; i++) { q.update(.1); const v = at(q); d = Math.max(d, Math.hypot(v[0] - s[0], v[1] - s[1])); } return d; };
    const two = [...human.filter(q => q[0] !== '왼팔'), ['왼팔 아래', 100, 155, 146, 175], ['왼팔 위', 126, 110, 146, 165]]; r = make(two, { 부위: { '왼팔 아래': { 짚은곳: '골반' } } }); assert.equal(r.at('왼팔 아래'), '왼팔 위'); assert.deepEqual(r.bad(), []); assert(far('왼팔 아래 본', '골반') < .2, '짚은 손이 떨어진다'); r = make(two); assert(far('왼팔 아래 본', '골반') > .5);
    const one = [...human, ['왼팔-손', 118, 205, 134, 225, , 'handwear', 'l']]; r = make(one, { 부위: { 왼팔: { 짚은곳: '골반' } } }); assert.deepEqual([r.kind('왼팔'), r.kind('왼팔-손'), r.d.slots.find(s => s.name === '왼팔-손').bone], ['관절', '고정', '왼팔 본-target'], '따로 나눈 손은 짚은 자리에 붙는다'); assert.throws(() => make(one, { 부위: { '왼팔-손': { 짚은곳: '골반' } } }), /손이 아니라 팔에/); }
  { // 관절마다: 쇄골 → 위팔 → 아래팔 → 손목 → 손가락, 머리카락은 적은 길을 따라간다
    assert(make(human).notes.some(n => /빠진 관절: 어깨.*팔꿈치.*손목.*머리카락의 흐름.*앞머리/.test(n)), '빠진 관절을 알린다');
    const arm = [...human.filter(q => q[0] !== '왼팔'), ['왼아래팔', 100, 155, 146, 175], ['왼위팔', 126, 110, 146, 165], ['왼손', 92, 152, 108, 178], ['왼검지1', 86, 158, 96, 166]], full = () => ({
      관절: { 왼쇄골: { 붙은곳: '몸통', 본: [[104, 118], [136, 118]] }, 오른쇄골: { 붙은곳: '몸통', 본: [[96, 118], [64, 118]] }, 가슴: { 붙은곳: '몸통', 본: [[100, 160], [100, 115]], 자식: ['목', '왼쇄골'], 그림: ['제복'] } },
      가닥: { 앞머리: [[[100, 14], [88, 30], [80, 52]], [[100, 14], [112, 30], [120, 52]], [[88, 30], [96, 52]]], 뒷머리: [[[100, 14], [70, 60], [66, 118]]] },
      부위: { 왼위팔: { 붙은곳: '왼쇄골' }, 왼아래팔: { 붙은곳: '왼위팔', 짚은곳: '골반' }, 왼손: { 붙은곳: '왼아래팔', 움직임: '관절' }, 왼검지1: { 붙은곳: '왼손', 움직임: '관절' } } });
    r = make(arm, full()); const up = n => r.d.bones.find(b => b.name === n)?.parent; assert.deepEqual(['왼쇄골', '목', '왼위팔 본', '왼손 본', '왼검지1 본', '앞머리 본1-2', '앞머리 본3-1'].map(up), ['가슴', '가슴', '왼쇄골', '왼아래팔 본-target', '왼손 본', '앞머리 본1-1', '앞머리 본1-1']); assert.equal(up('앞머리 본2-1'), up('앞머리 본1-1'), '뿌리가 같은 가닥은 갈라진 것이 아니다');
    assert('가슴' in r.d.skins.default.제복.제복.weights, '그림이 새 관절도 따라간다'); assert(!r.notes.some(n => /빠진 관절/.test(n)), r.notes.join()); for (const n of ['왼위팔', '왼아래팔', '왼손', '왼검지1']) assert(!r.d.skins.default[n][n].weights, `${n}: 메시로 휘지 않는다`);
    const w = B.setupWorld(r.d)['앞머리 본1-2']; assert(Math.hypot(w[4] - (88 - W / 2), w[5] - (H - 30)) < .5, '마디는 적은 점에 있다');
    for (const [why, edit] of [[/가닥의 '얼굴'/, q => { q.가닥.얼굴 = q.가닥.앞머리; }], [/가닥의 '앞머리'/, q => { q.가닥.앞머리 = [[[1, 2]]]; }], [/가닥의 '앞머리'/, q => { q.가닥.앞머리 = [[[1, 2], [1, 2]]]; }], [/관절의 왼쇄골/, q => { q.관절.왼쇄골.본 = [[1, 2]]; }], [/'없는본'/, q => { q.관절.왼쇄골.붙은곳 = '없는본'; }], [/자식 '꼬리'/, q => { q.관절.왼쇄골.자식 = ['꼬리']; }], [/그림 '꼬리'/, q => { q.관절.왼쇄골.그림 = ['꼬리']; }]]) { const q = full(); edit(q); assert.throws(() => make(arm, q), why); } }
  { // 머리카락은 가닥마다 그림도 메시도 따로다: 한 가닥의 본을 돌려도 옆 가닥은 움직이지 않고, 가만히 있으면 원래 그림 그대로다
    const list = human.map(q => q[0] === '앞머리' ? [...q.slice(0, 5), x => Math.abs(x - .5) < .03 ? 20 : x < .5 ? 120 : 200, ...q.slice(6)] : q), full = () => ({ 가닥: { 앞머리: [[[85, 12], [85, 30], [85, 53]], [[115, 12], [115, 30], [115, 53]], [[85, 30], [75, 53]]] } }), shot = () => p.render({ size: 400, box: [-W / 2, 0, W / 2, H] }).im.rgba;
    make(list); const whole = shot(); r = make(list, full()); const cut = shot(); assert(!cut.some((v, i) => Math.abs(v - whole[i]) > 8), '나눠도 가만히 있을 때의 그림은 같다');
    const names = [1, 2, 3].map(k => `앞머리 가닥${k}`), rest = B.setupWorld(r.d), at = () => { const world = B.setupWorld(r.d); return names.map(n => B.worldVerts(r.d, rest, world, r.d.slots.find(s => s.name === n), r.d.skins.default[n][n])); }, moved = (a, b) => a.some((v, i) => Math.abs(v - b[i]) > .01);
    for (const k of r.d.physics.filter(k => k.bones[0].startsWith('앞머리'))) assert(!k.inertia && k.drag > 0 && k.hang > 0 && k.gust > 0 && k.limit > 0, '이웃한 가닥은 관성이 아니라 끌림으로 함께 쓸린다');
    assert(!r.d.slots.some(s => s.name === '앞머리')); const before = at(), turn = (n, deg) => { r.d.bones.find(b => b.name === n).rot += deg; }; for (const [n, want] of [['앞머리 본1-2', [true, false, false]], ['앞머리 본2-1', [false, true, false]], ['앞머리 본3-1', [false, false, true]], ['앞머리 본1-1', [true, false, true]]]) { const bound = names.map(k => Object.keys(r.d.skins.default[k][k].weights)); assert(bound.every((l, i) => l.every(b => b.startsWith(`앞머리 본${i + 1}-`))), bound.join(' / ')); turn(n, 30); const now = at(); turn(n, -30); assert.deepEqual(now.map((v, i) => moved(v, before[i])), want, `${n}: 자기 가닥과 거기서 갈라진 가닥만 움직인다`); }
    { const { split } = require('./locks.js'), q = { name: '앞머리', tag: 'front hair', side: '', box: [70, 10, 130, 55] }, slots = r.d.slots.map(s => s.name).join(), bones = r.d.bones.length; p.add([path.join(tmp, '앞머리.png')], { at: [0, H - 32.5] }); split(p, q, full().가닥.앞머리); assert.deepEqual([p.doc.slots.map(s => s.name).join(), p.doc.bones.length], [slots, bones], '--keep: 조각의 그림만 바꾼다'); assert(!shot().some((v, i) => Math.abs(v - whole[i]) > 8)); }
    { const wide = k => { const q = full(); if (k) q.가닥칠 = { 앞머리: { [k]: [[[100, 12], [100, 53]]] } }; make(list, q); return p.doc.images['앞머리 가닥2'].w; }; assert(wide(1) < wide(2), '두 가닥 사이의 선은 덧그린 쪽의 것'); }
    r = make(list, { ...full(), 갈래: { 앞머리: { 3: 2 } } }); assert.equal(r.d.bones.find(b => b.name === '앞머리 본3-1').parent.startsWith('앞머리 본2-'), true, '갈래로 달릴 가닥을 정한다');
    for (const [why, more] of [[/앞뒤/, { 앞뒤: { 앞머리: [1, 2] } }], [/가닥칠/, { 가닥칠: { 앞머리: { 9: [[[80, 20], [80, 30]]] } } }], [/갈래/, { 갈래: { 앞머리: { 1: 2 } } }], [/2번째 길이 그려진 머리카락 위를/, { 가닥: { 앞머리: [[[85, 12], [85, 53]], [[5, 300], [8, 320]]] } }]]) assert.throws(() => make(list, { ...full(), ...more }), why); }
  // 눈금은 원본 그림의 자리다
  const a = p.render({ size: 400, box: [-W / 2, 0, W / 2, H], bones: true, grid: [W, H] }).im, b = p.render({ size: 400, box: [-W / 2, 0, W / 2, H], bones: true, grid: true }).im; assert(a.w === b.w && a.rgba.some((v, i) => v !== b.rgba[i]));
}
{ // ── 비대칭 얼굴: 10도 기울고 화면 왼쪽으로 돌아간 얼굴 ──
  const near = (a, b, d, why) => a.forEach((v, i) => assert(Math.abs(v - b[i]) <= d, `${why}: ${a} / ${b}`));
  const TH = -10 * Math.PI / 180, C = [100, 60], up = f => (x, y) => { const a = x + .5 - C[0], b = C[1] - y - .5; return f(a * Math.cos(TH) + b * Math.sin(TH), b * Math.cos(TH) - a * Math.sin(TH)); }; // f는 얼굴을 세워 놓고 본 자리(가운데가 0, 위가 +)로 모양을 정한다
  const oval = (cx, cy, a, b) => (x, y) => ((x - cx) / a) ** 2 + ((y - cy) / b) ** 2 < 1, face = (plan, apart) => { p = new Project(); parts = []; const put = (n, tag, side, f) => { const on = up(f), xs = [], ys = []; for (let y = 0; y < 130; y++) for (let x = 40; x < 160; x++) if (on(x, y)) { xs.push(x); ys.push(y); } const [l, t, r, b] = [Math.min(...xs), Math.min(...ys), Math.max(...xs) + 1, Math.max(...ys) + 1]; part(n, tag, side, l, t, r, b, (u, v) => on(Math.floor(l + (r - l) * u), Math.floor(t + (b - t) * v))); };
    put('뒷머리', 'back hair', '', oval(0, 5, 37, 37)); part('제복', 'topwear', '', 70, 105, 130, 250); put('얼굴', 'face', '', oval(-3, -2, 30, 33));
    const both = [['오른', 'r', -20], ['왼', 'l', 8]], bits = [([n, sd, x]) => put(`${n}흰자`, 'eyewhite', sd, oval(x, 0, 8, 6)), ([n, sd, x]) => put(`${n}눈동자`, 'irides', sd, oval(x, 0, 4, 5)), ([n, sd, x]) => put(`${n}속눈썹`, 'eyelash', sd, (a, b) => oval(x, 0, 10.5, 8.5)(a, b) && !oval(x, -1.5, 9, 6.5)(a, b) && b > 1)];
    if (apart) for (const f of bits) both.forEach(f); else for (const e of both) for (const f of bits) f(e); // apart: 흰자 둘, 눈동자 둘, 속눈썹 둘의 순서로 쌓인 그림
    put('코', 'nose', '', oval(-9, -9, 1.5, 1.5)); put('앞머리', 'front hair', '', (a, b) => oval(0, 5, 38, 38)(a, b) && b > 14); return rig(p, parts, [W, H], { plan }); };
  const plan = {}; face(plan); const F = plan.얼굴, [[lx, ly], [rx, ry]] = F.눈선; near([Math.atan2(ly - ry, rx - lx) * 180 / Math.PI], [-10], 1.5, '두 눈꼬리를 이은 선의 기울기'); assert(F.머리[0][0] < lx && F.머리[1][0] > rx, '머리는 두 눈보다 넓다');
  assert.deepEqual(check(p.doc), []); for (const n of ['각도X', '각도Y', '눈모양', '눈깜빡임', '둘러보기']) assert(p.doc.anims[n], n);
  const where = (anim, t, n) => { const q = new B.Player(p.doc); q.play(anim, 0, false); q.tracks[0].t = t; q.update(0); const s = p.doc.slots.find(k => k.name === n), v = B.worldVerts(p.doc, q.setup, q.world, s, p.doc.skins.default[n][s.att], q.pose); return [0, 1].map(c => v.filter((_, i) => i % 2 === c).reduce((a, b) => a + b) * 2 / v.length); }, flat = ([x, y]) => [x * Math.cos(TH) + y * Math.sin(TH), y * Math.cos(TH) - x * Math.sin(TH)], go = (anim, t, n) => { const [a, b] = [where(anim, 1, n), where(anim, t, n)].map(flat); return [b[0] - a[0], b[1] - a[1]]; };
  for (const n of ['왼흰자', '오른흰자', '코']) { const [l, r, u] = [go('각도X', 0, n), go('각도X', 2, n), go('각도Y', 2, n)]; assert(l[0] < -1 && r[0] > 1 && Math.abs(l[1]) < .4 && Math.abs(r[1]) < .4, `${n}: 기운 눈선을 따라 옆으로만 간다 ${l} ${r}`); assert(u[1] > 1 && Math.abs(u[0]) < .4, `${n}: 위로만 간다 ${u}`); }
  assert(go('각도X', 2, '코')[0] > go('각도X', 2, '왼흰자')[0], '코는 얼굴보다 앞에 있다'); assert.deepEqual(F.제한, [26, 10], '그려진 방향의 반대쪽은 10도까지만 돈다'); assert(go('각도X', 2, '코')[0] < -go('각도X', 0, '코')[0] * .6);
  { const free = structuredClone(plan); free.얼굴.제한 = [30, 30]; const before = go('각도X', 2, '코')[0]; face(free); assert(go('각도X', 2, '코')[0] > before * 1.5, '설계도의 제한을 고치면 그만큼 돈다'); free.얼굴.제한 = [30]; assert.throws(() => face(free), /얼굴의 제한/); face(structuredClone(plan)); }
  { const lash = t => { const q = new B.Player(p.doc); q.play('눈모양', 0, false); q.tracks[0].t = t; q.update(0); const s = p.doc.slots.find(o => o.name === '왼속눈썹'), v = B.worldVerts(p.doc, q.setup, q.world, s, p.doc.skins.default[s.name][s.att], q.pose), y = v.filter((_, i) => i % 2); return y.reduce((a, b) => a + b) / y.length; }; assert(lash(.1) - lash(1.1) > 4, '감으면 윗속눈썹이 내려온다'); }
  { // 파라미터: 동작에는 값만 들어가고, 비스듬히 끝까지 돌리면 보정 덕분에 진짜로 비스듬히 돌린 자리에 온다
    const { look, head } = require('./head.js'); assert.deepEqual(p.doc.params.map(q => [q.name, q.min, q.max]), [['눈감기', -.1, 1], ['각도X', -1, 1], ['각도Y', -1, 1], ['몸각도X', -1, 1], ['몸각도Y', -1, 1], ['시선X', -1, 1], ['시선Y', -1, 1]]); assert.equal(p.doc.corners.length, 10);
    look(p, '대기', [[0, [0, 0]], [1, [1.2, .5]], [2, [0, 0]]]); const A = p.doc.anims.대기; assert(!A.lattices && !A.bones['코 본']); assert.deepEqual(p.doc.lattices.map(l => [l.name, l.bone]), [['얼굴 격자', '머리'], ['앞머리 격자', '앞머리 본'], ['뒷머리 격자', '뒷머리 본'], ['몸 격자', '골반']]); assert(['얼굴', '왼흰자', '왼눈동자', '왼속눈썹', '코'].every(n => p.doc.lattices[0].slots.includes(n)), '눈, 코, 입은 얼굴과 한 격자로 휜다'); assert.deepEqual(['각도X', '각도Y'].map(n => A.params[n].value.map(k => k.v[0])), [[0, 1, 0], [0, .5, 0]]);
    const box = { at: [0, 340], face: 60, w: 35, h: 40, tilt: TH, lean: -5, yaw: .25, pitch: .15 }, { shift, form: { 얼굴: shape } } = require('./turn.js')(box), o = new Project(); o.doc = structuredClone(p.doc); o.srcs = p.srcs; Object.assign(o.doc, { anims: {}, params: [], corners: [], lattices: [], controls: [] }); head(o, box).bend('얼굴 격자', '얼굴 본', ['얼굴'], shape).params();
    const verts = way => { const q = new B.Player(o.doc); way.forEach((v, i) => q.set(['각도X', '각도Y'][i], v)); q.update(0); return B.worldVerts(o.doc, q.setup, q.world, o.doc.slots.find(k => k.name === '얼굴'), o.doc.skins.default.얼굴.얼굴, q.pose); }, rest = verts([0, 0]);
    const off = (way, v = verts(way)) => Math.max(...rest.map((_, i) => i % 2 ? 0 : Math.hypot(...shift(rest[i], rest[i + 1], way, shape).map((d, j) => rest[i + j] + d - v[i + j]))));
    { const q = new B.Player(p.doc), hair = v => { q.set('각도X', v); q.update(0); const s = p.doc.slots.find(k => k.name === '뒷머리'), w = B.worldVerts(p.doc, q.setup, q.world, s, p.doc.skins.default.뒷머리[s.att], q.pose), y = w.filter((_, i) => i % 2), low = Math.min(...y) + .15 * (Math.max(...y) - Math.min(...y)), xs = w.filter((_, i) => i % 2 === 0 && w[i + 1] < low); return xs.reduce((a, b) => a + b) / xs.length; }; assert(hair(1) < hair(0) - .5 && hair(-1) > hair(0) + .2, '고개를 돌리면 뒷머리 아래쪽은 반대로 간다'); }
    for (const x of [-1, 1]) for (const y of [-1, 1]) assert(off([x, y]) < .5, `비스듬히 [${x}, ${y}]: ${off([x, y])}`); const fixed = off([.7, .7]); o.doc.corners = []; assert(off([1, 1]) > .5 && fixed < off([.7, .7]), '보정이 없으면 어긋난다'); }
  { const { measure } = require('./head.js'), q = (l, b, r, t, ...dots) => { const at = [...dots]; for (let x = l; x <= r; x++) for (let y = b; y <= t; y++) at.push([x, y]); const [xs, ys] = [0, 1].map(i => at.map(p => p[i])); const [L, R, B2, T] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]; return { l: L, r: R, b: B2, t: T, cx: (L + R) / 2, cy: (B2 + T) / 2, each: f => at.forEach(p => f(...p)) }; }, eyes = dots => measure({ eyes: [q(0, 0, 20, 10), q(50, 0, 70, 10, ...dots)], face: q(-10, -60, 80, 40) }).눈선; near(eyes([[300, -400]]).flat(), eyes([]).flat(), 1, '눈 레이어에 남은 티끌은 눈선을 기울이지 않는다'); }
  { // 컨트롤러: 얼굴, 시선, 몸을 끌면 앞에 있는 것과 뒤에 있는 것이 다르게 간다. 통째로 밀기만 하는 컨트롤러는 검사가 잡는다
    face({}); assert.deepEqual(p.doc.controls.map(c => [c.name, c.params]), [['시선', ['시선X', '시선Y']], ['얼굴', ['각도X', '각도Y']], ['몸', ['몸각도X', '몸각도Y']]]); assert.deepEqual(depth(p.doc), []); assert.match(report(stages(p.doc)), /^움직임 검사 통과/);
    p.edit([{ op: 'keys', anim: '밀기', bone: 'root', translate: [[0, -20, 0], [1, 0, 0], [2, 20, 0]] }, { op: 'addParam', anim: '밀기' }, { op: 'keys', anim: '빈', bone: 'root', translate: [[0, 0, 0], [2, 0, 0]] }, { op: 'addParam', anim: '빈' }, { op: 'control', params: ['밀기', '빈'], at: [0, 0], name: '납작' }]);
    const bad = depth(p.doc); assert(bad.some(s => /'납작': 밀기.*모두 똑같이 20\.0px/.test(s)) && bad.some(s => /'납작': 빈.*움직이는 것이 없습니다/.test(s)) && bad.every(s => s.includes('납작')), String(bad)); assert.match(report(stages(p.doc)), /4 컨트롤러:\n/); }
  { // 시선을 내리면 윗눈꺼풀이 따라 내려오고 옆을 보면 눈동자가 좁아진다. 눈을 감을 때는 따라간 만큼 되돌린다
    face({}); const see = (n, at) => { const q = new B.Player(p.doc); for (const k in at) q.set(k, at[k]); q.update(0); const s = p.doc.slots.find(o => o.name === n), v = B.worldVerts(p.doc, q.setup, q.world, s, p.doc.skins.default[n][s.att], q.pose), [xs, ys] = [0, 1].map(c => v.filter((_, i) => i % 2 === c)); return { w: Math.max(...xs) - Math.min(...xs), y: ys.reduce((a, b) => a + b) / ys.length }; };
    assert(see('왼속눈썹', { 시선Y: -1 }).y < see('왼속눈썹', {}).y - .5 && see('왼눈동자', { 시선X: 1 }).w < see('왼눈동자', {}).w * .95); assert(Math.abs(see('왼속눈썹', { 시선Y: -1, 눈감기: 1 }).y - see('왼속눈썹', { 눈감기: 1 }).y) < .1, '내려다보며 감아도 감은 선을 지나치지 않는다'); }
  { // 흰자 둘이 먼저 쌓인 그림에서도 눈동자는 제 눈의 클리핑 안에 있다
    face({}, true); const names = p.doc.slots.map(s => s.name); assert.equal(names.indexOf('오른눈동자'), names.indexOf('오른흰자') + 1); assert.deepEqual(check(p.doc), []); p.edit([{ op: 'order', slots: '오른눈동자', above: '왼흰자' }]); assert(check(p.doc).some(s => /오른흰자 클리핑.*왼흰자 클리핑.*잘립니다/.test(s)), '다른 눈의 클리핑에 지워진 눈동자를 놓쳤다'); }
  const mine = structuredClone(plan); mine.얼굴.중심선[0][0] += 5; face(mine); assert.equal(mine.얼굴.중심선[0][0], plan.얼굴.중심선[0][0] + 5, '고친 십자선은 그대로 쓴다'); mine.얼굴.눈선 = [[1, 2]]; assert.throws(() => face(mine), /얼굴의 눈선/);
}
{ // ── 2.5D 돌림 본: 정면 얼굴은 윤곽이 반대로, 돌아간 얼굴은 같이 간다. 어느 쪽으로 끌어도 접히지 않는다 ──
  const { turnPair } = require('./turnpair.js'), round = (x, y) => Math.hypot(x - .5, y - .5) < .5; p = new Project(); parts = [];
  part('얼굴', 'face', '', 60, 40, 140, 130, round); part('앞머리', 'front hair', '', 50, 20, 150, 80); part('왼흰자', 'eyewhite', 'l', 108, 80, 126, 90); part('오른흰자', 'eyewhite', 'r', 74, 80, 92, 90); part('입', 'mouth', '', 92, 110, 108, 114); part('뒷머리', 'back hair', '', 45, 20, 155, 220); part('손', 'handwear', '', 60, 240, 110, 280);
  p.edit([{ op: 'bone', name: '머리', from: [0, 260], to: [0, 380] }, { op: 'bone', name: '이목구비', parent: '머리', from: [0, 300] }, { op: 'bone', name: '눈자리', parent: '이목구비', from: [17, 315] }, { op: 'bone', name: '팔', from: [-40, 140], to: [10, 140] }, { op: 'slotBone', slots: ['얼굴', '앞머리', '뒷머리'], bone: '머리' }, { op: 'slotBone', slots: ['입', '오른흰자'], bone: '이목구비' }, { op: 'slotBone', slots: '왼흰자', bone: '눈자리' }, { op: 'slotBone', slots: '손', bone: '팔' }, { op: 'mesh', slots: ['얼굴', '앞머리', '뒷머리', '손'], gap: 8 }]);
  const raw = [structuredClone(p.doc), p.srcs], make = (각도, more = {}) => { const o = new Project(structuredClone(raw[0]), raw[1]); turnPair(o, { 이름: '고개', 본: '머리', 얼굴: { 눈: ['오른흰자', '왼흰자'], 입: '입', 얼굴: '얼굴', 앞머리: '앞머리', 각도 }, 그림: { 얼굴: '얼굴', 앞머리: '앞머리', 뒷머리: '뒷머리' }, 따라가기: { 이목구비: '얼굴', 눈자리: '얼굴' }, ...more }); return o; };
  const at = (o, name, param, v) => { const s = o.doc.slots.find(s => s.name === name), pl = new B.Player(o.doc); if (param) pl.set(param, v); pl.update(0); return B.worldVerts(o.doc, B.setupWorld(o.doc), pl.world, s, o.doc.skins.default[name][s.att], pl.pose); };
  const go = (o, name, x, y, param = '고개X', v = 1) => { const a = at(o, name), b = at(o, name, param, v), n = a.length / 2, k = Array.from({ length: n }, (_, i) => i).reduce((m, i) => Math.hypot(a[i * 2] - x, a[i * 2 + 1] - y) < Math.hypot(a[m * 2] - x, a[m * 2 + 1] - y) ? i : m), d = param.endsWith('X') ? 0 : 1; return b[k * 2 + d] - a[k * 2 + d]; };
  const folded = (o, name, param, v) => { const t = o.doc.skins.default[name][name].tris, [a, b] = [at(o, name), at(o, name, param, v)], area = (q, i) => { const [A, B_, C] = [0, 1, 2].map(k => [q[t[i + k] * 2], q[t[i + k] * 2 + 1]]); return (B_[0] - A[0]) * (C[1] - A[1]) - (B_[1] - A[1]) * (C[0] - A[0]); }; for (let i = 0; i < t.length; i += 3) if (area(a, i) * area(b, i) <= 0) return true; return false; };
  const front = make(), side = make(-25);
  assert(go(front, '얼굴', 0, 310) > 3 && go(front, '얼굴', -40, 315) < 0 && go(front, '얼굴', 40, 315) < 0 && go(front, '뒷머리', 0, 190) < 0, '정면: 가운데는 따라오고 윤곽과 뒷머리는 반대로 간다');
  assert(go(side, '얼굴', -40, 315) > 0 && go(side, '얼굴', 40, 315) > 0, '돌아간 얼굴은 윤곽도 같이 간다'); assert(Math.abs(go(side, '얼굴', 0, 310, '고개X', -1)) > 2 * Math.abs(go(side, '얼굴', 0, 310)), '그려진 쪽의 반대로는 조금만 돈다');
  for (const o of [front, side]) for (const name of ['얼굴', '앞머리', '뒷머리']) for (const param of ['고개X', '고개Y']) for (const v of [-1, 1]) assert(!folded(o, name, param, v), `${name}이(가) 접혔다`);
  assert(Math.abs(go(front, '왼흰자', 17, 315) - go(front, '얼굴', 17, 315)) < 1.5, '눈은 그 자리의 얼굴 살과 같이 간다'); assert(go(front, '입', 0, 288, '고개Y') > 0);
  const still = at(front, '얼굴'), was = at({ doc: raw[0] }, '얼굴'); assert(still.every((v, i) => Math.abs(v - was[i]) < 1e-3), '값이 0이면 그린 그대로다');
  const lined = make(0, { 선: [{ 그림: '얼굴', 점: [[0, 335], [0, 300]] }] }); assert(lined.doc.skins.default.얼굴.얼굴.lines.length > 1 && go(lined, '얼굴', 0, 318) >= go(front, '얼굴', 0, 318) - .1 && !folded(lined, '얼굴', '고개X', 1), '콧대에 그은 선은 조금 더 나온다');
  const hand = new Project(structuredClone(raw[0]), raw[1]); hand.edit([{ op: 'bone', name: '검지', parent: '팔', from: [5, 140], to: [10, 140] }]); turnPair(hand, { 따라가기: { 검지: .5 }, 이름: '손', 본: '팔', 둥근것: { 가운데: [-5, 140], 반지름: [8, 12] }, 그림: { 손: '둥근' } }); assert(go(hand, '손', -5, 140, '손X') > .5 && Math.abs(go(hand, '손', -40, 140, '손X')) < .05 && !folded(hand, '손', '손X', 1), '손바닥만 돌고 이어진 팔은 그대로다');
  { const pl = new B.Player(hand.doc), x = n => { pl.update(0); return pl.world[n][4]; }, [f, t] = ['검지', '손돌림'].map(x); pl.set('손X', 1); assert(Math.abs(x('검지') - f - (x('손돌림') - t) / 2) < 1e-3 && x('검지') - f > .3); } // 손가락 뿌리는 적은 비율만큼 간다
  assert.throws(() => make(0, { 그림: { 얼굴: '없는것' } }), /깊이는/); assert.throws(() => make(0, { 얼굴: undefined }), /하나를/);
}
fs.rmSync(tmp, { recursive: true });
console.log('전부 통과', notes.join(' / '));
