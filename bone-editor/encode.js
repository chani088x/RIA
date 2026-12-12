/* 움직이는 그림과 묶음 파일 쓰기: GIF, APNG, MP4(압축된 H.264를 담기만 한다), ZIP. 브라우저와 Node에서 같이 쓴다. */
(function (root, make) {
  if (typeof module === 'object') module.exports = make(); else root.Encode = make();
})(this, function () {
'use strict';
const join = list => { const out = new Uint8Array(list.reduce((n, b) => n + b.length, 0)); let p = 0; for (const b of list) { out.set(b, p); p += b.length; } return out; };
const be = (n, size) => Uint8Array.from({ length: size }, (_, i) => Math.floor(n / 2 ** (8 * (size - 1 - i))) & 255);
const le = (n, size) => be(n, size).reverse();
const str = s => Uint8Array.from(s, c => c.charCodeAt(0));
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { for (let i = 0; i < 8; i++) n = n & 1 ? n >>> 1 ^ 0xedb88320 : n >>> 1; return n; });
const crc32 = bytes => { let c = ~0; for (let i = 0; i < bytes.length; i++) c = c >>> 8 ^ TABLE[(c ^ bytes[i]) & 255]; return ~c >>> 0; };

// ── PNG 조각과 APNG ──
const SIGN = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10);
const chunk = (type, data) => { const body = join([str(type), data]); return join([be(data.length, 4), body, be(crc32(body), 4)]); };
function chunks(png) {
  const v = new DataView(png.buffer, png.byteOffset, png.length), out = [];
  if (SIGN.some((b, i) => png[i] !== b)) throw new Error('PNG가 아닙니다');
  for (let p = 8; p + 12 <= png.length;) { const n = v.getUint32(p); out.push({ type: String.fromCharCode(...png.subarray(p + 4, p + 8)), data: png.subarray(p + 8, p + 8 + n) }); p += n + 12; }
  return out;
}
// 크기가 같은 PNG 파일들을 dt초 간격으로 끝없이 도는 APNG 하나로 만든다
function apng(pngs, dt) {
  const out = [SIGN], first = chunks(pngs[0]), head = first.find(c => c.type === 'IHDR').data;
  let seq = 0;
  for (const c of first) { if (c.type === 'IDAT') break; out.push(chunk(c.type, c.data)); if (c.type === 'IHDR') out.push(chunk('acTL', join([be(pngs.length, 4), be(0, 4)]))); }
  for (const [i, png] of pngs.entries()) {
    const list = chunks(png);
    if (list[0].data.some((b, j) => b !== head[j])) throw new Error('장면마다 PNG 형식이 달라서 APNG로 묶지 못했습니다');
    out.push(chunk('fcTL', join([be(seq++, 4), head.subarray(0, 8), be(0, 8), be(Math.round(dt * 30000), 2), be(30000, 2), Uint8Array.of(0, 0)])));
    for (const c of list) if (c.type === 'IDAT') out.push(i ? chunk('fdAT', join([be(seq++, 4), c.data])) : chunk('IDAT', c.data));
  }
  return join([...out, chunk('IEND', new Uint8Array())]);
}

// ── ZIP ── PNG는 이미 압축돼 있으므로 그대로 담는다
function zip(files) {
  const out = [], list = [];
  let at = 0;
  for (const { name, data } of files) {
    const n = new TextEncoder().encode(name), info = join([le(20, 2), le(0x800, 2), le(0, 2), le(0, 2), le(0x21, 2), le(crc32(data), 4), le(data.length, 4), le(data.length, 4), le(n.length, 2), le(0, 2)]);
    const head = join([str('PK\x03\x04'), info, n]);
    out.push(head, data);
    list.push(join([str('PK\x01\x02'), le(20, 2), info, le(0, 2), le(0, 2), le(0, 2), le(0, 4), le(at, 4), n]));
    at += head.length + data.length;
  }
  const dir = join(list);
  return join([...out, dir, str('PK\x05\x06'), le(0, 4), le(files.length, 2), le(files.length, 2), le(dir.length, 4), le(at, 4), le(0, 2)]);
}

// ── GIF ── 먼저 learn으로 장면 몇 개를 보여 색 255개를 고르고, add로 장면을 차례로 넣는다. 화면은 rgba(알파를 곱하지 않은 값).
// opaque면 앞 장면과 달라진 곳만 적어서 파일이 작아진다.
const BAYER = Float32Array.from({ length: 64 }, (_, i) => { let v = 0; for (let b = 0, x = i & 7, y = i >> 3; b < 3; b++) v = v * 4 + ((x >> b & 1) ^ (y >> b & 1)) * 2 + (y >> b & 1); return (v / 64 - .5) * 10; });
class Gif {
  constructor(w, h, opaque) {
    Object.assign(this, { w, h, opaque, hist: new Map(), out: [], last: null, late: 0 });
  }
  learn(px) {
    for (let i = 0; i < px.length; i += 4) {
      if (px[i + 3] < 128) continue;
      const k = px[i] >> 3 << 10 | px[i + 1] >> 3 << 5 | px[i + 2] >> 3, b = this.hist.get(k);
      if (b) { b[0]++; b[1] += px[i]; b[2] += px[i + 1]; b[3] += px[i + 2]; } else this.hist.set(k, [1, px[i], px[i + 1], px[i + 2]]);
    }
  }
  // 색이 가장 넓게 퍼진 묶음을 반복해서 둘로 나눈다
  choose() {
    const colors = [...this.hist.values()].map(([n, r, g, b]) => [r / n, g / n, b / n, n]);
    const box = list => {
      const span = [0, 1, 2].map(k => { const m = list.reduce((s, c) => s + c[k] * c[3], 0) / list.reduce((s, c) => s + c[3], 0); return list.reduce((s, c) => s + (c[k] - m) ** 2 * c[3], 0); }), score = Math.max(...span);
      return { list, axis: span.indexOf(score), score: list.length > 1 ? score : 0 };
    };
    const boxes = [box(colors.length ? colors : [[0, 0, 0, 1]])];
    while (boxes.length < 255) {
      const i = boxes.reduce((m, b, j) => b.score > boxes[m].score ? j : m, 0), { list, axis, score } = boxes[i];
      if (!score) break;
      list.sort((a, b) => a[axis] - b[axis]);
      const half = list.reduce((s, c) => s + c[3], 0) / 2;
      let cut = 0, sum = 0;
      while (cut < list.length - 1 && sum < half) sum += list[cut++][3];
      boxes.splice(i, 1, box(list.slice(0, Math.max(1, cut))), box(list.slice(Math.max(1, cut))));
    }
    this.pal = boxes.map(({ list }) => { const n = list.reduce((s, c) => s + c[3], 0); return [0, 1, 2].map(k => Math.round(list.reduce((s, c) => s + c[k] * c[3], 0) / n)); });
    this.near = new Int16Array(1 << 18).fill(-1);
    const table = new Uint8Array(768);
    this.pal.forEach((c, i) => table.set(c, i * 3));
    this.out.push(str('GIF89a'), le(this.w, 2), le(this.h, 2), Uint8Array.of(0xf7, 255, 0), table, Uint8Array.of(0x21, 255, 11), str('NETSCAPE2.0'), Uint8Array.of(3, 1, 0, 0, 0));
  }
  find(k) {
    const r = (k >> 12) * 4 + 2, g = (k >> 6 & 63) * 4 + 2, b = (k & 63) * 4 + 2;
    let best = 0, m = Infinity;
    for (let i = 0; i < this.pal.length; i++) { const c = this.pal[i], d = (c[0] - r) ** 2 * 2 + (c[1] - g) ** 2 * 4 + (c[2] - b) ** 2; if (d < m) { m = d; best = i; } }
    return this.near[k] = best;
  }
  add(px, dt) {
    if (!this.pal) { if (!this.hist.size) this.learn(px); this.choose(); }
    const { w, h, near, last, opaque } = this, idx = new Uint8Array(w * h), to6 = v => v < 0 ? 0 : v > 255 ? 63 : v >> 2;
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
      const j = i * 4;
      if (px[j + 3] < 128) idx[i] = 255;
      else {
        const at = d => { const k = to6(px[j] + d) << 12 | to6(px[j + 1] + d) << 6 | to6(px[j + 2] + d); return near[k] < 0 ? this.find(k) : near[k]; };
        const c = this.pal[idx[i] = at(0)]; // 꼭 맞는 색이 있는 단색 부분에는 점무늬를 넣지 않는다
        if (Math.abs(c[0] - px[j]) + Math.abs(c[1] - px[j + 1]) + Math.abs(c[2] - px[j + 2]) > 9) idx[i] = at(BAYER[(y & 7) * 8 + (x & 7)]);
      }
      if (!opaque || !last || idx[i] !== last[i]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    if (x1 < 0) x0 = y0 = x1 = y1 = 0;
    const cw = x1 - x0 + 1, ch = y1 - y0 + 1, part = new Uint8Array(cw * ch);
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { const i = (y + y0) * w + x + x0; part[y * cw + x] = opaque && last && last[i] === idx[i] ? 255 : idx[i]; }
    this.last = idx;
    const want = dt * 100 + this.late, cs = Math.max(2, Math.round(want)); // 1/100초 단위라서 남는 시간은 다음 장면에 넘긴다
    this.late = want - cs;
    this.out.push(Uint8Array.of(0x21, 0xf9, 4, (opaque ? 1 : 2) << 2 | 1), le(cs, 2), Uint8Array.of(255, 0, 0x2c), le(x0, 2), le(y0, 2), le(cw, 2), le(ch, 2), Uint8Array.of(0, 8), lzw(part), Uint8Array.of(0));
  }
  end() { return join([...this.out, Uint8Array.of(0x3b)]); }
}
function lzw(idx) {
  const out = new Uint8Array(Math.ceil(idx.length * 1.6) + 64), keys = new Int32Array(8192), vals = new Uint16Array(8192);
  let p = 1, acc = 0, bits = 0, size = 9, next = 258, start = 0;
  const byte = b => { if (p - start > 255) { out[start] = 255; start = p++; } out[p++] = b; };
  const put = c => { acc |= c << bits; bits += size; while (bits >= 8) { byte(acc & 255); acc >>>= 8; bits -= 8; } };
  put(256);
  let cur = idx[0];
  keys.fill(-1);
  for (let i = 1; i < idx.length; i++) {
    const key = cur << 8 | idx[i];
    let s = (key * 40503 >>> 4) & 8191;
    while (keys[s] !== -1 && keys[s] !== key) s = s + 1 & 8191;
    if (keys[s] === key) { cur = vals[s]; continue; }
    put(cur);
    if (next < 4096) { keys[s] = key; vals[s] = next; if (next++ === 1 << size) size++; }
    else { put(256); keys.fill(-1); next = 258; size = 9; }
    cur = idx[i];
  }
  put(cur); put(257);
  if (bits) byte(acc & 255);
  out[start] = p - start - 1;
  return out.subarray(0, p);
}

// ── MP4 ── samples: {data, key}, 모두 길이가 dt초. avcC는 인코더가 준 설정 바이트. full은 밝기를 0~255로 다 썼는지(아니면 16~235). 색 방식은 BT.709.
function mp4({ w, h, dt, samples, avcC, full: wide }) {
  const SCALE = 90000, tick = Math.round(dt * SCALE), total = tick * samples.length;
  const box = (type, ...kids) => { const body = join(kids); return join([be(body.length + 8, 4), str(type), body]); };
  const full = (type, flags, ...kids) => box(type, be(flags, 4), ...kids), z = n => new Uint8Array(n);
  const matrix = join([be(65536, 4), z(12), be(65536, 4), z(12), be(0x40000000, 4)]);
  const ftyp = box('ftyp', str('isom'), be(512, 4), str('isomiso2avc1mp41'));
  const keys = samples.flatMap((s, i) => s.key ? [i + 1] : []);
  const moov = at => box('moov',
    full('mvhd', 0, z(8), be(SCALE, 4), be(total, 4), be(65536, 4), be(256, 2), z(10), matrix, z(24), be(2, 4)),
    box('trak', full('tkhd', 3, z(8), be(1, 4), z(4), be(total, 4), z(16), matrix, be(w * 65536, 4), be(h * 65536, 4)),
      box('mdia', full('mdhd', 0, z(8), be(SCALE, 4), be(total, 4), be(0x55c4, 2), z(2)), full('hdlr', 0, z(4), str('vide'), z(12), str('video\0')),
        box('minf', full('vmhd', 1, z(8)), box('dinf', full('dref', 0, be(1, 4), full('url ', 1))),
          box('stbl',
            full('stsd', 0, be(1, 4), box('avc1', z(6), be(1, 2), z(16), be(w, 2), be(h, 2), be(0x480000, 4), be(0x480000, 4), z(4), be(1, 2), z(32), be(24, 2), be(65535, 2), box('avcC', avcC), box('colr', str('nclx'), be(1, 2), be(13, 2), be(1, 2), Uint8Array.of(wide ? 128 : 0)))),
            full('stts', 0, be(1, 4), be(samples.length, 4), be(tick, 4)), full('stss', 0, be(keys.length, 4), ...keys.map(k => be(k, 4))),
            full('stsc', 0, be(1, 4), be(1, 4), be(samples.length, 4), be(1, 4)), full('stsz', 0, z(4), be(samples.length, 4), ...samples.map(s => be(s.data.length, 4))),
            full('stco', 0, be(1, 4), be(at, 4)))))));
  const head = ftyp.length + moov(0).length + 8, size = samples.reduce((n, s) => n + s.data.length, 8);
  return join([ftyp, moov(head), be(size, 4), str('mdat'), ...samples.map(s => s.data)]);
}

return { crc32, chunk, chunks, join, be, SIGN, apng, zip, Gif, mp4 };
});
