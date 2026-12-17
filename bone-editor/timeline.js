/* 타임라인: 키 목록 보기와 커브 보기 */
'use strict';
const tl = $('#tl'), tx = tl.getContext('2d');
const LABEL = 200, RULER = 24, ROW = 22;
const TL = { x: -.1, z: 260, y: 0, graph: false, only: false, range: null };
const PROPS = { translate: ['이동', '#7db4ff'], rotate: ['회전', '#7ddc9a'], scale: ['크기', '#ff9c8f'], shear: ['기울기', '#f7b267'], att: ['이미지', '#e9c46a'], color: ['색', '#d7a6ff'], deform: ['변형', '#8fe0e0'], points: ['격자', '#8fe0e0'],
  ik: ['IK 세기', '#f4a6d0'], transform: ['따라가기', '#f4a6d0'], position: ['경로 위치', '#f4a6d0'], spacing: ['경로 간격', '#f4a6d0'], path: ['경로 세기', '#f4a6d0'], physics: ['흔들림', '#f4a6d0'],
  value: ['값', '#b7e36b'], draw: ['순서', '#e9c46a'], events: ['이벤트', '#ffd166'] };
// 트랙 종류 → 선택 종류. draw는 슬롯 전체의 순서라서 고를 대상이 없다.
const SEL_OF = { bones: 'bone', slots: 'slot', deform: 'slot', events: 'event', params: 'param', lattices: 'lattice', ...Object.fromEntries(CONS.map(c => [c, c])) };
const isMine = tr => S.sel && (S.sel.type === 'control' ? tr.group === 'params' && con('controls', S.sel.name).params.includes(tr.name) : SEL_OF[tr.group] === S.sel.type && tr.name === S.sel.name);
const COMP = ['#ff8f86', '#86c8ff', '#9be08a', '#d9dde2'];
new ResizeObserver(() => { resizeCanvas(tl); redraw(); }).observe($('#tlbox'));

const toX = t => LABEL + (t - TL.x) * TL.z, toT = x => (x - LABEL) / TL.z + TL.x;
const snapT = t => Math.max(0, Math.round(t * FPS)) / FPS;
const propOf = tr => PROPS[tr.prop] || PROPS[tr.group];
const idOf = tr => `${tr.group}/${tr.name}/${tr.prop}`;
function rows() {
  const a = anim();
  if (!a) return [];
  const all = [...tracks(a)].filter(tr => tr.keys.length);
  return TL.only && S.sel ? all.filter(isMine) : all;
}
const activeRow = () => { const r = rows(); return r.find(tr => idOf(tr) === S.row) || r.find(isMine) || null; };
// 커브에 그릴 숫자. 변형과 격자는 점이 많아서 키 순서(0, 1, 2…)로 진행 정도만 보여 준다.
const many = tr => ['deform', 'lattices'].includes(tr.group), graphValue = (tr, i) => many(tr) ? [i] : tr.keys[i].v;

function drawTimeline() {
  const d = devicePixelRatio || 1, W = tl.clientWidth, Hh = tl.clientHeight, list = rows();
  TL.y = clamp(TL.y, 0, Math.max(0, list.length * ROW - (Hh - RULER)));
  tx.setTransform(d, 0, 0, d, 0, 0);
  tx.clearRect(0, 0, W, Hh);
  tx.font = '12px "Malgun Gothic", sans-serif'; tx.textBaseline = 'middle';
  // 눈금
  const step = [1, 2, 5, 10, 15, 30, 60, 150, 300].find(n => n / FPS * TL.z > 46) || 600;
  for (let n = Math.max(0, Math.floor(TL.x * FPS / step) * step); toX(n / FPS) < W; n += step) {
    const x = toX(n / FPS);
    if (x < LABEL) continue;
    tx.fillStyle = '#39414a'; tx.fillRect(x, RULER, 1, Hh);
    tx.fillStyle = '#a3adb8'; tx.fillText(n, x + 4, RULER / 2);
  }
  const act = activeRow();
  if (TL.graph) drawGraph(act, W, Hh);
  tx.save();
  tx.beginPath(); tx.rect(0, RULER, TL.graph ? LABEL : W, Hh); tx.clip();
  list.forEach((tr, i) => {
    const y = RULER + i * ROW - TL.y, [label, col] = propOf(tr), on = act && idOf(act) === idOf(tr);
    if (y < -ROW || y > Hh) return;
    tx.fillStyle = on ? '#39414a' : '#2b3138'; tx.fillRect(0, y, LABEL, ROW - 1);
    tx.fillStyle = col; tx.fillRect(0, y, 3, ROW - 1);
    tx.fillStyle = '#e6eaee'; tx.fillText(tr.group === 'draw' ? '슬롯 전체' : tr.name, 10, y + ROW / 2, 122);
    tx.fillStyle = col; tx.fillText(label, 140, y + ROW / 2);
    if (TL.graph) return;
    tx.save(); tx.beginPath(); tx.rect(LABEL, RULER, W, Hh); tx.clip();
    tr.keys.forEach((k, j) => {
      const x = toX(k.t), next = tr.keys[j + 1];
      if (next) { tx.globalAlpha = k.c === 'step' ? .12 : .35; tx.fillStyle = col; tx.fillRect(x, y + ROW / 2 - 1.5, toX(next.t) - x, k.c && k.c !== 'step' ? 3 : 1.5); tx.globalAlpha = 1; }
    });
    for (const k of tr.keys) diamond(toX(k.t), y + ROW / 2, S.keys.has(k), col);
    tx.restore();
  });
  tx.restore();
  if (!list.length) { tx.fillStyle = '#a3adb8'; tx.fillText(TL.only && S.sel ? '선택한 항목에는 아직 키가 없습니다' : '원하는 시간으로 옮긴 뒤 캐릭터를 움직이면 키가 자동으로 들어갑니다', LABEL + 16, RULER + 24); }
  if (tlDrag?.box) { const [a, b] = tlDrag.box; tx.strokeStyle = '#ff9a94'; tx.strokeRect(a[0], a[1], b[0] - a[0], b[1] - a[1]); }
  const px = toX(S.t);
  if (px >= LABEL) { tx.fillStyle = '#ff9a94'; tx.fillRect(px - .75, 0, 1.5, Hh); tx.beginPath(); tx.moveTo(px - 6, 0); tx.lineTo(px + 6, 0); tx.lineTo(px, 9); tx.fill(); }
  const a = anim();
  $('#time').textContent = `${frameOf(S.t)} / ${a ? frameOf(duration(a)) : 0} 프레임`;
}
function diamond(x, y, on, col) {
  tx.beginPath(); tx.moveTo(x, y - 6); tx.lineTo(x + 6, y); tx.lineTo(x, y + 6); tx.lineTo(x - 6, y); tx.closePath();
  tx.fillStyle = on ? '#fff' : col; tx.fill();
  if (on) { tx.strokeStyle = '#ff9a94'; tx.lineWidth = 2; tx.stroke(); }
}

// ── 커브 ──
function graphRange(tr) {
  if (TL.range) return TL.range; // 끄는 동안 세로 눈금이 흔들리지 않게 고정한다
  let lo = Infinity, hi = -Infinity;
  tr.keys.forEach((_, i) => { for (const v of graphValue(tr, i)) { lo = Math.min(lo, v); hi = Math.max(hi, v); } });
  const pad = Math.max((hi - lo) * .25, ['scale', 'color', 'mix', 'position', 'value'].includes(tr.prop) ? .1 : 1);
  return [lo - pad, hi + pad];
}
const yMap = tr => { const [lo, hi] = graphRange(tr), h = tl.clientHeight - RULER; return { y: v => RULER + (hi - v) / (hi - lo) * h, v: y => hi - (y - RULER) / h * (hi - lo) }; };
const canGraph = tr => tr && !['att', 'order', 'fire'].includes(tr.prop);
function handles(tr) {
  const out = [], m = yMap(tr);
  tr.keys.forEach((k, i) => {
    const n = tr.keys[i + 1];
    if (!n || !Array.isArray(k.c)) return;
    const a = graphValue(tr, i), b = graphValue(tr, i + 1);
    a.forEach((v, c) => {
      if (Math.abs(b[c] - v) < 1e-6) return;
      for (const h of [0, 2]) out.push({ k, n, h, v0: v, v1: b[c], c, x: toX(k.t + k.c[h] * (n.t - k.t)), y: m.y(v + k.c[h + 1] * (b[c] - v)),
        fx: toX(h ? n.t : k.t), fy: m.y(h ? b[c] : v) });
    });
  });
  return out;
}
function drawGraph(tr, W, Hh) {
  if (!canGraph(tr)) { tx.fillStyle = '#a3adb8'; tx.fillText(tr ? '이 트랙은 한 번에 바뀌어서 커브가 없습니다' : '왼쪽에서 트랙을 고르세요', LABEL + 16, RULER + 24); return; }
  const m = yMap(tr), [lo, hi] = graphRange(tr);
  tx.save(); tx.beginPath(); tx.rect(LABEL, RULER, W, Hh); tx.clip();
  const raw = (hi - lo) / 5, mag = 10 ** Math.floor(Math.log10(raw)), st = [1, 2, 5, 10].find(n => n * mag >= raw) * mag;
  for (let v = Math.ceil(lo / st) * st; v < hi; v += st) {
    tx.fillStyle = '#39414a'; tx.fillRect(LABEL, m.y(v), W, 1);
    tx.fillStyle = '#a3adb8'; tx.fillText(+v.toFixed(3), LABEL + 6, m.y(v) - 8);
  }
  graphValue(tr, 0).forEach((_, c) => {
    tx.beginPath();
    tr.keys.forEach((k, i) => {
      const a = graphValue(tr, i)[c], n = tr.keys[i + 1];
      tx.lineTo(toX(k.t), m.y(a));
      if (!n) return;
      const b = graphValue(tr, i + 1)[c];
      for (let s = 1; s < 32; s++) tx.lineTo(toX(k.t + (n.t - k.t) * s / 32), m.y(a + (b - a) * Bone2D.ease(k.c, s / 32)));
      if (k.c === 'step') tx.lineTo(toX(n.t), m.y(a));
    });
    tx.strokeStyle = COMP[c % 4]; tx.lineWidth = 2; tx.stroke(); tx.lineWidth = 1;
  });
  for (const h of handles(tr)) {
    tx.strokeStyle = tx.fillStyle = '#e6eaee'; tx.globalAlpha = .7;
    tx.beginPath(); tx.moveTo(h.fx, h.fy); tx.lineTo(h.x, h.y); tx.stroke();
    tx.globalAlpha = 1; tx.beginPath(); tx.arc(h.x, h.y, 4, 0, 7); tx.fill();
  }
  tr.keys.forEach((k, i) => graphValue(tr, i).forEach((v, c) => diamond(toX(k.t), m.y(v), S.keys.has(k), COMP[c % 4])));
  tx.restore();
}
function setCurve(c) {
  const a = anim(), all = a ? [...tracks(a)].flatMap(tr => tr.keys).filter(k => S.keys.has(k)) : [];
  if (!all.length) return toast('곡선을 바꿀 키를 먼저 선택하세요. 고른 키부터 다음 키까지에 적용됩니다');
  for (const k of all) if (c) k.c = Array.isArray(c) ? [...c] : c; else delete k.c;
  commit();
}

// ── 편집 ──
let tlDrag = null, clip = null;
function seek(t) { stop(); S.t = snapT(t); refresh(); }
// 선택한 키를 함께 끈다. 겹치는 자리에 있던 키는 놓을 때 덮어쓴다.
// stretch면 옮기는 대신 첫 키를 고정하고 간격을 늘리거나 줄인다.
function dragKeys(x0, y0, comp, stretch) {
  const trs = [...tracks(anim())], sel = trs.flatMap(tr => tr.keys.filter(k => S.keys.has(k)).map(k => ({ k, tr, t: k.t, v: k.v })));
  const min = Math.min(...sel.map(s => s.t)), act = activeRow(), m = comp != null && !many(act) ? yMap(act) : null;
  if (m) TL.range = graphRange(act);
  return {
    move(x, y) {
      if (stretch) {
        const k = Math.max(0, (toT(x) - min) / Math.max(toT(x0) - min, 1 / FPS));
        for (const tr of trs) { let last = -1; for (const s of sel) if (s.tr === tr) last = s.k.t = Math.max(snapT(min + (s.t - min) * k), last < 0 ? 0 : last + 1 / FPS); tr.keys.sort((a, b) => a.t - b.t); }
        return;
      }
      const dt = Math.max(Math.round((x - x0) / TL.z * FPS) / FPS, -min), dv = m ? m.v(y) - m.v(y0) : 0;
      for (const s of sel) { s.k.t = s.t + dt; if (m && s.tr.keys === act.keys) s.k.v = s.v.map((v, i) => i === comp ? v + dv : v); }
      for (const tr of trs) tr.keys.sort((a, b) => a.t - b.t);
    },
    end() {
      TL.range = null;
      for (const tr of trs) {
        const keep = tr.keys.filter(k => S.keys.has(k) || !tr.keys.some(o => o !== k && S.keys.has(o) && Math.abs(o.t - k.t) < 1e-4));
        tr.keys.splice(0, Infinity, ...keep);
      }
    },
  };
}
function chooseKey(k, e) {
  if (e.shiftKey && S.keys.has(k)) { S.keys.delete(k); return false; }
  if (!S.keys.has(k)) { if (!e.shiftKey) S.keys.clear(); S.keys.add(k); }
  return true;
}
tl.addEventListener('pointerdown', e => {
  if (tlDrag) return;
  document.activeElement?.blur();
  stop();
  const x = e.offsetX, y = e.offsetY, list = rows(), tr = list[Math.floor((y - RULER + TL.y) / ROW)];
  let d = null;
  if (e.button) { const o = { x: TL.x, y: TL.y }; d = { free: true, move: (a, b) => { TL.x = Math.max(-.1, o.x - (a - x) / TL.z); if (!TL.graph) TL.y = o.y - (b - y); } }; }
  else if (y < RULER && x > LABEL - 8) { seek(toT(x)); d = { free: true, move: a => seek(toT(a)) }; }
  else if (x < LABEL) {
    if (y > RULER && tr) { select(SEL_OF[tr.group] ? { type: SEL_OF[tr.group], name: tr.name } : null); S.row = idOf(tr); if (!e.shiftKey) S.keys.clear(); for (const k of tr.keys) S.keys.add(k); }
  } else if (TL.graph) d = graphDown(x, y, e);
  else {
    const k = tr?.keys.filter(k => Math.abs(toX(k.t) - x) < 8).sort((a, b) => Math.abs(toX(a.t) - x) - Math.abs(toX(b.t) - x))[0];
    if (k) { S.row = idOf(tr); if (chooseKey(k, e)) d = dragKeys(x, y, null, e.altKey); } else d = boxKeys(x, y, e, list);
  }
  refresh();
  if (!d) return;
  tlDrag = Object.assign(d, { id: e.pointerId, x, y });
  tl.setPointerCapture(e.pointerId);
});
function boxKeys(x, y, e, list) {
  const keep = e.shiftKey ? [...S.keys] : [], box = [[x, y], [x, y]];
  S.keys = new Set(keep);
  return { free: true, box, move(a, b) {
    box[1] = [a, b];
    const [x0, x1] = [x, a].sort((p, q) => p - q), [y0, y1] = [y, b].sort((p, q) => p - q);
    S.keys = new Set(keep);
    list.forEach((tr, i) => { const cy = RULER + i * ROW - TL.y + ROW / 2; if (cy >= y0 && cy <= y1) for (const k of tr.keys) if (toX(k.t) >= x0 && toX(k.t) <= x1) S.keys.add(k); });
  } };
}
function graphDown(x, y, e) {
  const tr = activeRow();
  if (!canGraph(tr)) return null;
  S.row = idOf(tr);
  const m = yMap(tr);
  for (const h of handles(tr)) if (Math.hypot(h.x - x, h.y - y) < 8) {
    TL.range = graphRange(tr);
    return { move(a, b) {
      h.k.c = [...h.k.c];
      h.k.c[h.h] = clamp((toT(a) - h.k.t) / (h.n.t - h.k.t), 0, 1);
      h.k.c[h.h + 1] = (m.v(b) - h.v0) / (h.v1 - h.v0);
    }, end() { TL.range = null; } };
  }
  for (let i = 0; i < tr.keys.length; i++) {
    const vs = graphValue(tr, i);
    for (let c = 0; c < vs.length; c++) if (Math.hypot(toX(tr.keys[i].t) - x, m.y(vs[c]) - y) < 8) return chooseKey(tr.keys[i], e) ? dragKeys(x, y, c) : null;
  }
  if (!e.shiftKey) S.keys.clear();
  return null;
}
tl.addEventListener('pointermove', e => {
  if (tlDrag?.id !== e.pointerId) return;
  if (!tlDrag.moved && Math.hypot(e.offsetX - tlDrag.x, e.offsetY - tlDrag.y) < 3) return;
  tlDrag.moved = true;
  tlDrag.move(e.offsetX, e.offsetY);
  redraw();
});
const endTl = e => {
  if (tlDrag?.id !== e.pointerId) return;
  const d = tlDrag;
  tlDrag = null;
  if (d.moved || d.end) d.end?.();
  if (!d.free && d.moved) commit(); else refresh();
};
tl.addEventListener('pointerup', endTl);
tl.addEventListener('pointercancel', endTl);
tl.addEventListener('contextmenu', e => e.preventDefault());
tl.addEventListener('wheel', e => {
  e.preventDefault();
  if (e.offsetX < LABEL) TL.y += e.deltaY;
  else if (e.shiftKey) TL.x = Math.max(-.1, TL.x + (e.deltaY || e.deltaX) / TL.z);
  else { const t = toT(e.offsetX); TL.z = clamp(TL.z * Math.exp(-e.deltaY * .0015), 20, 3000); TL.x = Math.max(-.1, t - (e.offsetX - LABEL) / TL.z); }
  redraw();
}, { passive: false });

function deleteKeys() {
  for (const tr of [...tracks(anim())]) {
    const keep = tr.keys.filter(k => !S.keys.has(k));
    if (keep.length) tr.keys.splice(0, Infinity, ...keep); else {
      const all = anim()[tr.group];
      delete all[tr.name][tr.prop];
      if (!Object.keys(all[tr.name]).length) delete all[tr.name];
    }
  }
  S.keys.clear();
  commit();
}
function copyKeys() {
  const got = [...tracks(anim())].flatMap(tr => tr.keys.filter(k => S.keys.has(k)).map(k => ({ group: tr.group, name: tr.name, prop: tr.prop, t: k.t, v: k.v, c: k.c })));
  if (!got.length) return toast('복사할 키를 먼저 선택하세요');
  const min = Math.min(...got.map(g => g.t));
  clip = JSON.stringify(got.map(g => ({ ...g, t: g.t - min })));
  toast(`키 ${got.length}개를 복사했습니다. 붙여 넣을 시간으로 옮겨 Ctrl+V를 누르세요`);
}
function pasteKeys() {
  if (!clip) return;
  const t0 = S.t;
  S.keys.clear();
  let skipped = 0;
  for (const g of JSON.parse(clip)) {
    if (g.group === 'draw' ? g.v.length !== S.doc.slots.length || !g.v.every(slot) : g.group !== 'events' && !namesOf(SEL_OF[g.group]).includes(g.name)) { skipped++; continue; }
    if (g.group === 'deform' && E.attOf(g.name, S.skin, g.prop)?.att.uvs?.length !== g.v.length) { skipped++; continue; } // 복사한 뒤 메시가 바뀌었다
    if (g.group === 'lattices' && con('lattices', g.name)?.points.length !== g.v.length) { skipped++; continue; }
    S.t = t0 + g.t;
    const k = putKey(g.group, g.name, g.prop, g.v, g.group === 'events' ? undefined : g.v);
    if (g.c) k.c = g.c; else delete k.c;
    S.keys.add(k);
  }
  S.t = t0;
  commit();
  if (skipped) toast(`키 ${skipped}개는 대상이 없어졌거나 메시가 바뀌어서 붙이지 못했습니다`);
}
