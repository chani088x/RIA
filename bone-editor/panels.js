/* 오른쪽 패널, 버튼, 단축키, 시작 */
'use strict';
function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const k in props) if (k in e && k !== 'list') e[k] = props[k]; else e.setAttribute(k, props[k]);
  e.append(...kids.flat(9).filter(x => x != null && x !== false));
  return e;
}
const btn = (label, onclick, props) => h('button', { onclick: guard(onclick), ...props }, label);
const field = (label, el, wide) => { el.dataset.k = label; return h('label', { className: wide ? 'f wide' : 'f' }, label, el); };
const num = (label, value, set, step = 1) => field(label, h('input', { type: 'number', step, value: +value.toFixed(2),
  onchange: guard(function () { const v = parseFloat(this.value); if (Number.isFinite(v)) set(v); commit(); }) }));
const text = (label, value, set) => field(label, h('input', { value, onchange: guard(function () { set(this.value); commit(); }) }), true);
const check = (label, checked, set, title = '') => h('label', { className: 'row', title }, h('input', { type: 'checkbox', checked, onchange: guard(function () { set(this.checked); commit(); }) }), label);
const choose = (label, value, options, set) => field(label, h('select', { onchange: guard(function () { set(this.value); commit(); }) },
  options.map(o => { const [v, t] = Array.isArray(o) ? o : [o, o]; return h('option', { value: v, selected: v === (value ?? '') }, t); })), true);
const slider = (label, value, min, max, step, set) => field(label, h('input', { type: 'range', min, max, step, value, oninput() { set(+this.value); redraw(); } }), true);

const openState = { tree: true, order: false, con: true, skin: true, image: true, layer: true, param: true, control: true, lattice: true };
const section = (key, title, ...kids) => h('details', { open: openState[key], ontoggle() { openState[key] = this.open; } }, h('summary', {}, title), kids);
const isSel = (type, name) => S.sel?.type === type && S.sel.name === name || type === 'slot' && S.more.has(name);
// 목록에서 슬롯 고르기. Ctrl은 하나씩, Shift는 사이를 전부. list는 보이는 차례대로의 이름들.
function pickRow(e, name, list) {
  if (e.shiftKey && S.sel?.type === 'slot' && list.includes(S.sel.name)) { const [a, b] = [list.indexOf(S.sel.name), list.indexOf(name)].sort((p, q) => p - q), first = S.sel.name; select({ type: 'slot', name: first }); S.more = new Set(list.slice(a, b + 1).filter(n => n !== first)); }
  else if (e.ctrlKey || e.metaKey) pickMore([name]);
  else select({ type: 'slot', name });
}
// 끌어다 놓기: 슬롯을 본에 달거나 순서를 바꾸고, 본의 부모를 바꾼다. 여러 개를 골랐으면 같이 옮긴다.
let carried = null;
const dragRow = (type, name) => ({ draggable: true, ondragstart(e) { carried = { type, names: type === 'slot' && isSel(type, name) ? picked() : [name] }; e.dataTransfer.setData('text/plain', name); e.dataTransfer.effectAllowed = 'move'; }, ondragend() { carried = null; held = false; refresh(); } });
const dropRow = (allow, drop) => ({
  ondragover(e) { if (!carried || !allow(carried)) return; e.preventDefault(); this.dataset.drop = e.offsetY < this.clientHeight / 2 ? 'up' : 'down'; },
  ondragleave() { delete this.dataset.drop; },
  ondrop: guard(function (e) { e.preventDefault(); const up = this.dataset.drop === 'up', c = carried; delete this.dataset.drop; carried = null; if (c && allow(c)) { drop(c, up); commit(); } }),
});

// 편집하는 동안만 숨긴다. 겹친 레이어 밑에 있는 것을 고칠 때 쓴다.
function toggleHide(name, solo) {
  const all = namesOf('slot');
  if (!solo) S.hide.delete(name) || S.hide.add(name);
  else if (S.hide.size === all.length - 1 && !S.hide.has(name)) S.hide.clear();
  else S.hide = new Set(all.filter(n => n !== name));
  refresh();
}
const eye = name => h('button', { className: 'mini', ariaPressed: !S.hide.has(name), ariaLabel: `${name} 보이기`, title: '편집 중에만 숨기기. Alt를 누르고 클릭하면 이것만 봅니다', onclick: e => toggleHide(name, e.altKey) }, $('#b-bones svg').cloneNode(true));
function renderTree() {
  const d = S.doc, color = Core.boneColors(d), out = [], rows = [], q = S.find.trim().toLowerCase(), hit = n => n.toLowerCase().includes(q), setup = S.mode === 'setup';
  const onBone = b => dropRow(c => setup && (c.type === 'slot' || c.names[0] !== b.name), c => { if (c.type === 'slot') for (const n of c.names) E.moveSlotTo(n, b.name); else reparent(c.names[0], b.name); });
  const walk = (b, depth) => {
    if (hit(b.name)) out.push(h('div', { className: 'row on', ...setup && dragRow('bone', b.name), ...onBone(b) }, btn([h('i', { className: 'dot', style: `background:rgb(${color[b.name]})` }), b.name], () => select({ type: 'bone', name: b.name }), { className: 'pick', ariaPressed: isSel('bone', b.name), style: `padding-left:${8 + depth * 13}px` }), h('small', {}, '본')));
    for (const s of d.slots) if (s.bone === b.name && hit(s.name)) rows.push(s.name), out.push(h('div', { className: 'row', ...setup && dragRow('slot', s.name) },
      btn(s.name, e => pickRow(e, s.name, rows), { className: 'pick', ariaPressed: isSel('slot', s.name), style: `padding-left:${21 + depth * 13}px` }), eye(s.name)));
    for (const c of d.bones) if (c.parent === b.name) walk(c, depth + 1);
  };
  for (const b of d.bones) if (!b.parent) walk(b, 0);
  const used = new Set([...eachAtt()].map(a => a.image)), order = currentOrder().reverse(), seenOrder = order.filter(hit), others = namesOf('anim').filter(n => n !== S.anim);
  return [
    section('skin', `스킨 ${Object.keys(d.skins).length}개`,
      Object.keys(d.skins).map(n => h('div', { className: 'row' },
        btn(n === 'default' ? '기본' : n, () => { S.skin = n; refresh(); }, { className: 'pick', ariaPressed: S.skin === n }),
        n !== 'default' && btn('삭제', () => { remove('skin', n); if (S.skin === n) S.skin = 'default'; commit(); }, { className: 'mini' }))),
      S.skin !== 'default' && h('div', { className: 'grid' }, text('이름', S.skin, v => rename('skin', S.skin, v))),
      S.skin !== 'default' && h('p', { className: 'note' }, '이 스킨에서 슬롯의 이미지를 바꾸면 이 스킨에만 적용됩니다. 메시와 가중치는 기본 스킨과 같이 씁니다.'),
      h('div', { className: 'btns' }, btn('스킨 추가', () => { const n = uniq('스킨', namesOf('skin')); d.skins[n] = {}; S.skin = n; commit(); }))),
    (d.params.length > 0 || !setup) && section('param', `파라미터 ${d.params.length}개`, paramList()),
    d.controls.length > 0 && section('control', `컨트롤러 ${d.controls.length}개`, d.controls.filter(c => hit(c.name)).map(c => h('div', { className: 'row' },
      btn(c.name, () => select({ type: 'control', name: c.name }), { className: 'pick', ariaPressed: isSel('control', c.name) }), h('small', {}, c.params.filter(Boolean).join(', '))))),
    section('tree', '본과 슬롯', S.hide.size > 0 && h('div', { className: 'btns' }, btn(`숨긴 슬롯 ${S.hide.size}개 모두 보이기`, () => { S.hide.clear(); refresh(); })), out.length ? out : h('p', { className: 'note' }, q ? `'${S.find}'이(가) 들어간 이름이 없습니다` : '아직 본이 없습니다')),
    !setup && others.length > 0 && section('layer', '겹쳐 재생', h('p', { className: 'note' }, '체크한 애니메이션을 지금 것 위에 겹쳐 재생합니다. 키가 있는 값만 덮습니다. 눈 깜빡임이나 표정에 씁니다.'),
      others.map(n => h('label', { className: 'row' }, h('input', { type: 'checkbox', checked: S.layers.includes(n), onchange() { S.layers = others.filter(o => o === n ? this.checked : S.layers.includes(o)); if (S.player) playLayers(); refresh(); } }), n))),
    section('order', anim() ? '그리는 순서 (지금 시간)' : '그리는 순서', h('p', { className: 'note' }, '위에 있을수록 앞에 그립니다. 끌어서 옮기세요.'), seenOrder.map(s => h('div', { className: 'row', ...dragRow('slot', s), ...dropRow(c => c.type === 'slot' && !c.names.includes(s), (c, up) => setOrder(reorder(currentOrder(), c.names, s, up))) },
      btn(s, e => pickRow(e, s, seenOrder), { className: 'pick', ariaPressed: isSel('slot', s) }),
      btn('위로', () => moveSlots(isSel('slot', s) ? picked() : [s], 1), { className: 'mini', disabled: s === order[0] }), btn('아래로', () => moveSlots(isSel('slot', s) ? picked() : [s], -1), { className: 'mini', disabled: s === order.at(-1) })))),
    d.lattices.length > 0 && section('lattice', `격자 ${d.lattices.length}개`, d.lattices.filter(l => hit(l.name)).map(l => h('div', { className: 'row' },
      btn(l.name, () => { select({ type: 'lattice', name: l.name }); setTool('mesh'); }, { className: 'pick', ariaPressed: isSel('lattice', l.name) }), h('small', {}, `${l.cols}×${l.rows}`)))),
    CONS.some(g => d[g].length) && section('con', '제약', CONS.flatMap(g => d[g].map(k => h('div', { className: 'row' },
      btn(k.name, () => select({ type: g, name: k.name }), { className: 'pick', ariaPressed: isSel(g, k.name) }), h('small', {}, CON_UI[g].title))))),
    section('image', `이미지 ${Object.keys(d.images).length}개`, Object.entries(d.images).map(([n, im]) => hit(n) && h('div', { className: 'row' },
      h('img', { src: cache[n]?.thumb || '', alt: '' }), h('span', { className: 'pick', title: n }, n), h('small', {}, `${im.w}×${im.h}`),
      btn('놓기', () => { placeImage(n); commit(); }, { className: 'mini', title: '새 슬롯으로 놓기' }),
      btn('삭제', () => { dropImages([n]); commit(); }, { className: 'mini', disabled: used.has(n), title: used.has(n) ? '사용 중인 이미지입니다' : '' })))),
  ];
}

function renderProps() {
  const { type, name } = S.sel || {};
  if (!type) return [h('p', { className: 'note' }, S.mode === 'setup' ? '본이나 이미지를 누르면 여기서 값을 고칠 수 있습니다.' : '캐릭터를 눌러 본을 고른 뒤 끌면 지금 시간에 키가 들어갑니다.')];
  if (S.more.size) return manyProps(picked());
  return type === 'bone' ? boneProps(name) : type === 'slot' ? slotProps(name) : type === 'event' ? eventProps(name) : type === 'param' ? paramProps(name) : type === 'control' ? controlProps(name) : type === 'lattice' ? latticeProps(name) : conProps(type, name);
}
function transformFields(v, set) {
  return [num('X', v.x, n => set('translate', { x: n })), num('Y', v.y, n => set('translate', { y: n })), num('각도', v.rot, n => set('rotate', { rot: n })), h('span'),
    num('가로 배율', v.sx, n => set('scale', { sx: n }), .1), num('세로 배율', v.sy, n => set('scale', { sy: n }), .1),
    num('기울기 X', v.shx || 0, n => set('shear', { shx: n })), num('기울기 Y', v.shy || 0, n => set('shear', { shy: n }))];
}
// 고른 그림을 움직이는 본을 모두 품는 가장 안쪽 본
function commonBone(names) {
  const f = now(), on = names.flatMap(n => Object.keys(curAtt(f, n)?.att.weights || { [slot(n).bone]: 1 })), b = S.doc.bones.findLast(b => { const all = descendants(b.name); return on.every(n => all.has(n)); });
  if (!b) throw new Error('고른 그림들이 한 본 아래에 있지 않아서 격자로 묶을 수 없습니다');
  return b.name;
}
// 슬롯을 여러 개 골랐을 때
let bindTo = '';
function manyProps(names) {
  const setup = S.mode === 'setup', f = now(), atts = names.map(n => curAtt(f, n)).filter(c => c?.att.image), first = slot(names[0]), p = f.raw.slots;
  const same = get => names.every(n => get(n) === get(names[0])) ? get(names[0]) : null, meshes = atts.filter(c => c.att.uvs).length;
  if (bindTo && !bone(bindTo)) bindTo = '';
  const outlineAll = c => E.outline(c, cache[c.att.image].alpha, S.meshGap ?? undefined);
  return [
    h('h2', {}, `슬롯 ${names.length}개`),
    h('p', { className: 'note' }, `${names.slice(0, 12).join(', ')}${names.length > 12 ? ` 외 ${names.length - 12}개` : ''}`),
    h('div', { className: 'grid' },
      setup && choose('본', same(n => slot(n).bone), [...same(n => slot(n).bone) ? [] : [['', '여러 본']], ...namesOf('bone')], b => { if (b) for (const n of names) E.moveSlotTo(n, b); }),
      setup && choose('합성', same(n => slot(n).blend), [...same(n => slot(n).blend) ? [] : [['', '여러 가지']], ...BLEND_UI], b => { if (b) for (const n of names) slot(n).blend = b; }),
      num('불투명', p[names[0]].color[3], v => { for (const n of names) { const c = [...p[n].color.slice(0, 3), clamp(v, 0, 1)]; if (setup) slot(n).color = c; else putKey('slots', n, 'color', c, slot(n).color); } }, .1)),
    setup && atts.length > 0 && [h('h2', {}, `메시 ${meshes}개`),
      h('div', { className: 'grid' }, num('간격', S.meshGap ?? 0, v => { S.meshGap = v > 0 ? v : null; })),
      h('p', { className: 'note' }, '간격이 0이면 그림 크기에 맞춥니다.'),
      h('div', { className: 'btns' }, btn('외곽선 따라 만들기', () => { const said = Core.meshNote(atts.map(outlineAll)); S.verts.clear(); commit(); toast(`메시 ${atts.length}개를 만들었습니다${said && `. ${said}`}`); }),
        meshes > 0 && btn('메시 해제', () => { const said = Core.meshNote(atts.map(c => E.setMesh(c, null))); commit(); if (said) toast(said); })),
      h('div', { className: 'grid' }, field('연결할 본', h('select', { onchange() { bindTo = this.value; } }, [['', '각자의 본과 그 아래'], ...namesOf('bone').map(n => [n, `${n}과(와) 그 아래`])].map(([v, t]) => h('option', { value: v, selected: v === bindTo }, t))), true)),
      h('div', { className: 'btns' }, btn('본에 연결', () => { const bones = bindTo ? [...descendants(bindTo)].filter(n => bone(n).len > 0) : undefined; for (const c of atts) { if (!c.geo.uvs) outlineAll(c); E.bind(curAtt(f, c.slot.name), bones?.length ? bones : undefined); } S.brush.bone = null; commit(); toast(`그림 ${atts.length}개를 본에 연결했습니다`); }, { title: '메시가 아닌 그림은 먼저 메시로 바꿉니다' }),
        atts.some(c => c.att.weights) && btn('연결 해제', () => { for (const c of atts) delete c.geo.weights; commit(); }))],
    setup && [h('h2', {}, '묶기'), h('div', { className: 'btns' }, atts.length > 0 && btn('격자로 같이 휘기', () => createLattice(commonBone(names), names), { title: '고른 그림만 격자 하나로 감쌉니다' }),
      btn('그림 한 장으로', () => mergeSlots(names), { title: '선화, 채색, 그림자처럼 늘 같이 움직이는 레이어를 합칩니다' }),
      btn('바꿔 끼우기로 모으기', () => { added('slot', E.gather(names)); toast("한 슬롯에 모았습니다. '보이기'에서 고르고, 애니메이션에서는 키로 바꿉니다"); }, { title: '눈 뜬 그림과 감은 그림처럼 하나씩만 보일 것들' }))],
    h('h2', {}, '순서와 보기'), h('div', { className: 'btns' }, btn('위로', () => moveSlots(names, 1)), btn('아래로', () => moveSlots(names, -1)),
      btn('이것만 보기', () => { S.hide = new Set(namesOf('slot').filter(n => !names.includes(n))); refresh(); }), setup && btn(`슬롯 ${names.length}개 삭제`, () => { for (const n of names) remove('slot', n); S.sel = null; commit(); })),
  ];
}
const BLEND_UI = [['normal', '보통'], ['add', '더하기'], ['multiply', '곱하기'], ['screen', '스크린'], ['overlay', '오버레이']];
function boneProps(name) {
  const b = bone(name), bound = CONS.flatMap(g => S.doc[g].filter(k => k.bones.includes(name))), setup = S.mode === 'setup';
  const v = setup ? b : samplePose(S.doc, anim(), S.t).bones[name];
  const below = setup && descendants(name);
  return [
    h('h2', {}, setup ? '본' : `본 ${name}`),
    h('div', { className: 'grid' },
      setup && text('이름', name, n => rename('bone', name, n)),
      setup && choose('부모', b.parent, [['', '없음'], ...S.doc.bones.filter(o => !below.has(o.name)).map(o => o.name)], p => reparent(name, p || null)),
      transformFields(v, (p, n) => !setup ? keyBone(b, p, { ...v, ...n }) : S.alone ? E.alone(name, b => Object.assign(b, n)) : Object.assign(b, n)),
      setup && num('길이', b.len, n => { b.len = Math.max(0, n); })),
    setup && b.parent && [['noRot', '부모의 회전을 따르지 않기'], ['noScale', '부모의 크기를 따르지 않기']].map(([k, label]) => check(label, !!b[k], on => { if (on) b[k] = true; else delete b[k]; })),
    bound.length > 0 && h('p', { className: 'note' }, `제약 ${bound.map(k => `'${k.name}'`).join(', ')}이(가) 이 본을 움직입니다.`),
    setup && h('div', { className: 'btns' }, btn('이 본에 IK', () => createIk(name, 1)), b.parent && bone(b.parent)?.len > 0 && btn('부모까지 두 본 IK', () => createIk(name, 2)),
      btn('흔들림', () => createPhysics(name), { title: '이 본과 아래 본들이 머리카락이나 꼬리처럼 흔들립니다' }), btn('경로', () => createPath(name), { title: '이 본부터 이어진 본들이 곡선을 따라갑니다' }),
      btn('격자', () => createLattice(name), { title: '이 본과 아래 본을 따라가는 그림을 네모로 감싸고, 점을 끌어 통째로 휩니다. 얼굴이나 머리카락에 씁니다' }),
      b.parent && btn('좌우 뒤집어 복제', () => added('bone', E.duplicateMirror(name)[0]), { title: '이 본과 아래 본들을 반대쪽에 하나 더 만듭니다. 왼팔이면 오른팔이 됩니다' }),
      btn('본 삭제', () => { remove('bone', name); commit(); }, { title: 'Delete' })),
    setup && h('div', { className: 'grid' }, choose('따라가기', '', [['', '따라갈 본 고르기…'], ...S.doc.bones.filter(o => !below.has(o.name)).map(o => o.name)], t => { if (t) createFollow(name, t); })),
  ];
}
const CON_UI = { // 채널마다 [이름, 간격], own은 셋업에서만 정하는 값
  ik: { title: 'IK', ch: { mix: [['세기', .1]] }, note: '본이 타깃을 향해 뻗습니다.' },
  transform: { title: '따라가기', ch: { mix: [['회전', .1], ['이동', .1], ['크기', .1]] }, note: '체크한 본이 타깃에 붙은 것처럼 움직입니다. 1이면 완전히 따라가고, 0이면 꺼지고, -1이면 똑같은 만큼 반대로 갑니다.' },
  path: { title: '경로', ch: { position: [['위치', .05]], spacing: [['간격', 1]], mix: [['회전', .1], ['이동', .1]] }, note: '체크한 본이 곡선 위에 차례로 놓입니다. 위치 0은 시작, 1은 끝입니다.' },
  physics: { title: '흔들림', ch: { mix: [['세기', .1]] }, own: { inertia: ['관성', .1, 0, 1], strength: ['탄력', 10, 0, 5000], damping: ['감쇠', .05, 0, 1], gravity: ['중력', 50, -20000, 20000], wind: ['바람', 50, -20000, 20000],
    drag: ['끌림', 1, 0, 100], hang: ['매달림', .05, 0, 5], gust: ['바람결', .2, 0, 60], limit: ['한계 각도', 1, 0, 180] },
    note: '관성이 클수록 많이 뒤처지고, 탄력이 클수록 빨리 돌아오고, 감쇠가 클수록 빨리 멈춥니다. 끌림은 움직이는 반대쪽으로 쓸리는 정도, 매달림은 몸을 기울여도 아래로 늘어지는 정도, 바람결은 길이 100픽셀마다 휘는 각도, 한계 각도는 본 하나가 휠 수 있는 끝입니다(0이면 끝이 없습니다). 중력과 바람은 재생할 때만 붑니다.' },
};
function conProps(type, name) {
  const k = con(type, name), ui = CON_UI[type], setup = S.mode === 'setup', v = setup ? k : samplePose(S.doc, anim(), S.t)[type][name];
  const put = (p, i, n) => {
    if (p === 'mix' && type !== 'transform') n = clamp(n, 0, 1);
    const next = v[p].map((o, j) => j === i ? n : o);
    if (setup) k[p] = next; else putKey(type, name, p, next, k[p]);
  };
  const allowed = b => !k.target || !descendants(b).has(k.target);
  const toggle = (b, on) => { k.bones = S.doc.bones.map(o => o.name).filter(n => n === b ? on : k.bones.includes(n)); commit(); };
  return [
    h('h2', {}, setup ? ui.title : `${ui.title} ${name}`),
    h('p', { className: 'note' }, ui.note),
    h('div', { className: 'grid' }, setup && text('이름', name, n => rename(type, name, n)),
      setup && k.target && choose('타깃', k.target, S.doc.bones.filter(b => !k.bones.some(n => descendants(n).has(b.name))).map(b => b.name), t => { k.target = t; }),
      Object.entries(ui.ch).flatMap(([p, fs]) => fs.map(([label, step], i) => num(label, v[p][i], n => put(p, i, n), step))),
      setup && Object.entries(ui.own || {}).map(([p, [label, step, lo, hi]]) => num(label, k[p], n => { k[p] = clamp(n, lo, hi); }, step))),
    setup && type === 'transform' && check('제자리에서 따라가기', !!k.local, on => { k.local = on; }, '타깃이 스스로 움직인 만큼만 더합니다. 멀리 둔 컨트롤 본을 돌려도 그 둘레로 휩쓸리지 않습니다'),
    setup && type !== 'ik' && [h('h2', {}, '움직일 본'), S.doc.bones.map(b => h('label', { className: 'row' },
      h('input', { type: 'checkbox', checked: k.bones.includes(b.name), disabled: !allowed(b.name) || k.bones.length === 1 && k.bones[0] === b.name, onchange() { toggle(b.name, this.checked); } }), b.name))],
    setup && h('div', { className: 'btns' }, type === 'ik' && k.bones.length === 2 && btn('반대로 꺾기', () => { k.bend *= -1; commit(); }),
      k.target && btn('타깃 본 선택', () => select({ type: 'bone', name: k.target })), k.slot && btn('경로 고치기', () => { select({ type: 'slot', name: k.slot }); setTool('mesh'); }),
      btn(`${ui.title} 삭제`, () => { remove(type, name); commit(); })),
  ];
}
// 값 막대. 동작을 고치는 중이면 지금 시간에 키가 들어간다
const paramValue = name => now().pose.params[name].value[0];
function paramSlider(p) {
  const v = paramValue(p.name), out = h('output', {}, v.toFixed(2));
  return h('div', { className: 'param' }, btn(p.name, () => select({ type: 'param', name: p.name }), { className: 'pick', ariaPressed: isSel('param', p.name) }), out,
    h('input', { type: 'range', ariaLabel: `${p.name} 값`, 'data-k': `값 ${p.name}`, min: p.min, max: p.max, step: (p.max - p.min) / 200, value: v, oninput() { setParam(p.name, +this.value); out.value = (+this.value).toFixed(2); redraw(); }, onchange: commit }));
}
function paramList() {
  const { params } = S.doc, setup = S.mode === 'setup', can = anim() && duration(anim()) > 0 && !shaping() && !Object.keys(anim().params || {}).length;
  return [
    h('p', { className: 'note' }, setup ? '값은 애니메이션 모드에서 움직입니다.' : shaping() ? `'${S.anim}'은(는) 파라미터의 모양입니다. 막대는 미리 보기이고 키는 들어가지 않습니다.` : params.length ? '막대를 움직이면 지금 시간에 값의 키가 들어갑니다.' : '고개 돌리기나 눈 감기처럼 한쪽 끝에서 다른 쪽 끝까지 만든 애니메이션을 값 하나로 움직이게 합니다.'),
    params.map(p => setup ? h('div', { className: 'row' }, btn(p.name, () => select({ type: 'param', name: p.name }), { className: 'pick', ariaPressed: isSel('param', p.name) })) : paramSlider(p)),
    can && h('div', { className: 'btns' }, btn('지금 애니메이션을 파라미터로', () => { const p = E.createParam(S.anim); added('param', p.name); toast(`0초가 ${+p.min.toFixed(2)}, 마지막이 ${+p.max.toFixed(2)}입니다. 다른 애니메이션에서 값 막대로 움직이세요`); })),
  ];
}
function paramProps(name) {
  const p = con('params', name), others = namesOf('param').filter(n => n !== name), setup = S.mode === 'setup', range = (k, v) => E.setRange(name, { [k]: v });
  return [
    h('h2', {}, '파라미터'),
    h('p', { className: 'note' }, `모양 '${p.anim}'의 처음이 최소, 끝이 최대입니다. 원래 값일 때의 모양은 원래 그림과 같아야 합니다.`),
    h('div', { className: 'grid' }, text('이름', name, n => rename('param', name, n)), num('최소', p.min, n => range('min', n), .1), num('최대', p.max, n => range('max', n), .1), num('원래 값', p.value[0], n => range('value', [n]), .1)),
    h('div', { className: 'btns' }, btn('모양 고치기', () => openShape(p.anim)), btn('컨트롤러 만들기', () => { // 보고 있는 화면의 가운데에 둔다
      const b = S.doc.bones[0].name, [x, y] = apply(inv(setupWorld(S.doc)[b]), S.view.x, S.view.y); S.showBones = true; added('control', E.createControl([name, null], { bone: b, x, y }).name);
    }, { title: '화면에서 끌어 이 값을 움직이는 손잡이' }), btn('파라미터 삭제', () => { remove('param', name); fixRefs(); commit(); }, { title: '모양 애니메이션은 남습니다' })),
    (others.length > 0 || S.doc.corners.length > 0) && [h('h2', {}, '대각선 보정'), h('p', { className: 'note' }, '두 값을 함께 움직였을 때만 더해지는 모양입니다. 두 막대를 비스듬한 자리까지 옮긴 뒤 짝을 고르세요.'),
      S.doc.corners.filter(c => name in c.at).map(c => h('div', { className: 'row' }, btn(c.anim, () => openShape(c.anim), { className: 'pick', ariaPressed: S.anim === c.anim, title: Object.entries(c.at).map(([n, v]) => `${n} ${+v.toFixed(2)}`).join(', ') }), btn('삭제', () => { remove('anim', c.anim); fixRefs(); commit(); }, { className: 'mini' }))),
      !setup && others.length > 0 && h('div', { className: 'grid' }, choose('더하기', '', [['', '짝이 될 파라미터 고르기…'], ...others], n => {
        if (!n) return;
        const at = Object.fromEntries([name, n].map(k => [k, +paramValue(k).toFixed(3)]));
        if ([name, n].some(k => at[k] === con('params', k).value[0])) return toast('두 값을 모두 원래 값이 아닌 자리로 옮긴 뒤 고르세요');
        openShape(E.createCorner(at)); S.t = 0; toast('지금 자리에서 본과 정점을 끌어 어긋난 곳을 맞추세요');
      }))],
  ];
}
function controlProps(name) {
  const c = con('controls', name), setup = S.mode === 'setup', set = k => v => E.setControl(name, { [k]: v });
  const param = k => choose(['가로', '세로'][k], c.params[k], [['', '없음'], ...namesOf('param').filter(n => n !== c.params[1 - k])], n => set('params')(c.params.map((o, i) => i === k ? n || null : o)));
  return [
    h('h2', {}, setup ? '컨트롤러' : `컨트롤러 ${name}`),
    h('p', { className: 'note' }, setup ? '화면의 손잡이를 끌면 자리가 옮겨지고, 고른 본을 따라다닙니다. 값은 애니메이션 모드에서 끕니다.' : shaping() ? '모양을 고치는 중에는 미리 보기만 하고 키는 들어가지 않습니다.' : '화면의 손잡이를 끌면 지금 시간에 값의 키가 들어갑니다.'),
    h('div', { className: 'grid' }, setup && [text('이름', name, n => rename('control', name, n)), param(0), param(1), num('크기', c.size, set('size')), choose('본', c.bone, namesOf('bone'), b => { // 화면에서 제자리에 있게 새 본의 기준으로 바꾼다
      const w = setupWorld(S.doc), [x, y] = apply(inv(w[b]), ...apply(w[c.bone], c.x, c.y)), k = n => Math.hypot(w[n][0], w[n][1]); E.setControl(name, { bone: b, x, y, size: c.size * k(c.bone) / k(b) });
    })]),
    !setup && c.params.filter(Boolean).map(n => paramSlider(con('params', n))),
    setup && h('div', { className: 'btns' }, btn('컨트롤러 삭제', () => { remove('control', name); commit(); }, { title: '파라미터는 남습니다' })),
  ];
}
const softDrag = () => [h('div', { className: 'grid' }, slider('같이 끌기', S.soft, 0, 400, 5, v => { S.soft = v; })), h('p', { className: 'note' }, '고른 점에서 원 안에 있는 점들이 부드럽게 따라옵니다. 점을 여럿 고르고 Alt를 누른 채 끌면 키우거나 줄이고, Ctrl을 누르면 돌립니다.')];
function latticeProps(name) {
  const l = con('lattices', name), setup = S.mode === 'setup', set = k => v => E.setLattice(name, { [k]: v }), size = k => v => set(k)(clamp(Math.round(v), 2, 20)), below = descendants(l.bone);
  const toggle = (n, on) => { l.slots = namesOf('slot').filter(o => o === n ? on : l.slots.includes(o)); commit(); };
  return [
    h('h2', {}, setup ? '격자' : `격자 ${name}`),
    h('p', { className: 'note' }, setup ? '네모 안의 그림을 통째로 휩니다. 가장자리 점을 끌면 크기가, 안쪽을 끌면 자리가, Ctrl을 누르고 끌면 각도가 바뀝니다. 휘는 일은 애니메이션 모드에서 합니다.' : '점을 끌면 지금 시간에 키가 들어갑니다. 메시 정점 도구(M)로 끕니다.'),
    !setup && softDrag(),
    h('div', { className: 'grid' }, setup && text('이름', name, n => rename('lattice', name, n)),
      setup && choose('본', l.bone, namesOf('bone'), b => { // 화면에서 제자리에 있게 새 본의 기준으로 바꾼다
        const w = setupWorld(S.doc), p = Bone2D.parts(mul(mul(inv(w[b]), w[l.bone]), gridMat(l)));
        l.bone = b; E.setLattice(name, { x: p.x, y: p.y, rot: p.rot, w: l.w * p.sx, h: l.h * Math.abs(p.sy) });
      }),
      num('가로 점', l.cols, size('cols')), num('세로 점', l.rows, size('rows')),
      setup && [num('X', l.x, set('x')), num('Y', l.y, set('y')), num('너비', l.w, set('w')), num('높이', l.h, set('h')), num('각도', l.rot, set('rot'))]),
    setup && h('p', { className: 'note' }, '점의 수를 바꾸면 만들어 둔 휜 모양을 새 점으로 옮겨 적습니다.'),
    setup && [h('h2', {}, '휠 그림'), h('p', { className: 'note' }, '아무것도 체크하지 않으면 이 본과 아래 본을 따라가는 그림을 모두 휩니다.'),
      S.doc.slots.filter(s => l.slots.includes(s.name) || below.has(s.bone) || Object.keys(curAtt(now(), s.name)?.att.weights || {}).some(b => below.has(b))).map(s => h('label', { className: 'row' }, h('input', { type: 'checkbox', checked: l.slots.includes(s.name), onchange() { toggle(s.name, this.checked); } }), s.name))],
    h('div', { className: 'btns' }, btn('본 선택', () => select({ type: 'bone', name: l.bone })), setup && btn('격자 삭제', () => { remove('lattice', name); commit(); }, { title: 'Delete' })),
  ];
}
function eventProps(name) {
  const keys = anim()?.events?.[name]?.fire || [];
  return [
    h('h2', {}, '이벤트'),
    h('p', { className: 'note' }, '재생이 이 시간을 지날 때 게임에 이름과 내용을 알립니다. 내용은 비워도 됩니다.'),
    h('div', { className: 'grid' }, text('이름', name, n => rename('event', name, n)),
      keys.map(k => text(`${frameOf(k.t)}프레임`, k.v, v => { k.v = v; }))),
    h('div', { className: 'btns' }, btn('모든 애니메이션에서 삭제', () => { remove('event', name); commit(); })),
  ];
}
const hex = c => '#' + c.slice(0, 3).map(v => Math.round(clamp(v, 0, 1) * 255).toString(16).padStart(2, '0')).join('');
function slotProps(name) {
  const s = slot(name), setup = S.mode === 'setup', f = now(), p = f.raw.slots[name], c = curAtt(f), names = attNames(name);
  const setColor = col => { if (setup) s.color = col; else putKey('slots', name, 'color', col, s.color); };
  return [
    c && S.tool === 'weight' && weightProps(c),
    h('h2', {}, setup ? '슬롯' : `슬롯 ${name}`),
    h('div', { className: 'grid' },
      setup && text('이름', name, n => rename('slot', name, n)),
      setup && choose('본', s.bone, S.doc.bones.map(b => b.name), b => E.moveSlotTo(name, b)),
      choose('보이기', p.att, [['', '숨김'], ...names], n => setAtt(s, n || null)),
      field('색', h('input', { type: 'color', value: hex(p.color), onchange() { const v = parseInt(this.value.slice(1), 16); setColor([(v >> 16) / 255, (v >> 8 & 255) / 255, (v & 255) / 255, p.color[3]]); commit(); } })),
      num('불투명', p.color[3], n => setColor([...p.color.slice(0, 3), clamp(n, 0, 1)]), .1),
      setup && choose('합성', s.blend, BLEND_UI, b => { s.blend = b; }),
      choose('추가', '', [['', '이 슬롯에 이미지 더하기…'], ...Object.keys(S.doc.images)], n => { if (n) addAttachment(s, n); })),
    c?.att.uvs && S.tool === 'mesh' && softDrag(),
    c && setup && attProps(c),
    c && S.tool === 'mesh' && !setup && h('p', { className: 'note' }, c.att.uvs ? '점을 끌면 지금 시간에 변형 키가 들어갑니다.' : '이 이미지는 메시가 아닙니다. 셋업 모드에서 메시로 바꿔 주세요.'),
    setup && h('div', { className: 'btns' }, c?.att.image && btn('클리핑 추가', () => createClip(c), { title: '정한 모양 안쪽만 보이게 자릅니다' }), c?.att.image && btn('판정 영역 추가', () => createBox(c), { title: '게임에서 이곳을 눌렀는지 알아낼 때 씁니다. 화면에는 보이지 않습니다' }), c && btn(c.att.image ? '이미지 떼기' : '모양 떼기', () => detach(c)), btn('슬롯 삭제', () => { remove('slot', name); commit(); }, { title: 'Delete' })),
  ];
}
function detach(c) {
  const own = S.doc.skins[S.skin][c.slot.name];
  if (S.skin !== 'default' && own?.[c.name]) delete own[c.name];
  else {
    for (const sk of Object.values(S.doc.skins)) delete sk[c.slot.name]?.[c.name];
    for (const a of Object.values(S.doc.anims)) delete a.deform?.[c.slot.name]?.[c.name];
  }
  if (c.slot.att === c.name && !attNames(c.slot.name).includes(c.name)) c.slot.att = attNames(c.slot.name)[0] ?? null;
  commit();
}
// 경로와 클리핑: 이미지 대신 모양만 있는 어태치먼트
function shapeProps(c) {
  return [
    h('h2', {}, c.att.path ? '경로' : c.att.clip ? '클리핑' : '판정 영역'),
    h('div', { className: 'grid' }, c.att.clip && choose('끝 슬롯', c.att.end, [['', '끝까지 전부'], ...c.att.end === c.slot.name ? [[c.slot.name, '아무것도 자르지 않음']] : [], ...namesOf('slot').filter(n => n !== c.slot.name)], n => { c.geo.end = n || null; }),
      transformFields(c.att, (p, v) => E.place(c, v))),
    h('p', { className: 'note' }, c.att.path ? '메시 정점 도구로 점을 끌어 곡선을 바꿉니다. 두 번 누르면 점이 생깁니다.' : c.att.box ? '게임에서 이 안을 눌렀는지 알 수 있습니다. 실행 화면에는 보이지 않습니다.' : '이 슬롯 다음부터 끝 슬롯까지, 모양 안쪽만 보입니다. 순서는 그리는 순서를 따릅니다.'),
    h('div', { className: 'btns' }, c.att.path && btn('고리로 잇기', () => { c.geo.closed = !c.geo.closed; commit(); }, { ariaPressed: c.att.closed }), btn('점 고치기', () => setTool('mesh')),
      btn(c.att.weights ? '가중치 고치기' : '본 연결하고 가중치 칠하기', () => { setTool('weight'); if (!c.att.weights) bindDefault(c); })),
  ];
}
function attProps(c) {
  if (!c.att.image) return shapeProps(c);
  const im = S.doc.images[c.att.image], n = c.att.uvs?.length / 2, least = Core.leastGap(im), gap = Math.max(least, S.meshGap ?? Core.autoGap(im));
  const make = mesh => { setMesh(c, mesh); S.tool = 'mesh'; commit(); };
  const outlineOf = () => Geom.outlineMesh(cache[c.att.image].alpha, im.w, im.h, gap);
  return [
    h('h2', {}, `이미지 ${c.name}`),
    h('div', { className: 'grid' }, choose('그림', c.att.image, Object.keys(S.doc.images), v => {
      E.setAttImage(c, v, S.skin);
      const { att } = E.attOf(c.slot.name, S.skin, c.name), { alpha, w, h } = cache[v];
      if (att.uvs && Core.outside(att, Core.maskOf(w, h, i => alpha[i])) > .01) toast("새 그림이 메시보다 커서 일부가 보이지 않습니다. '바둑판으로 만들기'로 메시를 다시 만들거나 정점을 넓혀 주세요");
    }), transformFields(c.att, (p, v) => E.place(c, v))),
    h('h2', {}, n ? `메시 정점 ${n}개` : '메시'),
    h('div', { className: 'grid' }, num('간격', gap, v => { S.meshGap = clamp(v, least, 2000); }), h('span'),
      num('가로 칸', S.cols, v => { S.cols = clamp(Math.round(v), 1, 30); }), num('세로 칸', S.rows, v => { S.rows = clamp(Math.round(v), 1, 30); })),
    h('div', { className: 'btns' }, btn('외곽선 따라 만들기', () => make(outlineOf())), btn('바둑판으로 만들기', () => make(Geom.gridMesh(S.cols, S.rows, im.w, im.h))),
      n && btn('메시 해제', () => { setMesh(c, null); commit(); })),
    n && S.tool === 'mesh' && [h('p', { className: 'note' }, '두 번 누르면 정점이 생기고, 고른 뒤 Delete로 지웁니다. 빈 곳을 끌면 여러 개를 고릅니다. Shift를 누르고 두 번 누르면 앞의 점에서 선이 이어집니다. 콧대나 눈썹처럼 앞뒤가 갈리는 자리를 따라 그으세요.'),
      h('div', { className: 'btns' }, btn('고른 점 잇기', linkPicked, { title: 'L. 고른 차례로 잇습니다. 이미 이어져 있으면 선을 지웁니다', disabled: S.verts.size < 2 }))],
    n && S.tool !== 'weight' && h('div', { className: 'btns' }, btn(c.att.weights ? '가중치 고치기' : '본 연결하고 가중치 칠하기', () => { setTool('weight'); if (!c.att.weights) bindDefault(c); })),
  ];
}
function bindDefault(c) { bind(c); commit(); }
function weightProps(c) {
  if (!c.att.uvs) return h('p', { className: 'note' }, '가중치는 메시에만 칠할 수 있습니다. 셋업 모드에서 메시로 먼저 바꿔 주세요.');
  const w = c.geo.weights;
  if (!w) return h('div', { className: 'btns' }, btn('본 연결', () => bindDefault(c)));
  const toggle = (n, on) => { if (on) { w[n] = c.geo.uvs.slice(0, c.geo.uvs.length / 2).map(() => 0); S.brush.bone = n; } else unbind(c.geo, n); commit(); };
  return [
    h('h2', {}, '가중치'),
    h('p', { className: 'note' }, '체크한 본이 이 메시를 움직입니다. 이름을 눌러 칠할 본을 고르세요. 빨갈수록 많이 따라갑니다. 애니메이션을 재생해 두고 움직임을 보면서 칠할 수도 있습니다.'),
    S.doc.bones.map(b => h('div', { className: 'row' }, h('input', { type: 'checkbox', checked: !!w[b.name], ariaLabel: `${b.name} 연결`, onchange() { toggle(b.name, this.checked); } }),
      btn(b.name, () => { S.brush.bone = b.name; refresh(); }, { className: 'pick', ariaPressed: S.brush.bone === b.name, disabled: !w[b.name] }))),
    h('div', { className: 'btns' }, [['add', '더하기'], ['sub', '빼기'], ['smooth', '부드럽게']].map(([m, t]) => btn(t, () => { S.brush.mode = m; refresh(); }, { ariaPressed: S.brush.mode === m }))),
    h('div', { className: 'grid' }, slider('붓 크기', S.brush.r, 5, 200, 1, v => { S.brush.r = v; }), slider('붓 세기', S.brush.power, .02, 1, .02, v => { S.brush.power = v; })),
    h('div', { className: 'btns' }, btn('자동으로 다시 계산', () => { bind(c, Object.keys(w)); commit(); }), btn('연결 해제', () => { delete c.geo.weights; commit(); })),
  ];
}

let shown = '';
function renderPanels() {
  const want = [S.mode, S.tool, S.sel?.type, S.sel?.name, S.more.size > 0].join('/'); // 다른 것을 고르면 속성을 맨 위부터 보여 준다
  const key = document.activeElement?.dataset?.k;
  for (const [sel, make] of [['#tree', renderTree], ['#props', renderProps]]) {
    const el = $(sel), y = sel === '#props' && shown !== want ? 0 : el.scrollTop;
    el.replaceChildren(...make().flat(9).filter(Boolean));
    el.scrollTop = y;
  }
  shown = want;
  if (key) [...document.querySelectorAll('aside [data-k]')].find(e => e.dataset.k === key)?.focus();
  const an = S.mode === 'anim';
  document.body.dataset.mode = S.mode;
  for (const b of document.querySelectorAll('.switch button')) b.ariaPressed = b.dataset.mode === S.mode;
  for (const b of document.querySelectorAll('[data-tool]')) { b.ariaPressed = b.dataset.tool === S.tool; b.disabled = an && b.dataset.tool === 'bone'; }
  $('#b-bones').ariaPressed = S.showBones; $('#b-live').ariaPressed = S.live; $('#b-alone').ariaPressed = S.alone; $('#b-alone').disabled = an;
  $('#b-undo').disabled = !H.undo.length; $('#b-redo').disabled = !H.redo.length;
  $('#empty').hidden = S.doc.bones.length > 0 || S.doc.slots.length > 0;
  $('#timeline').hidden = !an;
  if (!an) return;
  $('#t-play').textContent = S.player ? '정지' : '재생';
  $('#t-anim').replaceChildren(...Object.keys(S.doc.anims).map(n => h('option', { selected: n === S.anim }, n)));
  $('#t-name').value = S.anim; $('#t-fade').value = S.fade; $('#t-speed').value = S.speed; $('#t-ghost').value = S.ghost; $('#t-only').checked = TL.only;
  $('#t-graph').ariaPressed = TL.graph;
  $('#events').replaceChildren(...namesOf('event').map(n => h('option', { value: n })));
}

// ── 버튼 ──
$('#find').addEventListener('input', e => { S.find = e.target.value; refresh(); });
const on = (sel, fn) => $(sel).addEventListener('click', guard(fn));
on('#b-new', () => replaceDoc(blank(), {}, 'skeleton'));
on('#b-open', () => $('#f-open').click());
on('#b-save', saveProject); on('#b-export', openExport); on('#b-help', () => $('#d-help').showModal());
// 경계를 끌거나 위아래 화살표로 칸의 크기를 바꾼다
for (const [grip, box, size] of [['#g-props', '#props', '--props'], ['#g-time', '#timeline', '--time']]) {
  const g = $(grip), set = v => document.body.style.setProperty(size, clamp(v, 120, innerHeight - 240) + 'px');
  g.addEventListener('pointerdown', e => { const y = e.clientY, was = $(box).offsetHeight; g.setPointerCapture(e.pointerId); g.onpointermove = m => set(was + y - m.clientY); });
  g.addEventListener('lostpointercapture', () => { g.onpointermove = null; });
  g.addEventListener('keydown', e => { const by = { ArrowUp: 20, ArrowDown: -20 }[e.key]; if (by) { e.preventDefault(); set($(box).offsetHeight + by); } });
}
on('#b-alone', () => { S.alone = !S.alone; refresh(); });
for (const s of ['#b-image', '#e-image']) on(s, () => $('#f-image').click());
for (const s of ['#b-sample', '#e-sample']) on(s, async () => { const { doc, srcs } = makeSample(); await replaceDoc(doc, srcs, 'cat'); });
$('#f-open').addEventListener('change', guard(async e => { const f = e.target.files[0]; e.target.value = ''; if (f) await openProject(f); }));
$('#f-image').addEventListener('change', guard(async e => { const f = [...e.target.files]; e.target.value = ''; if (f.length) await addFiles(f); }));
on('#b-undo', () => travel(H.undo, H.redo)); on('#b-redo', () => travel(H.redo, H.undo));
on('#b-bones', () => { S.showBones = !S.showBones; refresh(); }); on('#b-live', () => { S.live = !S.live; refresh(); }); on('#b-fit', fit);
for (const b of document.querySelectorAll('.switch button')) b.addEventListener('click', () => setMode(b.dataset.mode));
for (const b of document.querySelectorAll('[data-tool]')) b.addEventListener('click', () => setTool(b.dataset.tool));
on('#t-play', togglePlay); on('#t-key', keyCurrent);
on('#t-fire', () => { stop(); addEvent($('#t-event').value); });
$('#t-event').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) $('#t-fire').click(); });
on('#t-add', () => { stop(); S.anim = uniq('애니메이션', namesOf('anim')); S.doc.anims[S.anim] = {}; S.t = 0; S.row = null; commit(); });
on('#t-copy', () => { stop(); const n = uniq(S.anim, namesOf('anim')); S.doc.anims[n] = structuredClone(anim()); S.anim = n; S.keys.clear(); commit(); });
on('#t-del', () => { remove('anim', S.anim); fixRefs(); commit(); });
on('#t-pose', copyPose); on('#t-paste', () => pastePose(false)); on('#t-mirror', () => pastePose(true));
on('#x-theirs', async () => { $('#d-conflict').close(); await reloadLive(); });
on('#x-mine', async () => { $('#d-conflict').close(); await saveLive(projectBlob(S.doc, S.srcs), H.cur, 'force'); });
on('#t-graph', () => { TL.graph = !TL.graph; refresh(); });
$('#t-anim').addEventListener('change', e => { pickAnim(e.target.value); e.target.blur(); });
$('#t-name').addEventListener('change', guard(e => { rename('anim', S.anim, e.target.value); commit(); }));
$('#t-speed').addEventListener('change', e => { S.speed = clamp(parseFloat(e.target.value) || 1, .05, 5); refresh(); });
$('#t-ghost').addEventListener('change', e => { S.ghost = clamp(Math.round(+e.target.value) || 0, 0, 60); refresh(); });
$('#t-fade').addEventListener('change', e => { S.fade = clamp(parseFloat(e.target.value) || 0, 0, 5); refresh(); });
$('#t-only').addEventListener('change', e => { TL.only = e.target.checked; redraw(); });
$('#t-curves').append(...Object.entries(CURVES).map(([n, c]) => btn(n, () => setCurve(c), { title: '선택한 키부터 다음 키까지의 곡선' })), ' ');

// ── 단축키 ── 한글 입력 상태에서도 먹도록 글자가 아니라 키 위치(e.code)로 본다
addEventListener('keydown', guard(async e => {
  if (document.body.inert || document.querySelector('dialog[open]')) return;
  const typing = e.target.closest?.('input:not([type=range], [type=checkbox]), select');
  if (e.ctrlKey || e.metaKey) {
    if (drag || tlDrag) return e.preventDefault(); // 끄는 도중의 문서는 키 순서가 안 맞을 수 있다. 저장하면 다시 열리지 않는다
    if (e.code === 'KeyS') { e.preventDefault(); return saveProject(); }
    if (typing) return;
    if (e.code === 'KeyZ') { e.preventDefault(); return e.shiftKey ? travel(H.redo, H.undo) : travel(H.undo, H.redo); }
    if (e.code === 'KeyY') { e.preventDefault(); return travel(H.redo, H.undo); }
    if (S.mode === 'anim' && e.code === 'KeyC') return copyKeys();
    if (S.mode === 'anim' && e.code === 'KeyV') return pasteKeys();
    return;
  }
  if (typing || drag || tlDrag || e.altKey) return;
  if (e.key === '?' || e.code === 'F1') { e.preventDefault(); return $('#d-help').showModal(); }
  const onButton = e.target.closest?.('button, summary, input');
  const tool = { KeyV: 'move', KeyR: 'rotate', KeyS: 'scale', KeyB: 'bone', KeyM: 'mesh', KeyW: 'weight' }[e.code];
  if (tool) return setTool(tool);
  const an = S.mode === 'anim';
  if (e.code === 'Tab' && !onButton) { e.preventDefault(); setMode(an ? 'setup' : 'anim'); }
  else if (e.code === 'KeyF') fit();
  else if (e.code === 'KeyA' && !an) { S.alone = !S.alone; refresh(); }
  else if (e.code === 'KeyH') { S.showBones = !S.showBones; refresh(); }
  else if (e.code === 'KeyL' && S.tool === 'mesh') linkPicked();
  else if (e.code === 'KeyP') { S.live = !S.live; refresh(); }
  else if (e.code === 'Space' && an && !onButton) { e.preventDefault(); togglePlay(); }
  else if (e.code === 'KeyK' && an) keyCurrent();
  else if (an && !onButton && ['ArrowLeft', 'ArrowRight', 'Home'].includes(e.code)) { e.preventDefault(); seek(e.code === 'Home' ? 0 : S.t + (e.code === 'ArrowLeft' ? -1 : 1) / FPS); }
  else if (e.code === 'BracketLeft' || e.code === 'BracketRight') {
    const by = e.code === 'BracketRight' ? 1 : -1;
    if (S.tool === 'weight') { S.brush.r = clamp(S.brush.r + by * 5, 5, 200); refresh(); } else if (S.sel?.type === 'slot') moveSlots(picked(), by);
  } else if (e.code === 'Delete' || e.code === 'Backspace') {
    if (an) { if (S.keys.size) deleteKeys(); return; }
    if (S.tool === 'mesh' && S.verts.size) { const c = curAtt(now()); if (c?.att.uvs) deleteVertices(c, [...S.verts]); return; }
    if (S.sel) { for (const n of S.more.size ? picked() : [S.sel.name]) remove(S.sel?.type || 'slot', n); commit(); }
  } else if (e.code === 'Escape') { S.keys.clear(); S.verts.size ? S.verts.clear() : select(null); refresh(); }
}));

// 패널 버튼을 누르는 도중에 패널을 다시 그리면 클릭이 사라지므로, 손을 뗄 때까지 미룬다
addEventListener('pointerdown', e => { held = !!e.target.closest?.('aside, header, nav, #bar'); }, true);
for (const t of ['pointerup', 'pointercancel']) addEventListener(t, () => { held = false; }, true);

let last = 0;
function loop(ts) {
  requestAnimationFrame(loop);
  const dt = Math.min(.1, (ts - last) / 1000);
  last = ts;
  if (S.player) { S.player.skin = S.skin; S.player.update(dt * S.speed); S.t = S.player.time; viewDirty = true; }
  if (panelsDirty && !held) { panelsDirty = false; renderPanels(); }
  if (viewDirty && !document.body.inert && !X.run) { viewDirty = swing(dt); draw(); if (S.mode === 'anim') drawTimeline(); }
}
guard(async () => {
  if (LIVE) await loadLive();
  else try { await loadAutosave(); await syncImages(); }
  catch (e) { // 다음 편집이 자동 저장을 덮어쓰기 전에 원본을 파일로 빼 둔다
    console.error(e);
    if (rawAutosave) download(projectBlob(rawAutosave.doc, rawAutosave.srcs), '복구용.bones.json');
    S.doc = blank(); S.srcs = {};
    toast(`지난 작업을 열지 못해 원본을 '복구용.bones.json'으로 내려받았습니다. 이유: ${e.message}`);
  }
  H.cur = snap(); savedSrcs = S.srcs;
  S.anim = Object.keys(S.doc.anims)[0] ?? null;
  for (const c of [glc, ov, ghosts]) resizeCanvas(c);
  if (LIVE) watchLive();
  fit();
  requestAnimationFrame(loop);
})();
