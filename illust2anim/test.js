// node test.js : 작은 가짜 캐릭터로 자동 리깅을 검사한다 (GPU 없이)
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const { Project, encodePng } = require('../bone-editor/project.js'), B = require('../bone-editor/runtime.js'), { rig } = require('./rig.js');
const W = 200, H = 400, tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'i2a-')), p = new Project(), parts = [];
const part = (name, tag, side, x0, y0, x1, y1) => { // 화면 픽셀 범위의 꽉 찬 네모
  const w = x1 - x0, h = y1 - y0, f = path.join(tmp, name + '.png');
  fs.writeFileSync(f, encodePng({ w, h, rgba: new Uint8Array(w * h * 4).fill(255) }));
  p.add([f], { at: [(x0 + x1) / 2 - W / 2, H - (y0 + y1) / 2] }); parts.push({ name, tag, side, box: [x0, y0, x1, y1] });
};
part('뒷머리', 'back hair', '', 60, 10, 140, 200); part('왼팔', 'handwear', 'l', 130, 110, 150, 240); part('오른팔', 'handwear', 'r', 50, 110, 70, 240);
part('왼다리', 'legwear', 'l', 102, 230, 125, 390); part('왼팔-소매', 'handwear', 'l', 128, 108, 152, 200); parts.at(-1).wear = true; part('오른다리', 'legwear', 'r', 75, 230, 98, 390); part('왼신발', 'footwear', 'l', 100, 380, 130, 398); part('목', 'neck', '', 90, 80, 110, 115); part('하의', 'bottomwear', '', 70, 190, 130, 250); part('상의', 'topwear', '', 70, 105, 130, 200);
part('왼눈썹', 'eyebrow', 'l', 105, 40, 118, 43); // 일부러 얼굴 뒤에 둔다
part('얼굴', 'face', '', 75, 25, 125, 90); part('앞머리', 'front hair', '', 65, 12, 135, 130);
part('왼흰자', 'eyewhite', 'l', 105, 50, 119, 60); part('오른흰자', 'eyewhite', 'r', 81, 50, 95, 60); part('왼속눈썹', 'eyelash', 'l', 104, 48, 120, 52); part('왼눈동자', 'irides', 'l', 108, 51, 115, 59);
const notes = rig(p, parts, [W, H]); fs.rmSync(tmp, { recursive: true });
const d = p.doc, bone = n => d.bones.find(b => b.name === n), slot = n => d.slots.find(s => s.name === n), order = d.slots.map(s => s.name);
for (const n of ['골반', '몸통', '목', '머리', '이목구비', '왼눈', '왼시선', '왼눈꺼풀', '오른눈', '왼팔1', '왼팔2', '앞머리 본', '뒷머리 본']) assert(bone(n), `본 '${n}'이 없다`);
assert.deepEqual([bone('머리').parent, bone('목').parent, bone('몸통').parent, bone('왼팔1').parent], ['목', '몸통', '골반', '몸통']);
assert.deepEqual([slot('얼굴').bone, slot('왼흰자').bone, slot('왼눈동자').bone, slot('왼속눈썹').bone, slot('왼신발').bone, slot('하의').bone], ['얼굴 본', '왼눈', '왼시선', '왼눈꺼풀', '왼다리2', '골반']);
assert(order.indexOf('왼눈썹') > order.indexOf('얼굴'), '눈썹이 얼굴 앞으로 나와야 한다');
const w = B.setupWorld(d), at = n => [w[n][4], w[n][5]];
assert(at('머리')[1] > at('목')[1] && at('목')[1] > at('몸통')[1] && at('몸통')[1] > at('골반')[1], '몸의 축은 아래에서 위로 이어진다');
assert(at('왼팔1')[1] > at('왼팔2')[1], '팔은 어깨에서 시작한다'); assert(at('왼팔1')[0] > 0 && at('오른팔1')[0] < 0, '왼쪽은 캐릭터 기준(화면 오른쪽)');
assert(at('왼다리1')[1] > at('왼다리2')[1] && bone('왼다리1').parent === '골반', '다리는 골반에서 내려간다'); assert.equal(d.ik.length, 2, '두 발은 IK로 땅에 붙는다');
{ const pl = new B.Player(d); pl.play('대기'); const foot = () => { const m = pl.world['왼다리2'], l = bone('왼다리2').len; return [m[0] * l + m[4], m[1] * l + m[5]]; }; pl.update(0); const a = foot(); pl.update(1); const b = foot(); assert(Math.hypot(a[0] - b[0], a[1] - b[1]) < 1, '골반이 움직여도 발은 제자리'); }
assert(!bone('왼팔-소매1') && d.slots.find(q => q.name === '왼팔-소매').bone === '왼팔1', '옷은 몸 부위의 본을 따라간다');
assert.deepEqual(Object.keys(d.anims).sort(), ['눈깜빡임', '대기', '둘러보기', '인사', '점프', '갸웃'].sort()); assert(d.physics.length >= 2, '머리카락 흔들림');
B.validate(JSON.parse(JSON.stringify(d)));
for (const a in d.anims) { const pl = new B.Player(d); pl.play(a); for (let i = 0; i < 60; i++) { pl.update(.07); for (const n in pl.world) assert(pl.world[n].every(Number.isFinite), `${a}: ${n}`); } }
{ const pl = new B.Player(d); pl.play('눈깜빡임'); pl.update(1.43); assert(pl.pose.slots['왼흰자'].color[3] < .05, '감으면 흰자가 안 보인다'); }
assert(p.render({ size: 200 }).im.rgba.some(v => v), '그려진다');
console.log('전부 통과', notes.join(' / '));
