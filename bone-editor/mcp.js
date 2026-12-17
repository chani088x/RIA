/* MCP 서버(표준 입출력, 한 줄에 JSON 하나). AI가 프로젝트를 보고, 고치고, 그려서 확인한다. bone mcp로 켠다. */
'use strict';
const fs = require('node:fs'), path = require('node:path'), readline = require('node:readline');
const { Project, OPS, encodePng } = require('./project.js');
const { version } = require('./package.json');

const GUIDE = `2D 본 애니메이션 프로젝트(.bones.json)를 만들고 고칩니다. 좌표는 월드 픽셀이고 y는 위쪽, 각도는 도(반시계가 +), 시간은 초입니다.
권하는 순서:
1. import_art로 PSD나 PNG를 넣고 project_info로 슬롯의 자리를 봅니다. 레이어가 아주 많으면 함께 움직일 것끼리 merge하거나 merge_folders를 켭니다.
2. render_image에 grid를 켜서 관절의 좌표를 읽습니다. slots로 일부만 크게 볼 수 있습니다.
3. edit_project의 bone으로 본을 심습니다. 뿌리 → 골반 → 몸통 → 목 → 머리처럼 부모부터, 시작(from)은 관절, 끝(to)은 다음 관절입니다. 머리카락과 천은 본을 2~4개 잇습니다.
4. slotBone으로 그림을 본에 달고, 휘어야 하는 그림은 bind로 본들에 연결합니다. 딱딱한 그림은 연결하지 않습니다.
5. render_image에 bones를 켜서 본이 그림 위에 맞게 놓였는지 확인합니다.
6. 필요하면 physics(머리카락, 천), ik(팔다리)를 넣습니다.
7. keys로 움직임을 만들고, render_image에 times를 여러 개 줘서 확인합니다. 반복할 움직임은 첫 키와 마지막 키를 같게 합니다. 고개 좌우, 눈 감기, 입 벌리기처럼 여러 동작이 같이 쓰는 모양은 애니메이션 하나에 늘어놓고 addParam으로 파라미터를 만든 뒤, 동작에는 값만 넣습니다. 얼굴이나 머리카락을 부드럽게 휠 때는 lattice로 격자를 씌우고 그 점을 옮깁니다. 팔다리에는 씌우지 않습니다.
8. render_movie나 export_game으로 내보냅니다.
사용자가 에디터로 같은 파일을 보고 있으면(open_editor) 고칠 때마다 화면이 바뀝니다. 사용자가 에디터에서 고친 것은 저장해야 여기서 보입니다.`;

const str = description => ({ type: 'string', description }), num = description => ({ type: 'number', description }), bool = description => ({ type: 'boolean', description });
const arr = (items, description) => ({ type: 'array', items, description });
const file = str('프로젝트 파일(.bones.json)의 절대 경로'), skin = str('스킨 이름. 기본은 default'), slots = arr({ type: 'string' }, "슬롯 이름들. '머리*'처럼 쓸 수 있습니다"), box = arr({ type: 'number' }, '담을 범위 [x0, y0, x1, y1]. 안 주면 그림에 맞춥니다'), overwrite = bool('이미 있는 파일을 바꿉니다');
const bg = str("배경색 '#ffffff'. 안 주면 투명");
const color = s => s == null ? undefined : /^#[0-9a-f]{6}$/i.test(s) ? [1, 3, 5].map(i => parseInt(s.slice(i, i + 2), 16) / 255).concat(1) : fail("배경색은 '#ffffff'처럼 써 주세요");
const fail = msg => { throw new Error(msg); };
const say = (...t) => ({ content: [{ type: 'text', text: t.flat().filter(Boolean).join('\n') }] });
const free = (f, o) => { if (fs.existsSync(f) && !o) fail(`이미 있는 파일입니다: ${f}. 바꾸려면 overwrite를 켜세요`); return f; };

// 큰 프로젝트를 부를 때마다 다시 읽지 않게, 바뀌지 않았으면 전에 연 것을 쓴다
let held = null;
function open(f) {
  const { mtimeMs, size } = fs.existsSync(f) ? fs.statSync(f) : fail(`파일이 없습니다: ${f}`), key = `${f}|${mtimeMs}|${size}`;
  if (held?.key !== key) held = { key, p: Project.open(f) };
  return held.p;
}
function save(p, f) { held = null; p.save(f); const { mtimeMs, size } = fs.statSync(f); held = { key: `${f}|${mtimeMs}|${size}`, p }; }
const servers = {};

const TOOLS = {
  project_info: { about: '프로젝트의 본(번호, 시작과 끝 좌표), 슬롯(그리는 순서, 범위, 메시와 연결), 제약, 스킨, 애니메이션을 글로 봅니다. anim을 주면 그 애니메이션의 키를 봅니다.', read: true, need: ['file'],
    props: { file, anim: str('키를 볼 애니메이션'), slots }, run: a => say(open(a.file).info(a)) },
  import_art: { about: 'PSD(레이어마다 슬롯 하나, 폴더는 본이 됨)나 PNG를 넣습니다. 프로젝트가 없으면 만듭니다. 이름이 같은 그림이 있으면 그림만 바꾸고 본·메시·움직임은 그대로 두므로, 그림을 고친 PSD를 다시 넣어도 됩니다.', need: ['file', 'art'],
    props: { file, art: arr({ type: 'string' }, 'PSD나 PNG 파일의 절대 경로들'), bone: str('이 본에 답니다'), at: arr({ type: 'number' }, 'PNG를 놓을 자리 [x, y]'), merge_folders: bool('PSD 폴더마다 한 장으로 합칩니다') },
    run(a) { const p = fs.existsSync(a.file) ? open(a.file) : new Project(), notes = p.add(a.art, { bone: a.bone, at: a.at, mergeFolders: a.merge_folders }); save(p, a.file); return say(notes); } },
  join_projects: { about: '따로 만든 프로젝트들(배경 하나, 캐릭터마다 하나)을 하나로 합쳐 새 파일로 저장합니다. 아래에 깔 것부터 줍니다. 본·슬롯·그림 이름 앞에는 파일 이름이 붙고(미쿠 머리), 이름이 같은 애니메이션은 하나로 묶입니다. 고칠 때는 원래 프로젝트를 고치고 다시 합칩니다.', need: ['file', 'projects'],
    props: { file: str('만들 프로젝트 파일(.bones.json)의 절대 경로'), projects: arr({ type: 'string' }, '합칠 프로젝트 파일들의 절대 경로. 아래에 깔 것부터'), overwrite },
    run(a) { if (a.projects.some(f => path.resolve(f) === path.resolve(a.file))) fail('합칠 프로젝트와 다른 이름으로 만들어 주세요'); const [p, notes] = Project.join(a.projects); save(p, free(a.file, a.overwrite)); return say(`${a.projects.length}개를 합쳤습니다`, notes); } },
  edit_project: { about: `편집 명령들을 차례로 실행하고 저장합니다. 하나라도 틀리면 아무것도 바뀌지 않습니다. 고치기 전의 파일은 .bak으로 남습니다.\n명령마다 {"op": 이름, ...값}. slots와 bones에는 이름, 이름들, '머리*' 같은 무늬를 쓸 수 있습니다.\n${Object.entries(OPS).map(([n, o]) => `- ${n}: ${o.help}`).join('\n')}`, need: ['file', 'ops'],
    props: { file, ops: arr({ type: 'object', properties: { op: { type: 'string', enum: Object.keys(OPS) } }, required: ['op'], additionalProperties: true }, '편집 명령 목록') },
    run(a) { const p = open(a.file), notes = p.edit(a.ops); save(p, a.file); return say(`명령 ${a.ops.length}개를 실행하고 저장했습니다`, notes); } },
  render_image: { about: '한 장면을 그려서 보여 줍니다. bones를 켜면 본과 번호(project_info의 번호), grid를 켜면 좌표 눈금을 같이 그립니다. times를 주면 그 시간들을 왼쪽부터 나란히 그립니다.', read: true, need: ['file'],
    props: { file, anim: str('애니메이션 이름. 안 주면 셋업 포즈'), layers: arr({ type: 'string' }, '위에 겹칠 애니메이션들'), t: num('시간(초)'), times: arr({ type: 'number' }, '나란히 볼 시간들, 16개까지'), params: { type: 'object', additionalProperties: { type: 'number' }, description: '파라미터의 값. 예: {"각도X": 1}' }, bones: bool('본 그리기'), grid: bool('좌표 눈금 그리기'), slots, size: num('긴 쪽의 픽셀 수. 기본 1000, times를 쓰면 장마다 500'), box, skin, background: bg },
    run(a) { const { im, area } = open(a.file).render({ ...a, size: Math.min(a.size || (a.times ? 500 : 1000), 2000), background: color(a.background) }); return { content: [{ type: 'image', data: encodePng(im).toString('base64'), mimeType: 'image/png' }, ...say(`범위 ${area.map(Math.round).join(', ')}`).content] }; } },
  render_movie: { about: '애니메이션을 파일로 만듭니다. 확장자로 형식을 정합니다: .gif, .png(APNG), .mp4, .webm(투명 배경 가능), .zip(PNG 묶음). mp4와 webm은 ffmpeg가 있어야 합니다.', need: ['file', 'out'],
    props: { file, out: str('만들 파일의 절대 경로'), anim: str('애니메이션 이름. 안 주면 첫 번째'), layers: arr({ type: 'string' }, '위에 겹칠 애니메이션들'), size: num('긴 쪽의 픽셀 수. 기본 720'), fps: num('1초에 몇 장. 기본 30'), seconds: num('길이(초). 기본은 한 바퀴'), box, skin, background: bg, overwrite },
    async run(a) { const r = await open(a.file).movie(free(a.out, a.overwrite), { ...a, background: color(a.background) }); return say(`${a.out} ${r.w}×${r.h}, ${r.count}장, ${r.seconds.toFixed(2)}초`); } },
  export_game: { about: '게임(Unity, 웹)에서 쓸 json과 아틀라스 PNG를 만듭니다.', need: ['file', 'dir'],
    props: { file, dir: str('만들 폴더의 절대 경로'), name: str('파일 이름. 기본은 프로젝트 이름'), scale: num('그림 크기 0.05~1. 기본 1'), overwrite },
    run(a) { const r = open(a.file).exportGame(a.dir, a); return say(r.files, `게임에서 그래픽 메모리를 약 ${r.memory}MB 씁니다`); } },
  open_editor: { about: '사용자의 브라우저에서 이 프로젝트를 에디터로 엽니다. 파일이 바뀔 때마다 에디터 화면도 바뀝니다.', need: ['file'], props: { file },
    async run(a) { open(a.file); const f = path.resolve(a.file); const s = servers[f]; if (s?.watched()) return say(`이미 열려 있습니다: ${s.url}`); if (s) s.show(); else servers[f] = await require('./serve.js').serve(f); return say(`에디터를 열었습니다: ${servers[f].url}`); } },
};

async function call({ name, arguments: a = {} }) {
  const t = Object.hasOwn(TOOLS, name) ? TOOLS[name] : fail(`도구 '${name}'이(가) 없습니다`);
  try {
    for (const k of t.need) if (a[k] == null) fail(`${k}을(를) 정해 주세요`);
    for (const [k, v] of Object.entries(a)) {
      const want = t.props[k]?.type;
      if (want && (want === 'array' ? !Array.isArray(v) : typeof v !== want)) fail(`${k}의 값이 잘못됐습니다. ${want}여야 합니다`);
    }
    for (const p of [a.file, a.out, a.dir, ...(a.art || []), ...(a.projects || [])]) if (p != null && !path.isAbsolute(p)) fail(`절대 경로를 주세요: ${p}`);
    return await t.run(a);
  } catch (e) { held = null; return { ...say(e.code === 'ENOENT' && e.path ? `파일이나 폴더가 없습니다: ${e.path}` : e.message), isError: true }; }
}
const METHODS = {
  initialize: p => ({ protocolVersion: ['2025-06-18', '2025-03-26', '2024-11-05'].includes(p?.protocolVersion) ? p.protocolVersion : '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'bone-editor', version }, instructions: GUIDE }),
  ping: () => ({}),
  'tools/list': () => ({ tools: Object.entries(TOOLS).map(([name, t]) => ({ name, description: t.about, inputSchema: { type: 'object', properties: t.props, required: t.need }, annotations: { readOnlyHint: !!t.read, openWorldHint: false } })) }),
  'tools/call': call,
};
function start() {
  const send = m => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n');
  let line = Promise.resolve(); // 같은 파일을 고치는 명령이 섞이지 않게 하나씩 한다
  const handle = async m => {
    if (m?.id === undefined || !m.method) return; // 알림에는 답하지 않는다
    if (!Object.hasOwn(METHODS, m.method)) return send({ id: m.id, error: { code: -32601, message: `'${m.method}'은(는) 없는 요청입니다` } });
    try { send({ id: m.id, result: await METHODS[m.method](m.params) }); } catch (e) { send({ id: m.id, error: { code: -32602, message: e.message } }); }
  };
  readline.createInterface({ input: process.stdin }).on('line', s => {
    if (!s.trim()) return;
    let m;
    try { m = JSON.parse(s); } catch { return send({ id: null, error: { code: -32700, message: 'JSON이 아닙니다' } }); }
    line = line.then(() => handle(m));
  }).on('close', () => line.then(() => process.exit(0)));
}
module.exports = { start };
if (require.main === module) start();
