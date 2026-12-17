/* 저장 파일(.bones.json) 하나를 화면 없이 다룬다. cli.js와 mcp.js가 쓴다. 좌표는 모두 월드 픽셀(y는 위쪽), 시간은 초. */
'use strict';
const fs = require('node:fs'), path = require('node:path'), { spawn } = require('node:child_process'), { Readable } = require('node:stream');
const Bone2D = require('./runtime.js'), Core = require('./core.js'), Geom = require('./geom.js'), Psd = require('./psd.js'), Encode = require('./encode.js');
const { decodePng, encodePng, premultiply, straight, shrink, Raster } = require('./raster.js');
const { setupWorld, worldVerts, samplePose, sample, apply, mul, inv, clamp, gridMat, gridRest } = Bone2D;

const fail = msg => { throw new Error(msg); };
const toUrl = png => 'data:image/png;base64,' + Buffer.from(png).toString('base64');
const num = v => +(+v).toFixed(2);
// 이름 목록이나 '머리*' 같은 무늬를 실제 이름들로 바꾼다
function match(names, want, what) {
  const out = new Set();
  for (const w of [want].flat()) {
    const re = new RegExp('^' + String(w).split('*').map(s => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$'), hit = names.filter(n => re.test(n));
    if (!hit.length) fail(`${what} '${w}'이(가) 없습니다${names.length ? `. 있는 것: ${names.slice(0, 40).join(', ')}${names.length > 40 ? ' …' : ''}` : ''}`);
    hit.forEach(n => out.add(n));
  }
  return names.filter(n => out.has(n));
}
const point = (p, what) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite) ? p : fail(`${what}은(는) [x, y] 숫자 두 개여야 합니다`);
const TYPES = ['bone', 'slot', ...Core.CONS, 'param', 'lattice', 'control', 'anim', 'skin', 'event'], typeOf = t => match(TYPES, t, '종류')[0];
// 커브 c에서 값이 q(0~1)가 되는 때 u와, 그 앞뒤로 나눈 커브 두 개. 베지어는 둘로 나눠도 베지어라서 모양이 똑같다
function cut(c, q) {
  if (!c) return [q, null, null];
  const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k), P = [[0, 0], [c[0], c[1]], [c[2], c[3]], [1, 1]];
  const at = s => { const [a, b, d] = [0, 1, 2].map(i => mix(P[i], P[i + 1], s)), e = mix(a, b, s), f = mix(b, d, s); return { a, e, m: mix(e, f, s), f, d }; };
  let lo = 0, hi = 1;
  for (let i = 0; i < 40; i++) { const s = (lo + hi) / 2; if (at(s).m[1] < q) lo = s; else hi = s; }
  const { a, e, m, f, d } = at(lo), rest = p => p.map((v, i) => (v - m[i]) / (1 - m[i]));
  return [m[0], [a, e].flatMap(p => p.map((v, i) => v / m[i])), [f, d].flatMap(rest)];
}
const finite = (v, what) => Number.isFinite(v) ? v : fail(`${what}은(는) 숫자여야 합니다`);
const curveOf = c => c == null ? null : Array.isArray(c) && c.length === 4 && c.every(Number.isFinite) ? c : c in Core.CURVES ? Core.CURVES[c] : fail(`곡선 '${c}'은(는) 없습니다. 쓸 수 있는 것: ${Object.keys(Core.CURVES).join(', ')}, [x1, y1, x2, y2]`);

// ── 편집 명령 ── run(E, a, P): E는 core.js의 편집 함수들, a는 받은 값, P는 이 프로젝트. 돌려준 글은 결과에 적힌다.
const bone = (E, n) => E.bone(n) || fail(`본 '${n}'이(가) 없습니다`);
const anim = (P, n) => P.doc.anims[n] ||= {};
const pics = (E, a, P) => match(E.namesOf('slot'), a.slots ?? a.slot ?? fail('slots를 정해 주세요'), '슬롯').map(n => E.attOf(n, a.skin)).filter(c => c?.att.image);
// 제약의 값을 바꿀 때 전과 같은 종류인지 본다
const alike = (old, v, p) => {
  if (p === 'bend' && ![1, -1].includes(v)) fail('bend는 1이나 -1입니다');
  if (['inertia', 'damping'].includes(p) && !(v >= 0 && v <= 1)) fail(`${p}은(는) 0부터 1까지입니다`); // 감쇠가 1을 넘으면 계산이 깨진다
  if (Array.isArray(old) ? !(Array.isArray(v) && v.length === old.length && v.every(Number.isFinite)) : typeof v !== typeof old || typeof v === 'number' && !Number.isFinite(v)) fail(`${p}의 값이 잘못됐습니다. 지금 값은 ${JSON.stringify(old)}입니다`);
  return v;
};
const some = list => list.length ? list : fail('고른 슬롯에 그림이 없습니다');
const OPS = {
  bone: { help: '본 만들기. {name, parent?, from:[x,y], to?:[x,y]}. parent를 안 주면 첫 번째 본. to가 없으면 길이 없는 본', run(E, a, P) {
    if (!P.doc.bones.length && a.name !== 'root') E.addBone({ base: 'root' });
    const name = a.name || 'bone';
    if (E.bone(name)) fail(`본 '${name}'이(가) 이미 있습니다`);
    const parent = a.parent === undefined ? P.doc.bones[0]?.name ?? null : a.parent && bone(E, a.parent).name;
    E.aim(E.addBone({ base: name, parent }), point(a.from, 'from'), a.to && point(a.to, 'to'));
  } },
  moveBone: { help: '본의 시작과 끝을 옮기기. {name, from?, to?, withArt?}. 보통은 그림과 자식 본이 제자리에 남고, withArt가 true면 같이 움직인다', run(E, a, P) {
    const b = bone(E, a.name), w = setupWorld(P.doc)[a.name], from = a.from ? point(a.from, 'from') : [w[4], w[5]], to = a.to ? point(a.to, 'to') : b.len ? apply(w, b.len, 0).map((v, i) => v + from[i] - [w[4], w[5]][i]) : null;
    if (a.withArt) E.aim(b, from, to); else E.alone(a.name, b => E.aim(b, from, to));
  } },
  setBone: { help: '본의 값 바꾸기(부모 기준). {name, x?, y?, rot?, sx?, sy?, shx?, shy?, len?, noRot?, noScale?}. noRot/noScale은 부모의 회전/크기를 물려받지 않는다', run(E, a) {
    const b = bone(E, a.name);
    for (const k of ['x', 'y', 'rot', 'sx', 'sy', 'shx', 'shy', 'len']) if (a[k] !== undefined) b[k] = finite(a[k], k);
    for (const k of ['noRot', 'noScale']) if (a[k] !== undefined) { if (a[k]) b[k] = true; else delete b[k]; }
  } },
  reparent: { help: '부모 바꾸기(화면 위치는 그대로). {name, parent}', run(E, a) { bone(E, a.name); if (a.parent) bone(E, a.parent); const gone = E.reparent(a.name, a.parent); return gone.length && `연결이 바뀌어 지운 제약: ${gone.join(', ')}`; } },
  mirrorBones: { help: '본과 그 아래를 좌우로 뒤집어 하나 더 만들기(왼팔 → 오른팔). {name}', run(E, a) { bone(E, a.name); return `만든 본: ${E.duplicateMirror(a.name).join(', ')}`; } },
  rename: { help: '이름 바꾸기. {type: bone|slot|ik|transform|path|physics|param|lattice|control|anim|skin|event, name, to}', run(E, a) { const type = typeOf(a.type), list = match(E.namesOf(type), a.name, '이름'); if (list.length > 1) fail(`이름은 하나씩 바꿀 수 있습니다. '${a.name}'에 맞는 것: ${list.join(', ')}`); E.rename(type, list[0], String(a.to ?? '')); } },
  remove: { help: '지우기. {type, names(또는 name): 이름|[이름들]|"무늬*"}. 본을 지우면 그 아래와 달린 슬롯도 지워진다', run(E, a) { const type = typeOf(a.type), list = match(E.namesOf(type), a.names ?? a.name, '이름'); for (const n of list) if (E.namesOf(type).includes(n)) E.remove(type, n); return `지운 것: ${list.join(', ')}`; } },
  slotBone: { help: '그림을 다른 본에 달기(화면 위치는 그대로). {slots, bone}', run(E, a) { bone(E, a.bone); const list = match(E.namesOf('slot'), a.slots, '슬롯'); for (const n of list) E.moveSlotTo(n, a.bone); return `${list.length}개`; } },
  setSlot: { help: '슬롯의 값 바꾸기. {slots, color?:[r,g,b,a](0~1), blend?: normal|add|multiply|screen|overlay, att?: 보일 그림 이름|null(숨김)}', run(E, a) {
    const list = match(E.namesOf('slot'), a.slots, '슬롯').map(E.slot);
    for (const s of list) {
      if (a.color) s.color = a.color.length === 4 && a.color.every(Number.isFinite) ? [...a.color] : fail('color는 [r, g, b, a]여야 합니다');
      if (a.blend) s.blend = ['normal', 'add', 'multiply', 'screen', 'overlay'].includes(a.blend) ? a.blend : fail(`합성 '${a.blend}'은(는) 없습니다`);
      if (a.att !== undefined) s.att = a.att === null ? null : match(E.attNames(s.name, 'default'), a.att, `'${s.name}'의 그림`)[0];
    }
  } },
  order: { help: '그리는 순서 바꾸기. {slots, above?: 슬롯 | below?: 슬롯}. above면 그 슬롯보다 앞에 그린다', run(E, a, P) { const other = a.above ?? a.below ?? fail('above나 below를 정해 주세요'), names = match(E.namesOf('slot'), a.slots, '슬롯').filter(n => n !== other); P.doc.slots = E.reorder(E.namesOf('slot'), names, other, a.above != null).map(E.slot); } },
  merge: { help: '여러 그림을 한 장으로 합치기(선화+채색+그림자 등). {slots, name?}. 메시나 키를 만들기 전에 쓴다', run(E, a, P) {
    const names = match(E.namesOf('slot'), a.slots, '슬롯').filter(n => E.slot(n).att);
    if (names.length < 2) fail('보이는 그림을 둘 이상 골라 주세요');
    const notes = [], name = P.merge(E, names, a.name, notes);
    return [`'${name}' 한 장으로 합쳤습니다`, ...notes].join('. ');
  } },
  mesh: { help: '그림을 외곽선을 따라 메시로 바꾸기. {slots, gap?: 정점 간격(px), skin?}', run(E, a, P) { const list = some(pics(E, a, P)), said = Core.meshNote(list.map(c => E.outline(c, P.alpha(c.att.image), a.gap))); return `${list.length}개, 정점 ${list.reduce((n, c) => n + c.geo.uvs.length / 2, 0)}개${said && `. ${said}`}`; } },
  grid: { help: '그림을 바둑판 메시로 바꾸기(격자를 만드는 것은 lattice). {slots, cols, rows, skin?}', run(E, a, P) { return Core.meshNote(some(pics(E, a, P)).map(c => { const im = P.doc.images[c.att.image]; return E.setMesh(c, Geom.gridMesh(clamp(Math.round(a.cols || 3), 1, 30), clamp(Math.round(a.rows || 3), 1, 30), im.w, im.h)); })); } },
  line: { help: '메시 안쪽에 선 긋기. {slots, points:[[x,y],[x,y]...], gap?: 선을 따라 넣을 정점의 간격(px), clear?: true면 그은 선을 모두 지운다, skin?}. 콧대, 눈썹, 옷깃처럼 앞뒤 깊이가 갈리는 자리를 따라 긋는다. 메시가 이 선을 따라 접히고, 선 위의 정점에 weight로 가중치를 준다. 선은 bind 앞뒤 언제나 그을 수 있고, mesh를 다시 하면 없어진다', run(E, a, P) {
    const list = some(pics(E, a, P)); if (a.clear) { for (const { geo } of list) if (geo.lines) { delete geo.lines; E.retriangulate(geo); } if (!a.points) return; }
    const points = (a.points || fail('points를 정해 주세요')).map(p => point(p, 'points')); if (a.gap !== undefined && !(a.gap >= 4)) fail('gap은 4 이상입니다');
    return `선 위의 정점 ${list.map(c => E.drawLine(c, points, a.gap ?? Core.autoGap(P.doc.images[c.att.image]) / 2)).join(', ')}개`;
  } },
  unmesh: { help: '메시를 없애고 그냥 그림으로 되돌리기. {slots, skin?}', run(E, a, P) { return Core.meshNote(some(pics(E, a, P)).map(c => E.setMesh(c, null))); } },
  bind: { help: '메시를 본들에 자동으로 연결해 휘게 하기. {slots, bones?, gap?, max?: 정점 상한(800), skin?}. bones를 안 주면 슬롯의 본과 그 아래 전부. 메시가 아니면 먼저 메시로 만든다', run(E, a, P) {
    const list = some(pics(E, a, P)), names = a.bones && match(E.namesOf('bone'), a.bones, '본');
    for (const c of list) { if (!c.geo.uvs) E.outline(c, P.alpha(c.att.image), a.gap); E.bind(E.attOf(c.slot.name, a.skin), names, a.max); }
    return `${list.length}개. ${list.slice(0, 20).map(c => `${c.slot.name}: ${Object.keys(c.geo.weights || {}).join('+')}`).join(' / ')}`;
  } },
  weight: { help: '메시의 한 부분이 본을 얼마나 따를지 정하기(가중치 붓). {slots, bone, at:[x,y], to?:[x,y], r: 반지름, value?: 0~1, skin?}. 가운데는 value(기본 1)만큼, 반지름에서 원래대로. to를 주면 at에서 to까지 이은 선의 둘레다. 천이 몸에 붙은 자리를 붙잡거나 늘어진 곳만 흔들 때 쓴다', run(E, a, P) {
    bone(E, a.bone); const at = point(a.at, 'at'), to = a.to ? point(a.to, 'to') : at, value = finite(a.value ?? 1, 'value'), setup = setupWorld(P.doc);
    if (!(a.r > 0)) fail('r(반지름)은 0보다 커야 합니다'); if (value < 0 || value > 1) fail('value는 0부터 1까지입니다');
    for (const c of some(pics(E, a, P))) {
      if (!c.att.uvs) fail(`'${c.slot.name}'은(는) 메시가 아닙니다. mesh나 bind를 먼저 쓰세요`);
      const v = worldVerts(P.doc, setup, setup, c.slot, c.att), n = v.length / 2, w = c.geo.weights ||= { [c.slot.bone]: Array(n).fill(1) }; w[a.bone] ||= Array(n).fill(0);
      for (let i = 0; i < n; i++) { const d = Geom.distSeg(v[i * 2], v[i * 2 + 1], ...at, ...to) / a.r; if (d < 1) Geom.setWeight(w, a.bone, i, w[a.bone][i] + (value - w[a.bone][i]) * (1 - d * d) ** 2); }
    }
  } },
  unbind: { help: '본 연결을 없애기. {slots, skin?}', run(E, a, P) { for (const c of some(pics(E, a, P))) delete c.geo.weights; } },
  ik: { help: '본이 타깃을 향해 뻗게 하기. {bone, count?: 1|2}. 2면 부모까지 두 본(팔꿈치, 무릎). 타깃 본이 새로 생긴다', run(E, a) { bone(E, a.bone); const k = E.createIk(a.bone, a.count || 2); return `제약 '${k.name}', 타깃 본 '${k.target}'`; } },
  follow: { help: '본이 다른 본에 붙은 것처럼 따라가게 하기. {bone, target, mix?:[회전,이동,크기], local?}. mix는 1이면 그대로, 음수면 반대로 간다. local: true면 타깃에 붙지 않고 타깃이 스스로 움직인 만큼을 제자리에서 더한다(멀리 둔 컨트롤 본을 따라갈 때)', run(E, a) { bone(E, a.bone); bone(E, a.target); const k = E.createFollow(a.bone, a.target); for (const p of ['mix', 'local']) if (a[p] !== undefined) k[p] = alike(k[p], a[p], p); return `제약 '${k.name}'`; } },
  physics: { help: '머리카락이나 천처럼 흔들리게 하기. {bone, inertia?(0~1), strength?, damping?(0~1), gravity?, wind?, drag?: 끌림(빨리 움직일 때 길이 100픽셀마다 뒤로 쓸리는 각도, 5쯤. 여러 가닥으로 나눈 머리카락은 관성 대신 이것을 쓴다), hang?: 매달림(기울여도 아래로 늘어지는 정도, 0.2쯤), gust?: 바람결(길이 100픽셀마다 휘는 각도, 1쯤), limit?: 본 하나가 휘는 한계 각도(0이면 없음)}. 이 본과 그 아래 본들', run(E, a) { bone(E, a.bone); const k = E.createPhysics(a.bone); for (const p of ['inertia', 'strength', 'damping', 'gravity', 'wind', 'drag', 'hang', 'gust', 'limit']) if (a[p] !== undefined) k[p] = alike(k[p], a[p], p); return `제약 '${k.name}': ${k.bones.join(', ')}`; } },
  path: { help: '이어진 본들이 곡선을 따라가게 하기. {bone}. 곡선 슬롯이 새로 생긴다', run(E, a) { bone(E, a.bone); const k = E.createPath(a.bone); return `제약 '${k.name}', 곡선 슬롯 '${k.slot}'`; } },
  setCon: { help: '제약의 값 바꾸기. {type: ik|transform|path|physics, name, 값...}', run(E, a) { const k = E.con(match(Core.CONS, a.type, '제약 종류')[0], a.name) || fail(`제약 '${a.name}'이(가) 없습니다`); if (k.target && k.mix.length === 3) k.local ??= false; for (const p in a) if (!['type', 'name'].includes(p)) k[p] = p in k && !['bones', 'target', 'slot'].includes(p) ? alike(k[p], a[p], p) : fail(`제약에서 바꿀 수 있는 값: ${Object.keys(k).filter(q => !['name', 'bones', 'target', 'slot'].includes(q)).join(', ')}`); } },
  clip: { help: '모양 안쪽만 보이게 자르기. {slot, points?:[[x,y]...], end?: 여기까지 자를 슬롯}', run(E, a, P) {
    const c = some(pics(E, { slots: a.slot }, P))[0], to = inv(setupWorld(P.doc)[c.slot.bone]), s = E.createClip(c, a.points?.map(p => apply(to, ...point(p, 'points의 점'))));
    if (a.end) P.doc.skins.default[s.name].클리핑.end = match(E.namesOf('slot'), a.end, '슬롯')[0];
    return `클리핑 슬롯 '${s.name}'`;
  } },
  box: { help: '눌렀는지 알아보는 판정 영역 만들기. {name, bone, points:[[x,y]...]}', run(E, a, P) { bone(E, a.bone); if (!(a.points?.length >= 3)) fail('points에 점이 셋 이상 있어야 합니다'); const to = inv(setupWorld(P.doc)[a.bone]); return `판정 슬롯 '${E.createBox(a.name || '판정', a.bone, a.points.map(p => apply(to, ...point(p, 'points의 점')))).name}'`; } },
  place: { help: '이미 있는 이미지를 새 슬롯으로 놓기. {image, bone?, at?:[x,y]}', run(E, a, P) { const im = match(Object.keys(P.doc.images), a.image, '이미지')[0]; if (!P.doc.bones.length) E.addBone({ base: 'root' }); return `슬롯 '${E.placeImage(im, { bone: a.bone && bone(E, a.bone).name, at: a.at && point(a.at, 'at') }).name}'`; } },
  attach: { help: '슬롯에 바꿔 끼울 그림 더하기(표정 차분 등). {slot, image}. 둘 다 PSD에서 왔으면 PSD에 그려 둔 자리에 놓인다. 키나 setSlot의 att로 바꾼다', run(E, a, P) { const s = match(E.namesOf('slot'), a.slot, '슬롯')[0], im = match(Object.keys(P.doc.images), a.image, '이미지')[0], like = E.attOf(s)?.att; return `그림 이름 '${E.addAttachment(s, im, 'default', like)}'`; } },
  gather: { help: '여러 슬롯의 그림을 첫 슬롯 하나로 모아 바꿔 끼울 수 있게 하기(눈뜸·눈감음 등, 각자의 자리는 그대로). {slots, name?}', run(E, a) { return `'${E.gather(match(E.namesOf('slot'), a.slots, '슬롯'), a.name)}'`; } },
  skin: { help: '스킨(옷 갈아입기) 만들기. {name}', run(E, a, P) { if (!a.name || P.doc.skins[a.name]) fail('새 스킨의 이름을 정해 주세요'); P.doc.skins[a.name] = {}; } },
  skinImage: { help: '스킨에서 슬롯의 그림 바꾸기. {skin, slot, image}', run(E, a, P) { const sk = match(E.namesOf('skin'), a.skin, '스킨')[0]; const s = match(E.namesOf('slot'), a.slot, '슬롯')[0], n = match(Object.keys(P.doc.images), a.image, '이미지')[0], im = P.doc.images[n];
    E.setAttImage(E.attOf(s, sk), n, sk);
    const { att } = E.attOf(s, sk), alpha = att.uvs && P.alpha(n);
    if (att.uvs && Core.outside(att, Core.maskOf(im.w, im.h, i => alpha[i])) > .01) return `새 그림이 '${s}'의 메시보다 커서 일부가 보이지 않습니다. grid로 메시를 다시 만들거나, 기본 그림에서 메시를 넓혀 주세요`; } },
  anim: { help: '애니메이션 만들기. {name, copy?: 베낄 애니메이션}', run(E, a, P) { if (!a.name || P.doc.anims[a.name]) fail('새 애니메이션의 이름을 정해 주세요'); P.doc.anims[a.name] = a.copy ? structuredClone(P.doc.anims[match(E.namesOf('anim'), a.copy, '애니메이션')[0]]) : {}; } },
  keys: { help: `키 넣기. {anim, bone|slot|param|lattice|ik|transform|path|physics|event|order, 값: [[초, 값...], ...], curve?, merge?}
    bone: rotate [[0,0],[1,15]] (셋업에서 더 돈 각도), translate [[t,x,y]] (부모 본의 방향으로 잰다: 위로 선 본에 붙었으면 x가 위, y가 왼쪽), scale [[t,sx,sy]] (1이 그대로), shear [[t,x,y]]
    slot: att [[t,"그림 이름"|null]], color [[t,r,g,b,a]] / ik·transform·physics: mix / path: position, spacing, mix / event: fire [[t,"내용"]]
    param: value [[t,값]] (addParam으로 만든 것. 모양은 실행할 때 더해지므로 값만 넣는다)
    lattice: points [[t, dx,dy, dx,dy, ...]] (점마다 옮긴 거리. 왼쪽 위 점부터 오른쪽으로 한 줄씩. 손으로 밀 때는 deform의 lattice가 쉽다)
    order(그리는 순서, 다른 대상 없이): [[t, {"slots": 무늬, "above" 또는 "below": 슬롯}], [t, null(셋업 순서)]]
    curve는 다음 키까지의 움직임: 선형(기본), 부드럽게, 가속, 감속, 튕김, 계단. 그 값의 키를 통째로 바꾸며, merge가 true면 같은 시간의 키만 바꾼다
    반복하려면 첫 키와 마지막 키의 값을 같게 한다. 애니메이션이 없으면 만든다`, run(E, a, P) {
    const A = anim(P, a.anim || fail('anim을 정해 주세요')), curve = curveOf(a.curve);
    const [type, more] = ['bone', 'slot', 'param', 'lattice', 'event', 'order', ...Core.CONS].filter(t => a[t] != null);
    if (!type) fail(`무엇의 키인지 정해 주세요: bone, slot, param, lattice, event, order, ${Core.CONS.join(', ')}`);
    if (more) fail(`한 명령에는 대상을 하나만 쓸 수 있습니다: ${type}, ${more}`);
    if (type === 'order') {
      const all = E.namesOf('slot');
      if (!Array.isArray(a.order) || !a.order.every(Array.isArray)) fail('order의 값은 [[초, {slots, above}], ...] 모양이어야 합니다');
      if (!a.merge) delete A.draw;
      for (const [t, v] of a.order) {
        if (!(Number.isFinite(t) && t >= 0)) fail('키의 시간은 0 이상인 숫자여야 합니다');
        E.putKey(A, t, 'draw', 'all', 'order', v ? E.reorder(all, match(all, v.slots, '슬롯').filter(n => n !== (v.above ?? v.below)), v.above ?? v.below ?? fail('above나 below를 정해 주세요'), v.above != null) : all, all);
      }
      return;
    }
    const props = { bone: { rotate: 1, translate: 2, scale: 2, shear: 2 }, slot: { att: 0, color: 4 }, event: { fire: 0 }, ik: { mix: 1 }, transform: { mix: 3 }, path: { position: 1, spacing: 1, mix: 2 }, physics: { mix: 1 }, param: { value: 1 }, lattice: { points: 2 } }[type];
    const names = type === 'event' ? [a.event] : match(E.namesOf(type), a[type], { bone: '본', slot: '슬롯', param: '파라미터', lattice: '격자' }[type] || '제약'), used = Object.keys(props).filter(p => a[p]);
    if (!used.length) fail(`값이 없습니다. ${type}에 쓸 수 있는 것: ${Object.keys(props).join(', ')}`);
    for (const p of used) if (!Array.isArray(a[p]) || !a[p].every(Array.isArray)) fail(`${p}의 값은 [[초, 값...], ...] 모양이어야 합니다`);
    for (const name of names) for (const p of used) {
      const group = { bone: 'bones', slot: 'slots', event: 'events', param: 'params', lattice: 'lattices' }[type] || type, size = type === 'lattice' ? E.con('lattices', name).points.length : props[p], p0 = type === 'param' && P.doc.params.find(q => q.name === name);
      if (!a.merge) delete A[group]?.[name]?.[p];
      for (const [t, ...v] of a[p]) {
        if (!(Number.isFinite(t) && t >= 0)) fail('키의 시간은 0 이상인 숫자여야 합니다');
        if (size && (v.length !== size || !v.every(Number.isFinite))) fail(`${p}의 키는 [초, 숫자 ${size}개]여야 합니다`);
        if (p0 && !(v[0] >= p0.min && v[0] <= p0.max)) fail(`파라미터 '${name}'의 값은 ${num(p0.min)}부터 ${num(p0.max)}까지입니다. 받은 값: ${v[0]}`);
        if (p === 'att' && v[0] !== null) match(E.attNames(name, 'default'), v[0], `'${name}'의 그림`);
        const k = E.putKey(A, t, group, name, p, props[p] ? v : p === 'fire' ? String(v[0] ?? '') : v[0]);
        if (curve && props[p]) k.c = curve; else delete k.c;
      }
      if (A[group]?.[name] && !Object.keys(A[group][name]).length) delete A[group][name];
    }
  } },
  addParam: { help: `파라미터 만들기(Live2D의 파라미터). 모양들을 시간 순서로 늘어놓은 애니메이션 하나를 값으로 고르게 한다: min이 그 0초, max가 끝. {anim: 모양 애니메이션, name?, min?, max?, value?: 원래 값}
    범위를 안 주면 원래 그림과 가장 가까운 때가 0, 더 먼 끝이 1(앞쪽이 더 멀면 -1)이다. 동작에는 keys의 param으로 값만 넣고, 모양은 실행할 때 본과 슬롯에 더해진다. 게임에서는 마우스나 마이크로 바로 움직일 수 있다`, run(E, a) {
    const p = E.createParam(match(E.namesOf('anim'), a.anim ?? fail('anim(모양 애니메이션)을 정해 주세요'), '애니메이션')[0], a.name);
    E.setRange(p.name, { min: a.min ?? p.min, max: a.max ?? p.max, value: [a.value ?? p.value[0]] });
    return `파라미터 '${p.name}': ${num(p.min)}부터 ${num(p.max)}까지, 원래 값 ${num(p.value[0])}`;
  } },
  corner: { help: "대각선 보정 만들기. {at: {파라미터: 값, 파라미터: 값}, name?}. 두 값이 함께 at에 닿을수록 더해지는 모양이며, 돌려준 이름의 애니메이션 0초에 keys나 deform으로 키를 넣어 다듬는다. 고개를 비스듬히 돌리면 좌우와 위아래를 더하기만 해서는 어긋나는 것을 메운다", run(E, a) {
    if (!a.at || typeof a.at !== 'object' || Object.keys(a.at).length < 2) fail('at은 {"각도X": 1, "각도Y": 1}처럼 파라미터 두 개 이상과 값이어야 합니다');
    for (const n in a.at) if (!E.namesOf('param').includes(n)) fail(`파라미터 '${n}'이(가) 없습니다`);
    return `보정 애니메이션 '${E.createCorner({ ...a.at }, a.name)}'`;
  } },
  control: { help: '파라미터를 화면에서 끌어 움직이는 컨트롤러 만들기. {params: [가로로 끌 파라미터|null, 세로로 끌 파라미터|null], at: [x,y], name?, size?: 끝까지 가는 거리(px, 기본 60), bone?: 따라다닐 본(기본은 첫 본)}. 에디터에서만 보이고, 끌면 파라미터의 키가 들어간다. 끌었을 때 앞에 있는 것은 많이, 뒤에 있는 것은 적게 가도록 파라미터의 모양에 깊이를 넣어야 입체로 보인다', run(E, a, P) {
    if (!Array.isArray(a.params) || a.params.length > 2) fail('params는 ["각도X", "각도Y"]처럼 가로와 세로 파라미터여야 합니다. 없는 쪽은 null입니다');
    const b = a.bone ? bone(E, a.bone).name : P.doc.bones[0]?.name ?? fail('본이 없습니다'), w = setupWorld(P.doc)[b], [x, y] = apply(inv(w), ...point(a.at, 'at'));
    const c = E.createControl([0, 1].map(i => a.params[i] ? match(E.namesOf('param'), a.params[i], '파라미터')[0] : null), { name: a.name, bone: b, x, y, size: finite(a.size ?? 60, 'size') / Math.hypot(w[0], w[1]) });
    return `컨트롤러 '${c.name}': ${c.params.map((n, i) => n && `${['가로', '세로'][i]} ${n}`).filter(Boolean).join(', ')}`;
  } },
  lattice: { help: `격자 만들기(Live2D의 워프 디포머). 얼굴이나 머리카락처럼 부드럽게 휠 곳을 네모로 감싸고, 그 점을 옮겨 안의 그림을 통째로 휜다. {bone, slots?: 이 그림만, cols?: 5, rows?: 5, box?: [왼쪽,아래,오른쪽,위](안 주면 그림에 맞춘다), rot?: 네모를 가운데에서 돌릴 각도, name?}
    bone과 그 아래 본을 따라가는 그림이 휘고, 격자는 본을 따라 움직인다. 안쪽 본의 격자부터 걸린다. 메시가 아닌 그림은 메시로 바꾼다. 점은 keys의 lattice나 deform의 lattice로 옮긴다. 본 자체는 옮기지 않는다`, run(E, a, P) {
    if (a.box && !(Array.isArray(a.box) && a.box.length === 4 && a.box.every(Number.isFinite) && a.box[0] < a.box[2] && a.box[1] < a.box[3])) fail('box는 [왼쪽, 아래, 오른쪽, 위]여야 합니다');
    const l = E.createLattice(bone(E, a.bone).name, { name: a.name, slots: a.slots && match(E.namesOf('slot'), a.slots, '슬롯'), cols: a.cols, rows: a.rows, rot: a.rot && finite(a.rot, 'rot'), box: a.box }), flat = E.flatIn(l);
    for (const c of flat) E.outline(c, P.alpha(c.att.image));
    return `격자 '${l.name}' ${l.cols}×${l.rows}, 너비 ${num(l.w)}, 높이 ${num(l.h)}${flat.length ? `. 메시로 바꾼 그림: ${[...new Set(flat.map(c => c.slot.name))].join(', ')}` : ''}`;
  } },
  setLattice: { help: '격자의 값 바꾸기. {name, cols?, rows?, slots?, x?, y?, rot?, w?, h?}. x, y, rot은 달린 본 기준이다. 점의 수를 바꿔도 휜 모양은 거의 그대로 남는다', run(E, a) {
    const [name] = match(E.namesOf('lattice'), a.name, '격자'), v = {};
    for (const k of ['cols', 'rows', 'x', 'y', 'rot', 'w', 'h']) if (a[k] !== undefined) v[k] = finite(a[k], k);
    if (a.slots) v.slots = match(E.namesOf('slot'), a.slots, '슬롯');
    E.setLattice(name, v);
  } },
  param: { help: `모양들을 시간 순서로 늘어놓은 애니메이션(from)을 값으로 골라 따라가는 키 넣기. from이 파라미터의 모양이면 값의 키가 되고, 아니면 모양의 키를 모두 옮겨 적는다. {anim, from, value: [[초, from의 몇 초 모양인지], ...], curve?}
    보기: '입모양'의 0초가 다문 입, 1초가 크게 벌린 입이면 value [[0,0],[0.15,0.8],[0.3,0]]은 한 번 벌렸다 다문다. from이 움직이는 값의 키를 통째로 바꾼다. from의 키 사이는 선형으로 본다`, run(E, a, P) {
    const from = match(E.namesOf('anim'), a.from ?? fail('from(모양 애니메이션)을 정해 주세요'), '애니메이션')[0], curve = curveOf(a.curve), list = a.value;
    if (!a.anim || a.anim === from) fail('anim은 from과 다른 애니메이션이어야 합니다');
    if (!Array.isArray(list) || !list.length || !list.every((k, i) => Array.isArray(k) && k.length === 2 && k.every(v => Number.isFinite(v) && v >= 0) && (!i || k[0] > list[i - 1][0]))) fail('value는 [[초, 값], ...] 모양이고 시간이 차례로 늘어야 합니다');
    const A = anim(P, a.anim), p = P.doc.params.find(p => p.anim === from);
    if (p) { const end = Bone2D.duration(P.doc.anims[from]); delete A.params?.[p.name]; for (const [t, v] of list) { const k = E.putKey(A, t, 'params', p.name, 'value', [p.min + Math.min(v / end, 1) * (p.max - p.min)]); if (curve) k.c = curve; } return; }
    for (const { group, name, prop, keys } of Bone2D.tracks(P.doc.anims[from])) {
      if (group === 'events' || group === 'draw') continue;
      delete A[group]?.[name]?.[prop];
      const put = (t, v, c, side = v) => { const k = E.putKey(A, t, group, name, prop, sample(keys, prop === 'att' ? side : v)); if (c && Array.isArray(k.v)) k.c = c; else delete k.c; };
      list.forEach(([t0, v0], i) => {
        const next = list[i + 1]; if (!next) return put(t0, v0);
        let [t, v, c] = [t0, v0, curve]; const [t1, v1] = next, on = keys.map(k => k.t).filter(x => (x - v0) * (x - v1) < 0).sort((x, y) => (x - y) * Math.sign(v1 - v0));
        const far = x => v1 < v0 && x !== v0 ? x - 1e-6 : x; // 그림은 섞이지 않고 바뀐다: 값이 내려가며 지나가면 그 아래의 그림이다
        if (c !== 'step') for (const x of on) { const [u, before, after] = cut(c, (x - v) / (v1 - v)); put(t, v, before, far(v)); t += (t1 - t) * u; v = x; c = after; } // 지나가는 모양마다 키를 하나씩 둔다
        put(t, v, c, far(v));
      });
    }
  } },
  deform: { help: '메시나 격자를 부드럽게 밀거나 부풀리는 변형 키(숨쉬기, 볼, 천, 휘는 머리카락). {anim, slots 또는 lattice, t, at:[x,y], r: 반지름, move?:[x,y], scale?, rotate?, curve?, add?, skin?}. 가운데가 가장 많이, 반지름에서 0만큼 움직인다. 셋업 모습 기준이고 add면 그 시간의 변형에 더한다. 셋업 모습으로 돌아가는 키는 r을 0으로', run(E, a, P) {
    const A = anim(P, a.anim || fail('anim을 정해 주세요')), at = point(a.at || [0, 0], 'at'), move = a.move ? point(a.move, 'move') : [0, 0], s = a.scale ?? 1, q = (a.rotate || 0) * Bone2D.RAD, setup = setupWorld(P.doc), curve = curveOf(a.curve);
    if (!(Number.isFinite(a.t) && a.t >= 0)) fail('t(시간)는 0 이상인 숫자여야 합니다');
    if (!(Number.isFinite(a.r) && a.r >= 0)) fail('r(움직일 범위의 반지름)을 정해 주세요. 셋업 모습으로 돌아가는 키는 0입니다');
    const push = (v, to, old, ...where) => { // v: 셋업의 월드 자리, to: 월드 → 키가 쓰는 공간
      const out = v.map(() => 0);
      for (let i = 0; i < v.length; i += 2) {
        const x = v[i] - at[0], y = v[i + 1] - at[1], d = a.r > 0 ? Math.hypot(x, y) / a.r : 1, k = d < 1 ? (1 - d * d) ** 2 : 0;
        const dx = (move[0] + (x * Math.cos(q) - y * Math.sin(q)) * s - x) * k, dy = (move[1] + (x * Math.sin(q) + y * Math.cos(q)) * s - y) * k;
        out[i] = to[0] * dx + to[2] * dy + (old ? old[i] : 0); out[i + 1] = to[1] * dx + to[3] * dy + (old ? old[i + 1] : 0);
      }
      const k = E.putKey(A, finite(a.t, 't'), ...where, out, out.map(() => 0));
      if (curve) k.c = curve;
    };
    if (a.lattice != null) {
      if (a.slots != null) fail('slots와 lattice는 함께 쓸 수 없습니다');
      for (const n of match(E.namesOf('lattice'), a.lattice, '격자')) {
        const l = E.con('lattices', n), m = mul(setup[l.bone], gridMat(l)), v = gridRest(l);
        for (let i = 0; i < v.length; i += 2) [v[i], v[i + 1]] = apply(m, v[i], v[i + 1]);
        push(v, inv(m), a.add && sample(A.lattices?.[n]?.points, a.t), 'lattices', n, 'points');
      }
      return;
    }
    for (const c of some(pics(E, a, P))) {
      if (!c.att.uvs) fail(`'${c.slot.name}'은(는) 메시가 아닙니다. mesh나 bind를 먼저 쓰세요`);
      push(worldVerts(P.doc, setup, setup, c.slot, c.att), inv(setup[c.slot.bone]), a.add && sample(A.deform?.[c.slot.name]?.[c.name], a.t), 'deform', c.slot.name, c.name);
    }
  } },
};

// 쓰다가 멈춰도 원래 파일이 남게 옆에 다 쓴 뒤 바꾼다. 바로 전의 파일은 .bak으로 남는다.
function replaceFile(file, parts) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  try {
    const fd = fs.openSync(tmp, 'w');
    try { for (const s of parts) fs.writeFileSync(fd, s); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    if (fs.existsSync(file)) fs.copyFileSync(file, file + '.bak');
    for (let i = 0; ; i++) { // Windows에서는 다른 프로그램이 읽는 동안 바꿀 수 없다. 1.5초까지 기다린다
      try { fs.renameSync(tmp, file); break; } catch (e) {
        if (!['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e;
        if (i === 30) fail(`다른 프로그램이 '${path.basename(file)}'을(를) 쓰고 있어서 저장하지 못했습니다. 그 프로그램을 닫고 다시 해 주세요`);
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
      }
    }
  } catch (e) { fs.rmSync(tmp, { force: true }); throw e; }
}
// dur초짜리 키를 n번 이어 붙인다. 처음과 끝이 다른 값이면 이음매에서 바로 바뀐다. 이벤트는 울리는 때만 옮긴다
function again(keys, dur, n, event) {
  const first = keys[0], last = keys.at(-1), out = [];
  if (!first) return keys;
  const one = event ? keys : [...first.t > 0 ? [{ t: 0, v: first.v }] : [], ...keys, ...last.t < dur ? [{ t: dur, v: last.v }] : []], same = JSON.stringify(first.v) === JSON.stringify(last.v);
  for (let i = 0; i < n; i++) for (const k of one) {
    const seam = !event && k === one.at(-1) && i < n - 1;
    if (seam && same) continue;
    const t = i * dur + k.t - (seam ? 1e-3 : 0);
    if (!out.length || t > out.at(-1).t) out.push({ ...k, t });
  }
  return out;
}
class Project {
  constructor(doc = Core.blank(), srcs = {}, file = null) { Object.assign(this, { doc, srcs, file, pixels: new Map() }); this.E = Core.edit(() => this.doc); this.raster = new Raster(n => this.rgba(n)); }
  static open(file) {
    if (!fs.existsSync(file)) fail(`파일이 없습니다: ${file}`);
    const { doc, srcs } = Core.read(fs.readFileSync(file));
    return new Project(doc, srcs, file);
  }
  // 따로 만든 프로젝트들(배경, 캐릭터마다 하나)을 아래에 깔 것부터 쌓아 하나로 만든다. 이름 앞에는 파일 이름이 붙고, 이름이 같은 애니메이션은 하나로 묶인다.
  static join(files) {
    if (files.length < 2) fail('합칠 프로젝트를 두 개 이상 정해 주세요');
    const d = Core.blank(), srcs = {}, notes = [], tags = [], all = files.map(f => {
      const { doc: q, E, srcs: art } = Project.open(f), tag = Core.uniq(path.basename(f).replace(/(-parts|-anim)?(\.bones)?\.json$/i, ''), tags), to = n => `${tag} ${n}`; tags.push(tag);
      for (const type of ['bone', 'slot', ...Core.CONS, 'param', 'lattice', 'control', 'event']) for (const n of [...E.namesOf(type)]) E.rename(type, n, to(n));
      for (const n of new Set([...q.params, ...q.corners].map(o => o.anim))) E.rename('anim', n, to(n)); // 파라미터의 모양은 저마다의 것이라 묶지 않는다
      const slots = E.namesOf('slot');
      for (const a of E.eachAtt()) { if (a.image) a.image = to(a.image); if (a.clip) a.end ||= slots.at(-1); } // 끝을 안 정한 클리핑이 위에 쌓은 것까지 자르지 않게
      for (const n in q.images) { d.images[to(n)] = q.images[n]; srcs[to(n)] = art[n]; }
      for (const k of ['bones', 'slots', ...Core.CONS, 'params', 'corners', 'lattices', 'controls']) d[k].push(...q[k]);
      for (const n in q.skins) Object.assign(d.skins[n] ||= {}, q.skins[n]);
      return { tag, slots, anims: q.anims };
    });
    for (const name of new Set(all.flatMap(q => Object.keys(q.anims)))) {
      const A = d.anims[name] = {}, orders = [], end = Math.max(...all.map(q => q.anims[name] ? Bone2D.duration(q.anims[name]) : 0));
      for (const { tag, slots, anims } of all) {
        const a = anims[name] || {}, dur = Bone2D.duration(a), times = dur ? end / dur : 1, n = Math.abs(times - Math.round(times)) < 1e-3 ? Math.round(times) : 1;
        if (n > 1) notes.push(`${name}: ${tag}은(는) ${num(dur)}초라 ${n}번 되풀이해 ${num(end)}초에 맞췄습니다`);
        else if (dur && dur < end - 1e-3) notes.push(`${name}: ${tag}은(는) ${num(dur)}초에 끝나고 ${num(end)}초까지 멈춰 있습니다. 반복할 동작이면 길이를 맞춰 주세요`);
        for (const { group, name: who, prop, keys } of Bone2D.tracks(a)) ((A[group] ||= {})[who] ||= {})[prop] = n > 1 ? again(keys, dur, n, group === 'events') : keys;
        orders.push([A.draw?.all.order, slots]); delete A.draw;
      }
      // 그리는 순서는 모든 슬롯을 늘어놓은 것이라, 누구든 순서가 바뀔 때마다 전부 이어서 적는다
      const when = [...new Set(orders.flatMap(([keys]) => keys || []).map(k => k.t))].sort((a, b) => a - b);
      if (when.length) A.draw = { all: { order: when.map(t => ({ t, v: orders.flatMap(([keys, slots]) => Bone2D.sample(keys, t) || slots) })) } };
    }
    return [new Project(Core.check(d, srcs), srcs), notes];
  }
  save(file = this.file) {
    if (!/\.bones\.json$/i.test(file)) fail('프로젝트 파일의 이름은 .bones.json으로 끝나야 합니다');
    Core.check(this.doc, this.srcs);
    replaceFile(file, Core.write(this.doc, this.srcs));
    this.file = file;
  }

  // ── 그림 ──
  rgba(name) {
    const url = this.srcs[name];
    if (!url.startsWith('data:image/png')) fail(`이미지 '${name}'은(는) PNG가 아니라서 여기서는 쓸 수 없습니다. 에디터로 열어 한 번 저장하면 PNG로 바뀝니다`);
    return decodePng(Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
  }
  alpha(name) { const { rgba } = this.rgba(name), a = new Uint8Array(rgba.length / 4); for (let i = 0; i < a.length; i++) a[i] = rgba[i * 4 + 3]; return a; }
  setImage(name, im) { this.srcs = { ...this.srcs, [name]: toUrl(encodePng(im)) }; delete this.raster.cache[name]; }
  // 안 쓰게 된 이미지를 지운다
  prune(names) { this.srcs = { ...this.srcs }; for (const n of names) { delete this.doc.images[n]; delete this.srcs[n]; delete this.raster.cache[n]; } }

  // PNG와 PSD를 넣는다. 이름이 같은 이미지가 있으면 그림만 바꾼다.
  add(files, { at, bone: to, mergeFolders } = {}) {
    const before = [this.doc, this.srcs], notes = [], items = [], lost = [];
    this.doc = structuredClone(this.doc);
    try {
      for (const f of files) {
        const buf = fs.readFileSync(f), name = path.basename(f).replace(/\.[^.]+$/, '').replace(/^[@_]+/, '') || 'image';
        if (/\.ps[db]$/i.test(f)) {
          const psd = Psd.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length)), rough = [];
          if (!psd.count) fail(`'${path.basename(f)}'에 그림이 있는 레이어가 없습니다`);
          const { names, shift, notes: said } = this.E.arrive(psd.list, path.basename(f), items.map(i => i.name));
          notes.push(...said);
          for (const l of psd.layers) {
            const name = names.get(l.name), [f, im] = this.framed({ name, w: l.w, h: l.h, at: l.at.map((v, k) => v - shift[k]) }, l);
            items.push({ name, ...f, psd: l.psd, mask: Core.maskOf(im.w, im.h, i => im.rgba[i * 4 + 3]), groups: l.groups, hidden: l.hidden, slot: { color: [1, 1, 1, l.opacity], blend: Core.BLENDS[l.blend] || 'normal' } });
            if (!Core.exact(l.blend)) rough.push(name);
            this.setImage(name, im);
          }
          if (rough.length) notes.push(`합성 모드가 비슷하게만 보이는 레이어 ${rough.length}장: ${rough.slice(0, 10).join(', ')}`);
        } else if (/\.png$/i.test(f)) { const im = decodePng(buf); items.push({ name, w: im.w, h: im.h, at: this.doc.images[name] ? undefined : at, mask: Core.maskOf(im.w, im.h, i => im.rgba[i * 4 + 3]) }); this.setImage(name, im); }
        else fail(`'${path.basename(f)}'은(는) 넣을 수 없습니다. PNG나 PSD를 주세요. JPG와 WebP는 에디터에서 넣을 수 있습니다`);
      }
      const list = this.E.remerge(items, tmp => this.flatten(tmp), lost);
      for (const i of list) if (i.im) { const [f, im] = this.framed(i, i.im); Object.assign(i, f, { im }); i.mask = Core.maskOf(i.w, i.h, k => i.im.rgba[k * 4 + 3]); }
      const { made, replaced, notes: said } = this.E.addImages(list, { bone: to });
      for (const i of list) if (i.im) { this.setImage(i.name, i.im); for (const f of this.doc.images[i.name].from) if (!this.doc.images[f.name]) this.prune([f.name]); }
      if (lost.length) notes.push(`합친 그림에 있던 레이어가 이번 파일에 없어서 빠졌습니다: ${lost.join(', ')}`);
      notes.push(...said);
      if (made.length) notes.unshift(`슬롯 ${made.length}개를 만들었습니다`);
      if (replaced) notes.unshift(`이름이 같은 이미지 ${replaced}개의 그림을 바꿨습니다`);
      const hidden = items.filter(i => i.hidden && made.includes(i.name)).length;
      if (hidden) notes.push(`숨겨져 있던 레이어 ${hidden}장은 숨긴 슬롯으로 넣었습니다`);
      if (mergeFolders) for (const b of this.doc.bones.filter(b => b.folder)) {
        // 그림이 달라지지 않게 바로 이어진 것끼리만, 보통 합성인 그림부터 합친다. 밑그림 밖까지 칠한 곱하기 레이어는 따로 둔다
        const runs = [[]];
        for (const s of this.doc.slots) {
          const run = runs.at(-1);
          if (s.bone === b.name && s.att && made.includes(s.name)) { if (s.blend === 'normal' || run.length && this.covers(run, s.name)) run.push(s.name); else if (run.length) runs.push([]); } else if (run.length) runs.push([]);
        }
        for (const names of runs.filter(r => r.length > 1)) notes.push(`폴더 '${b.name}'의 ${names.length}장을 '${this.merge(this.E, names, b.name, notes)}' 한 장으로 합쳤습니다`);
      }
      Core.check(this.doc, this.srcs);
    } catch (e) { [this.doc, this.srcs] = before; this.raster.cache = {}; throw e; }
    return notes;
  }
  // 다시 넣는 그림을 전의 메시에 맞는 틀에 담는다
  framed(it, im) {
    const f = this.E.fit(it);
    if (!f.art) return [f, im];
    const rgba = new Uint8ClampedArray(f.w * f.h * 4), x0 = Math.max(0, -f.dx), x1 = Math.min(im.w, f.w - f.dx);
    if (x1 > x0) for (let y = Math.max(0, -f.dy); y < Math.min(im.h, f.h - f.dy); y++) rgba.set(im.rgba.subarray((y * im.w + x0) * 4, (y * im.w + x1) * 4), ((y + f.dy) * f.w + x0 + f.dx) * 4);
    return [f, { w: f.w, h: f.h, rgba }];
  }
  // 문서에 보이는 그림 전부를 한 장으로 그린다
  flatten(doc) {
    const p = new Bone2D.Player(doc), [x0, y0, x1, y1] = Core.bounds(p), w = Math.round(x1 - x0), h = Math.round(y1 - y0);
    if (!(w > 0 && h > 0)) fail('합칠 그림이 보이지 않습니다');
    this.raster.begin(w, h);
    this.raster.player(p, [1, 0, 0, -1, -x0, y1]);
    return { w, h, at: [(x0 + x1) / 2, (y0 + y1) / 2], im: this.raster.image() };
  }
  only(names, more) { return { ...this.doc, slots: this.doc.slots.filter(s => names.includes(s.name)).map(s => ({ ...s, ...more })), ik: [], transform: [], path: [], physics: [] }; }
  // 슬롯 name의 그림이 names를 합친 그림의 불투명한 곳 안에만 있는지
  covers(names, name) {
    const a = this.flatten(this.only(names)), b = this.flatten(this.only([name], { blend: 'normal', color: [1, 1, 1, 1] })), left = o => [Math.round(o.at[0] - o.w / 2), Math.round(o.at[1] + o.h / 2)], [dx, dy] = [left(b)[0] - left(a)[0], left(a)[1] - left(b)[1]];
    for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) if (b.im.rgba[(y * b.w + x) * 4 + 3] > 2) {
      const X = x + dx, Y = y + dy;
      if (X < 0 || Y < 0 || X >= a.w || Y >= a.h || a.im.rgba[(Y * a.w + X) * 4 + 3] < 253) return false;
    }
    return true;
  }
  merge(E, names, want = names.at(-1), notes = []) {
    const { im, ...o } = this.flatten(this.only(names));
    const { slot, unused, notes: said } = E.merge(names, { name: Core.uniq(want, Object.keys(this.doc.images)), ...o }, want);
    this.setImage(slot.att, im);
    for (const n of said) if (!notes.includes(n)) notes.push(n);
    this.prune(unused);
    return slot.name;
  }

  // 명령들을 차례로 실행한다. 하나라도 안 되면 아무것도 바뀌지 않는다.
  edit(ops) {
    if (!Array.isArray(ops) || !ops.length) fail('명령 목록은 [{"op": "bone", ...}, ...] 모양이어야 합니다');
    const before = [this.doc, this.srcs], notes = [];
    this.doc = structuredClone(this.doc);
    let i = 0;
    try {
      for (; i < ops.length; i++) {
        const { op, ...a } = ops[i];
        if (!Object.hasOwn(OPS, op)) fail(`'${op}'은(는) 없는 명령입니다. 쓸 수 있는 것: ${Object.keys(OPS).join(', ')}`);
        const odd = op !== 'setCon' && Object.keys(a).filter(k => !OPS[op].help.split(/[^a-zA-Z]+/).includes(k)); // 받는 값은 모두 도움말에 적혀 있다
        if (odd.length) fail(`'${odd.join("', '")}'은(는) ${op}에 없는 값입니다. ${OPS[op].help}`);
        const said = OPS[op].run(this.E, a, this);
        if (said) notes.push(`${i + 1}. ${op}: ${said}`);
      }
      i = -1;
      Core.check(this.doc, this.srcs);
    } catch (e) { [this.doc, this.srcs] = before; this.raster.cache = {}; throw new Error(`${i < 0 ? '결과가 잘못돼서' : `${i + 1}번째 명령(${ops[i]?.op})에서 멈춰서`} 아무것도 바꾸지 않았습니다: ${e.message}`); }
    return notes;
  }

  // ── 살펴보기 ──
  info({ anim: one, slots: want } = {}) {
    const d = this.doc, w = setupWorld(d), out = [], p = new Bone2D.Player(d), flat = a => JSON.stringify(a, (k, v) => typeof v === 'number' ? num(v) : v);
    if (one) {
      const a = d.anims[match(this.E.namesOf('anim'), one, '애니메이션')[0]];
      out.push(`애니메이션 '${one}' ${num(Bone2D.duration(a))}초`);
      for (const { group, name, prop, keys } of Bone2D.tracks(a)) out.push(`${group}/${name}/${prop}: ${keys.length > 40 || ['deform', 'lattices'].includes(group) ? `키 ${keys.length}개, 시간 ${keys.slice(0, 40).map(k => num(k.t)).join(' ')}` : keys.map(k => flat([k.t, ...[k.v].flat()]) + (k.c ? '~' : '')).join(' ')}`);
      return out.join('\n');
    }
    out.push(`본 ${d.bones.length}개 (번호 이름 < 부모: 시작 → 끝)`);
    d.bones.forEach((b, i) => { const m = w[b.name]; out.push(`${i} ${b.name}${b.parent ? ` < ${b.parent}` : ''}: ${flat([m[4], m[5]])}${b.len ? ` → ${flat(apply(m, b.len, 0))}` : ''}${b.folder ? ' (PSD 폴더)' : ''}${b.noRot ? ' noRot' : ''}${b.noScale ? ' noScale' : ''}`); });
    const list = want ? match(this.E.namesOf('slot'), want, '슬롯') : this.E.namesOf('slot');
    out.push('', `슬롯 ${d.slots.length}개, 뒤에서 앞으로 (이름 @본: [왼쪽, 아래, 오른쪽, 위])`);
    for (const s of d.slots) {
      if (!list.includes(s.name)) continue;
      const c = this.E.attOf(s.name);
      if (!c) { out.push(`${s.name} @${s.bone}: 비어 있음`); continue; }
      const v = worldVerts(d, w, w, s, c.att), X = v.filter((_, i) => !(i & 1)), Y = v.filter((_, i) => i & 1), names = this.E.attNames(s.name, 'default');
      out.push(`${s.name} @${s.bone}: ${flat([Math.min(...X), Math.min(...Y), Math.max(...X), Math.max(...Y)].map(Math.round))}${s.att ? '' : ' 숨김'}${c.att.path ? ' 경로' : c.att.clip ? ` 클리핑(끝 ${c.att.end || '없음'})` : c.att.box ? ' 판정' : ''}${c.att.uvs && c.att.image ? ` 메시 ${c.att.uvs.length / 2}` : ''}${c.att.weights ? ` 연결 ${Object.keys(c.att.weights).join('+')}` : ''}${s.blend !== 'normal' ? ` ${s.blend}` : ''}${s.color.some(v => v < .999) ? ` 색 ${flat(s.color)}` : ''}${names.length > 1 ? ` 그림들 ${names.join(', ')}` : ''}`);
    }
    if (Core.CONS.some(g => d[g].length)) out.push('');
    for (const g of Core.CONS) for (const { name, ...v } of d[g]) out.push(`제약 ${g} '${name}': ${flat(v)}`);
    if (d.params.length) out.push('');
    for (const p of d.params) out.push(`파라미터 '${p.name}': ${num(p.min)}부터 ${num(p.max)}까지, 원래 값 ${num(p.value[0])}, 모양 '${p.anim}'`);
    for (const c of d.corners) out.push(`대각선 보정 '${c.anim}': ${flat(c.at)}`);
    for (const c of d.controls) out.push(`컨트롤러 '${c.name}' @${c.bone}: ${flat(apply(w[c.bone], c.x, c.y))}, ${c.params.map((n, i) => n && `${['가로', '세로'][i]} ${n}`).filter(Boolean).join(', ')}`);
    if (d.lattices.length) out.push('');
    for (const l of d.lattices) { const m = mul(w[l.bone], gridMat(l)); out.push(`격자 '${l.name}' @${l.bone}: 가운데 ${flat([m[4], m[5]])}, 너비 ${num(l.w)}, 높이 ${num(l.h)}, 점 ${l.cols}×${l.rows}${l.slots.length ? `, 그림 ${l.slots.join(', ')}` : ''}`); }
    if (Object.keys(d.skins).length > 1) out.push('', `스킨: ${Object.keys(d.skins).join(', ')}`);
    out.push('', `애니메이션: ${Object.entries(d.anims).map(([n, a]) => `${n} ${num(Bone2D.duration(a))}초`).join(', ') || '없음'}`);
    const idle = Object.keys(d.images).filter(n => ![...this.E.eachAtt()].some(a => a.image === n));
    if (idle.length) out.push(`아직 안 쓴 이미지: ${idle.join(', ')}`);
    return out.join('\n');
  }

  // ── 그리기 ──
  view(box, size, pad = 0) {
    const [x0, y0, x1, y1] = box, bw = x1 - x0, bh = y1 - y0;
    if (!(bw > 0 && bh > 0)) fail('그릴 범위가 비어 있습니다');
    const k = clamp(size, 16, 8192) / Math.max(bw, bh), w = Math.max(1, Math.round(bw * k)) + pad * 2, h = Math.max(1, Math.round(bh * k)) + pad * 2;
    return { w, h, k, m: [k, 0, 0, -k, pad - x0 * k, pad + y1 * k] };
  }
  // 한 장면을 PNG로. bones면 본과 번호, grid면 월드 좌표 눈금을 같이 그린다. grid가 [너비, 높이]면 그 원본 그림의 픽셀 자리(왼쪽 위가 0)로 적는다. slots를 주면 그것만 그린다.
  // times를 주면 그 시간들을 왼쪽부터 나란히 놓은 한 장을 만든다.
  render({ times, ...opt } = {}) {
    if (!times) return this.shot(opt);
    if (!(times.length && times.length <= 16)) fail('times는 1개부터 16개까지 줄 수 있습니다');
    const box = opt.box || (opt.slots ? times.reduce((b, t) => Core.bounds(this.posed({ ...opt, t }), b), undefined) : Core.frameBox(this.doc, { anim: opt.anim, layers: opt.layers, skin: opt.skin })), each = times.map(t => this.shot({ ...opt, size: Math.min(opt.size || 500, 4000 / times.length), box, t })), { w, h } = each[0].im, W = w * times.length + (times.length - 1) * 4, rgba = new Uint8ClampedArray(W * h * 4);
    each.forEach(({ im }, i) => { for (let y = 0; y < h; y++) rgba.set(im.rgba.subarray(y * w * 4, (y + 1) * w * 4), (y * W + i * (w + 4)) * 4); });
    return { im: { w: W, h, rgba }, area: box };
  }
  // t초의 자세(layers는 그 위에 겹친다). params: { 파라미터: 값 }. slots를 주면 나머지를 숨긴다. 셋업에서 숨긴 슬롯도 콕 집으면 보여 준다.
  posed({ anim: name, layers = [], t = 0, skin = 'default', slots, params = {} }) {
    [name, ...layers].forEach(n => n && match(this.E.namesOf('anim'), n, '애니메이션'));
    match(this.E.namesOf('skin'), skin, '스킨');
    const keep = slots && match(this.E.namesOf('slot'), slots, '슬롯'), p = new Bone2D.Player(this.doc);
    p.skin = skin;
    [name, ...layers].forEach((n, i) => { if (n) p.play(n, 0, false, i).t = t; });
    for (const n in params) p.set(match(this.E.namesOf('param'), n, '파라미터')[0], params[n]);
    p.phys = {}; p.update(0); // 흔들림은 그 자세에서 멈춰 있던 것으로 본다. 아니면 처음 자세에서 순간이동한 것으로 보고 머리카락이 튕긴다
    if (keep) for (const n in p.pose.slots) { const s = p.pose.slots[n]; s.att = !keep.includes(n) ? null : name ? s.att : s.att ?? this.E.attNames(n, skin)[0] ?? null; }
    return p;
  }
  shot({ size = 1000, box, background, bones, grid, ...opt } = {}) {
    const doc = this.doc, p = this.posed(opt);
    let area = box || Core.bounds(p);
    if (!Number.isFinite(area[0])) area = Core.bounds(new Bone2D.Player(this.doc));
    if (!Number.isFinite(area[0])) fail('화면에 보이는 그림이 없습니다');
    const v = this.view(area, size, grid ? 24 : 0), r = this.raster;
    r.begin(v.w, v.h, background || (grid || bones ? [.8, .82, .843, 1] : undefined));
    r.player(p, v.m);
    if (grid) {
      const raw = 90 / v.k, mag = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 5, 10].find(n => n * mag >= raw) * mag;
      const [ox, oy, way] = Array.isArray(grid) ? [grid[0] / 2, grid[1], -1] : [0, 0, 1], ys = [oy + way * area[1], oy + way * area[3]].sort((a, b) => a - b);
      for (let n = Math.ceil((area[0] + ox) / step) * step; n <= area[2] + ox; n += step) { const X = apply(v.m, n - ox, 0)[0]; r.line(X, 0, X, v.h, 1, [20, 40, 90, n ? .3 : .8]); r.digits(Math.round(n), X + 3, 3, 2, [20, 40, 90]); }
      for (let n = Math.ceil(ys[0] / step) * step; n <= ys[1]; n += step) { const Y = apply(v.m, 0, way * (n - oy))[1]; r.line(0, Y, v.w, Y, 1, [20, 40, 90, n ? .3 : .8]); r.digits(Math.round(n), 2, Y + 3, 2, [20, 40, 90]); }
    }
    const color = bones && Core.boneColors(doc);
    if (bones) doc.bones.forEach((b, i) => {
      const c = color[b.name], m = p.world[b.name], a = apply(v.m, m[4], m[5]), e = apply(v.m, ...apply(m, b.len, 0));
      r.line(...a, ...e, 5, [255, 255, 255]); r.line(...a, ...e, 3, c); r.line(...a, a[0] + .01, a[1], 9, [255, 255, 255]); r.line(...a, a[0] + .01, a[1], 7, c);
      const at = [(a[0] * 2 + e[0]) / 3 + 6, (a[1] * 2 + e[1]) / 3 - 5];
      for (const [x, y] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) r.digits(i, at[0] + x, at[1] + y, 2, [255, 255, 255]);
      r.digits(i, ...at, 2, [90, 0, 20]);
    });
    return { im: r.image(), area };
  }
  // 애니메이션을 파일로. 확장자로 형식을 정한다: .gif .png(APNG) .mp4 .webm .zip(PNG 묶음)
  async movie(file, { anim: name, layers = [], skin = 'default', size = 720, fps = 30, seconds, background, box } = {}) {
    const kind = path.extname(file).toLowerCase();
    if (!['.gif', '.png', '.mp4', '.webm', '.zip'].includes(kind)) fail('.gif, .png(APNG), .mp4, .webm, .zip 중 하나로 끝나는 이름을 주세요');
    name ??= Object.keys(this.doc.anims)[0] ?? fail('애니메이션이 없습니다');
    [name, ...layers].forEach(n => match(this.E.namesOf('anim'), n, '애니메이션')); match(this.E.namesOf('skin'), skin, '스킨');
    const opt = { anim: name, layers, skin, fps: clamp(fps, 1, 60), seconds }, v = this.view(box || Core.frameBox(this.doc, opt), size), f = Core.film(this.doc, opt), bg = background || (kind === '.mp4' ? [1, 1, 1, 1] : undefined), r = this.raster;
    const shots = function* () { for (const p of f.frames()) { r.begin(v.w, v.h, bg); r.player(p, v.m); yield r.image(); } };
    if (kind === '.gif') {
      const g = new Encode.Gif(v.w, v.h, !!bg?.[3]), every = Math.ceil(f.count / 8);
      let i = 0;
      for (const s of shots()) if (i++ % every === 0) g.learn(s.rgba);
      for (const s of shots()) g.add(s.rgba, f.dt);
      fs.writeFileSync(file, g.end());
    } else if (kind === '.png') fs.writeFileSync(file, Encode.apng([...shots()].map(encodePng), f.dt));
    else if (kind === '.zip') fs.writeFileSync(file, Encode.zip([...shots()].map((s, i) => ({ name: `${name}-${String(i).padStart(4, '0')}.png`, data: encodePng(s) }))));
    else await ffmpeg(file, v, 1 / f.dt, kind, shots());
    return { w: v.w, h: v.h, count: f.count, seconds: f.count * f.dt };
  }
  // 게임용 json과 아틀라스 PNG
  exportGame(dir, { name = path.basename(this.file || 'skeleton').replace(/\.bones\.json$/i, ''), scale = 1, overwrite } = {}) {
    const { json, pages } = Core.plan(this.doc, name, clamp(scale, .05, 1)), files = [`${name}.json`, ...pages.map(p => p.file)].map(f => path.join(dir, f));
    if (!overwrite) for (const f of files) if (fs.existsSync(f)) fail(`이미 있는 파일입니다: ${f}. 바꾸려면 overwrite(--overwrite)를 켜 주세요`);
    fs.mkdirSync(dir, { recursive: true });
    for (const [i, p] of pages.entries()) {
      const px = new Uint8ClampedArray(p.w * p.h * 4);
      for (const it of p.put) { const src = premultiply(this.rgba(it.name)), im = scale < 1 ? shrink(src, it.w, it.h) : src; for (let y = 0; y < im.h; y++) px.set(im.px.subarray(y * im.w * 4, (y + 1) * im.w * 4), ((it.y + y) * p.w + it.x) * 4); }
      fs.writeFileSync(files[i + 1], encodePng(straight({ w: p.w, h: p.h, px })));
    }
    fs.writeFileSync(files[0], json);
    return { files, memory: Math.ceil(pages.reduce((n, p) => n + p.w * p.h * 4 / 1e6, 0)) };
  }
}
function ffmpeg(file, { w, h }, fps, kind, shots) {
  // mp4는 짝수 크기만 된다. 홀수면 늘린 한 줄을 옆 색으로 채운다(그냥 두면 검은 줄이 보인다)
  const codec = kind === '.mp4' ? ['-vf', `pad=ceil(iw/2)*2:ceil(ih/2)*2,format=gbrp,fillborders=right=${w % 2}:bottom=${h % 2}:mode=smear,scale=out_color_matrix=bt709:out_range=tv`, '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'iec61966-2-1', '-color_range', 'tv', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '16', '-movflags', '+faststart'] : ['-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-crf', '24', '-b:v', '0'];
  return new Promise((ok, no) => {
    const p = spawn('ffmpeg', ['-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${w}x${h}`, '-r', String(fps), '-i', '-', ...codec, '-y', path.resolve(file)], { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true });
    let err = '';
    p.stderr.on('data', d => { err += d; });
    p.on('error', () => no(new Error('영상을 만들려면 ffmpeg가 있어야 합니다. 설치하거나 .gif, .png, .zip으로 만들어 주세요. 에디터에서는 ffmpeg 없이 MP4를 만들 수 있습니다')));
    p.on('close', code => code ? no(new Error(`ffmpeg가 영상을 만들지 못했습니다: ${err.trim().split('\n').at(-1)}`)) : ok());
    p.stdin.on('error', () => {}); // ffmpeg가 먼저 끝나면 close에서 이유를 알린다
    Readable.from((function* () { for (const s of shots) yield Buffer.from(s.rgba.buffer); })()).on('error', no).pipe(p.stdin);
  });
}

module.exports = { Project, OPS, encodePng, replaceFile };
