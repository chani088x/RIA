#!/usr/bin/env node
// 부위별로 나눈 그림 → 움직이는 캐릭터. 배경색 지우기 → layers.psd → 본·메시·애니메이션(뼈대 도구) → 확인용 그림과 영상.
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), { spawnSync } = require('child_process'), { parseArgs } = require('util');
const BONE = path.join(__dirname, '..', 'bone-editor'), HOME = path.join(os.homedir(), '.illust2anim'), CONFIG = path.join(HOME, 'config.json');
const BEN = 'https://huggingface.co/PramaLLC/BEN3/resolve/65375e59851e9ce58ca5033bfa44f4ff75aa00d5/';
// layers.py의 NAMES와 같다: 레이어 이름 → 부위
const TAGS = { 뒷머리: 'back hair', 앞머리: 'front hair', 머리장식: 'headwear', 얼굴: 'face', 눈동자: 'irides', 눈썹: 'eyebrow', 흰자: 'eyewhite', 아래속눈썹: 'lower lash', 속눈썹: 'eyelash', 안경: 'eyewear', 귀: 'ears', 귀걸이: 'earwear', 코: 'nose', 입: 'mouth', 목: 'neck', 목장식: 'neckwear', 상의: 'topwear', 팔: 'handwear', 하의: 'bottomwear', 다리: 'legwear', 신발: 'footwear', 꼬리: 'tail', 날개: 'wings', 소품: 'objects', 몸통: 'topwear', 눈테두리: 'eyeline', 옆머리: 'side hair' };
const HELP = `부위별로 나눈 그림으로 움직이는 캐릭터 만들기

  i2a setup [--python <python.exe>]     처음 한 번: Python을 찾고 모자란 것을 받습니다
  i2a parts <폴더>                      부위별 그림(나노바나나, GPT Image로 나눈 것)이 든 폴더로 만들기. 배경을 지우고 본과 애니메이션까지
                                        파일 이름이 부위입니다(앞머리.png, 왼팔.png ...). 원본.png를 같이 넣으면 그 크기에 맞추고 어긋난 부위를 알려 줍니다
  i2a rig <폴더>                        layers.psd를 손으로 고친 뒤, 본과 애니메이션만 다시 만듭니다
        --keep             본과 애니메이션은 두고 그림만 바꿉니다

  손질(필수): 자동으로 만든 것은 초벌입니다. 폴더의 다듬기.js에 이 그림에 맞는 고침을 적어 두면 parts와 rig가 매번 이어서 실행합니다
  결과(같은 폴더): <폴더 이름>.bones.json(뼈대 에디터로 엽니다), layers.psd, 확인-*.png, 대기.mp4
  레이어 이름: ${Object.keys(TAGS).join(', ')} (좌우가 있으면 앞에 '왼', '오른'. 캐릭터 기준)`;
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

function build(dir, { keep } = {}) {
  const { Project } = require(path.join(BONE, 'project.js')), { rig } = require('./rig.js');
  const psd = path.join(dir, 'layers.psd'), name = path.basename(path.resolve(dir)).replace(/-anim$/, ''), file = path.join(dir, `${name}.bones.json`);
  if (!fs.existsSync(psd)) fail(`${psd}이(가) 없습니다. 부위 그림이 든 폴더로 i2a parts를 실행해 주세요`);
  const { size: [W, H], parts } = partsOf(psd);
  const kept = keep && fs.existsSync(file), touch = path.join(dir, '다듬기.js'), touched = fs.existsSync(touch);
  let p;
  if (kept) { p = Project.open(file); console.log(p.add([psd]).join('\n')); }
  else { p = new Project(); p.add([psd]); console.log(rig(p, parts.filter(q => p.doc.images[q.name]), [W, H]).join('\n')); }
  p.save(file);
  // 여기까지는 초벌이다. 이 그림에만 맞는 손질은 폴더의 다듬기.js에 두고, 다시 만들 때마다 이어서 실행한다(--keep은 손질한 본을 그대로 두므로 빼고)
  if (touched && !kept) { console.log('손질: 다듬기.js'); if (run(process.execPath, [path.resolve(touch), path.resolve(file), BONE])) fail('다듬기.js를 끝까지 실행하지 못했습니다. 프로젝트는 손질하기 전의 초벌입니다'); p = Project.open(file); }
  const bad = require('./check.js').check(p.doc); console.log(bad.length ? `움직임 검사에서 걸린 것:\n  ${bad.join('\n  ')}` : '움직임 검사 통과');
  // 에이전트와 사람이 눈으로 볼 것들
  const cli = path.join(BONE, 'cli.js'), anims = Object.keys(p.doc.anims), bg = ['--background', '#c8ccd4', '--overwrite'];
  const render = (out, ...a) => run(process.execPath, [cli, 'render', file, path.join(dir, out), ...a, ...bg], { stdio: 'ignore' });
  const f = parts.find(q => q.tag === 'face'), head = f ? [`--box=${[f.box[0] - W / 2 - (f.box[2] - f.box[0]) * .7, H - f.box[3] - (f.box[3] - f.box[1]) * .5, f.box[2] - W / 2 + (f.box[2] - f.box[0]) * .7, H - f.box[1] + (f.box[3] - f.box[1]) * .6].map(Math.round).join(',')}`] : [];
  const { duration } = require(path.join(BONE, 'runtime.js')), quarter = a => [0, 1, 2, 3].map(i => i * duration(p.doc.anims[a]) / 4); // 손질하면 길이와 깜빡이는 때가 달라진다
  const fade = Object.values(p.doc.anims.눈깜빡임?.slots || {}).map(s => s.color).find(Boolean) || [], shut = fade.findIndex(k => k.v[3] < .05), blink = shut > 0 ? [0, fade[shut - 1].t * .34 + fade[shut].t * .66, fade[shut].t + .01] : [0, 1.36, 1.43];
  render('확인-본.png', '--size', '1400', '--bones');
  if (anims.includes('대기')) render('확인-대기.png', '--size', '1600', '--anim', '대기', '--times', quarter('대기').join());
  if (anims.includes('눈깜빡임')) render('확인-눈.png', '--size', '1500', '--anim', '눈깜빡임', '--times', blink.join(), ...head);
  if (anims.includes('둘러보기')) render('확인-고개.png', '--size', '1500', '--anim', '둘러보기', '--times', quarter('둘러보기').slice(1).join(), ...head);
  if (anims.includes('대기')) run(process.execPath, [cli, 'movie', file, path.join(dir, '대기.mp4'), '--anim', '대기', '--layers', anims.filter(a => ['눈깜빡임', '둘러보기'].includes(a)).join(','), '--size', '1440', ...bg]);
  for (const a of ['인사', '점프', '갸웃']) if (anims.includes(a)) run(process.execPath, [cli, 'movie', file, path.join(dir, `${a}.mp4`), '--anim', a, '--layers', anims.includes('눈깜빡임') ? '눈깜빡임' : '', '--size', '1440', ...bg]);
  console.log(`\n만든 것: ${file}\n에디터로 열기: node "${cli}" open "${file}"`);
  if (!touched) console.log(`\n아직 초벌입니다. 손질은 필수입니다: 확인-*.png와 영상을 보고 이 그림의 포즈와 옷에 맞는 고침을 ${touch}에 적은 뒤 i2a rig로 다시 만드세요.\n방법: ${path.join(__dirname, 'skill', 'illust2anim', 'SKILL.md')}의 3번, 보기: 같은 폴더의 다듬기-예시.js`);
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
