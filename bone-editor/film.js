/* 내보내기: 게임용 파일과 영상(GIF, APNG, MP4, PNG 묶음) */
'use strict';
const blobBytes = async b => new Uint8Array(await b.arrayBuffer());

// 게임용 json과 아틀라스. 폴더를 고를 수 있는 브라우저면 폴더에 바로 쓰고, 아니면 ZIP 하나로 내려받는다.
async function exportGame(scale, note) {
  const dir = window.showDirectoryPicker && await showDirectoryPicker({ mode: 'readwrite', id: 'bone-game' });
  await syncImages();
  const { json, pages } = Core.plan(S.doc, S.fileName, scale), zip = [];
  const put = async (name, blob) => {
    if (!dir) return void zip.push({ name, data: await blobBytes(blob) });
    const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
    await w.write(blob); await w.close();
  };
  for (const [i, p] of pages.entries()) { // 한 장에 수십 MB라서 한 장씩 그린다
    note(`아틀라스 ${pages.length}장 중 ${i + 1}번째`);
    const c = newCanvas(p.w, p.h), x = c.getContext('2d');
    x.imageSmoothingQuality = 'high';
    for (const it of p.put) x.drawImage(cache[it.name].img, it.x, it.y, it.w, it.h);
    await put(p.file, await toBlob(c, '아틀라스'));
  }
  await put(`${S.fileName}.json`, new Blob([json], { type: 'application/json' }));
  if (!dir) download(new Blob([Encode.zip(zip)]), `${S.fileName}.zip`);
  const mb = pages.reduce((n, p) => n + p.w * p.h * 4 / 1e6, 0), large = pages.some(p => Math.max(p.w, p.h) > 4096);
  return `${dir ? `'${dir.name}' 폴더에` : 'ZIP으로'} ${S.fileName}.json과 아틀라스 PNG ${pages.length}장을 내보냈습니다. 게임에서 그래픽 메모리를 약 ${Math.ceil(mb)}MB 씁니다${large ? '. 4096보다 큰 그림이 있어 일부 휴대폰에서는 안 보일 수 있습니다' : ''}`;
}

const MOVIES = { gif: ['GIF', 'gif', 'image/gif'], apng: ['APNG (투명 배경이 깨끗함)', 'png', 'image/png'], mp4: ['MP4', 'mp4', 'video/mp4'], zip: ['PNG 묶음 (ZIP)', 'zip', 'application/zip'] };
async function mp4Encoder(w, h, fps, dt) {
  if (!window.VideoEncoder) throw new Error('이 브라우저는 MP4를 만들 수 없습니다. Chrome이나 Edge를 쓰거나 GIF, APNG로 내보내 주세요');
  const samples = [], base = { width: w, height: h, bitrate: Math.round(clamp(w * h * fps * .2, 1e6, 6e7)), framerate: fps, avc: { format: 'avc' } };
  let avcC, full, broken;
  const enc = new VideoEncoder({ error: e => { broken = e; }, output(chunk, meta) {
    const d = new Uint8Array(chunk.byteLength);
    chunk.copyTo(d);
    samples.push({ data: d, key: chunk.type === 'key' });
    const c = meta?.decoderConfig;
    if (c?.description) { avcC = new Uint8Array(c.description); full = c.colorSpace?.fullRange; }
  } });
  let config;
  // 그래픽카드 인코더는 밝기 범위를 다르게 써서 재생기에 따라 색이 달라 보이므로 소프트웨어 쪽을 먼저 쓴다
  for (const hardwareAcceleration of ['prefer-software', 'no-preference']) for (const codec of ['avc1.640034', 'avc1.640028', 'avc1.4d0034', 'avc1.42003e', 'avc1.42001f']) {
    const c = { ...base, codec, hardwareAcceleration };
    if (!config && (await VideoEncoder.isConfigSupported(c).catch(() => ({}))).supported) config = c;
  }
  if (!config) throw new Error(`이 컴퓨터에서 ${w}×${h} 크기의 MP4를 만들 수 없습니다. 크기를 줄여 주세요`);
  enc.configure(config);
  const check = () => { if (broken) throw new Error(`MP4를 만들다가 멈췄습니다: ${broken.message}`); };
  return {
    async add(canvas, i) {
      check();
      const f = new VideoFrame(canvas, { timestamp: Math.round(i * dt * 1e6), duration: Math.round(dt * 1e6) });
      enc.encode(f, { keyFrame: i % 60 === 0 }); f.close();
      while (enc.encodeQueueSize > 4) { await new Promise(r => setTimeout(r, 2)); check(); }
    },
    async end() { await enc.flush(); check(); enc.close(); return Encode.mp4({ w, h, dt, samples, avcC, full }); },
  };
}
// go()가 false가 되면 그만둔다
async function exportMovie({ kind, name, size, fps, seconds, bg }, note, go) {
  await syncImages();
  const opt = { anim: name, layers: S.layers.filter(n => n !== name), skin: S.skin, fps, seconds }, [x0, y0, x1, y1] = Core.frameBox(S.doc, opt), f = Core.film(S.doc, opt);
  if (kind === 'mp4') bg ||= [1, 1, 1, 1];
  const even = n => Math.max(2, kind === 'mp4' ? Math.round(n / 2) * 2 : Math.round(n)), zoom = size / Math.max(x1 - x0, y1 - y0), w = even((x1 - x0) * zoom), h = even((y1 - y0) * zoom);
  const shots = async function* (what) {
    let i = 0;
    for (const p of f.frames()) {
      if (!go()) throw new DOMException('그만두었습니다', 'AbortError');
      note(`${what} ${f.count}장 중 ${i + 1}번째`);
      yield [paint(p, w, h, (x0 + x1) / 2, (y0 + y1) / 2, zoom, bg), i++];
      await new Promise(r => setTimeout(r));
    }
  };
  let out;
  if (kind === 'gif') {
    const g = new Encode.Gif(w, h, !!bg), px = c => c.getContext('2d').getImageData(0, 0, w, h).data, every = Math.ceil(f.count / 8);
    for await (const [c, i] of shots('색을 고르는 중:')) if (i % every === 0) g.learn(px(c));
    for await (const [c] of shots('만드는 중:')) g.add(px(c), f.dt);
    out = g.end();
  } else if (kind === 'mp4') {
    const e = await mp4Encoder(w, h, 1 / f.dt, f.dt);
    for await (const [c, i] of shots('만드는 중:')) await e.add(c, i);
    out = await e.end();
  } else {
    const pngs = [];
    for await (const [c] of shots('만드는 중:')) pngs.push(await blobBytes(await toBlob(c)));
    out = kind === 'apng' ? Encode.apng(pngs, f.dt) : Encode.zip(pngs.map((data, i) => ({ name: `${name}-${String(i).padStart(4, '0')}.png`, data })));
  }
  const [, ext, type] = MOVIES[kind], file = `${S.fileName}-${name}.${ext}`;
  download(new Blob([out], { type }), file);
  return `${file}을(를) 내려받았습니다. ${w}×${h}, ${f.count}장, ${(f.count * f.dt).toFixed(2)}초`;
}

// ── 내보내기 창 ──
const X = { kind: 'game', scale: 1, size: 720, fps: 30, laps: 1, clear: true, color: '#ffffff', name: null, run: false };
function exportForm(note = '') {
  const movie = X.kind !== 'game', names = namesOf('anim'), set = k => v => { X[k] = v; show(); };
  X.name = names.includes(X.name) ? X.name : names.includes(S.anim) ? S.anim : names[0] ?? null;
  const number = (label, k, lo, hi) => h('label', { className: 'f' }, label, h('input', { type: 'number', value: X[k], min: lo, max: hi, disabled: X.run, onchange() { X[k] = clamp(Math.round(+this.value) || lo, lo, hi); show(); } }));
  const pickOne = (label, k, options) => h('label', { className: 'f wide' }, label, h('select', { disabled: X.run, onchange() { set(k)(this.value); } }, options.map(([v, t]) => h('option', { value: v, selected: String(X[k]) === v }, t))));
  const show = n => { $('#d-export').replaceChildren(...exportForm(n)); };
  const start = guard(async () => {
    X.run = true; show('준비하는 중입니다');
    const say = t => { const el = $('#x-note'); if (el) el.textContent = t; };
    try {
      const [r, g, b] = [1, 3, 5].map(i => parseInt(X.color.slice(i, i + 2), 16) / 255);
      const done = movie ? await exportMovie({ kind: X.kind, name: X.name, size: X.size, fps: X.fps, seconds: duration(S.doc.anims[X.name]) * X.laps || undefined, bg: X.clear ? undefined : [r, g, b, 1] }, say, () => X.run) : await exportGame(+X.scale, say);
      $('#d-export').close(); toast(done);
    } catch (e) { if (e.name !== 'AbortError') say(e.message); else say('그만두었습니다'); } finally { const last = $('#x-note')?.textContent; X.run = false; show(last); }
  });
  return [
    h('h2', {}, '내보내기'),
    h('div', { className: 'grid' }, pickOne('형식', 'kind', [['game', '게임용 (json + 아틀라스 PNG)'], ...Object.entries(MOVIES).map(([k, v]) => [k, v[0]])]),
      !movie && pickOne('그림 크기', 'scale', [['1', '100%'], ['0.75', '75%'], ['0.5', '50%'], ['0.25', '25%']]),
      movie && names.length > 0 && [pickOne('애니메이션', 'name', names.map(n => [n, n])), number('긴 쪽 크기', 'size', 16, 4096), number('초당 장수', 'fps', 1, 60), number('반복', 'laps', 1, 20),
        h('label', { className: 'f' }, '배경', h('input', { type: 'color', value: X.color, disabled: X.run, onchange() { X.color = this.value; X.clear = false; show(); } })),
        X.kind !== 'mp4' && h('label', { className: 'row wide' }, h('input', { type: 'checkbox', checked: X.clear, disabled: X.run, onchange() { set('clear')(this.checked); } }), '투명 배경')]),
    h('p', { className: 'note', id: 'x-note', role: 'status' }, note || (movie ? names.length ? `지금 스킨 '${S.skin === 'default' ? '기본' : S.skin}'${S.layers.length ? `, 겹친 애니메이션 ${S.layers.join(', ')}` : ''}으로 만듭니다. 움직이지 않는 배경이 있으면 그 크기에 맞춥니다.` : '애니메이션이 없습니다. 애니메이션 모드에서 먼저 만들어 주세요.' : 'Unity나 웹 실행기에서 쓰는 파일입니다. 다시 내보내면 같은 이름의 파일을 바꿉니다.')),
    h('div', { className: 'btns end' }, X.run ? movie && btn('그만두기', () => { X.run = false; }) : [btn('닫기', () => $('#d-export').close()), btn('내보내기', start, { className: 'main', disabled: movie && !names.length })]),
  ];
}
function openExport() { stop(); $('#d-export').replaceChildren(...exportForm().flat(9).filter(Boolean)); $('#d-export').showModal(); }
