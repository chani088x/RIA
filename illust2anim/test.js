// node test.js : 작은 가짜 캐릭터로 자동 리깅을 검사한다 (GPU 없이)
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const { Project, encodePng } = require('../bone-editor/project.js'), B = require('../bone-editor/runtime.js'), { rig } = require('./rig.js'), { check } = require('./check.js');
const W = 200, H = 400, tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'i2a-')); let p = new Project(), parts = [];
const part = (name, tag, side, x0, y0, x1, y1, shape = () => true) => { // 화면 픽셀 범위의 네모. shape(x, y): 채울 곳(가로세로 0~1)
  const w = x1 - x0, h = y1 - y0, f = path.join(tmp, name + '.png');
  fs.writeFileSync(f, encodePng({ w, h, rgba: Uint8Array.from({ length: w * h * 4 }, (_, i) => shape(((i >> 2) % w + .5) / w, (Math.floor((i >> 2) / w) + .5) / h) ? 255 : 0) }));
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
fs.rmSync(tmp, { recursive: true });
console.log('전부 통과', notes.join(' / '));
