/* 에디터 전용 계산: 삼각분할, 외곽선 추출, 자동 가중치, 아틀라스 패킹. 화면과 무관해서 node로 테스트한다. */
(function (root, make) {
  if (typeof module === 'object') module.exports = make(); else root.Geom = make();
})(this, function () {
'use strict';
const EPS = 1e-7;

function distSeg(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy;
  const k = l ? Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / l)) : 0;
  return Math.hypot(px - ax - dx * k, py - ay - dy * k);
}
// poly: [[x,y], ...]
function inPoly(poly, x, y) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[i], [bx, by] = poly[j];
    if (ay > y !== by > y && x < (bx - ax) * (y - ay) / (by - ay) + ax) c = !c;
  }
  return c;
}

// 제약 들로네 삼각분할. 앞쪽 hull개 점이 외곽선(순서대로), 나머지는 내부 점.
// 외곽선을 귀 자르기로 채우고 내부 점을 하나씩 넣으면서 변을 뒤집어 다듬는다. 외곽선 변은 항상 유지된다.
const turn = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
// 가늘고 긴 삼각형이 없어지도록 변을 뒤집는다. T: [a, b, c] 목록, fixed(a, b): 뒤집으면 안 되는 변
function legalize(pts, T, fixed) {
  const n = pts.length, area = (a, b, c) => turn(pts[a], pts[b], pts[c]);
  const angle = (a, o, b) => Math.atan2(Math.abs(area(o, a, b)),
    (pts[a][0] - pts[o][0]) * (pts[b][0] - pts[o][0]) + (pts[a][1] - pts[o][1]) * (pts[b][1] - pts[o][1]));
  for (let pass = 0; pass < 500; pass++) {
    const edges = new Map(), dirty = new Set();
    for (let ti = 0; ti < T.length; ti++) for (let e = 0; e < 3; e++) {
      if (dirty.has(ti)) break;
      const a = T[ti][e], b = T[ti][(e + 1) % 3], c = T[ti][(e + 2) % 3];
      if (fixed(a, b)) continue;
      const key = Math.min(a, b) * n + Math.max(a, b), o = edges.get(key);
      if (!o) { edges.set(key, [ti, c]); continue; }
      const [tj, d] = o;
      if (dirty.has(tj) || angle(a, c, b) + angle(a, d, b) <= Math.PI + 1e-9) continue;
      if (area(a, d, c) <= EPS || area(d, b, c) <= EPS) continue;
      T[ti] = [a, d, c]; T[tj] = [d, b, c];
      dirty.add(ti); dirty.add(tj);
    }
    if (!dirty.size) return;
  }
}
// 변 i-j 위에 점 m을 넣어 그 변을 가진 삼각형을 둘로 나눈다
const cutLine = (geo, i, j, m) => { const k = geo.lines?.findIndex(l => l.includes(i) && l.includes(j)) ?? -1; if (k >= 0) geo.lines.splice(k, 1, [i, m], [m, j]); };
function splitEdge(T, i, j, m) {
  for (let t = T.length - 1; t >= 0; t--) if (T[t].includes(i) && T[t].includes(j)) {
    const old = T[t];
    T[t] = old.map(v => v === j ? m : v); T.push(old.map(v => v === i ? m : v));
  }
}
// a와 b를 잇는 변을 만든다. 가로막는 변을 뒤집고, 지나는 길에 점이 있으면 그 점에서 나눈다.
// 만든 변들을 돌려준다. 외곽선이나 먼저 그은 선(fixed)에 막히면 빈 목록이다
function force(pts, T, a, b, fixed) {
  const area = (i, j, k) => turn(pts[i], pts[j], pts[k]), far = Math.hypot(pts[b][0] - pts[a][0], pts[b][1] - pts[a][1]);
  const on = pts.findIndex((p, i) => i !== a && i !== b && Math.hypot(p[0] - pts[a][0], p[1] - pts[a][1]) < far && Math.hypot(p[0] - pts[b][0], p[1] - pts[b][1]) < far && distSeg(...p, ...pts[a], ...pts[b]) < .01);
  if (on >= 0) return [...force(pts, T, a, on, fixed), ...force(pts, T, on, b, fixed)];
  const share = (i, j) => T.flatMap((t, k) => t.includes(i) && t.includes(j) ? [[k, t.find(v => v !== i && v !== j)]] : []);
  const cuts = ([i, j]) => area(a, b, i) * area(a, b, j) < 0 && area(i, j, a) * area(i, j, b) < 0;
  const wait = [...new Map(T.flatMap(t => t.map((v, e) => [v, t[(e + 1) % 3]].sort((p, q) => p - q))).map(e => [e.join(), e])).values()].filter(cuts);
  if (wait.some(e => fixed(...e))) return [];
  for (let left = 50 * (wait.length + 1); wait.length && left--;) {
    const [i, j] = wait.shift(), [[s, c], [t, d]] = share(i, j);
    if (area(i, j, c) * area(i, j, d) < 0 && area(c, d, i) * area(c, d, j) < 0) { // 볼록한 네모일 때만 뒤집을 수 있다. 아니면 다른 변부터
      T[s] = area(c, d, i) > 0 ? [c, d, i] : [d, c, i]; T[t] = area(c, d, j) > 0 ? [c, d, j] : [d, c, j];
      if (cuts([c, d])) wait.push([c, d]);
    } else wait.push([i, j]);
  }
  return share(a, b).length ? [[a, b]] : [];
}
// 선이 변으로 들어가 있는가. 중간의 점을 지나가도 된다
function joined(pts, tris, a, b) {
  const n = pts.length, T = new Set(), key = (i, j) => Math.min(i, j) * n + Math.max(i, j), go = (i, j) => T.has(key(i, j)) || pts.some((p, k) => k !== i && k !== j && distSeg(...p, ...pts[i], ...pts[j]) < .01 && T.has(key(i, k)) && Math.hypot(p[0] - pts[j][0], p[1] - pts[j][1]) < Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]) && go(k, j));
  for (let t = 0; t < tris.length; t += 3) for (let e = 0; e < 3; e++) T.add(key(tris[t + e], tris[t + (e + 1) % 3]));
  return go(a, b);
}
// 점 p가 든 삼각형의 세 점과 그 비율 [[번호, 비율] x3]
function locate(xy, tris, p) {
  for (let i = 0; i < tris.length; i += 3) {
    const [a, b, c] = [tris[i], tris[i + 1], tris[i + 2]], V = j => [xy[j * 2], xy[j * 2 + 1]], [A, B, C] = [V(a), V(b), V(c)];
    const D = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]);
    if (!D) continue;
    const v = ((p[0] - A[0]) * (C[1] - A[1]) - (p[1] - A[1]) * (C[0] - A[0])) / D, w = ((B[0] - A[0]) * (p[1] - A[1]) - (B[1] - A[1]) * (p[0] - A[0])) / D;
    if (v >= -1e-6 && w >= -1e-6 && v + w <= 1 + 1e-6) return [[a, 1 - v - w], [b, v], [c, w]];
  }
  return null;
}
// lines: 메시 안쪽에 그은 선 [[번호, 번호], ...]. 변으로 남는다
function triangulate(pts, hull, lines = []) {
  const n = pts.length, area = (a, b, c) => turn(pts[a], pts[b], pts[c]);
  const isHull = (a, b) => a < hull && b < hull && (Math.abs(a - b) === 1 || Math.abs(a - b) === hull - 1);

  let poly = Array.from({ length: hull }, (_, i) => i), s = 0;
  for (let i = 0, j = hull - 1; i < hull; j = i++) s += pts[j][0] * pts[i][1] - pts[i][0] * pts[j][1];
  if (s < 0) poly.reverse();
  const T = [];
  while (poly.length > 2) {
    const L = poly.length;
    const around = i => [poly[(i + L - 1) % L], poly[i], poly[(i + 1) % L]];
    let k = poly.findIndex((_, i) => {
      const [a, b, c] = around(i);
      return area(a, b, c) > EPS && !poly.some(q => q !== a && q !== b && q !== c &&
        area(a, b, q) >= 0 && area(b, c, q) >= 0 && area(c, a, q) >= 0);
    });
    if (k < 0) k = poly.findIndex((_, i) => area(...around(i)) > EPS); // 외곽선이 꼬였을 때도 최대한 채운다
    if (k < 0) break;
    T.push(around(k));
    poly.splice(k, 1);
  }

  legalize(pts, T, isHull);
  for (let p = hull, due = hull; p < n; p++) {
    const k = T.findIndex(([a, b, c]) => area(a, b, p) >= -EPS && area(b, c, p) >= -EPS && area(c, a, p) >= -EPS);
    if (k < 0) continue; // 외곽선 밖의 점
    const [a, b, c] = T[k], on = [[a, b], [b, c], [c, a]].find(([i, j]) => area(i, j, p) <= EPS);
    if (on) splitEdge(T, ...on, p); else T.splice(k, 1, [a, b, p], [b, c, p], [c, a, p]);
    if (p >= due) { legalize(pts, T, isHull); due = p * 1.1 + 1; } // 점마다 다듬으면 큰 메시에서 몇 분이 걸린다
  }
  legalize(pts, T, isHull);
  if (lines.length) {
    const kept = new Set(), key = (a, b) => Math.min(a, b) * n + Math.max(a, b), fixed = (a, b) => isHull(a, b) || kept.has(key(a, b));
    for (const l of lines) for (const e of force(pts, T, ...l, fixed)) kept.add(key(...e));
    legalize(pts, T, fixed);
  }
  return T.filter(([a, b, c]) => area(a, b, c) > EPS).flat();
}

// pin(점)이 참인 점은 선에서 조금만 벗어나도 남긴다
function simplify(pts, tol, pin = () => false) {
  const rdp = p => {
    if (p.length < 3) return p;
    const [a, b] = [p[0], p[p.length - 1]];
    let m = 0, k = 0;
    for (let i = 1; i < p.length - 1; i++) {
      const d = distSeg(p[i][0], p[i][1], a[0], a[1], b[0], b[1]) * (pin(p[i]) ? 1e3 : 1);
      if (d > m) { m = d; k = i; }
    }
    return m <= tol ? [a, b] : [...rdp(p.slice(0, k + 1)).slice(0, -1), ...rdp(p.slice(k))];
  };
  let far = 0, m = 0;
  pts.forEach((p, i) => { const d = Math.hypot(p[0] - pts[0][0], p[1] - pts[0][1]); if (d > m) { m = d; far = i; } });
  return [...rdp(pts.slice(0, far + 1)).slice(0, -1), ...rdp([...pts.slice(far), pts[0]]).slice(0, -1)];
}

// 알파에서 바깥 외곽선을 뽑는다. 조각이 떨어져 있으면 하나로 붙을 때까지 넓힌다.
function traceOutline(alpha, w, h) {
  const g = Math.max(1, Math.ceil(Math.max(w, h) / 96)), W = Math.ceil(w / g), H = Math.ceil(h / g);
  let m = new Uint8Array(W * H);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++)
    if (alpha[y * w + x] > 10) m[Math.floor(y / g) * W + Math.floor(x / g)] = 1;
  const rect = [[0, 0], [w, 0], [w, h], [0, h]];
  if (!m.includes(1)) return rect;
  const at = (x, y) => x >= 0 && y >= 0 && x < W && y < H && m[y * W + x];
  const grow = () => {
    const o = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++)
      for (let d = 0; d < 9 && !o[y * W + x]; d++) if (at(x + d % 3 - 1, y + (d / 3 | 0) - 1)) o[y * W + x] = 1;
    m = o;
  };
  const single = () => {
    const seen = new Uint8Array(W * H), first = m.indexOf(1), st = [first];
    let count = 0;
    seen[first] = 1;
    while (st.length) {
      const i = st.pop(), x = i % W, y = i / W | 0;
      count++;
      for (const [a, b] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]])
        if (at(a, b) && !seen[b * W + a]) { seen[b * W + a] = 1; st.push(b * W + a); }
    }
    return count === m.reduce((a, b) => a + b, 0);
  };
  grow(); grow();
  while (!single()) grow();

  // 채워진 칸의 경계를 시계 방향으로 따라간다
  const out = new Map();
  const edge = (x, y, dx, dy) => { const k = y * (W + 1) + x; out.has(k) ? out.get(k).push([dx, dy]) : out.set(k, [[dx, dy]]); };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (at(x, y)) {
    if (!at(x, y - 1)) edge(x, y, 1, 0);
    if (!at(x + 1, y)) edge(x + 1, y, 0, 1);
    if (!at(x, y + 1)) edge(x + 1, y + 1, -1, 0);
    if (!at(x - 1, y)) edge(x, y + 1, 0, -1);
  }
  const f = m.indexOf(1), sx = f % W, sy = f / W | 0, loop = [];
  let x = sx, y = sy, d = [1, 0];
  do {
    loop.push([Math.min(w, x * g), Math.min(h, y * g)]);
    x += d[0]; y += d[1];
    const opts = out.get(y * (W + 1) + x);
    d = opts.find(o => o[0] === -d[1] && o[1] === d[0]) || opts.find(o => o[0] === d[0] && o[1] === d[1]) || opts[0];
  } while (x !== sx || y !== sy);
  const poly = simplify(loop, g * 1.5, ([a, b]) => !a || !b || a === w || b === h); // 그림 끝에는 넓힐 자리가 없었으니, 거기서 선을 줄이면 그림이 잘린다
  return poly.length > 2 ? poly : rect;
}

const toMesh = (pts, hull, w, h) => ({ uvs: pts.flatMap(([x, y]) => [x / w, y / h]), tris: triangulate(pts, hull), hull });

// gap: 정점 사이 간격(픽셀)
function outlineMesh(alpha, w, h, gap) {
  const base = traceOutline(alpha, w, h), hull = [];
  base.forEach(([ax, ay], i) => {
    const [bx, by] = base[(i + 1) % base.length], k = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay) / gap));
    for (let j = 0; j < k; j++) hull.push([ax + (bx - ax) * j / k, ay + (by - ay) * j / k]);
  });
  const pts = [...hull], dy = gap * Math.sqrt(3) / 2;
  for (let r = 0, y = dy / 2; y < h; r++, y += dy) for (let x = r % 2 ? gap : gap / 2; x < w; x += gap)
    if (inPoly(hull, x, y) && hull.every((a, i) => { const b = hull[(i + 1) % hull.length]; return distSeg(x, y, a[0], a[1], b[0], b[1]) > gap * .45; }))
      pts.push([x, y]);
  return toMesh(pts, hull.length, w, h);
}
function gridMesh(cols, rows, w, h) {
  const X = i => i * w / cols, Y = i => i * h / rows, pts = [];
  for (let i = 0; i < cols; i++) pts.push([X(i), 0]);
  for (let i = 0; i < rows; i++) pts.push([w, Y(i)]);
  for (let i = cols; i > 0; i--) pts.push([X(i), h]);
  for (let i = rows; i > 0; i--) pts.push([0, Y(i)]);
  const hull = pts.length;
  for (let r = 1; r < rows; r++) for (let c = 1; c < cols; c++) pts.push([X(c), Y(r)]);
  return toMesh(pts, hull, w, h);
}

// ── 가중치 ── {본 이름: [정점별 값]}, 정점마다 합은 항상 1
function normalize(weights, i) {
  const names = Object.keys(weights);
  const sum = names.reduce((a, n) => a + weights[n][i], 0);
  for (const n of names) weights[n][i] = sum > 1e-9 ? weights[n][i] / sum : 1 / names.length;
}
// 한 본의 값을 정하고 나머지 본이 남은 몫을 원래 비율대로 나눠 갖는다
function setWeight(weights, name, i, value) {
  const rest = Object.keys(weights).filter(n => n !== name);
  if (!rest.length) { weights[name][i] = 1; return; }
  const v = Math.min(1, Math.max(0, value)), sum = rest.reduce((a, n) => a + weights[n][i], 0);
  for (const n of rest) weights[n][i] = sum > 1e-9 ? weights[n][i] / sum * (1 - v) : (1 - v) / rest.length;
  weights[name][i] = v;
}
function neighbors(tris, n) {
  const out = Array.from({ length: n }, () => new Set());
  for (let i = 0; i < tris.length; i += 3) for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++)
    if (a !== b) out[tris[i + a]].add(tris[i + b]);
  return out;
}
// 메시를 본에 연결한다: 가중치를 정하고, 휘는 곳에 정점을 더 넣는다. geo를 직접 고친다.
// place: 그림 가운데가 0인 픽셀 좌표(y는 위쪽) → 본과 같은 공간, bones: [{name, a: [x,y], b: [x,y]}]
// also: 정점마다 x, y가 있는 다른 배열들(변형 키). 정점이 늘면 같이 늘린다.
// shortcut: 본까지의 직선 거리만 본다. 서로 가까운 다른 부위에 값이 번지면 브러시로 고친다.
// cap: 정점이 이만큼 되면 더 나누지 않는다. 많이 휘는 변부터 나누므로 모자라면 덜 휘는 곳이 성겨진다.
const BEND = .1; // 한 변에서 가중치가 이보다 많이 바뀌면 나눈다. 관절이 90도 꺾여도 변 하나는 9도쯤만 꺾인다
// 원 안을 고르게 채우는 점들
const DISK = Array.from({ length: 240 }, (_, i) => { const r = Math.sqrt((i + .5) / 240), a = i * 2.399963; return [r * Math.cos(a), r * Math.sin(a)]; });
function bind(geo, { w, h }, place, bones, also = [], cap = 800) {
  const at = (u, v) => place((u - .5) * w, (.5 - v) * h);
  const far = (x, y, b) => distSeg(x, y, b.a[0], b.a[1], b.b[0], b.b[1]);
  // 팔다리 굵기. 메시 안을 고르게 찍어서 재므로 정점이 많든 적든 같은 값이 나온다.
  const hull = Array.from({ length: geo.hull || 0 }, (_, i) => [geo.uvs[i * 2], geo.uvs[i * 2 + 1]]);
  const [x0, y0, x1, y1] = [Math.min, Math.max].flatMap(f => [0, 1].map(k => f(...hull.map(p => p[k]))));
  let sum = 0, count = 0;
  for (let i = 0; i < 900; i++) {
    const u = x0 + (x1 - x0) * (i % 30 + .5) / 30, v = y0 + (y1 - y0) * (Math.floor(i / 30) + .5) / 30;
    if (inPoly(hull, u, v)) { const p = at(u, v); sum += Math.min(...bones.map(b => far(...p, b))); count++; }
  }
  const thick = geo.tris?.length ? 4 * sum / (count || 1) : 0; // 경로는 굵기가 없으므로 가장 가까운 본만 따라간다
  // 한 점의 가중치는 그 둘레의 원에서 각 본에 가까운 면적의 비율이다. 그래서 관절을 지나며 고르게 넘어간다.
  // 원이 굵기보다 작으면 꺾일 때 안쪽이 접히고, 본보다 크면 짧은 본이 힘을 못 쓴다.
  const seen = new Map();
  const weigh = (u, v) => {
    const key = u + ' ' + v;
    if (!seen.has(key)) seen.set(key, weighAt(u, v));
    return seen.get(key);
  };
  const weighAt = (u, v) => {
    const [x, y] = at(u, v), d = bones.map(b => far(x, y, b)), order = d.map((_, i) => i).sort((a, b) => d[a] - d[b]), near = bones[order[0]];
    const len = Math.hypot(near.b[0] - near.a[0], near.b[1] - near.a[1]), r = Math.max(1, Math.min(thick, len * .75 || Infinity));
    const close = order.filter(i => d[i] - d[order[0]] < 2 * r), out = d.map(() => 0);
    if (close.length < 2) { out[order[0]] = 1; return out; }
    for (const [dx, dy] of DISK) {
      const n = close.map(i => far(x + dx * r, y + dy * r, bones[i])), m = Math.min(...n) + 1e-6, tie = n.filter(v => v < m).length;
      n.forEach((v, k) => { if (v < m) out[close[k]] += 1 / tie / DISK.length; }); // 굽은 관절 바깥쪽은 두 본까지의 거리가 같다
    }
    return out;
  };
  const all = [geo.uvs, ...also], uv = i => [geo.uvs[i * 2], geo.uvs[i * 2 + 1]], mid = (a, i, j) => [0, 1].map(k => (a[i * 2 + k] + a[j * 2 + k]) / 2);
  const points = () => Array.from({ length: geo.uvs.length / 2 }, (_, i) => [uv(i)[0] * w, uv(i)[1] * h]);
  const triples = t => Array.from({ length: t.length / 3 }, (_, i) => t.slice(i * 3, i * 3 + 3));
  let T = triples(geo.tris || []), ring = Array.from({ length: geo.hull || 0 }, (_, i) => i), whole = true; // ring: 외곽선 점 번호를 순서대로
  // 외곽선 점이 앞에 순서대로 오도록 번호를 다시 매기고, 삼각형을 처음부터 나눈다
  const settle = () => {
    const on = new Set(ring), order = [...ring, ...Array.from({ length: geo.uvs.length / 2 }, (_, i) => i).filter(i => !on.has(i))];
    for (const a of all) a.splice(0, a.length, ...order.flatMap(i => [a[i * 2], a[i * 2 + 1]]));
    if (geo.lines) geo.lines = geo.lines.map(l => l.map(i => order.indexOf(i)));
    geo.hull = ring.length; geo.tris = triangulate(points(), geo.hull, geo.lines);
    T = triples(geo.tris); ring = ring.map((_, i) => i); whole = true;
  };
  for (let round = 0; round < 60 && geo.uvs.length < 2 * cap; round++) {
    const n = geo.uvs.length / 2, edges = new Map();
    T.forEach((t, ti) => t.forEach((i, e) => {
      const j = t[(e + 1) % 3], key = Math.min(i, j) * n + Math.max(i, j);
      if (!edges.has(key)) edges.set(key, { i, j, tris: [] });
      edges.get(key).tris.push(ti);
    }));
    const list = [...edges.values()].filter(({ i, j }) => Math.hypot((uv(i)[0] - uv(j)[0]) * w, (uv(i)[1] - uv(j)[1]) * h) > 4);
    for (const e of list) { const [a, m, b] = [weigh(...uv(e.i)), weigh(...mid(geo.uvs, e.i, e.j)), weigh(...uv(e.j))]; e.turn = Math.max(...m.map((v, k) => Math.max(Math.abs(v - a[k]), Math.abs(v - b[k])))); }
    // 많이 바뀌는 변부터 나누고, 나눈 삼각형은 다음 바퀴까지 둔다. 이웃한 변을 한꺼번에 나누면 정점이 필요 이상으로 늘어난다.
    const done = new Set(), bent = list.filter(e => e.turn > BEND / 2).sort((a, b) => b.turn - a.turn)
      .filter(e => !e.tris.some(t => done.has(t)) && e.tris.forEach(t => done.add(t)) === undefined).slice(0, cap - n);
    if (!bent.length) { if (whole) break; settle(); continue; }
    for (const { i, j, tris } of bent) {
      const m = geo.uvs.length / 2;
      for (const a of all) a.push(...mid(a, i, j));
      splitEdge(T, i, j, m); cutLine(geo, i, j, m);
      if (tris.length === 1) { const a = ring.indexOf(i), b = ring.indexOf(j); ring.splice(Math.abs(a - b) === 1 ? Math.max(a, b) : ring.length, 0, m); }
    }
    whole = false;
    legalize(points(), T, (i, j) => !!geo.lines?.some(l => l.includes(i) && l.includes(j))); // 외곽선 변은 삼각형이 하나뿐이라 뒤집히지 않는다
  }
  if (!whole) settle();
  const W = Array.from({ length: geo.uvs.length / 2 }, (_, i) => weigh(...uv(i)));
  geo.weights = Object.fromEntries(bones.map((b, k) => [b.name, W.map(v => v[k])]));
}

// ── 아틀라스 ── items: [{name, w, h}] → {pages:[{w,h}], pos:{name:{page,x,y}}}
function fill(items, W, H, pad) {
  const free = [{ x: 0, y: 0, w: W, h: H }], put = [], left = [];
  for (const it of items) {
    const w = it.w + pad * 2, h = it.h + pad * 2;
    let best = -1, score = Infinity;
    free.forEach((f, i) => { const s = Math.min(f.w - w, f.h - h); if (f.w >= w && f.h >= h && s < score) { best = i; score = s; } });
    if (best < 0) { left.push(it); continue; }
    const f = free.splice(best, 1)[0], wide = f.w - w > f.h - h;
    put.push({ name: it.name, x: f.x + pad, y: f.y + pad });
    free.push({ x: f.x + w, y: f.y, w: f.w - w, h: wide ? f.h : h }, { x: f.x, y: f.y + h, w: wide ? w : f.w, h: f.h - h });
  }
  return { put, left };
}
function pack(items, max = 4096, pad = 4) {
  const LIMIT = 16384, size = i => Math.max(i.w, i.h) + pad * 2, over = items.find(i => size(i) > LIMIT);
  if (over) throw new Error(`이미지 '${over.name}'이(가) 너무 큽니다. 한 변을 ${LIMIT - pad * 2}px 이하로 줄여 주세요`);
  let rest = items.filter(i => size(i) <= max).sort((a, b) => Math.max(b.w, b.h) - Math.max(a.w, a.h));
  const pages = [], pos = {};
  for (const i of items) if (size(i) > max) { pos[i.name] = { page: pages.length, x: pad, y: pad }; pages.push({ w: i.w + pad * 2, h: i.h + pad * 2 }); }
  while (rest.length) {
    let w = 64, h = 64, r = fill(rest, w, h, pad);
    while (r.left.length && (w < max || h < max)) { if (w <= h) w *= 2; else h *= 2; r = fill(rest, w, h, pad); }
    for (const p of r.put) pos[p.name] = { page: pages.length, x: p.x, y: p.y };
    pages.push({ w, h });
    rest = r.left;
  }
  return { pages, pos };
}

return { distSeg, inPoly, triangulate, joined, locate, cutLine, traceOutline, outlineMesh, gridMesh, setWeight, normalize, neighbors, bind, pack };
});
