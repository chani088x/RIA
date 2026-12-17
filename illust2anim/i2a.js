#!/usr/bin/env node
// 부위별로 나눈 그림 → 움직이는 캐릭터. 배경색 지우기 → layers.psd → 본·메시·애니메이션(뼈대 도구) → 확인용 그림과 영상.
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), { spawnSync } = require('child_process'), { parseArgs } = require('util'), { KINDS } = require('./tree.js');
const BONE = path.join(__dirname, '..', 'bone-editor'), HOME = path.join(os.homedir(), '.illust2anim'), CONFIG = path.join(HOME, 'config.json');
const BEN = 'https://huggingface.co/PramaLLC/BEN3/resolve/65375e59851e9ce58ca5033bfa44f4ff75aa00d5/';
// layers.py의 NAMES와 같다: 레이어 이름 → 부위
const TAGS = { 뒷머리: 'back hair', 앞머리: 'front hair', 머리장식: 'headwear', 얼굴: 'face', 눈동자: 'irides', 눈썹: 'eyebrow', 흰자: 'eyewhite', 아래속눈썹: 'lower lash', 속눈썹: 'eyelash', 안경: 'eyewear', 귀: 'ears', 귀걸이: 'earwear', 코: 'nose', 입: 'mouth', 목: 'neck', 목장식: 'neckwear', 상의: 'topwear', 팔: 'handwear', 하의: 'bottomwear', 다리: 'legwear', 신발: 'footwear', 꼬리: 'tail', 날개: 'wings', 소품: 'objects', 몸통: 'topwear', 눈테두리: 'eyeline', 옆머리: 'side hair' };
const HELP = `부위별로 나눈 그림에 본을 심어 움직이게 하기(캐릭터, 괴물, 사물, 배경)

  i2a setup [--python <python.exe>]     처음 한 번: Python을 찾고 모자란 것을 받습니다
  i2a parts <폴더>                      부위별 그림(나노바나나, GPT Image로 나눈 것)이 든 폴더로 만들기. 배경을 지우고 본과 애니메이션까지
                                        파일 이름이 부위입니다(앞머리.png, 왼팔.png ...). 원본.png를 같이 넣으면 그 크기에 맞추고 어긋난 부위를 알려 줍니다
  i2a rig <폴더>                        layers.psd를 손으로 고친 뒤, 본과 애니메이션만 다시 만듭니다
                                        설계도.json이 있으면 거기 적힌 대로 심습니다(처음에는 도구가 써 줍니다)
        --keep             본과 애니메이션은 두고 그림만 바꿉니다

  손질(필수): 자동으로 만든 것은 초벌입니다. 확인-본.png를 보고 폴더의 설계도.json에서 틀린 줄을 고친 뒤 rig로 다시 만듭니다
              설계도로 안 되는 고침은 다듬기.js에 적습니다. parts와 rig가 매번 이어서 실행합니다
  결과(같은 폴더): <폴더 이름>.bones.json(뼈대 에디터로 엽니다), layers.psd, 확인-*.png, 대기.mp4. 입-다문.png, 입-조금.png, 입-크게.png를 같이 넣으면 입이 움직이고 말하기.mp4도 생깁니다
  레이어 이름: ${Object.keys(TAGS).join(', ')} (좌우가 있으면 앞에 '왼', '오른'. 캐릭터 기준)
               다른 이름도 됩니다. 어디에 붙어 어떻게 움직일지 짐작해서 설계도.json에 적습니다`;
const fail = m => { throw new Error(m); };
const run = (cmd, args, opt = {}) => { const r = spawnSync(cmd, args, { stdio: 'inherit', env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONWARNINGS: 'ignore' }, ...opt }); if (r.error) fail(`${cmd}을(를) 실행하지 못했습니다: ${r.error.message}`); return r.status; };
const config = () => fs.existsSync(CONFIG) ? JSON.parse(fs.readFileSync(CONFIG, 'utf8')) : {};

function findPython(given) {
  const home = os.homedir(), list = [given, process.env.I2A_PYTHON, config().python];
  for (const d of [home, path.join(home, 'Documents'), path.join(home, 'Desktop')]) if (fs.existsSync(d)) for (const n of fs.readdirSync(d)) if (/comfy/i.test(n)) list.push(path.join(d, n, 'python_embeded', 'python.exe'), path.join(d, n, 'venv', 'Scripts', 'python.exe'));
  list.push('python');
  const need = 'import numpy, PIL, cv2'; // BEN3(배경이 단색이 아닐 때만)는 torch와 transformers도 쓴다. 그래서 ComfyUI의 Python을 먼저 찾는다
  return list.filter(Boolean).find(py => (py === 'python' || fs.existsSync(py)) && spawnSync(py, ['-c', need], { stdio: 'ignore' }).status === 0);
}

async function setup(o) {
  fs.mkdirSync(HOME, { recursive: true });
  const py = findPython(o.python) || fail('numpy, pillow, opencv가 들어 있는 Python을 찾지 못했습니다.\n  pip install numpy pillow opencv-python 을 하거나: i2a setup --python "C:\\...\\python.exe"');
  console.log(`Python: ${py}`);
  const ben = path.join(HOME, 'ben3'); fs.mkdirSync(ben, { recursive: true });
  for (const f of ['ben3.py', 'config.json']) if (!fs.existsSync(path.join(ben, f))) { const r = await fetch(BEN + f); if (!r.ok) fail(`BEN3의 ${f}을(를) 받지 못했습니다 (${r.status})`); fs.writeFileSync(path.join(ben, f), Buffer.from(await r.arrayBuffer())); }
  // 빌려 쓰는 Python은 건드리지 않고, 모자란 것만 따로 둔다
  if (!fs.existsSync(path.join(HOME, 'pylib', 'psd_tools')) && run(py, ['-m', 'pip', 'install', '-q', '--no-deps', '--target', path.join(HOME, 'pylib'), 'psd-tools'])) fail('psd-tools를 설치하지 못했습니다');
  fs.writeFileSync(CONFIG, JSON.stringify({ ...config(), python: py }, null, 1));
  console.log(`준비됐습니다.\n설치한 곳: ${HOME}`);
}

// PSD의 레이어를 부위로 읽는다
function partsOf(psdFile) {
  const Psd = require(path.join(BONE, 'psd.js')), buf = fs.readFileSync(psdFile), psd = Psd.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length));
  return { size: [psd.w, psd.h], parts: psd.list.map(l => {
    // '왼팔-소매'처럼 '-' 뒤에 이름이 붙으면 그 몸 부위 위에 입히는 옷이다: 같은 본을 따라간다
    const [body, wear] = l.name.split('-', 2), side = body.startsWith('왼') ? 'l' : body.startsWith('오른') ? 'r' : '', base = body.slice({ l: 1, r: 2, '': 0 }[side]).replace(/[\s\d_]+$/, '');
    const x0 = l.at[0] - l.w / 2 + psd.w / 2, y0 = psd.h - (l.at[1] + l.h / 2);
    return { name: l.name, wear: !!wear, tag: TAGS[base] || (TAGS[l.name] ? TAGS[l.name] : 'objects'), side: TAGS[base] ? side : '', box: [x0, y0, x0 + l.w, y0 + l.h] };
  }) };
}

// 설계도: 부위마다 한 줄이라 에이전트가 한 줄씩 고치기 쉽다
const readPlan = file => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { fail(`설계도.json을 읽지 못했습니다: ${e.message}`); } };
const writePlan = (file, { 읽는법, 검토 = '', 부위, ...more }) => fs.writeFileSync(file, `{\n  "읽는법": ${JSON.stringify(GUIDE)},\n  "검토": ${JSON.stringify(검토)},\n${Object.entries(more).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)},\n`).join('')}  "부위": {\n${Object.entries(부위).map(([n, e]) => `    ${JSON.stringify(n)}: ${JSON.stringify(e)}`).join(',\n')}\n  }\n}\n`);
const GUIDE = `붙은곳: 부위나 본의 이름, null은 바닥. 본: 그림의 픽셀 자리(왼쪽 위가 0), 첫 점이 축. 본을 지우면 다시 찾고, 줄을 지우면 그 부위를 다시 짐작한다. 세기: 1이 보통. 깊이: 고개를 돌릴 때 앞뒤로 얼마나 떨어져 보이는지(얼굴 폭이 1. 얼굴 가운데 0.5, 윤곽 0.3, 머리 뒤에 뜬 것 -0.15). 적지 않으면 붙은 곳을 그대로 따라간다. 움직임: ${Object.entries(KINDS).map(([k, v]) => `${k}=${v}`).join(' / ')}. 검토: 그림을 보고 무엇을 고쳤는지 적는다. 비어 있으면 초벌이다. 얼굴: 고개를 돌리는 기준이 되는 십자선. 눈선=두 눈꼬리, 중심선=미간, 코, 입, 턱 끝, 머리=눈높이에서 머리의 양 끝(묶은 머리는 빼고), 각도=좌우와 위아래로 끝까지 돌리는 각도`;

// 설계도의 십자선을 그림 위에 긋는다: 하늘색은 눈선과 머리의 폭, 빨강은 중심선. 동그라미는 적힌 점이다
function crossShot(p, { 눈선, 중심선, 머리 }, box, W, H) {
  const { im } = p.render({ size: 1000, box, background: [.78, .8, .83, 1] }), k = im.w / (box[2] - box[0]), at = ([x, y]) => [(x - W / 2 - box[0]) * k, (box[3] - H + y) * k];
  const dot = (x, y, r, c) => { for (let j = Math.ceil(y - r); j <= y + r; j++) for (let i = Math.ceil(x - r); i <= x + r; i++) if (i >= 0 && j >= 0 && i < im.w && j < im.h && Math.hypot(i - x, j - y) <= r) im.rgba.set([...c, 255], (j * im.w + i) * 4); };
  for (const [list, c, r] of [[머리, [0, 190, 255], 1.5], [눈선, [0, 190, 255], 3], [중심선, [255, 40, 60], 3]]) { const pts = list.map(at); pts.forEach((a, i) => { dot(...a, r + 6, c); const b = pts[i + 1]; if (b) for (let n = Math.hypot(b[0] - a[0], b[1] - a[1]), t = 0; t < n; t++) dot(a[0] + (b[0] - a[0]) * t / n, a[1] + (b[1] - a[1]) * t / n, r, c); }); }
  return im;
}

// 좌우와 위아래를 함께 돌린 얼굴: 위 줄은 위를, 아래 줄은 아래를 본다. 가운데가 원본이다
function slanted(p, box) {
  const rows = [1, 0, -1].map(y => [-1, 0, 1].map(x => p.render({ size: 500, box, background: [.78, .8, .83, 1], params: { 각도X: x, 각도Y: y } }).im)), { w, h } = rows[0][0], W = w * 3 + 8, im = { w: W, h: h * 3 + 8, rgba: new Uint8ClampedArray(W * (h * 3 + 8) * 4) };
  rows.forEach((row, r) => row.forEach((o, c) => { for (let y = 0; y < h; y++) im.rgba.set(o.rgba.subarray(y * w * 4, (y + 1) * w * 4), ((r * (h + 4) + y) * W + c * (w + 4)) * 4); }));
  return im;
}

function build(dir, { keep } = {}) {
  const { Project, encodePng } = require(path.join(BONE, 'project.js')), { rig } = require('./rig.js');
  const psd = path.join(dir, 'layers.psd'), name = path.basename(path.resolve(dir)).replace(/-anim$/, ''), file = path.join(dir, `${name}.bones.json`);
  if (!fs.existsSync(psd)) fail(`${psd}이(가) 없습니다. 부위 그림이 든 폴더로 i2a parts를 실행해 주세요`);
  const { size: [W, H], parts } = partsOf(psd);
  const kept = keep && fs.existsSync(file), touch = path.join(dir, '다듬기.js'), tuned = fs.existsSync(touch), sheet = path.join(dir, '설계도.json'), drawn = fs.existsSync(sheet);
  const plan = drawn ? readPlan(sheet) : tuned ? undefined : {}; // 설계도가 생기기 전에 쓴 다듬기.js는 예전 초벌의 본 이름에 기댄다: 그 폴더는 예전대로 만든다
  let p;
  if (kept) { p = Project.open(file); console.log(p.add([psd]).join('\n')); }
  else { p = new Project(); p.add([psd]); console.log(rig(p, parts.filter(q => p.doc.images[q.name]), [W, H], { plan }).join('\n'));
    if (plan) { writePlan(sheet, plan); const no = n => p.doc.bones.findIndex(b => [`${n} 본`, `${n} 본1`, `${n} 본1-1`].includes(b.name)); // 확인-본.png에는 본의 번호만 나온다
      console.log(`설계도: ${sheet}\n${Object.entries(plan.부위).map(([n, e]) => `  ${no(n) < 0 ? '-' : no(n)}\t${n} → ${e.붙은곳 ?? '바닥'}, ${e.움직임}`).join('\n')}`); } }
  p.save(file);
  // 여기까지는 초벌이다. 이 그림에만 맞는 손질은 폴더의 다듬기.js에 두고, 다시 만들 때마다 이어서 실행한다(--keep은 손질한 본을 그대로 두므로 빼고)
  if (tuned && !kept) { console.log('손질: 다듬기.js'); if (run(process.execPath, [path.resolve(touch), path.resolve(file), BONE])) fail('다듬기.js를 끝까지 실행하지 못했습니다. 프로젝트는 손질하기 전의 초벌입니다'); p = Project.open(file); }
  { const of = s => p.doc.skins.default[s.name]?.[s.att], count = p.doc.slots.map(s => [s.name, of(s)]).filter(([, a]) => a && !a.clip).map(([n, a]) => [n, a.uvs ? a.uvs.length / 2 : 4]).sort((a, b) => b[1] - a[1]); // 게임에 넣을 때는 꼭짓점과 클리핑이 곧 비용이다
    console.log(`통계: 그림 ${count.length}장, 꼭짓점 ${count.reduce((n, c) => n + c[1], 0)}개(많은 순: ${count.slice(0, 4).map(c => c.join(' ')).join(', ')}), 클리핑 ${p.doc.slots.filter(s => Object.values(p.doc.skins.default[s.name] || {}).some(a => a.clip)).length}개, 본 ${p.doc.bones.length}개`); }
  const bad = require('./check.js').check(p.doc, '대기', { alpha: n => p.alpha(n), plan }); console.log(bad.length ? `움직임 검사에서 걸린 것:\n  ${bad.join('\n  ')}` : '움직임 검사 통과');
  // 에이전트와 사람이 눈으로 볼 것들
  const cli = path.join(BONE, 'cli.js'), anims = Object.keys(p.doc.anims), bg = ['--background', '#c8ccd4', '--overwrite'];
  const render = (out, ...a) => run(process.execPath, [cli, 'render', file, path.join(dir, out), ...a, ...bg], { stdio: 'ignore' });
  const f = parts.find(q => q.tag === 'face'), head = f ? [`--box=${[f.box[0] - W / 2 - (f.box[2] - f.box[0]) * .7, H - f.box[3] - (f.box[3] - f.box[1]) * .5, f.box[2] - W / 2 + (f.box[2] - f.box[0]) * .7, H - f.box[1] + (f.box[3] - f.box[1]) * .6].map(Math.round).join(',')}`] : [];
  const { duration } = require(path.join(BONE, 'runtime.js')), quarter = a => [0, 1, 2, 3].map(i => i * duration(p.doc.anims[a]) / 4); // 손질하면 길이와 깜빡이는 때가 달라진다
  const fade = Object.values(p.doc.anims.눈깜빡임?.slots || {}).map(s => s.color).find(Boolean) || [], shut = fade.findIndex(k => k.v[3] < .05), blink = shut > 0 ? [0, fade[shut - 1].t * .34 + fade[shut].t * .66, fade[shut].t + .01] : [0, 1.36, 1.43];
  if (plan) fs.writeFileSync(path.join(dir, '확인-본.png'), encodePng(p.render({ size: 1600, box: [-W / 2, 0, W / 2, H], bones: true, grid: [W, H] }).im)); else render('확인-본.png', '--size', '1400', '--bones'); // 눈금은 설계도에 적는 자리와 같다
  if (anims.includes('대기')) render('확인-대기.png', '--size', '1600', '--anim', '대기', '--times', quarter('대기').join());
  if (anims.includes('눈모양')) render('확인-눈.png', '--size', '1500', '--anim', '눈모양', '--times', '0.1,0.65,1.1', ...head);
  else if (anims.includes('눈깜빡임')) render('확인-눈.png', '--size', '1500', '--anim', '눈깜빡임', '--times', blink.join(), ...head);
  if (anims.includes('각도X')) { render('확인-고개.png', '--size', '1500', '--anim', '각도X', '--times', '0,1,2', ...head); render('확인-고개-위아래.png', '--size', '1500', '--anim', '각도Y', '--times', '0,1,2', ...head); fs.writeFileSync(path.join(dir, '확인-고개-비스듬.png'), encodePng(slanted(p, head[0]?.slice(6).split(',').map(Number)))); if (plan?.얼굴) fs.writeFileSync(path.join(dir, '확인-십자선.png'), encodePng(crossShot(p, plan.얼굴, head[0].slice(6).split(',').map(Number), W, H))); }
  else if (anims.includes('둘러보기')) render('확인-고개.png', '--size', '1500', '--anim', '둘러보기', '--times', quarter('둘러보기').slice(1).join(), ...head);
  if (anims.includes('대기')) run(process.execPath, [cli, 'movie', file, path.join(dir, '대기.mp4'), '--anim', '대기', '--layers', anims.filter(a => ['눈깜빡임', '둘러보기', '입움직임'].includes(a)).join(','), '--size', '1440', ...bg]);
  const m = parts.find(q => q.name === '입');
  if (anims.includes('입모양') && f) { // 입만 크게: 다문 입에서 크게 벌린 입까지 여섯 단계
    const w = (f.box[2] - f.box[0]) * .22, x = (m.box[0] + m.box[2]) / 2, y = (m.box[1] + m.box[3]) / 2; render('확인-입.png', '--size', '1500', '--anim', '입모양', '--times', '0,0.1,0.3,0.5,0.75,1', `--box=${[x - w - W / 2, H - y - w, x + w - W / 2, H - y + w].map(Math.round).join(',')}`);
  }
  if (anims.includes('말하기') && anims.includes('대기')) run(process.execPath, [cli, 'movie', file, path.join(dir, '말하기.mp4'), '--anim', '대기', '--layers', ['눈깜빡임', '말하기'].filter(a => anims.includes(a)).join(','), '--size', '1440', '--fps', '60', ...bg]); // 입은 0.1초 만에 벌어진다. 30fps면 사이가 두세 장뿐이라 끊겨 보인다
  for (const a of ['인사', '점프', '갸웃']) if (anims.includes(a)) run(process.execPath, [cli, 'movie', file, path.join(dir, `${a}.mp4`), '--anim', a, '--layers', anims.includes('눈깜빡임') ? '눈깜빡임' : '', '--size', '1440', ...bg]);
  console.log(`\n만든 것: ${file}\n에디터로 열기: node "${cli}" open "${file}"`);
  if (plan ? !plan.검토 : !tuned) console.log(`\n아직 초벌입니다. 손질은 필수입니다.\n  1. 확인-본.png와 영상을 보고 ${plan ? `${sheet}에서 틀린 줄(붙은곳, 본, 움직임)을 고친 뒤(본의 자리는 확인-본.png의 눈금으로 읽습니다)` : '고칠 곳을 찾아'} i2a rig로 다시 만듭니다\n  2. 설계도로 안 되는 것(표정, 주름, 그림에만 있는 동작)은 ${touch}에 적습니다\n방법: ${path.join(__dirname, 'skill', 'illust2anim', 'SKILL.md')}의 3번`);
}

async function main() {
  const { values: o, positionals: [cmd, target] } = parseArgs({ allowPositionals: true, options: { out: { type: 'string' }, python: { type: 'string' }, keep: { type: 'boolean' } } });
  if (cmd === 'setup') return setup(o);
  if (cmd === 'rig' && target) return build(target, o);
  if (cmd === 'parts' && target) {
    if (!fs.existsSync(target) || !fs.statSync(target).isDirectory()) fail(`폴더가 없습니다: ${target}`);
    const dir = path.resolve(o.out || target);
    console.log('1/2 부위 그림 모으기');
    if (run(config().python || fail('먼저 i2a setup을 실행해 주세요'), [path.join(__dirname, 'layers.py'), 'gather', path.resolve(target), dir])) fail('부위 그림을 모으지 못했습니다');
    console.log('2/2 본과 애니메이션');
    return build(dir, o);
  }
  console.log(HELP);
}
main().catch(e => { console.error(e.message); process.exit(1); });
