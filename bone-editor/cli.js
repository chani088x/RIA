#!/usr/bin/env node
'use strict';
const fs = require('node:fs'), path = require('node:path'), { parseArgs } = require('node:util');

const HELP = `뼈대: 2D 본 애니메이션 도구

  bone open <프로젝트>                        에디터로 열기 (파일이 바뀌면 화면도 바뀝니다)
  bone view <프로젝트>                        뷰어로 열기. 보기만 합니다 (마우스 따라보기, 끌어서 옮기기, 값으로 움직이기)
  bone info <프로젝트> [--anim 이름] [--slots 무늬]   본, 슬롯, 애니메이션 살펴보기
  bone import <프로젝트> <PSD나 PNG ...>      그림 넣기. 프로젝트가 없으면 만들고, 이름이 같은 그림은 바꿉니다
        --bone 이름       이 본에 달기
        --at x,y          PNG를 놓을 자리
        --merge-folders   PSD 폴더마다 한 장으로 합치기
  bone join <만들 프로젝트> <프로젝트 ...>    따로 만든 배경과 캐릭터들을 하나로. 아래에 깔 것부터 씁니다
                                              이름 앞에 파일 이름이 붙고(미쿠 머리), 이름이 같은 애니메이션은 하나로 묶입니다
  bone edit <프로젝트> <명령.json | - | '[{"op":...}]'>   편집 명령 실행. 하나라도 틀리면 아무것도 바꾸지 않습니다
  bone ops                                    편집 명령 목록
  bone render <프로젝트> <그림.png>           한 장면을 그림으로
        --anim 이름 --layers 이름,이름 --t 초 --times 0,0.5,1 --params 각도X=1,각도Y=-0.5 --bones --grid --slots 무늬 --size 1000 --box x0,y0,x1,y1
  bone movie <프로젝트> <파일.gif|.png|.mp4|.webm|.zip>   애니메이션을 영상으로 (.png는 APNG, .zip은 PNG 묶음)
        --anim 이름 --layers 이름,이름 --size 720 --fps 30 --seconds 초
  bone export <프로젝트> <폴더>               게임용 json과 아틀라스 PNG
        --scale 0.5 --name 이름
  bone mcp                                    MCP 서버로 실행

  여러 명령에 쓰는 것: --skin 이름, --background '#ffffff', --overwrite (이미 있는 파일 바꾸기)
  프로젝트는 에디터에서 저장한 .bones.json 파일입니다. 편집하기 전의 파일은 .bak으로 남습니다.`;

const list = s => s?.split(',').map(v => v.trim()).filter(Boolean);
const nums = (s, n, what) => { if (s == null) return; const v = list(s).map(Number); if (n && v.length !== n || !v.every(Number.isFinite)) throw new Error(`${what}의 값이 잘못됐습니다: ${s}`); return v; };
const number = (s, what) => nums(s, 1, what)?.[0];
function color(s) {
  if (s == null) return;
  if (!/^#[0-9a-f]{6}$/i.test(s)) throw new Error("배경색은 '#ffffff'처럼 써 주세요");
  return [1, 3, 5].map(i => parseInt(s.slice(i, i + 2), 16) / 255).concat(1);
}
const free = (file, o) => { if (fs.existsSync(file) && !o.overwrite) throw new Error(`이미 있는 파일입니다: ${file}. 바꾸려면 --overwrite를 붙이세요`); return file; };

async function main() {
  const text = { type: 'string' }, flag = { type: 'boolean' };
  // '--at -50,20'의 -50을 옵션으로 읽지 않게 '--at=-50,20'으로 붙인다
  const args = process.argv.slice(2).reduce((l, a) => (/^-[\d.]/.test(a) && /^--[a-z]+$/.test(l.at(-1)) ? l.push(`${l.pop()}=${a}`) : l.push(a), l), []);
  const { values: o, positionals: [cmd, file, ...rest] } = parseArgs({ args, allowPositionals: true, options: { anim: text, slots: text, bone: text, at: text, t: text, times: text, size: text, box: text, layers: text, params: text, fps: text, seconds: text, scale: text, name: text, skin: text, background: text, port: text,
    'merge-folders': flag, bones: flag, grid: flag, overwrite: flag, 'no-browser': flag, help: { ...flag, short: 'h' } } });
  if (!cmd || o.help || cmd === 'help') return console.log(HELP);
  if (cmd === 'mcp') return require('./mcp.js').start();
  const { Project, OPS, encodePng } = require('./project.js');
  if (cmd === 'ops') return console.log(Object.entries(OPS).map(([n, { help }]) => `${n}: ${help}`).join('\n'));
  if (!['open', 'view', 'info', 'import', 'join', 'edit', 'render', 'movie', 'export'].includes(cmd)) throw new Error(`'${cmd}'은(는) 없는 명령입니다. bone help로 목록을 볼 수 있습니다`);
  if (!file) throw new Error('프로젝트 파일(.bones.json)을 정해 주세요');
  if (cmd === 'open' || cmd === 'view') {
    const look = cmd === 'view';
    if (!fs.existsSync(file)) { if (look) throw new Error(`파일이 없습니다: ${file}`); new Project().save(file); }
    const { url } = await require('./serve.js').serve(path.resolve(file), { port: number(o.port, '--port') || 0, browser: !o['no-browser'], page: look ? 'viewer.html' : '' });
    return console.log(`${look ? '뷰어' : '에디터'} 주소: ${url}\n끝내려면 Ctrl+C를 누르세요`);
  }
  if (cmd === 'join') {
    if (rest.some(f => path.resolve(f) === path.resolve(file))) throw new Error('합칠 프로젝트와 다른 이름으로 만들어 주세요');
    const [p, notes] = Project.join(rest); p.save(free(file, o));
    return console.log([`${rest.length}개를 합쳤습니다: ${file}`, ...notes].join('\n'));
  }
  const p = cmd === 'import' && !fs.existsSync(file) ? new Project() : Project.open(file);
  const look = { anim: o.anim, skin: o.skin, size: number(o.size, '--size'), background: color(o.background), box: nums(o.box, 4, '--box') };
  if (cmd === 'info') console.log(p.info({ anim: o.anim, slots: list(o.slots) }));
  else if (cmd === 'import') {
    if (!rest.length) throw new Error('넣을 PSD나 PNG를 정해 주세요');
    const notes = p.add(rest, { bone: o.bone, at: nums(o.at, 2, '--at'), mergeFolders: o['merge-folders'] });
    p.save(file); console.log(notes.join('\n'));
  } else if (cmd === 'edit') {
    if (!rest[0]) throw new Error('편집 명령을 정해 주세요. bone ops로 목록을 볼 수 있습니다');
    const raw = rest[0] === '-' ? fs.readFileSync(0, 'utf8') : /^\s*[[{]/.test(rest[0]) ? rest[0] : fs.readFileSync(rest[0], 'utf8');
    let ops;
    try { ops = JSON.parse(raw.replace(/^﻿/, '')); } catch (e) { throw new Error(`편집 명령이 올바른 JSON이 아닙니다: ${e.message}${/^\s*\[?\s*\{\s*op\s*:/.test(raw) ? '\nPowerShell이 큰따옴표를 지웠습니다. 명령을 .json 파일(UTF-8)로 저장하고 그 경로를 주세요' : ''}`); }
    const notes = p.edit([ops].flat());
    p.save(); console.log(['저장했습니다', ...notes].join('\n'));
  } else if (cmd === 'render') {
    const { im, area } = p.render({ ...look, layers: list(o.layers), t: number(o.t, '--t'), times: nums(o.times, 0, '--times'), params: Object.fromEntries((list(o.params) || []).map(v => v.split('=')).map(([n, v]) => [n, number(v, `--params의 ${n}`)])), bones: o.bones, grid: o.grid, slots: list(o.slots) });
    fs.writeFileSync(free(rest[0] || 'render.png', o), encodePng(im));
    console.log(`${rest[0] || 'render.png'} ${im.w}×${im.h}, 범위 ${area.map(Math.round).join(', ')}`);
  } else if (cmd === 'movie') {
    const out = rest[0] || `${o.anim || 'movie'}.gif`, r = await p.movie(free(out, o), { ...look, layers: list(o.layers), fps: number(o.fps, '--fps'), seconds: number(o.seconds, '--seconds') });
    console.log(`${out} ${r.w}×${r.h}, ${r.count}장, ${r.seconds.toFixed(2)}초`);
  } else {
    const r = p.exportGame(rest[0] || '.', { name: o.name, scale: number(o.scale, '--scale'), overwrite: o.overwrite });
    console.log(`${r.files.join('\n')}\n게임에서 그래픽 메모리를 약 ${r.memory}MB 씁니다`);
  }
}
main().catch(e => { console.error(e.code?.startsWith('ERR_PARSE_ARGS') ? `쓸 수 없는 옵션입니다: ${e.message}` : e.code === 'ENOENT' && e.path ? `파일이나 폴더가 없습니다: ${e.path}` : e.message); process.exitCode = 1; });
