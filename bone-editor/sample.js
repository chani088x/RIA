/* 예제 캐릭터. 그림도 코드로 그려서 따로 받을 파일이 없다. 메시·가중치·IK·흔들림·스킨·변형 키·이벤트를 한 번씩 쓴다. */
'use strict';
function makeSample() {
  const srcs = {}, images = {};
  const paint = (name, w, h, fn) => {
    const c = Object.assign(document.createElement('canvas'), { width: w, height: h }), x = c.getContext('2d');
    x.lineJoin = x.lineCap = 'round'; x.lineWidth = 4;
    fn(x);
    srcs[name] = c.toDataURL('image/png'); images[name] = { w, h };
  };
  const shape = (x, fill, line, path) => { x.beginPath(); path(x); x.fillStyle = fill; x.fill(); x.strokeStyle = line; x.stroke(); };
  for (const [tag, fur, belly, line] of [['', '#f2a65a', '#fff1dc', '#5b3420'], ['-밤', '#5d6b86', '#cfd8e6', '#1f2638']]) {
    paint('머리' + tag, 140, 124, x => {
      shape(x, fur, line, p => { p.moveTo(20, 60); p.lineTo(24, 8); p.lineTo(60, 28); p.quadraticCurveTo(76, 24, 90, 28); p.lineTo(122, 6); p.lineTo(126, 62); p.bezierCurveTo(138, 100, 108, 120, 74, 120); p.bezierCurveTo(34, 120, 8, 100, 20, 60); });
      x.lineWidth = 0.01; shape(x, belly, belly, p => p.ellipse(90, 92, 30, 20, 0, 0, 7)); x.lineWidth = 4;
      x.fillStyle = line; for (const ex of [64, 108]) { x.beginPath(); x.ellipse(ex, 66, 6, 9, 0, 0, 7); x.fill(); }
      x.beginPath(); x.ellipse(92, 82, 6, 4, 0, 0, 7); x.fill();
      x.lineWidth = 3; x.beginPath(); x.moveTo(80, 92); x.quadraticCurveTo(87, 99, 92, 90); x.quadraticCurveTo(98, 99, 105, 92); x.stroke();
    });
    paint('몸통' + tag, 92, 124, x => {
      shape(x, fur, line, p => p.roundRect(4, 4, 84, 116, [34, 34, 42, 42]));
      x.lineWidth = 0.01; shape(x, belly, belly, p => p.ellipse(54, 70, 25, 38, 0, 0, 7));
    });
    paint('팔' + tag, 34, 106, x => shape(x, fur, line, p => p.roundRect(4, 4, 26, 98, 13)));
    paint('다리' + tag, 54, 124, x => shape(x, fur, line, p => { p.moveTo(6, 20); p.arc(21, 19, 15, Math.PI, 0); p.lineTo(36, 92); p.quadraticCurveTo(50, 94, 50, 108); p.quadraticCurveTo(50, 120, 38, 120); p.lineTo(14, 120); p.quadraticCurveTo(6, 120, 6, 108); p.closePath(); }));
    paint('꼬리' + tag, 124, 34, x => shape(x, fur, line, p => p.roundRect(4, 4, 116, 26, 13)));
  }
  const bones = [], B = (name, parent, x, y, rot, len) => bones.push({ name, parent, x, y, rot, sx: 1, sy: 1, len });
  B('root', null, 0, 0, 0, 0);
  B('골반', 'root', 0, 112, 0, 0);
  B('몸통', '골반', 0, -4, 90, 92);
  B('머리', '몸통', 96, 0, 0, 70);
  B('꼬리1', '골반', -30, 6, 150, 38); B('꼬리2', '꼬리1', 38, 0, 0, 36); B('꼬리3', '꼬리2', 36, 0, 0, 34);
  for (const [s, x] of [['뒤', 14], ['앞', -14]]) {
    B(`팔${s}1`, '몸통', 78, -x, 176, 42); B(`팔${s}2`, `팔${s}1`, 42, 0, 6, 40);
    B(`다리${s}1`, '골반', x, -6, -82, 48); B(`다리${s}2`, `다리${s}1`, 48, 0, -18, 46);
  }
  const w = setupWorld({ ...blank(), bones }), ik = [];
  for (const s of ['뒤', '앞']) {
    const t = apply(w[`다리${s}2`], 46, 0);
    B(`발${s}`, 'root', t[0], t[1], 0, 0);
    ik.push({ name: `다리${s} IK`, bones: [`다리${s}1`, `다리${s}2`], target: `발${s}`, bend: 1, mix: [1] });
  }
  const slots = [], skins = { default: {}, 밤고양이: {} }, shade = [.8, .78, .82, 1];
  const add = (name, bone, image, x, y, rot, mesh, color = [1, 1, 1, 1]) => {
    slots.push({ name, bone, att: image, color, blend: 'normal' });
    skins.default[name] = { [image]: { image, x, y, rot, sx: 1, sy: 1, ...mesh } };
    skins.밤고양이[name] = { [image]: { image: image + '-밤' } };
  };
  const physics = [{ name: '꼬리 흔들림', bones: ['꼬리2', '꼬리3'], inertia: .3, strength: 120, damping: .25, gravity: 0, wind: 0, mix: [1] }];
  const doc = { version: 3, bones, slots, ik, transform: [], path: [], physics, params: [], corners: [], lattices: [], controls: [], skins, anims: {}, images };
  const limb = (slotName, image, names) => {
    const s = slots.find(s => s.name === slotName), att = skins.default[slotName][image], W = setupWorld(doc), to = inv(W[s.bone]);
    const at = (n, x) => apply(to, ...apply(W[n], x, 0));
    Geom.bind(att, images[image], (x, y) => apply(mat(att), x, y), names.map(n => ({ name: n, a: at(n, 0), b: at(n, bones.find(b => b.name === n).len) })));
  };
  const G = (c, r, n) => Geom.gridMesh(c, r, images[n].w, images[n].h);
  // 팔다리는 관절 위에 곧게 편 그림이라, 셋업에서 접힌 만큼을 첫 번째 본 방향에 맞춰 둔다
  add('팔뒤', '팔뒤1', '팔', 40, 2, 92, G(2, 8, '팔'), shade); limb('팔뒤', '팔', ['팔뒤1', '팔뒤2']);
  add('다리뒤', '다리뒤1', '다리', 46, 0, 84, G(2, 8, '다리'), shade); limb('다리뒤', '다리', ['다리뒤1', '다리뒤2']);
  add('꼬리', '꼬리1', '꼬리', 50, 0, 0, G(9, 2, '꼬리')); limb('꼬리', '꼬리', ['꼬리1', '꼬리2', '꼬리3']);
  add('몸통', '몸통', '몸통', 46, 0, -90, G(3, 4, '몸통'));
  add('다리앞', '다리앞1', '다리', 46, 0, 84, G(2, 8, '다리')); limb('다리앞', '다리', ['다리앞1', '다리앞2']);
  add('머리', '머리', '머리', 36, -4, -90, null);
  add('팔앞', '팔앞1', '팔', 40, 2, 92, G(2, 8, '팔')); limb('팔앞', '팔', ['팔앞1', '팔앞2']);

  const soft = [.42, 0, .58, 1], K = (...a) => a.map(([f, ...v]) => ({ t: f / 30, v, c: soft }));
  const uv = skins.default.몸통.몸통.uvs, rest = uv.map(() => 0);
  const breath = uv.map((_, i) => i & 1 ? (uv[i - 1] - .5) * -7 * Math.sin(Math.PI * uv[i]) : 0);
  doc.anims.대기 = {
    bones: {
      골반: { translate: K([0, 0, 0], [30, 0, -3], [60, 0, 0]) },
      머리: { rotate: K([0, 0], [30, -3], [60, 0]) },
      팔앞1: { rotate: K([0, 0], [34, 5], [60, 0]) }, 팔뒤1: { rotate: K([0, 0], [34, -5], [60, 0]) },
      꼬리1: { rotate: K([0, 0], [30, -10], [60, 0]) }, 꼬리2: { rotate: K([0, -24], [32, -42], [60, -24]) }, 꼬리3: { rotate: K([0, -20], [34, -52], [60, -20]) },
    },
    deform: { 몸통: { 몸통: [{ t: 0, v: rest, c: soft }, { t: 1, v: breath, c: soft }, { t: 2, v: rest }] } },
  };
  doc.anims.걷기 = {
    bones: {
      골반: { translate: K([0, 0, -5], [6, 0, 2], [12, 0, -5], [18, 0, 2], [24, 0, -5]) },
      몸통: { rotate: K([0, -4], [24, -4]) },
      머리: { rotate: K([0, 3], [6, 0], [12, 3], [18, 0], [24, 3]) },
      발앞: { translate: K([0, 30, 0], [12, -30, 0], [18, 0, 24], [24, 30, 0]) }, 발뒤: { translate: K([0, -30, 0], [6, 0, 24], [12, 30, 0], [24, -30, 0]) },
      팔앞1: { rotate: K([0, -32], [12, 32], [24, -32]) }, 팔뒤1: { rotate: K([0, 32], [12, -32], [24, 32]) },
      팔앞2: { rotate: K([0, 4], [12, 26], [24, 4]) }, 팔뒤2: { rotate: K([0, 26], [12, 4], [24, 26]) },
      꼬리1: { rotate: K([0, 8], [12, -8], [24, 8]) }, 꼬리2: { rotate: K([0, -8], [12, -36], [24, -8]) }, 꼬리3: { rotate: K([0, -6], [12, -44], [24, -6]) },
    },
  };
  doc.anims.걷기.events = { 발소리: { fire: [{ t: 0, v: '앞발' }, { t: .4, v: '뒷발' }] } };
  for (const [n, i] of [['발앞', 0], ['발뒤', 2]]) delete doc.anims.걷기.bones[n].translate[i].c; // 땅을 딛는 동안은 일정한 속도
  return { doc, srcs };
}
