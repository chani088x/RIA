// 부위끼리 어디서 얼마나 맞닿는지 잰다. 본 심기(tree.js)와 움직임 검사(check.js)가 같이 쓴다.
'use strict';

// list: 뒤에서 앞으로 그리는 순서의 부위들. q.each(f)는 불투명한 점마다 f(x, y)를 부른다. 좌표는 뼈대 도구와 같다(아래 가운데가 (0, 0), y는 위쪽)
function touch(list, [W, H]) {
  const g = Math.max(W, H) / 300, nx = Math.ceil(W / g) + 4, ny = Math.ceil(H / g) + 4, spot = c => [(c % nx - 1.5) * g - W / 2, (Math.floor(c / nx) - 1.5) * g];
  const cell = (x, y) => Math.max(1, Math.min(nx - 2, Math.floor((x + W / 2) / g) + 2)) + nx * Math.max(1, Math.min(ny - 2, Math.floor(y / g) + 2));
  const mask = list.map(q => { const m = new Uint8Array(nx * ny); q.each((x, y) => { m[cell(x, y)] = 1; }); return m; }), size = mask.map(m => m.reduce((n, v) => n + v, 0));
  const wide = mask.map(m => { const o = m.slice(); m.forEach((v, c) => { if (v) for (const d of [1, -1, nx, -nx]) o[c + d] = 1; }); return o; }); // 한 칸 부풀린다: 나란히 닿은 것도 잡는다
  const n = new Map(), id = (a, b) => a < b ? a * list.length + b : b * list.length + a;
  // 칸마다 겹친 부위 중 앞뒤로 바로 이웃한 둘만 맞닿은 것으로 친다: 머리핀은 머리카락에 닿고, 그 밑에 가려진 얼굴에는 닿지 않는다
  for (let c = 0; c < nx * ny; c++) { let last = -1; for (let i = 0; i < list.length; i++) if (wide[i][c]) { if (last >= 0) n.set(id(last, i), (n.get(id(last, i)) || 0) + 1); last = i; } }
  const spots = m => { const out = []; m.forEach((v, c) => { if (v) out.push(spot(c)); }); return out; };
  return {
    g, size, much: (a, b) => n.get(id(a, b)) || 0, cells: i => spots(mask[i]), shared: (a, b) => spots(wide[a].map((v, c) => v & wide[b][c])), // shared: 둘이 함께 있는 자리
    // i에서 가장 가까운 부위(ok(j)인 것)와 거기까지의 거리
    nearest(i, ok) { let edge = []; const seen = wide[i].slice(); wide[i].forEach((v, c) => { if (v) edge.push(c); });
      for (let far = 1; edge.length; far++) { const next = []; for (const c of edge) { for (let j = list.length; j--;) if (mask[j][c] && ok(j)) return [j, far * g]; const x = c % nx, y = Math.floor(c / nx); for (const [d, on] of [[1, x < nx - 1], [-1, x], [nx, y < ny - 1], [-nx, y]]) if (on && !seen[c + d]) { seen[c + d] = 1; next.push(c + d); } } edge = next; }
      return null; },
    // i의 안쪽을 from에서부터 걸어가며 k마디로 나눈 점들. 말린 꼬리도 모양을 따라간다
    walk(i, from, k) { const m = mask[i], all = [], far = new Float64Array(nx * ny).fill(-1); let start = -1, best = Infinity; m.forEach((v, c) => { if (v) { all.push(c); const [x, y] = spot(c), d = (x - from[0]) ** 2 + (y - from[1]) ** 2; if (d < best) { best = d; start = c; } } });
      const line = [start]; far[start] = 0; for (const c of line) for (const d of [1, -1, nx, -nx, nx + 1, nx - 1, 1 - nx, -nx - 1]) if (wide[i][c + d] && far[c + d] < 0) { far[c + d] = far[c] + 1; line.push(c + d); }
      if (all.filter(c => far[c] >= 0).length < .6 * all.length) for (const c of all) { const [x, y] = spot(c); far[c] = Math.hypot(x - from[0], y - from[1]) / g; } // 가는 줄처럼 끊겨 있으면 곧은 거리로 잰다
      const on = all.filter(c => far[c] >= 0), long = on.reduce((v, c) => Math.max(v, far[c]), 1), count = typeof k === 'function' ? k(long * g, all.length * g / long) : k; // k(길이, 평균 너비)
      return [from, ...Array.from({ length: count }, (_, j) => { const at = long * (j + 1) / count, near = on.filter(c => Math.abs(far[c] - at) <= Math.max(1, .06 * long)), band = (near.length ? near : on).map(spot); return [0, 1].map(a => band.reduce((s, v) => s + v[a], 0) / band.length); })]; },
  };
}

// 점이 든(없으면 가장 가까운) 삼각형의 꼭짓점 번호와 그 안에서의 몫. verts: [x0, y0, x1, y1, …]
function pin(verts, tris, [x, y]) {
  let best; for (let i = 0; i < tris.length; i += 3) {
    const ids = [tris[i], tris[i + 1], tris[i + 2]], [p, q, r] = ids.map(k => [verts[k * 2], verts[k * 2 + 1]]), d = (q[0] - p[0]) * (r[1] - p[1]) - (r[0] - p[0]) * (q[1] - p[1]); if (Math.abs(d) < 1e-6) continue;
    const u = ((x - p[0]) * (r[1] - p[1]) - (r[0] - p[0]) * (y - p[1])) / d, v = ((q[0] - p[0]) * (y - p[1]) - (x - p[0]) * (q[1] - p[1])) / d, w = [1 - u - v, u, v], out = -Math.min(0, ...w); if (!best || out < best.out) best = { out, ids, w }; if (!out) break;
  }
  return best;
}

module.exports = { touch, pin };
