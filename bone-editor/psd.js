/* PSD와 PSB 읽기. 8비트 RGB, 픽셀이 있는 레이어만. */
(function (root, make) {
  if (typeof module === 'object') module.exports = make(); else root.Psd = make();
})(this, function () {
'use strict';

// 결과: {w, h, count, list, layers}. layers는 아래 레이어부터 {name, left, top, w, h, rgba, opacity, blend, hidden, groups, at, psd}를 하나씩 풀어 주는 반복자다.
// list는 풀지 않고도 아는 것만 모은 목록. at은 그림 가운데의 월드 위치, psd는 다시 넣을 때 같은 레이어를 찾는 {id, path}.
// 큰 그림은 픽셀이 수 GB라서 한꺼번에 풀지 않는다. groups는 들어 있는 폴더 이름들(바깥부터). 이름은 겹치지 않게 바꿔서 준다.
// 빈 레이어는 빼고, 레이어와 폴더의 마스크는 알파에, 폴더의 불투명도는 레이어에 적용하고, 클리핑된 레이어는 아래 레이어에 합친다.
const soft = (b, s) => s <= .5 ? b - (1 - 2 * s) * b * (1 - b) : b + (2 * s - 1) * ((b <= .25 ? ((16 * b - 12) * b + 4) * b : Math.sqrt(b)) - b);
const over = (b, s) => b < 128 ? 2 * b * s / 255 : 255 - 2 * (255 - b) * (255 - s) / 255;
const BLEND = {
  'mul ': (b, s) => b * s / 255, scrn: (b, s) => 255 - (255 - b) * (255 - s) / 255, lddg: (b, s) => b + s, over, hLit: (b, s) => over(s, b),
  sLit: (b, s) => soft(b / 255, s / 255) * 255, 'div ': (b, s) => s >= 255 ? 255 : b * 255 / (255 - s), idiv: (b, s) => s <= 0 ? 0 : 255 - (255 - b) * 255 / s,
  lbrn: (b, s) => b + s - 255, dark: Math.min, lite: Math.max, diff: (b, s) => Math.abs(b - s),
};
function mergeInto(base, l) {
  const mix = BLEND[l.blend] || ((b, s) => s), dx = base.left - l.left, dy = base.top - l.top;
  for (let i = 0; i < base.w * base.h; i++) {
    const x = i % base.w + dx, y = Math.floor(i / base.w) + dy;
    if (x < 0 || y < 0 || x >= l.w || y >= l.h) continue;
    const j = (y * l.w + x) * 4, a = l.rgba[j + 3] / 255 * l.opacity;
    for (let k = 0; k < 3; k++) base.rgba[i * 4 + k] += (Math.max(0, Math.min(255, mix(base.rgba[i * 4 + k], l.rgba[j + k]))) - base.rgba[i * 4 + k]) * a;
  }
}
function parse(buffer) {
  const v = new DataView(buffer), bytes = new Uint8Array(buffer);
  let p = 0;
  const u8 = () => v.getUint8(p++), u16 = () => (p += 2, v.getUint16(p - 2)), i16 = () => (p += 2, v.getInt16(p - 2));
  const u32 = () => (p += 4, v.getUint32(p - 4)), i32 = () => (p += 4, v.getInt32(p - 4));
  const str = n => String.fromCharCode(...bytes.subarray(p, p += n));
  const skip = n => { p += n; };
  if (buffer.byteLength < 30 || str(4) !== '8BPS') throw new Error('PSD 파일이 아닙니다');
  const big = u16() === 2, size = () => big ? u32() * 2 ** 32 + u32() : u32(); // PSB는 길이를 8바이트로 적는다
  skip(8);
  const H = u32(), W = u32(), depth = u16(), mode = u16();
  if (depth !== 8 || mode !== 3) throw new Error('8비트 RGB PSD만 읽을 수 있습니다. 그림 프로그램에서 색상 모드를 바꿔 저장해 주세요');
  skip(u32()); skip(u32()); // 색상표, 이미지 리소스
  if (!size() || !size()) throw new Error('레이어가 없는 PSD입니다');

  const list = Array.from({ length: Math.abs(i16()) }, () => {
    const box = () => { const [top, left, bottom, right] = [i32(), i32(), i32(), i32()]; return { top, left, w: right - left, h: bottom - top }; };
    const l = { ...box(), name: '', section: 0, mask: null };
    l.channels = Array.from({ length: u16() }, () => ({ id: i16(), size: size() }));
    skip(4);
    l.blend = str(4); l.opacity = u8() / 255; l.clipped = u8() === 1; l.hidden = !!(u8() & 2);
    skip(1);
    const end = u32() + p;
    const maskEnd = u32() + p;
    if (maskEnd > p) { l.mask = { ...box(), outside: u8() }; l.mask.off = !!(u8() & 2); }
    p = maskEnd;
    skip(u32());
    const at = p, n = u8();
    l.name = new TextDecoder().decode(bytes.subarray(p, p + n));
    p = at + Math.ceil((n + 1) / 4) * 4;
    while (p + 12 <= end) {
      skip(4);
      const key = str(4), next = (big && /^(LMsk|Lr16|Lr32|Layr|Mt16|Mt32|Mtrn|Alph|FMsk|lnk2|FEid|FXid|PxSD)$/.test(key) ? size() : u32()) + p;
      if (key === 'luni') l.name = Array.from({ length: u32() }, () => String.fromCharCode(u16())).join('').replace(/\0+$/, '');
      else if (key === 'lsct' || key === 'lsdk') l.section = u32();
      else if (key === 'lyid') l.id = u32(); // 이름을 바꾸거나 순서를 옮겨도 그대로인 레이어 번호
      else if (key === 'iOpa') l.opacity *= u8() / 255; // 칠 불투명도
      p = next + (next - at & 1 && bytes[next] === 0 ? 1 : 0); // 홀수 길이 뒤에 채움 바이트를 넣는 프로그램이 있다
    }
    p = end;
    return l;
  });

  const plane = (at, end, w, h) => {
    p = at;
    const out = new Uint8Array(w * h), total = out.length, kind = u16();
    if (kind > 1) throw new Error('ZIP으로 압축된 PSD입니다. 그림 프로그램에서 8비트 PSD로 다시 저장해 주세요');
    if (!kind) { out.set(bytes.subarray(p, p + w * h)); return out; }
    skip(h * (big ? 4 : 2)); // 줄마다의 길이. 풀면서 w개가 차면 다음 줄이므로 필요 없다
    for (let i = 0, q = p; i < total && q < end;) {
      let n = bytes[q++];
      if (n < 128) for (n++; n--;) out[i++] = bytes[q++];
      else if (n > 128) for (const c = bytes[q++], to = i + 257 - n; i < to;) out[i++] = c;
    }
    return out;
  };
  for (const l of list) {
    l.data = {};
    for (const { id, size } of l.channels) {
      const end = p + size, box = id < -1 ? l.mask : l;
      if (id >= -2 && box?.w > 0 && box.h > 0 && size > 2) l.data[id] = [p, end, box.w, box.h];
      p = end;
    }
  }

  const open = [];
  for (const l of [...list].reverse()) { // 폴더는 위쪽 레이어가 시작, section 3이 끝이다
    if (l.section === 1 || l.section === 2) open.push(l);
    else if (l.section === 3) open.pop();
    else {
      l.hidden ||= open.some(g => g.hidden);
      l.groups = open.map(g => g.name.trim());
      l.opacity *= open.reduce((n, g) => n * g.opacity, 1);
      l.masks = [l, ...open].filter(o => o.data[-2] && !o.mask.off);
    }
  }
  const usable = l => !l.section && l.w > 0 && l.h > 0 && l.data[0];
  // '선화'처럼 폴더마다 있는 이름은 앞에 폴더 이름을 붙여 구별한다
  const named = list.filter(l => usable(l) && !l.clipped), taken = new Set();
  for (const l of named) l.name = l.name.replace(/^[@_]+/, '').trim() || '레이어';
  const plain = named.map(l => l.name);
  for (const l of named) {
    l.psd = { ...(l.id && { id: l.id }), path: [...l.groups, l.name] };
    l.at = [l.left + l.w / 2 - W / 2, H - l.top - l.h / 2]; // 캔버스의 아래 가운데가 (0, 0), 위가 +
    const base = plain.filter(n => n === l.name).length > 1 && l.groups.length ? `${l.groups.at(-1)} ${l.name}`.trim() : l.name;
    l.name = base;
    for (let i = 2; taken.has(l.name); i++) l.name = `${base}-${i}`;
    taken.add(l.name);
  }
  function* layers() {
    let base = null;
    for (const l of list) {
      const clipTo = l.clipped && !l.section ? base : null; // 폴더에 클리핑된 레이어는 합칠 수 없어 따로 둔다
      if (!clipTo) { if (base?.out) { yield base.out; base.out = null; } base = l.section ? null : l; }
      if (!usable(l) || clipTo && (!clipTo.out || l.hidden && !clipTo.hidden)) continue;
      const { name, left, top, w, h, opacity, blend, hidden, groups, at, psd } = l, [r, g, b, al] = [0, 1, 2, -1].map(id => l.data[id] && plane(...l.data[id]));
      const rgba = new Uint8ClampedArray(w * h * 4);
      for (let i = 0, j = 0; j < rgba.length; i++, j += 4) { rgba[j] = r[i]; rgba[j + 1] = (g || r)[i]; rgba[j + 2] = (b || r)[i]; rgba[j + 3] = al ? al[i] : 255; }
      for (const { mask, data } of l.masks) {
        const mk = plane(...data[-2]);
        for (let y = 0, j = 3; y < h; y++) for (let x = 0; x < w; x++, j += 4) {
          const mx = x + left - mask.left, my = y + top - mask.top;
          rgba[j] = rgba[j] * (mx >= 0 && my >= 0 && mx < mask.w && my < mask.h ? mk[my * mask.w + mx] : mask.outside) / 255;
        }
      }
      const out = { name, left, top, w, h, rgba, opacity, blend, hidden, groups, at, psd };
      if (clipTo) mergeInto(clipTo.out, out); else l.out = out;
    }
    if (base?.out) yield base.out;
  }
  return { w: W, h: H, count: named.length, list: named.map(({ name, w, h, at, psd }) => ({ name, w, h, at, psd })), layers: layers() };
}
return { parse };
});
