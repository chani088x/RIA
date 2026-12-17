/* 상태, 실행 취소, 파일 입출력. 문서를 고치는 일은 core.js, 화면 그리기는 viewport.js / timeline.js / panels.js */
'use strict';
const { IDENT, RAD, mat, mul, inv, det, apply, clamp, wrap, dist, samplePose, solve, setupWorld, attachment, bindVerts, skinner, worldVerts, tracks, duration, sizeOf, spline, drawOrder, shapeTime, applyParams, gridMat, gridRest, gridVerts, CHANNELS } = Bone2D;
const { FPS, CONS, CURVES, BONE_KEYS, blank, round5, uniq } = Core;
const $ = s => document.querySelector(s);
const frameOf = t => Math.round(t * FPS);

const S = {
  doc: blank(), srcs: {}, // srcs: 이미지 이름 → data URL. 용량이 커서 doc과 따로 두고, 바꿀 때는 새 객체로 교체한다.
  mode: 'setup', tool: 'move', sel: null, anim: null, t: 0, skin: 'default', player: null, fade: .2, speed: 1,
  more: new Set(), // sel 말고 같이 고른 슬롯들
  layers: [], // 재생할 때 위에 겹칠 애니메이션들
  look: {}, // 모양 애니메이션을 고치는 동안 미리 보는 파라미터 값. 저장하지 않는다
  view: { x: 0, y: 100, z: 1.5 }, verts: new Set(), keys: new Set(), row: null, showBones: true, live: true, // live: 재생하지 않을 때도 물리를 돌린다
  alone: false, // 본만 옮기기: 셋업에서 본을 옮겨도 그림과 자식 본은 제자리에 둔다
  soft: 0, ghost: 0, // 정점을 끌 때 같이 움직일 반경(화면 픽셀), 잔상 간격(프레임). 0이면 끔
  brush: { bone: null, r: 40, power: .3, mode: 'add' }, meshGap: null, cols: 3, rows: 3, // meshGap이 null이면 그림 크기에 맞춘다
  hide: new Set(), find: '', // 편집할 때만 숨긴 슬롯, 목록에서 찾는 말. 저장하지 않는다
  home: { file: null, name: 'skeleton' }, // 저장할 곳. 실행 취소로 다른 프로젝트로 돌아가면 저장할 곳도 같이 돌아간다
  get file() { return this.home.file; }, set file(f) { this.home.file = f; }, get fileName() { return this.home.name; }, set fileName(n) { this.home.name = n; },
};
let LIVE = location.hash === '#project' && location.protocol === 'http:'; // bone open으로 열어서 파일과 이어져 있다
const E = Core.edit(() => S.doc);
const { bone, slot, con, namesOf, eachAtt, addBone, descendants, unbind, insertVertex, retriangulate, reorder } = E;
const anim = () => S.mode === 'anim' ? S.doc.anims[S.anim] : null;
// 고른 슬롯들을 뒤에서 앞으로
const picked = () => S.sel?.type === 'slot' ? namesOf('slot').filter(n => n === S.sel.name || S.more.has(n)) : [];

let toastTimer;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg; el.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('on'), 4500);
}
const guard = fn => async function (...a) { try { return await fn.apply(this, a); } catch (e) { if (e.name !== 'AbortError') { console.error(e); toast(e.message); refresh(); } } };
// 오래 걸리는 일을 하는 동안 문서가 바뀌지 않게 막는다
async function busy(fn) { document.body.inert = true; try { return await fn(); } finally { document.body.inert = false; } }

// ── 화면 갱신 예약 ──
let panelsDirty = true, viewDirty = true, held = false;
const redraw = () => { viewDirty = true; };
const refresh = () => { panelsDirty = viewDirty = true; };

// ── 실행 취소 ── 편집이 하나 끝날 때마다 commit()으로 문서 전체를 찍어 둔다
const H = { undo: [], redo: [], cur: null };
// 정점 자료처럼 긴 숫자 배열은 따로 떼고, 바뀌지 않았으면 앞 단계의 문자열을 같이 쓴다. 큰 일러스트는 문서 하나가 수 MB라서 단계마다 다 복사하면 메모리가 모자란다.
function snap() {
  const known = new Map((H.cur?.parts || []).map(p => [p, p])), parts = [];
  const s = JSON.stringify(S.doc, (k, v) => {
    if (!Array.isArray(v) || v.length < 50 || typeof v[0] !== 'number') return round5(k, v);
    const t = JSON.stringify(v, round5);
    return { $: parts.push(known.get(t) || t) - 1 };
  });
  return { s, parts, srcs: S.srcs, home: S.home };
}
const unsnap = ({ s, parts }) => JSON.parse(s, (k, v) => typeof v?.$ === 'number' ? JSON.parse(parts[v.$]) : v);
function commit() {
  const n = snap();
  if (n.s !== H.cur.s || n.srcs !== H.cur.srcs || n.parts.some((p, i) => p !== H.cur.parts[i])) {
    H.undo.push(H.cur);
    if (H.undo.length > 200) H.undo.shift();
    H.redo.length = 0;
    H.cur = n;
    autosave();
  } else H.cur.home = S.home;
  refresh();
}
function travel(from, to) {
  if (!from.length || drag) return;
  to.push(H.cur);
  H.cur = from.pop();
  S.doc = unsnap(H.cur); S.srcs = H.cur.srcs; S.home = H.cur.home;
  fixRefs(); autosave(); guard(syncImages)();
}
// 문서가 통째로 바뀐 뒤 선택 상태가 없는 것을 가리키지 않게 한다
function fixRefs() {
  stop();
  if (S.sel && !namesOf(S.sel.type).includes(S.sel.name)) S.sel = null;
  if (!S.doc.skins[S.skin]) S.skin = 'default';
  if (!S.doc.anims[S.anim]) S.anim = Object.keys(S.doc.anims)[0] ?? null;
  if (S.mode === 'anim' && !S.anim) S.mode = 'setup';
  if (!bone(S.brush.bone)) S.brush.bone = null;
  for (const set of [S.more, S.hide]) for (const n of [...set]) if (!slot(n)) set.delete(n);
  S.layers = S.layers.filter(n => S.doc.anims[n]); S.look = {};
  S.verts.clear(); S.keys.clear(); S.row = null;
  refresh();
}

// ── 자동 저장 ── 브라우저가 닫혀도 남도록 IndexedDB에 둔다
const db = new Promise((ok, no) => {
  const r = indexedDB.open('bone-editor', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('kv');
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});
const TAB = `${Date.now()}-${Math.random()}`;
let savedSrcs = null, rawAutosave = null;
const autosave = guard(async () => {
  if (LIVE) return; // shortcut: 파일과 이어진 동안은 저장 버튼만 쓴다. 브라우저가 꺼지면 저장하지 않은 것은 사라진다
  const { s, parts, srcs, home } = H.cur, d = await db.catch(() => { throw new Error('자동 저장을 쓸 수 없습니다. 작업 중에 저장 버튼을 자주 눌러 주세요'); });
  const tx = d.transaction('kv', 'readwrite'), st = tx.objectStore('kv');
  // 에디터를 탭 두 개로 열어도 한쪽 문서와 다른 쪽 그림이 섞이지 않게, 다른 탭이 저장했으면 그림도 다시 쓴다
  // shortcut: 마지막에 고친 탭의 것만 남는다. 탭마다 남겨야 하면 탭별로 따로 저장한다
  st.get('owner').onsuccess = e => {
    st.put({ s, parts, name: home.name }, 'doc');
    if (srcs !== savedSrcs || e.target.result !== TAB) { st.put(srcs, 'srcs'); st.put(TAB, 'owner'); savedSrcs = srcs; }
  };
  await new Promise((ok, no) => { tx.oncomplete = ok; tx.onerror = tx.onabort = () => { savedSrcs = null; no(new Error('자동 저장에 실패했습니다. 저장 버튼으로 파일에 저장해 주세요')); }; });
});
async function loadAutosave() {
  const st = (await db).transaction('kv').objectStore('kv');
  const get = k => new Promise((ok, no) => { const r = st.get(k); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const [s, srcs] = await Promise.all([get('doc'), get('srcs')]);
  if (!s) return;
  const doc = typeof s === 'string' ? JSON.parse(s) : unsnap(s); // 문자열은 예전 버전이 저장한 것
  rawAutosave = { doc, srcs: srcs || {} };
  S.doc = Core.check(doc, rawAutosave.srcs); S.srcs = rawAutosave.srcs; S.fileName = s.name || S.fileName;
}

// ── 이미지 ──
const cache = {}; // 이름 → {src, img, alpha, w, h, thumb}
const newCanvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
const toBlob = (c, what = '그림') => new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error(`${what}이(가) 너무 커서 PNG로 만들지 못했습니다`))));
async function decode(src, alpha) {
  const img = await Bone2D.loadImage(src);
  const w = img.naturalWidth, h = img.naturalHeight;
  if (!w || !h) throw new Error('크기가 없는 이미지입니다. PNG로 변환해 주세요');
  const paint = (cw, ch) => { const c = newCanvas(cw, ch), x = c.getContext('2d', { willReadFrequently: cw === w }); x.drawImage(img, 0, 0, cw, ch); return [c, x]; };
  if (!alpha) {
    const px = paint(w, h)[1].getImageData(0, 0, w, h).data;
    alpha = new Uint8Array(w * h);
    for (let i = 0; i < alpha.length; i++) alpha[i] = px[i * 4 + 3];
  }
  const k = Math.min(1, 52 / Math.max(w, h)); // 목록에 원본을 그대로 쓰면 그릴 때마다 큰 그림을 다시 푼다
  return { src, img, alpha, w, h, thumb: paint(Math.max(1, w * k | 0), Math.max(1, h * k | 0))[0].toDataURL() };
}
async function syncImages() {
  await Promise.all(Object.entries(S.srcs).map(async ([n, src]) => {
    if (cache[n]?.src === src) return;
    const got = await decode(src);
    if (S.srcs[n] !== src) return;
    cache[n] = got; R.setTexture(n, got.img);
  }));
  redraw();
}
const readUrl = f => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(r.error); r.readAsDataURL(f); });
const fromCanvas = async (c, alpha) => decode(await readUrl(await toBlob(c)), alpha);
// 명령줄과 MCP가 읽을 수 있게 PNG가 아닌 그림은 PNG로 바꾼다
async function readImage(f) {
  const im = await decode(await readUrl(f));
  if (im.src.startsWith('data:image/png')) return im;
  const c = newCanvas(im.w, im.h);
  c.getContext('2d').drawImage(im.img, 0, 0);
  return fromCanvas(c, im.alpha);
}
const keepImage = (name, { src, img, alpha, w, h, thumb }) => { S.srcs = { ...S.srcs, [name]: src }; cache[name] = { src, img, alpha, w, h, thumb }; R.setTexture(name, img); };
function dropImages(names) { S.srcs = { ...S.srcs }; for (const n of names) { delete S.doc.images[n]; delete S.srcs[n]; } }

async function addFiles(files, at) {
  const empty = !S.doc.slots.length, all = new Map(), rough = [], lost = [], notes = [];
  let psd = false;
  const { made, replaced, notes: said } = await busy(async () => {
    for (const f of files) {
      if (/\.ps[db]$/i.test(f.name)) { psd = true; for (const l of await readPsd(f, notes, [...all.keys()])) { all.set(l.name, l); if (!Core.exact(l.blend)) rough.push(l.name); } }
      else if (f.type.startsWith('image/')) { const name = f.name.replace(/\.[^.]+$/, '').replace(/^[@_]+/, '').trim() || 'image'; all.set(name, { name, at: S.doc.images[name] ? undefined : at || [S.view.x, S.view.y], ...await readImage(f) }); }
    }
    if (!all.size) throw new Error('PNG, JPG, WebP 이미지나 PSD를 넣어 주세요');
    let items;
    try {
      for (const i of all.values()) R.setTexture(i.name, i.img);
      items = E.remerge([...all.values()], flatten, lost);
      for (const i of items) if (i.canvas) { const [f, c] = framed(i, i.canvas); Object.assign(i, f, await fromCanvas(c)); }
    } catch (e) { for (const n in cache) R.setTexture(n, cache[n].img); throw e; }
    for (const i of items) keepImage(i.name, i);
    if (!S.doc.bones.length) addBone({ base: 'root' });
    const to = S.sel?.type === 'bone' ? S.sel.name : S.sel?.type === 'slot' ? slot(S.sel.name).bone : null;
    return E.addImages(items.map(i => ({ ...i, mask: Core.maskOf(i.w, i.h, k => i.alpha[k]) })), { bone: psd ? null : to, skin: S.skin });
  });
  if (psd && made.length) S.alone = true; // 그림이 이미 제자리에 있으므로 본을 맞추는 동안 움직이지 않게 한다
  commit();
  if (empty) fit();
  const hidden = made.filter(n => slot(n).att === null).length;
  toast([...notes, ...said, lost.length && `합친 그림에 있던 레이어가 이번 파일에 없어서 빠졌습니다: ${lost.slice(0, 5).join(', ')}`,
    replaced && `이름이 같은 이미지 ${replaced}개를 새 그림으로 교체했습니다`, psd && made.length && `레이어 ${made.length}장을 열었습니다. 본을 옮겨도 그림은 그대로 있는 '본만 옮기기'를 켰습니다`,
    hidden && `숨겨진 레이어 ${hidden}장은 숨긴 슬롯으로 넣었습니다`, rough.length && `합성 모드가 비슷하게만 보이는 레이어: ${rough.slice(0, 5).join(', ')}${rough.length > 5 ? ` 외 ${rough.length - 5}장` : ''}`].filter(Boolean).join('. '));
}
// 다시 넣는 그림을 전의 메시에 맞는 틀에 담는다
function framed(it, canvas) {
  const f = E.fit(it);
  if (!f.art) return [f, canvas];
  const c = newCanvas(f.w, f.h);
  c.getContext('2d').drawImage(canvas, f.dx, f.dy);
  return [f, c];
}
// 레이어마다 이미지 하나. 그림의 아래 가운데가 월드 (0, 0)에 오도록 원래 자리에 놓는다.
async function readPsd(file, notes, busy) {
  toast(`'${file.name}'을(를) 읽는 중입니다`);
  const { count, list, layers } = Psd.parse(await file.arrayBuffer()), jobs = [];
  if (!count) throw new Error('PSD에 그림이 있는 레이어가 없습니다');
  const { names, shift, notes: said } = E.arrive(list, file.name, busy);
  notes.push(...said);
  for (const l of layers) {
    toast(`레이어 ${count}장 중 ${jobs.length + 1}번째를 여는 중입니다`);
    jobs.push((async () => {
      const c = newCanvas(l.w, l.h);
      c.getContext('2d').putImageData(new ImageData(l.rgba, l.w, l.h), 0, 0);
      const alpha = new Uint8Array(l.w * l.h);
      for (let i = 0; i < alpha.length; i++) alpha[i] = l.rgba[i * 4 + 3];
      const name = names.get(l.name), [f, done] = framed({ name, w: l.w, h: l.h, at: l.at.map((v, k) => v - shift[k]) }, c);
      return { name, blend: l.blend, groups: l.groups, hidden: l.hidden, ...f, psd: l.psd, ...await fromCanvas(done, done === c ? alpha : undefined),
        slot: { color: [1, 1, 1, l.opacity], blend: Core.BLENDS[l.blend] || 'normal' } };
    })());
    await (jobs[jobs.length - 8] || new Promise(ok => setTimeout(ok))); // 여덟 장까지만 동시에 바꾼다. 더 하면 메모리가 모자란다
  }
  return Promise.all(jobs);
}
// 화면과 같은 방법으로 p를 w×h 크기의 캔버스에 그린다. 월드 (x, y)가 가운데에 온다.
function paint(p, w, h, x, y, zoom, bg) {
  glc.width = w; glc.height = h;
  if (R.gl.drawingBufferWidth !== w || R.gl.drawingBufferHeight !== h) { resizeCanvas(glc); throw new Error(`그림이 너무 커서 그리지 못했습니다 (${w}×${h})`); }
  R.begin(Bone2D.camera(glc, x, y, zoom), bg);
  R.drawPlayer(p);
  const c = newCanvas(w, h);
  c.getContext('2d').drawImage(glc, 0, 0);
  resizeCanvas(glc); redraw();
  return c;
}
function flatten(doc) {
  const p = new Bone2D.Player(doc), [x0, y0, x1, y1] = Core.bounds(p), w = Math.round(x1 - x0), h = Math.round(y1 - y0), at = [(x0 + x1) / 2, (y0 + y1) / 2];
  if (!(w > 0 && h > 0)) throw new Error('합칠 그림이 보이지 않습니다');
  return { w, h, at, canvas: paint(p, w, h, ...at, 1) };
}
const mergeSlots = names => busy(async () => {
  names = names.filter(n => slot(n).att);
  if (names.length < 2) throw new Error('보이는 그림을 둘 이상 골라 주세요');
  const want = names.at(-1), { canvas, ...o } = flatten({ ...S.doc, slots: S.doc.slots.filter(s => names.includes(s.name)), ik: [], transform: [], path: [], physics: [] });
  const im = await fromCanvas(canvas), name = uniq(want, Object.keys(S.doc.images)), { slot: s, unused, notes } = E.merge(names, { name, ...o }, want);
  keepImage(name, im); dropImages(unused);
  added('slot', s.name);
  toast(`${names.length}장을 '${s.name}' 한 장으로 합쳤습니다. PSD를 다시 넣으면 같은 방법으로 다시 합칩니다${notes.map(n => `. ${n}`).join('')}`);
});

// ── 문서 고치기 ── core.js의 일에 선택, 알림, 실행 취소를 붙인다
function added(type, name, tool) { select({ type, name }); if (tool) S.tool = tool; commit(); }
function remove(type, name) {
  E.remove(type, name);
  if (S.sel && !namesOf(S.sel.type).includes(S.sel.name)) S.sel = null;
  for (const set of [S.more, S.hide]) for (const n of [...set]) if (!slot(n)) set.delete(n);
}
function rename(type, old, raw) {
  const name = E.rename(type, old, raw), swap = n => n === old ? name : n;
  if (type === 'bone') S.brush.bone = swap(S.brush.bone);
  else if (type === 'slot') for (const set of [S.more, S.hide]) { if (set.delete(old)) set.add(name); }
  else if (type === 'anim') { S.anim = swap(S.anim); S.layers = S.layers.map(swap); } else if (type === 'skin') S.skin = swap(S.skin);
  if (S.sel?.type === type) S.sel.name = swap(S.sel.name);
}
function reparent(name, parent) {
  const gone = E.reparent(name, parent);
  if (gone.length) toast(`본 연결이 바뀌어 제약 ${gone.map(n => `'${n}'`).join(', ')}을(를) 지웠습니다`);
}
const createIk = (name, count) => added('bone', E.createIk(name, count).target);
const createFollow = (name, target) => added('transform', E.createFollow(name, target).name);
function createPhysics(name) { added('physics', E.createPhysics(name).name); toast('위쪽 본을 돌려 보면 흔들립니다'); }
function createPath(name) { added('slot', E.createPath(name).slot, 'mesh'); toast('점을 끌면 본들이 곡선을 따라갑니다. 두 번 누르면 점이 늘어납니다'); }
function createClip(c) { added('slot', E.createClip(c).name, 'mesh'); toast('점을 끌어 보일 부분을 정하세요. 선을 두 번 누르면 점이 늘어납니다'); }
function createBox(c) { added('slot', E.createBox(`${c.slot.name} 판정`, c.slot.bone, E.corners(c)).name, 'mesh'); toast('점을 끌어 누를 수 있는 부분을 정하세요. 게임에서 hit(x, y)로 알아냅니다'); }
function createLattice(bone, slots) {
  const l = E.createLattice(bone, { slots }), flat = E.flatIn(l);
  for (const c of flat) E.outline(c, cache[c.att.image].alpha);
  added('lattice', l.name, 'mesh');
  toast(`애니메이션 모드에서 점을 끌면 안의 그림이 같이 휩니다${flat.length ? `. 휠 수 있게 그림 ${flat.length}개를 메시로 바꿨습니다` : ''}`);
}
// 지금 시간의 그리는 순서(뒤에서 앞으로)
const currentOrder = () => drawOrder(S.doc, samplePose(S.doc, anim(), S.t)).map(s => s.name);
function setOrder(a) { if (anim()) putKey('draw', 'all', 'order', a, namesOf('slot')); else S.doc.slots = a.map(slot); commit(); }
// 고른 슬롯들을 순서에서 한 칸 위(by=1)나 아래로
function moveSlots(names, by) {
  const a = currentOrder(), rest = a.filter(n => !names.includes(n)), at = names.map(n => a.indexOf(n)), edge = by > 0 ? Math.max(...at) + 1 : Math.min(...at) - 1;
  const other = by > 0 ? a.slice(edge).find(n => rest.includes(n)) : a.slice(0, edge + 1).findLast(n => rest.includes(n));
  if (other) setOrder(reorder(a, names, other, by > 0));
}
function placeImage(image) {
  if (!S.doc.bones.length) addBone({ base: 'root' });
  const to = S.sel?.type === 'bone' ? S.sel.name : S.sel?.type === 'slot' ? slot(S.sel.name).bone : S.doc.bones[0].name;
  E.placeImage(image, { bone: to, at: S.doc.images[image].at || [S.view.x, S.view.y], skin: S.skin });
}
const attNames = s => E.attNames(s, S.skin);
function setAtt(s, name) { if (anim()) putKey('slots', s.name, 'att', name, s.att); else s.att = name; }
const addAttachment = (s, image) => setAtt(s, E.addAttachment(s.name, image, S.skin, E.attOf(s.name, S.skin)?.att));
// 슬롯에 지금 보이는 어태치먼트. att는 읽기용 합본, own은 위치·이미지를 쓸 곳, geo는 메시·가중치를 쓸 곳.
const curAtt = (f, name = S.sel?.type === 'slot' ? S.sel.name : null) => name && E.attOf(name, S.skin, f.pose.slots[name].att);
function setMesh(c, mesh) {
  S.verts.clear();
  const said = Core.meshNote([E.setMesh(c, mesh)]);
  if (said) toast(`${said}. 실행 취소로 되돌릴 수 있습니다`);
}
function deleteVertices(c, ids) { E.deleteVertices(c, ids); S.verts.clear(); commit(); }
function bind(c, names) {
  const more = E.bind(c, names);
  S.verts.clear(); S.brush.bone = Object.keys(c.geo.weights)[0];
  if (more) toast(`매끄럽게 휘도록 관절 주변에 정점 ${more}개를 더 넣었습니다`);
}

// ── 파라미터 ──
const shaping = () => !!anim() && E.isShape(S.anim);
const paramRange = p => ({ span: p.max - p.min, dur: duration(S.doc.anims[p.anim]) });
// 화면에 그릴 포즈: 키가 정한 포즈에 파라미터의 모양을 더한 것. 셋업 모드에서는 고치고 있는 원래 그림 그대로다
function posed(t, pose = samplePose(S.doc, anim(), t)) {
  if (!anim() || !S.doc.params.length) return pose;
  const at = shaping() ? { ...S.doc.corners.find(c => c.anim === S.anim)?.at, ...S.look } : {};
  for (const p of S.doc.params) {
    if (p.anim === S.anim) { const { span, dur } = paramRange(p); at[p.name] = p.min + (dur && t / dur) * span; } // 모양의 시간이 곧 값이다
    if (p.name in at) pose.params[p.name].value = [at[p.name]];
  }
  return applyParams(S.doc, pose, n => n === S.anim);
}
// 동작을 고치는 중이면 지금 시간에 키를 넣고, 모양을 고치는 중이면 미리 보기만 한다
function setParam(name, v) {
  stop();
  const p = con('params', name);
  if (p.anim === S.anim) S.t = snapT(shapeTime(S.doc, p, v)); else if (shaping()) S.look[name] = v; else putKey('params', name, 'value', [v], p.value);
}
function openShape(name) { if (S.mode !== 'anim') setMode('anim'); stop(); pickAnim(name); }

// ── 키 ──
const putKey = (group, name, prop, value, rest) => E.putKey(anim(), S.t, group, name, prop, value, rest);
const keyBone = (b, prop, v) => putKey('bones', b.name, prop, BONE_KEYS[prop].of(b, v), BONE_KEYS[prop].rest);
function keyCurrent() {
  const a = anim(), { type, name } = S.sel || {};
  if (!a) return;
  if (!type) return toast('키를 넣을 본이나 슬롯을 먼저 선택하세요');
  const pose = samplePose(S.doc, a, S.t);
  if (type === 'bone') for (const p of ['translate', 'rotate', 'scale', ...(a.bones?.[name]?.shear ? ['shear'] : [])]) keyBone(bone(name), p, pose.bones[name]);
  else if (type === 'event') return addEvent(name);
  else if (type === 'param' || type === 'control') {
    if (shaping()) return toast('모양을 고치는 중에는 파라미터의 키를 넣을 수 없습니다. 동작 애니메이션을 고르세요');
    for (const n of type === 'param' ? [name] : con('controls', name).params.filter(Boolean)) putKey('params', n, 'value', pose.params[n].value, con('params', n).value);
  }
  else if (type === 'lattice') putKey('lattices', name, 'points', pose.lattices[name].points, con('lattices', name).points);
  else if (CONS.includes(type)) for (const p of CHANNELS[type]) putKey(type, name, p, pose[type][name][p], con(type, name)[p]);
  else for (const n of picked()) {
    const s = slot(n), p = pose.slots[n], att = attachment(S.doc, S.skin, n, p.att);
    putKey('slots', n, 'att', p.att, s.att); putKey('slots', n, 'color', p.color, s.color);
    if (att?.uvs) { const zero = att.uvs.map(() => 0); putKey('deform', n, p.att, pose.deform[n] || zero, zero); }
  }
  commit();
}
function addEvent(raw) {
  const name = raw.trim();
  if (!name || name === '__proto__') return toast('이벤트 이름을 입력해 주세요');
  if (!anim().events?.[name]?.fire?.some(k => Math.abs(k.t - S.t) < 1e-4)) putKey('events', name, 'fire', '');
  added('event', name);
}
// 포즈 복사: 본을 골랐으면 그 본과 아래만, 아니면 전부
let poseClip = null;
function copyPose() {
  const root = S.sel?.type === 'bone' ? S.sel.name : null;
  poseClip = { root, pose: structuredClone(samplePose(S.doc, anim(), S.t)) };
  toast(`${root ? `'${root}'과(와) 그 아래 본들의` : '전체'} 포즈를 복사했습니다. 다른 시간으로 옮겨 붙이세요`);
}
function pastePose(mirror) {
  if (!poseClip) return toast('포즈를 먼저 복사하세요');
  if (poseClip.root && !bone(poseClip.root) || S.doc.bones.some(b => !poseClip.pose.bones[b.name])) return toast('본이 바뀌어서 이 포즈를 붙일 수 없습니다. 다시 복사하세요');
  let names = poseClip.root ? [...descendants(poseClip.root)] : namesOf('bone');
  if (mirror) names = names.map(n => Core.flips(n).find(bone) || n);
  const v = mirror ? E.mirrorPose(poseClip.pose) : poseClip.pose.bones, old = samplePose(S.doc, anim(), S.t).bones;
  for (const n of names) for (const p in BONE_KEYS) {
    const now = BONE_KEYS[p].of(bone(n), old[n]);
    if (anim().bones?.[n]?.[p]?.length || BONE_KEYS[p].of(bone(n), v[n]).some((x, i) => Math.abs(x - now[i]) > 1e-4)) keyBone(bone(n), p, v[n]);
  }
  commit();
}

// ── 모드, 선택, 재생 ──
function select(sel) {
  if (sel?.type !== S.sel?.type || sel?.name !== S.sel?.name) { S.verts.clear(); S.row = null; }
  S.sel = sel; S.more.clear();
  refresh();
}
// 슬롯을 여러 개 고른다
function pickMore(names) {
  const all = new Set([...picked(), ...names]);
  if (names.length === 1 && picked().includes(names[0]) && all.size > 1) all.delete(names[0]);
  const keep = all.has(S.sel?.name) ? S.sel.name : [...all][0];
  select({ type: 'slot', name: names.length === 1 && all.has(names[0]) ? names[0] : keep });
  all.delete(S.sel.name);
  S.more = all;
}
function setMode(mode) {
  if (mode === S.mode) return;
  stop();
  if (mode === 'anim') {
    if (!S.doc.bones.length) return toast('본을 먼저 만들어야 애니메이션을 넣을 수 있습니다');
    if (!S.doc.anims[S.anim]) S.anim = Object.keys(S.doc.anims)[0] ?? null;
    if (!S.anim) { S.anim = '애니메이션 1'; S.doc.anims[S.anim] = {}; }
    if (S.tool === 'bone') S.tool = 'move';
  }
  S.mode = mode;
  if (S.sel?.type === 'event') S.sel = null;
  S.verts.clear(); S.keys.clear();
  commit();
}
function setTool(tool) {
  if (tool === 'bone' && S.mode === 'anim') return toast('본은 셋업 모드에서 만듭니다');
  S.tool = tool; S.verts.clear();
  refresh();
}
function stop() {
  if (!S.player) return;
  S.player = null;
  S.t = frameOf(S.t) / FPS;
  refresh();
}
function togglePlay() {
  if (S.player) return stop();
  if (!anim()) return;
  S.player = new Bone2D.Player(S.doc);
  S.player.play(S.anim);
  S.player.entry.t = S.t; S.player.entry.seen = S.t - 1e-6;
  playLayers();
  S.player.onevent = (name, text) => toast(`이벤트: ${name}${text && ` (${text})`}`);
  refresh();
}
function playLayers() { S.player.tracks.length = 1; S.layers.forEach((n, i) => S.player.play(n, 0, true, i + 1)); }
function pickAnim(name) {
  S.anim = name; S.keys.clear(); S.row = null; S.look = {};
  if (S.player) S.player.play(name, S.fade); else S.t = Math.min(S.t, duration(S.doc.anims[name]));
  refresh();
}

// ── 파일 ──
function download(blob, name) {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
const plainName = n => n.replace(/(\.bones)?\.json$/i, '');
const projectBlob = (doc, srcs) => new Blob(Core.write(doc, srcs), { type: 'application/json' });
async function saveProject() {
  const blob = projectBlob(S.doc, S.srcs), done = H.cur;
  if (LIVE) try { return await saveLive(blob, done); } catch (e) {
    if (!(e instanceof TypeError)) throw e; // fetch는 서버에 닿지 못하면 TypeError를 던진다
    leaveLive(); toast('명령줄과의 연결이 끊겨서 저장할 곳을 새로 정해야 합니다');
  }
  if (!window.showSaveFilePicker) { download(blob, `${S.fileName}.bones.json`); return toast('다운로드 폴더에 저장했습니다'); }
  S.file ||= await showSaveFilePicker({ suggestedName: `${S.fileName}.bones.json`, types: [{ description: '뼈대 프로젝트', accept: { 'application/json': ['.json'] } }] });
  const w = await S.file.createWritable();
  await w.write(blob); await w.close();
  S.fileName = plainName(S.file.name); savedAt = done;
  toast(`'${S.file.name}'에 저장했습니다`);
}
// 열기와 새로 만들기도 실행 취소로 되돌릴 수 있다
async function replaceDoc(doc, srcs, fileName) {
  Core.check(doc, srcs);
  S.hide.clear(); S.more.clear();
  leaveLive(); // 이어진 파일에 다른 프로젝트를 덮어쓰지 않게 한다
  S.doc = doc; S.srcs = srcs; S.home = { file: null, name: fileName }; S.mode = 'setup'; S.sel = null; S.t = 0; S.alone = false;
  fixRefs();
  await syncImages();
  commit(); fit();
}
async function openProject(file) {
  const { doc, srcs } = Core.read(new Uint8Array(await file.arrayBuffer()));
  await replaceDoc(doc, srcs, plainName(file.name));
}

// ── 파일과 이어진 상태 ── bone open으로 열면 명령줄이나 MCP가 파일을 바꿀 때마다 여기에도 나타난다
let version = '', savedAt = null, stream = null;
function leaveLive() { if (!LIVE) return; LIVE = false; stream?.close(); history.replaceState(null, '', location.pathname); autosave(); }
const unsaved = () => H.cur !== savedAt;
async function loadLive() {
  const r = await fetch('project');
  if (!r.ok) throw new Error('프로젝트 파일을 읽지 못했습니다');
  const { doc, srcs } = Core.read(new Uint8Array(await r.arrayBuffer()));
  S.doc = doc; S.srcs = srcs; S.fileName = plainName(decodeURIComponent(r.headers.get('X-Name')));
  await syncImages();
  version = r.headers.get('X-Version');
}
async function reloadLive() { const empty = !S.doc.slots.length; await busy(loadLive); fixRefs(); commit(); savedAt = H.cur; if (empty) fit(); }
async function saveLive(body, done, over = version) {
  const r = await fetch('project', { method: 'PUT', headers: { 'X-Bone': over }, body });
  if (r.status === 409) return $('#d-conflict').showModal();
  if (!r.ok) throw new Error(`저장하지 못했습니다: ${await r.text()}`);
  version = r.headers.get('X-Version'); savedAt = done;
  toast(`'${S.fileName}'에 저장했습니다`);
}
function watchLive() {
  savedAt = H.cur;
  const es = stream = new EventSource('events');
  es.onmessage = guard(async e => { if (e.data === version || $('#d-conflict').open) return; if (unsaved()) $('#d-conflict').showModal(); else { await reloadLive(); toast('파일이 바뀌어서 다시 불러왔습니다'); } });
  let lost = false;
  es.onerror = () => { if (!lost) toast('파일과의 연결이 끊겼습니다. 저장을 누르면 저장할 곳을 물어봅니다'); lost = true; };
  es.onopen = () => { lost = false; };
  addEventListener('beforeunload', e => { if (unsaved()) e.preventDefault(); }); // 포트가 매번 달라서, 연결을 끊은 뒤의 자동 저장도 다음에 찾을 수 없다
}
