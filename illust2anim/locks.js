// 머리카락 한 장을 가닥마다 나눈다. 한 장의 메시에 여러 가닥을 묶으면 한 가닥의 본만 돌려도 옆 가닥이 딸려 온다.
// 설계도의 '가닥'에 적은 길에서 출발해 그려진 선까지 번져 나가서, 점마다 어느 가닥의 것인지 정한다.
'use strict';
const WALL = 40, SIDES = [-1, 0, 1].flatMap(y => [-1, 0, 1].map(x => [x, y])).filter(([x, y]) => x || y); // WALL: 선 한 점을 넘는 값. 선이 아닌 곳은 1

// 둘레 r 안의 가장 큰(작은) 값
function spread(a, w, h, r, pick) {
  const mid = new Uint8Array(a.length), out = new Uint8Array(a.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = a[y * w + x]; for (let k = Math.max(0, x - r); k <= Math.min(w - 1, x + r); k++) v = pick(v, a[y * w + k]); mid[y * w + x] = v; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = mid[y * w + x]; for (let k = Math.max(0, y - r); k <= Math.min(h - 1, y + r); k++) v = pick(v, mid[k * w + x]); out[y * w + x] = v; }
  return out;
}
const near = ([x, y], [a, b], [c, d]) => { const l = (c - a) ** 2 + (d - b) ** 2, t = l ? Math.max(0, Math.min(1, ((x - a) * (c - a) + (y - b) * (d - b)) / l)) : 0; return Math.hypot(x - a - t * (c - a), y - b - t * (d - b)); };

// paths: 가닥마다 그림의 픽셀로 적은 길. marks: 가닥마다 '여기도 이 가닥'이라고 덧그린 길의 목록. order: 뒤에서 앞으로 늘어놓은 가닥 번호. bleed: 앞 가닥 밑으로 이어 그리는 폭(px)
// 돌려주는 값: 가닥마다 { x, y, w, h, rgba }. 모두 겹치면 원래 그림이다
function cut({ w, h, rgba }, paths, order, { line, bleed, marks = [] }) {
  const n = w * h, lum = new Uint8Array(n), ink = new Uint8Array(n), cost = new Uint8Array(n), rank = []; order.forEach((k, i) => { rank[k] = i; });
  for (let i = 0; i < n; i++) lum[i] = rgba[i * 4 + 3] < 30 ? 255 : .3 * rgba[i * 4] + .59 * rgba[i * 4 + 1] + .11 * rgba[i * 4 + 2];
  const hi = spread(lum, w, h, 2, Math.max), lo = spread(lum, w, h, 2, Math.min), closed = spread(spread(lum, w, h, line, Math.max), w, h, line, Math.min), each = (i, f) => { const x = i % w, y = (i - x) / w; for (const [a, b] of SIDES) if (x + a >= 0 && y + b >= 0 && x + a < w && y + b < h) f((y + b) * w + x + a, a && b); };
  for (let i = 0; i < n; i++) { ink[i] = rgba[i * 4 + 3] < 30 ? WALL : WALL * Math.min(1, Math.max(0, closed[i] - lum[i] - 6) / 24); cost[i] = Math.max(ink[i], WALL / 2 * Math.min(1, Math.max(0, hi[i] - lo[i] - 25) / 50)); } // 둘레보다 어두운 가는 줄이 그려진 선이다. 색이 바뀌는 곳도 조금 막는다

  // 길 위의 점들. 앞 가닥에 가려진 동안은 뺀다: 앞 가닥의 길을 지나는 곳에서 양쪽으로 선을 만날 때까지
  const trace = path => path.slice(1).flatMap(([x, y], j) => { const [a, b] = path[j], m = Math.ceil(Math.hypot(x - a, y - b)) || 1; return Array.from({ length: m }, (_, s) => [Math.round(a + (x - a) * s / m), Math.round(b + (y - b) * s / m)]); }).filter(([x, y]) => x >= 0 && y >= 0 && x < w && y < h);
  const seeds = paths.map((path, k) => {
    const dots = trace(path), more = (marks[k] || []).flatMap(trace), hide = new Set();
    for (const over of paths.filter((_, o) => rank[o] > rank[k])) dots.forEach((d, s) => {
      if (!over.some((v, j) => j && near(d, over[j - 1], v) < 1.5)) return;
      for (const step of [-1, 1]) { const gone = []; for (let t = s; dots[t]; t += step) { gone.push(t); if (ink[dots[t][1] * w + dots[t][0]] > WALL / 2) { gone.forEach(g => hide.add(g)); break; } if (gone.length > 4 * bleed) break; } }
    });
    return (hide.size < dots.length * .9 ? dots.filter((_, s) => !hide.has(s)) : dots).concat(more);
  });
  const far = new Int32Array(n).fill(2 ** 31 - 1), own = new Int16Array(n).fill(-1), queue = [], push = (i, d, k) => { if (d < far[i]) { far[i] = d; own[i] = k; (queue[d >> 3] ||= []).push(i, d); } };
  for (const k of [...order].reverse()) for (const [x, y] of seeds[k]) push(y * w + x, 0, k);
  for (let b = 0; b < queue.length; b++) { const list = queue[b]; for (let q = 0; list && q < list.length; q += 2) { const i = list[q], d = list[q + 1]; if (d <= far[i]) each(i, (j, slant) => push(j, d + (2 + cost[i] + cost[j]) * (slant ? 7 : 5), own[i])); } queue[b] = null; }
  // 두 가닥 사이의 선은 맞닿은 가닥 가운데 앞 가닥의 윤곽이다
  { const was = own.slice(), fill = new Uint8Array(n), ring = []; for (let i = 0; i < n; i++) fill[i] = rgba[i * 4 + 3] > 200 && ink[i] < WALL / 4; seeds.forEach((l, k) => { for (const [x, y] of l) if (was[y * w + x] === k) fill[y * w + x] = 1; });
    for (let y = -line; y <= line; y++) for (let x = -line; x <= line; x++) if (x * x + y * y <= line * line) ring.push([x, y]);
    for (let i = 0; i < n; i++) if (!fill[i] && rgba[i * 4 + 3] > 30) { const x = i % w, y = (i - x) / w; let best = -1; for (const [a, b] of ring) { const j = (y + b) * w + x + a; if (x + a >= 0 && x + a < w && y + b >= 0 && y + b < h && fill[j] && (best < 0 || rank[was[j]] > rank[best])) best = was[j]; } if (best >= 0) own[i] = best; }
    marks.forEach((l, k) => { for (const [x, y] of (l || []).flatMap(trace)) for (const [a, b] of ring) if (x + a >= 0 && x + a < w && y + b >= 0 && y + b < h && !fill[(y + b) * w + x + a]) own[(y + b) * w + x + a] = k; }); } // 덧그린 곳은 그 선까지 그 가닥의 것
  for (let t = 0; t < 2; t++) { const was = own.slice(), R = Math.ceil(line / 2); for (let i = 0; i < n; i++) { let rim = false; each(i, j => { if (was[j] !== was[i]) rim = true; }); if (!rim) continue; const x = i % w, y = (i - x) / w, vote = {}; for (let b = -R; b <= R; b++) for (let a = -R; a <= R; a++) if (x + a >= 0 && y + b >= 0 && x + a < w && y + b < h) { const j = (y + b) * w + x + a; if (rgba[j * 4 + 3] > 30) vote[was[j]] = (vote[was[j]] || 0) + 1; } own[i] = Object.keys(vote).reduce((m, k) => vote[k] > (vote[m] || 0) ? +k : m, was[i]); } } // 자른 자리를 매끈하게: 둘레에 더 많은 쪽의 것
  { let edge = []; const solid = i => rgba[i * 4 + 3] >= 128, seen = new Uint8Array(n); for (let i = 0; i < n; i++) if (solid(i)) { seen[i] = 1; edge.push(i); } while (edge.length) { const next = []; for (const i of edge) each(i, j => { if (!seen[j]) { seen[j] = 1; own[j] = own[i]; next.push(j); } }); edge = next; } } // 흐린 가장자리는 바로 안쪽 가닥의 것

  const rim = new Int32Array(n).fill(-1); { let edge = []; for (let i = 0; i < n; i++) if (rgba[i * 4 + 3] < 250) { rim[i] = 0; edge.push(i); } for (let d = 1; edge.length; d++) { const next = []; for (const i of edge) each(i, j => { if (rim[j] < 0) { rim[j] = d; next.push(j); } }); edge = next; } } // 머리카락의 바깥까지의 거리
  const size = paths.map(() => 0); for (let i = 0; i < n; i++) if (rgba[i * 4 + 3]) size[own[i]]++;
  const thin = Math.max(1, line >> 1), blur = f => { let a = new Float32Array(n).map((_, i) => f(i)); for (const [step, len, lines, skip] of [[1, w, h, w], [w, h, w, 1], [1, w, h, w], [w, h, w, 1]]) { const b = new Float32Array(n); for (let l = 0; l < lines; l++) { let sum = 0; const at = t => a[l * skip + Math.max(0, Math.min(len - 1, t)) * step]; for (let t = -line; t < line; t++) sum += at(t); for (let t = 0; t < len; t++) { sum += at(t + line); b[l * skip + t * step] = sum / (2 * line + 1); sum -= at(t - line); } } a = b; } return a; };
  return paths.map((_, k) => {
    const under = Math.min(bleed, size[k] / seeds[k].length); // 가닥의 굵기보다 넓게 이어 놓으면 가는 가닥의 끝에 덩어리가 달린다
    // 앞 가닥에 덮인 쪽으로 자기 색을 이어 놓는다(머리카락 바깥 테두리 근처에서는 조금만). 앞 가닥이 비켜도 빈틈이나 앞 가닥의 선이 두 번 보이지 않는다
    const from = new Uint8Array(n), deep = new Int32Array(n), tint = new Map(); let edge = [], box = [w, h, -1, -1];
    const keep = i => { const x = i % w, y = (i - x) / w; box = [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x), Math.max(box[3], y)]; };
    for (let i = 0; i < n; i++) if (own[i] === k && rgba[i * 4 + 3]) { keep(i); if (ink[i] < WALL / 8 && rgba[i * 4 + 3] > 250) { let pure = true; each(i, j => { if (own[j] !== k) pure = false; }); if (pure) from[i] = 1; } } // 다른 가닥과 맞닿은 점은 색이 섞여 있다
    { const core = spread(spread(from, w, h, thin, Math.min), w, h, thin, Math.max), some = core.some(Boolean); for (let i = 0; i < n; i++) if (from[i]) { if (some && !core[i]) from[i] = 0; else { from[i] = 2; edge.push(i); } } } // 선만큼 가는 조각은 옆 가닥의 색이 남은 것이라 번지지 않게 한다
    while (edge.length) { const next = []; for (const i of edge) each(i, j => { if (from[j] || rgba[j * 4 + 3] < 30) return; const d = own[j] === k ? 0 : deep[i] + 1; if (d && (rank[own[j]] < rank[k] || d > under + line || rim[j] >= 0 && d > rim[j] + 1.5 * line)) return; from[j] = 1; deep[j] = d; next.push(j); });
      for (const j of next) { const c = [0, 0, 0]; let m = 0; each(j, i => { const v = tint.get(i) || from[i] === 2 && rgba.subarray(i * 4, i * 4 + 3); if (!v) return; for (let q = 0; q < 3; q++) c[q] += v[q]; m++; }); tint.set(j, c.map(v => v / m)); } // 둘레의 색을 섞으며 번진다: 한 점만 베끼면 줄무늬가 된다
      edge = next; }
    if (box[2] < 0) return null;
    // 이어 놓은 자리의 끝을 매끈하게 다듬는다. 톱니처럼 두면 가닥이 비킬 때 그 사이로 뒤가 비친다
    const soft = blur(i => own[i] === k && rgba[i * 4 + 3] || deep[i] && deep[i] <= under && !(rim[i] >= 0 && deep[i] > rim[i] + line / 2) ? 1 : 0), shade = i => deep[i] ? Math.max(0, Math.min(1, (soft[i] - .5) * line + .5)) : 0; for (let i = 0; i < n; i++) if (shade(i)) keep(i);
    const [x0, y0, x1, y1] = [Math.max(0, box[0] - 2), Math.max(0, box[1] - 2), Math.min(w, box[2] + 3), Math.min(h, box[3] + 3)], W = x1 - x0, H = y1 - y0, out = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y + y0) * w + x + x0; if (own[i] === k) out.set(rgba.subarray(i * 4, i * 4 + 4), (y * W + x) * 4); else if (shade(i)) out.set([...tint.get(i), rgba[i * 4 + 3] * shade(i)], (y * W + x) * 4); }
    return { x: x0, y: y0, w: W, h: H, rgba: out };
  });
}
// 그림 q의 슬롯을 가닥마다 한 장씩인 슬롯으로 바꾸고 새 부위들을 가닥 순서대로 돌려준다. order: 뒤에서 앞으로 적은 가닥 번호(1부터). marks: { 가닥 번호: [덧그린 길, …] }.
// 이미 나눈 프로젝트(i2a rig --keep)에서는 본과 메시를 그대로 두고 조각의 그림만 바꾼다
function split(p, q, paths, order = paths.map((_, i) => i + 1), marks = {}) {
  const { w, h, at } = p.doc.images[q.name], [x0, y0, x1, y1] = q.box, kx = w / (x1 - x0), ky = h / (y1 - y0), line = Math.max(2, Math.min(12, Math.round(Math.sqrt(w * h) / 170))), slot = p.doc.slots.find(s => s.att === q.name);
  const px = l => l.map(([x, y]) => [(x - x0) * kx, (y - y0) * ky]), list = cut({ w, h, rgba: p.rgba(q.name).rgba }, paths.map(px), order.map(v => v - 1), { line, bleed: 7 * line, marks: paths.map((_, k) => (marks[k + 1] || []).map(px)) }), made = [];
  for (const k of order.map(v => v - 1)) {
    const c = list[k], name = `${q.name} 가닥${k + 1}`; if (!c) throw new Error(`설계도: 가닥의 '${q.name}'에서 ${k + 1}번째 길이 그려진 머리카락 위를 지나지 않습니다`);
    const mid = [at[0] + (c.x + c.w / 2 - w / 2) / kx, at[1] - (c.y + c.h / 2 - h / 2) / ky], old = p.doc.images[name];
    if (old) { const out = new Uint8ClampedArray(old.w * old.h * 4), dx = Math.round((mid[0] - old.at[0]) * kx + (old.w - c.w) / 2), dy = Math.round((old.at[1] - mid[1]) * ky + (old.h - c.h) / 2); for (let y = 0; y < c.h; y++) for (let x = 0; x < c.w; x++) if (x + dx >= 0 && y + dy >= 0 && x + dx < old.w && y + dy < old.h) out.set(c.rgba.subarray((y * c.w + x) * 4, (y * c.w + x) * 4 + 4), ((y + dy) * old.w + x + dx) * 4); p.setImage(name, { w: old.w, h: old.h, rgba: out }); continue; }
    p.setImage(name, c); p.doc.images[name] = { w: c.w, h: c.h, at: mid }; const s = p.E.placeImage(name, { bone: slot.bone, at: mid, before: slot.name }); Object.assign(p.doc.skins.default[s.name][name], { sx: 1 / kx, sy: 1 / ky });
    made[k] = { name: s.name, tag: q.tag, side: q.side, box: [x0 + c.x / kx, y0 + c.y / ky, x0 + (c.x + c.w) / kx, y0 + (c.y + c.h) / ky] };
  }
  p.E.remove('slot', slot.name); p.prune([q.name]); return made;
}
module.exports = { cut, split };
