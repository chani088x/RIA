/* Node용 그림 다루기: PNG 읽고 쓰기, 크기 바꾸기, 캐릭터 그리기. 브라우저 없이 runtime.js의 Renderer와 같은 그림을 낸다. */
'use strict';
const zlib = require('node:zlib');
const { SIGN, chunk, chunks, be, join } = require('./encode.js');
const { attachment, worldVerts, drawOrder, apply, QUAD } = require('./runtime.js');

// ── PNG ── 돌려주는 rgba는 알파를 곱하지 않은 값
function decodePng(file) {
  const list = chunks(file), h0 = list[0].data, v = new DataView(h0.buffer, h0.byteOffset), w = v.getUint32(0), h = v.getUint32(4), [depth, type, , , lace] = h0.subarray(8);
  const n = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type], get = t => list.find(c => c.type === t)?.data, pal = get('PLTE'), clear = get('tRNS');
  if (!n || !w || !h) throw new Error('잘못된 PNG입니다');
  const raw = zlib.inflateSync(join(list.filter(c => c.type === 'IDAT').map(c => c.data))), rgba = new Uint8ClampedArray(w * h * 4), step = Math.max(1, n * depth >> 3);
  let p = 0;
  const pass = (x0, y0, dx, dy) => {
    const pw = Math.ceil((w - x0) / dx), ph = Math.ceil((h - y0) / dy), row = Math.ceil(pw * n * depth / 8);
    if (pw <= 0 || ph <= 0) return;
    let up = new Uint8Array(row);
    for (let y = 0; y < ph; y++) {
      const f = raw[p++], cur = raw.subarray(p, p += row);
      if (f === 1) for (let i = step; i < row; i++) cur[i] += cur[i - step];
      else if (f === 2) for (let i = 0; i < row; i++) cur[i] += up[i];
      else if (f === 3) for (let i = 0; i < row; i++) cur[i] += (i < step ? 0 : cur[i - step]) + up[i] >> 1;
      else if (f === 4) for (let i = 0; i < row; i++) {
        const a = i < step ? 0 : cur[i - step], b = up[i], c = i < step ? 0 : up[i - step], q = a + b - c, da = Math.abs(q - a), db = Math.abs(q - b), dc = Math.abs(q - c);
        cur[i] += da <= db && da <= dc ? a : db <= dc ? b : c;
      }
      up = cur;
      let o = ((y0 + y * dy) * w + x0) * 4;
      if (type === 6 && depth === 8 && dx === 1) { rgba.set(cur, o); continue; }
      const at = depth === 8 ? i => cur[i] : depth === 16 ? i => cur[i * 2] : i => cur[i * depth >> 3] >> 8 - depth - i * depth % 8 & (1 << depth) - 1, full = depth < 8 ? 255 / ((1 << depth) - 1) : 1;
      const same = (i, k) => clear && (depth === 16 ? cur[i * 2] << 8 | cur[i * 2 + 1] : at(i)) === (clear[k * 2] << 8 | clear[k * 2 + 1]); // 투명으로 정한 색
      for (let x = 0; x < pw; x++, o += dx * 4) {
        const i = x * n;
        if (type === 3) { const c = at(i); rgba[o] = pal[c * 3]; rgba[o + 1] = pal[c * 3 + 1]; rgba[o + 2] = pal[c * 3 + 2]; rgba[o + 3] = clear?.[c] ?? 255; }
        else if (n < 3) { rgba[o] = rgba[o + 1] = rgba[o + 2] = at(i) * full; rgba[o + 3] = n === 2 ? at(i + 1) : same(i, 0) ? 0 : 255; }
        else { for (let k = 0; k < 3; k++) rgba[o + k] = at(i + k); rgba[o + 3] = n === 4 ? at(i + 3) : same(i, 0) && same(i + 1, 1) && same(i + 2, 2) ? 0 : 255; }
      }
    }
  };
  if (lace) for (const a of [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]]) pass(...a); else pass(0, 0, 1, 1);
  return { w, h, rgba };
}
function encodePng({ w, h, rgba }) {
  const row = w * 4, raw = Buffer.allocUnsafe((row + 1) * h);
  for (let y = 0, p = 0; y < h; y++) {
    const at = y * row;
    let left = 0, up = 0; // 왼쪽과 빼는 것과 위와 빼는 것 중 작아지는 쪽을 고른다. 몇 픽셀만 보고 정한다.
    for (let i = at + 4, end = at + row; i < end; i += 52) { left += Math.abs(rgba[i] - rgba[i - 4]); up += Math.abs(rgba[i] - (y ? rgba[i - row] : 0)); }
    if (left < up) { raw[p++] = 1; for (let i = 0; i < row; i++) raw[p++] = rgba[at + i] - (i < 4 ? 0 : rgba[at + i - 4]); }
    else { raw[p++] = 2; for (let i = 0; i < row; i++) raw[p++] = rgba[at + i] - (y ? rgba[at + i - row] : 0); }
  }
  return Buffer.from(join([SIGN, chunk('IHDR', join([be(w, 4), be(h, 4), Uint8Array.of(8, 6, 0, 0, 0)])), chunk('IDAT', zlib.deflateSync(raw, { level: 5 })), chunk('IEND', new Uint8Array())]));
}

// ── 알파를 곱한 그림 {w, h, px} ──
function premultiply({ w, h, rgba }) {
  const px = new Uint8ClampedArray(rgba.length);
  for (let i = 0; i < px.length; i += 4) { const a = rgba[i + 3]; if (!a) continue; px[i] = rgba[i] * a / 255; px[i + 1] = rgba[i + 1] * a / 255; px[i + 2] = rgba[i + 2] * a / 255; px[i + 3] = a; }
  return { w, h, px };
}
function straight({ w, h, px }) {
  const rgba = new Uint8ClampedArray(px.length);
  for (let i = 0; i < px.length; i += 4) { const a = px[i + 3]; if (a <= 0) continue; const k = 255 / a; rgba[i] = px[i] * k; rgba[i + 1] = px[i + 1] * k; rgba[i + 2] = px[i + 2] * k; rgba[i + 3] = a; }
  return { w, h, rgba };
}
// 줄일 때 덮이는 픽셀들을 넓이만큼 섞는다. 크기가 소수여도 된다(끝 픽셀은 덜 칠해진다).
function shrink(src, dw, dh) {
  const w = Math.ceil(dw), h = Math.ceil(dh), mid = new Float32Array(w * src.h * 4), out = new Uint8ClampedArray(w * h * 4);
  const run = (n, size, from) => Array.from({ length: n }, (_, i) => { const a = i * from / size, b = Math.min(from, (i + 1) * from / size), list = []; for (let j = Math.floor(a); j < b - 1e-9; j++) list.push(j, (Math.min(b, j + 1) - Math.max(a, j)) * size / from); return list; });
  const X = run(w, dw, src.w), Y = run(h, dh, src.h);
  for (let y = 0; y < src.h; y++) for (let x = 0; x < w; x++) { const l = X[x], o = (y * w + x) * 4; for (let j = 0; j < l.length; j += 2) { const i = (y * src.w + l[j]) * 4, k = l[j + 1]; for (let c = 0; c < 4; c++) mid[o + c] += src.px[i + c] * k; } }
  for (let y = 0; y < h; y++) { const l = Y[y]; for (let x = 0; x < w; x++) { const o = (y * w + x) * 4; for (let c = 0; c < 4; c++) { let s = 0; for (let j = 0; j < l.length; j += 2) s += mid[(l[j] * w + x) * 4 + c] * l[j + 1]; out[o + c] = s; } } }
  return { w, h, px: out };
}
function halve({ w, h, px }) {
  const W = Math.max(1, w >> 1), H = Math.max(1, h >> 1), out = new Uint8ClampedArray(W * H * 4), dx = w > 1 ? 4 : 0, dy = h > 1 ? w * 4 : 0;
  for (let y = 0, o = 0; y < H; y++) for (let x = 0; x < W; x++, o += 4) { const i = (y * 2 * w + x * 2) * 4; for (let c = 0; c < 4; c++) out[o + c] = (px[i + c] + px[i + dx + c] + px[i + dy + c] + px[i + dx + dy + c]) / 4; }
  return { w: W, h: H, px: out };
}

// ── 합성 ── 바탕 d와 그림 s는 0~255, 알파를 곱한 값. Renderer.draw의 blendFunc와 같은 식.
const MIX = {
  normal: (d, s, a) => s + d * (1 - a), add: (d, s) => d + s, multiply: (d, s, a) => d * s / 255 + d * (1 - a), screen: (d, s) => s + d * (1 - s / 255),
  overlay: (d, s, a) => 2 * d * Math.min(1, s / 255 + .5 * (1 - a)),
};

// load(이름)은 {w, h, rgba}를 돌려준다. 풀어 놓은 그림은 필요한 크기로 줄여서 갖고 있는다.
class Raster {
  constructor(load) { this.load = load; this.cache = {}; }
  begin(w, h, bg = [0, 0, 0, 0]) {
    this.w = w; this.h = h; this.mask = null;
    this.px = new Float32Array(w * h * 4);
    if (bg[3]) for (let i = 0; i < this.px.length; i++) this.px[i] = bg[i & 3] * (i % 4 < 3 ? bg[3] : 1) * 255;
  }
  texture(name, level) {
    let t = this.cache[name];
    if (!t || t.from > level) {
      let im = premultiply(this.load(name)), n = 0;
      while (n < level && im.w > 1 && im.h > 1) { im = halve(im); n++; }
      t = this.cache[name] = { from: level, levels: [im] };
    }
    while (t.levels.length <= level - t.from) t.levels.push(halve(t.levels.at(-1)));
    return t.levels[level - t.from];
  }
  // 삼각형들을 칠한다. 이웃한 삼각형이 같은 변을 같은 식으로 계산해서 틈도 겹침도 없다. hit(픽셀 번호, u, v)
  fill(xy, uv, tris, hit) {
    const { w, h } = this, E = [0, 0, 0].map(() => ({}));
    for (let t = 0; t < tris.length; t += 3) {
      const ids = [tris[t], tris[t + 1], tris[t + 2]], X = ids.map(i => xy[i * 2]), Y = ids.map(i => xy[i * 2 + 1]);
      const area = (X[1] - X[0]) * (Y[2] - Y[0]) - (Y[1] - Y[0]) * (X[2] - X[0]);
      if (!area) continue;
      const x0 = Math.max(0, Math.ceil(Math.min(...X) - .5)), x1 = Math.min(w - 1, Math.floor(Math.max(...X) - .5)), y0 = Math.max(0, Math.ceil(Math.min(...Y) - .5)), y1 = Math.min(h - 1, Math.floor(Math.max(...Y) - .5));
      if (x0 > x1 || y0 > y1) continue;
      for (let k = 0; k < 3; k++) { // 변 k는 꼭짓점 k의 맞은편
        let a = (k + 1) % 3, b = (k + 2) % 3, flip = area < 0;
        if (ids[a] > ids[b]) { [a, b] = [b, a]; flip = !flip; }
        Object.assign(E[k], { x: X[a], y: Y[a], dx: -(Y[b] - Y[a]), dy: X[b] - X[a], flip });
      }
      const [P, Q, S] = E, U = ids.map(i => uv[i * 2]), V = ids.map(i => uv[i * 2 + 1]), k = 1 / Math.abs(area);
      for (let y = y0; y <= y1; y++) {
        const cy = y + .5, rp = P.dy * (cy - P.y), rq = Q.dy * (cy - Q.y), rs = S.dy * (cy - S.y);
        for (let x = x0; x <= x1; x++) {
          const cx = x + .5, p = P.dx * (cx - P.x) + rp, q = Q.dx * (cx - Q.x) + rq, s = S.dx * (cx - S.x) + rs;
          if (P.flip ? p >= 0 : p < 0) continue;
          if (Q.flip ? q >= 0 : q < 0) continue;
          if (S.flip ? s >= 0 : s < 0) continue;
          const a = Math.abs(p) * k, b = Math.abs(q) * k, c = 1 - a - b;
          hit(y * w + x, U[0] * a + U[1] * b + U[2] * c, V[0] * a + V[1] * b + V[2] * c);
        }
      }
    }
  }
  draw(name, xy, uv, tris, color, blend, size) {
    let near = 0, far = 0; // 화면 픽셀 하나에 그림 픽셀이 몇 개 들어가는지 보고 줄인 그림을 고른다
    for (let i = 0; i < tris.length; i += 3) {
      const [a, b, c] = [tris[i] * 2, tris[i + 1] * 2, tris[i + 2] * 2], area = v => Math.abs((v[b] - v[a]) * (v[c + 1] - v[a + 1]) - (v[b + 1] - v[a + 1]) * (v[c] - v[a]));
      far += area(uv) * size.w * size.h; near += area(xy);
    }
    if (!near || !far) return;
    const { w, h, px } = this.texture(name, Math.max(0, Math.round(Math.log2(Math.sqrt(far / near)) - .2))), to = this.px, mask = this.mask, mix = MIX[blend] || MIX.normal, alpha = blend !== 'overlay';
    const [r, g, b, a] = [color[0] * color[3], color[1] * color[3], color[2] * color[3], color[3]];
    this.fill(xy, uv, tris, (i, u, v) => {
      if (mask && !mask[i]) return;
      const x = Math.min(w - 1, Math.max(0, u * w - .5)), y = Math.min(h - 1, Math.max(0, v * h - .5)), xi = x | 0, yi = y | 0, fx = x - xi, fy = y - yi;
      const p = (yi * w + xi) * 4, q = p + (xi < w - 1 ? 4 : 0), n = yi < h - 1 ? w * 4 : 0, A = (1 - fx) * (1 - fy), B = fx * (1 - fy), C = (1 - fx) * fy, D = fx * fy;
      const at = c => px[p + c] * A + px[q + c] * B + px[p + n + c] * C + px[q + n + c] * D, sa = at(3) * a, o = i * 4;
      if (!sa) return;
      to[o] = Math.min(255, mix(to[o], at(0) * r, sa / 255)); to[o + 1] = Math.min(255, mix(to[o + 1], at(1) * g, sa / 255)); to[o + 2] = Math.min(255, mix(to[o + 2], at(2) * b, sa / 255));
      if (alpha) to[o + 3] = Math.min(255, mix(to[o + 3], sa, sa / 255));
    });
  }
  // view: 월드 → 화면 픽셀 행렬
  player(p, view) {
    const { data, pose, setup, world, skin } = p, put = v => { for (let i = 0; i < v.length; i += 2) [v[i], v[i + 1]] = apply(view, v[i], v[i + 1]); return v; };
    let until = null;
    for (const slot of drawOrder(data, pose)) {
      const s = pose.slots[slot.name], att = attachment(data, skin, slot.name, s.att), verts = () => put(worldVerts(data, setup, world, slot, att, pose.deform[slot.name]));
      if (att?.clip) { const m = new Uint8Array(this.w * this.h); this.fill(verts(), att.uvs, att.tris, i => { m[i] = 1; }); this.mask = m; until = att.end; }
      else if (att?.image && s.color[3] > 0) this.draw(att.image, verts(), att.uvs || QUAD.uvs, att.tris || QUAD.tris, s.color, slot.blend, data.images[att.image]);
      if (until === slot.name) { this.mask = null; until = null; }
    }
    this.mask = null;
  }
  // 선. 좌표는 화면 픽셀, 색은 0~255
  line(x0, y0, x1, y1, width, [r, g, b, a = 1]) {
    const d = Math.hypot(x1 - x0, y1 - y0) || 1e-6, ux = (x1 - x0) / d, uy = (y1 - y0) / d, R = width / 2 + 1;
    for (let y = Math.max(0, Math.floor(Math.min(y0, y1) - R)); y <= Math.min(this.h - 1, Math.max(y0, y1) + R); y++) for (let x = Math.max(0, Math.floor(Math.min(x0, x1) - R)); x <= Math.min(this.w - 1, Math.max(x0, x1) + R); x++) {
      const px = x + .5 - x0, py = y + .5 - y0, t = Math.max(0, Math.min(d, px * ux + py * uy)), k = Math.min(1, width / 2 + .5 - Math.hypot(px - ux * t, py - uy * t)) * a;
      if (k <= 0) continue;
      const o = (y * this.w + x) * 4;
      [r, g, b, 255].forEach((c, i) => { this.px[o + i] = c * k + this.px[o + i] * (1 - k); });
    }
  }
  // 숫자와 빼기표만 쓸 수 있는 작은 글자
  digits(text, x, y, size, color) {
    for (const ch of String(text)) {
      const rows = DIGITS['0123456789-'.indexOf(ch)];
      for (let j = 0; j < 5; j++) for (let i = 0; i < 3; i++) if (rows[j] >> 2 - i & 1) for (let q = 0; q < size; q++) for (let p = 0; p < size; p++) {
        const X = Math.round(x) + i * size + p, Y = Math.round(y) + j * size + q;
        if (X >= 0 && Y >= 0 && X < this.w && Y < this.h) this.px.set([...color, 255], (Y * this.w + X) * 4);
      }
      x += size * 4;
    }
  }
  image() { return straight(this); }
}
const DIGITS = [[7, 5, 5, 5, 7], [2, 6, 2, 2, 7], [7, 1, 7, 4, 7], [7, 1, 7, 1, 7], [5, 5, 7, 1, 1], [7, 4, 7, 1, 7], [7, 4, 7, 5, 7], [7, 1, 2, 2, 2], [7, 5, 7, 5, 7], [7, 5, 7, 1, 7], [0, 0, 7, 0, 0]];

module.exports = { decodePng, encodePng, premultiply, straight, shrink, halve, MIX, Raster };
