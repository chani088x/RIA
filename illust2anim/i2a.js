#!/usr/bin/env node
// 일러스트 한 장 → 움직이는 캐릭터. 배경 지우기(BEN3) → 레이어 나누기(See-through) → 본·메시·애니메이션(뼈대 도구) → 확인용 그림과 영상.
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), { spawnSync } = require('child_process'), { parseArgs } = require('util');
const BONE = path.join(__dirname, '..', 'bone-editor'), HOME = path.join(os.homedir(), '.illust2anim'), CONFIG = path.join(HOME, 'config.json');
const SEE = { url: 'https://github.com/shitagaki-lab/see-through.git', commit: 'fc4440d' }, BEN = 'https://huggingface.co/PramaLLC/BEN3/resolve/65375e59851e9ce58ca5033bfa44f4ff75aa00d5/';
// layers.py의 NAMES와 같다: 레이어 이름 → 부위
const TAGS = { 뒷머리: 'back hair', 앞머리: 'front hair', 머리장식: 'headwear', 얼굴: 'face', 눈동자: 'irides', 눈썹: 'eyebrow', 흰자: 'eyewhite', 속눈썹: 'eyelash', 안경: 'eyewear', 귀: 'ears', 귀걸이: 'earwear', 코: 'nose', 입: 'mouth', 목: 'neck', 목장식: 'neckwear', 상의: 'topwear', 팔: 'handwear', 하의: 'bottomwear', 다리: 'legwear', 신발: 'footwear', 꼬리: 'tail', 날개: 'wings', 소품: 'objects' };
const HELP = `일러스트 한 장으로 움직이는 캐릭터 만들기

  i2a setup [--python <python.exe>]     처음 한 번: 모델 코드를 받고, GPU용 PyTorch가 있는 Python을 찾습니다
  i2a make <그림> [--out <폴더>]        배경 지우기 → 레이어 나누기 → 본과 애니메이션 → 확인용 그림과 영상
        --redo             전에 만든 중간 결과를 쓰지 않고 처음부터
        --resolution 1280  레이어를 그리는 해상도(1024로 낮추면 빨라집니다)
  i2a parts <폴더>                      부위별 그림(나노바나나 등으로 나눈 것)이 든 폴더로 만들기. 배경을 지우고 본과 애니메이션까지
                                        파일 이름이 부위입니다(앞머리.png, 왼팔.png ...). 원본.png를 같이 넣으면 그 크기에 맞춥니다
  i2a rig <폴더>                        layers.psd를 손으로 고친 뒤, 본과 애니메이션만 다시 만듭니다
        --keep             본과 애니메이션은 두고 그림만 바꿉니다

  결과 폴더: 캐릭터.bones.json(뼈대 에디터로 엽니다), layers.psd(나뉜 레이어), 확인-*.png, 대기.mp4
  레이어 이름: ${Object.keys(TAGS).join(', ')} (좌우가 있으면 앞에 '왼', '오른'. 캐릭터 기준)`;
const fail = m => { throw new Error(m); };
const run = (cmd, args, opt = {}) => { const r = spawnSync(cmd, args, { stdio: 'inherit', env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONWARNINGS: 'ignore' }, ...opt }); if (r.error) fail(`${cmd}을(를) 실행하지 못했습니다: ${r.error.message}`); return r.status; };
const config = () => fs.existsSync(CONFIG) ? JSON.parse(fs.readFileSync(CONFIG, 'utf8')) : {};

function findPython(given) {
  const home = os.homedir(), list = [given, process.env.I2A_PYTHON, config().python];
  for (const d of [home, path.join(home, 'Documents'), path.join(home, 'Desktop')]) if (fs.existsSync(d)) for (const n of fs.readdirSync(d)) if (/comfy/i.test(n)) list.push(path.join(d, n, 'python_embeded', 'python.exe'), path.join(d, n, 'venv', 'Scripts', 'python.exe'));
  list.push('python');
  const need = 'import torch, diffusers, transformers, cv2, safetensors, huggingface_hub; assert torch.cuda.is_available()';
  return list.filter(Boolean).find(py => (py === 'python' || fs.existsSync(py)) && spawnSync(py, ['-c', need], { stdio: 'ignore' }).status === 0);
}

async function setup(o) {
  fs.mkdirSync(HOME, { recursive: true });
  const py = findPython(o.python) || fail('GPU용 PyTorch와 diffusers, transformers, opencv가 들어 있는 Python을 찾지 못했습니다.\n  ComfyUI가 있으면: i2a setup --python "C:\\...\\ComfyUI\\python_embeded\\python.exe"');
  console.log(`Python: ${py}`);
  const see = path.join(HOME, 'see-through');
  if (!fs.existsSync(path.join(see, 'inference'))) { // 긴 경로에서는 받지 못하므로 홈 폴더 아래에 둔다
    if (run('git', ['clone', '-q', SEE.url, see])) fail('See-through 코드를 받지 못했습니다. git이 있는지 확인해 주세요');
    run('git', ['-C', see, 'checkout', '-q', SEE.commit]); // 확인한 버전으로 고정
  }
  const ben = path.join(HOME, 'ben3'); fs.mkdirSync(ben, { recursive: true });
  for (const f of ['ben3.py', 'config.json']) if (!fs.existsSync(path.join(ben, f))) { const r = await fetch(BEN + f); if (!r.ok) fail(`BEN3의 ${f}을(를) 받지 못했습니다 (${r.status})`); fs.writeFileSync(path.join(ben, f), Buffer.from(await r.arrayBuffer())); }
  // 빌려 쓰는 Python은 건드리지 않고, 모자란 것만 따로 둔다
  if (!fs.existsSync(path.join(HOME, 'pylib', 'psd_tools')) && run(py, ['-m', 'pip', 'install', '-q', '--no-deps', '--target', path.join(HOME, 'pylib'), 'psd-tools'])) fail('psd-tools를 설치하지 못했습니다');
  fs.writeFileSync(CONFIG, JSON.stringify({ ...config(), python: py }, null, 1));
  console.log(`준비됐습니다. 모델(약 14GB)은 처음 실행할 때 받습니다.\n설치한 곳: ${HOME}`);
}

// PSD의 레이어를 부위로 읽는다
function partsOf(psdFile) {
  const Psd = require(path.join(BONE, 'psd.js')), buf = fs.readFileSync(psdFile), psd = Psd.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length));
  return { size: [psd.w, psd.h], parts: psd.list.map(l => {
    const side = l.name.startsWith('왼') ? 'l' : l.name.startsWith('오른') ? 'r' : '', base = l.name.slice({ l: 1, r: 2, '': 0 }[side]).replace(/[\s\d_-]+$/, '');
    const x0 = l.at[0] - l.w / 2 + psd.w / 2, y0 = psd.h - (l.at[1] + l.h / 2);
    return { name: l.name, tag: TAGS[base] || (TAGS[l.name] ? TAGS[l.name] : 'objects'), side: TAGS[base] ? side : '', box: [x0, y0, x0 + l.w, y0 + l.h] };
  }) };
}

function build(dir, { keep } = {}) {
  const { Project } = require(path.join(BONE, 'project.js')), { rig } = require('./rig.js');
  const psd = path.join(dir, 'layers.psd'), name = path.basename(path.resolve(dir)).replace(/-anim$/, ''), file = path.join(dir, `${name}.bones.json`);
  if (!fs.existsSync(psd)) fail(`${psd}이(가) 없습니다. 먼저 i2a make를 실행해 주세요`);
  const { size: [W, H], parts } = partsOf(psd);
  let p;
  if (keep && fs.existsSync(file)) { p = Project.open(file); console.log(p.add([psd]).join('\n')); }
  else { p = new Project(); p.add([psd]); console.log(rig(p, parts.filter(q => p.doc.images[q.name]), [W, H]).join('\n')); }
  p.save(file);
  // 에이전트와 사람이 눈으로 볼 것들
  const cli = path.join(BONE, 'cli.js'), anims = Object.keys(p.doc.anims), bg = ['--background', '#c8ccd4', '--overwrite'];
  const render = (out, ...a) => run(process.execPath, [cli, 'render', file, path.join(dir, out), ...a, ...bg], { stdio: 'ignore' });
  const f = parts.find(q => q.tag === 'face'), head = f ? [`--box=${[f.box[0] - W / 2 - (f.box[2] - f.box[0]) * .7, H - f.box[3] - (f.box[3] - f.box[1]) * .5, f.box[2] - W / 2 + (f.box[2] - f.box[0]) * .7, H - f.box[1] + (f.box[3] - f.box[1]) * .6].map(Math.round).join(',')}`] : [];
  render('확인-본.png', '--size', '1400', '--bones');
  if (anims.includes('대기')) render('확인-대기.png', '--size', '1600', '--anim', '대기', '--times', '0,1,2,3');
  if (anims.includes('눈깜빡임')) render('확인-눈.png', '--size', '1500', '--anim', '눈깜빡임', '--times', '0,1.36,1.43', ...head);
  if (anims.includes('둘러보기')) render('확인-고개.png', '--size', '1500', '--anim', '둘러보기', '--times', '1,2,3', ...head);
  if (anims.includes('대기')) run(process.execPath, [cli, 'movie', file, path.join(dir, '대기.mp4'), '--anim', '대기', '--layers', anims.filter(a => a !== '대기').join(','), '--size', '720', ...bg]);
  console.log(`\n만든 것: ${file}\n에디터로 열기: node "${cli}" open "${file}"`);
}

async function main() {
  const { values: o, positionals: [cmd, target] } = parseArgs({ allowPositionals: true, options: { out: { type: 'string' }, python: { type: 'string' }, redo: { type: 'boolean' }, keep: { type: 'boolean' }, resolution: { type: 'string', default: '1280' } } });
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
  if (cmd !== 'make' || !target) return console.log(HELP);
  if (!fs.existsSync(target)) fail(`그림이 없습니다: ${target}`);
  const py = config().python || fail('먼저 i2a setup을 실행해 주세요'), dir = path.resolve(o.out || path.join(path.dirname(target), path.basename(target).replace(/\.[^.]+$/, '') + '-anim'));
  if (o.redo) fs.rmSync(path.join(dir, 'work'), { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const cut = path.join(dir, 'work', 'cutout.png'), work = path.join(dir, 'work'), script = path.join(__dirname, 'layers.py');
  fs.mkdirSync(work, { recursive: true });
  console.log('1/3 배경 지우기');
  if (!fs.existsSync(cut) && run(py, [script, 'cutout', path.resolve(target), cut])) fail('배경을 지우지 못했습니다');
  console.log('2/3 레이어 나누기 (GPU에 따라 3~10분)');
  if (!fs.existsSync(path.join(work, 'layers.psd')) && run(py, [script, 'split', cut, work, o.resolution])) fail('레이어를 나누지 못했습니다. 그래픽 메모리가 8GB보다 적게 남았으면 다른 프로그램을 닫거나 --resolution 1024로 해 보세요');
  fs.copyFileSync(path.join(work, 'layers.psd'), path.join(dir, 'layers.psd'));
  console.log('3/3 본과 애니메이션');
  build(dir);
}
main().catch(e => { console.error(e.message); process.exit(1); });
