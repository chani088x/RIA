/* 프로젝트 파일 하나를 에디터로 여는 작은 서버. 이 컴퓨터에서만 들어올 수 있다.
   파일이 다른 곳(명령줄, MCP)에서 바뀌면 열려 있는 에디터에 알린다. */
'use strict';
const fs = require('node:fs'), path = require('node:path'), http = require('node:http'), { spawn } = require('node:child_process');
const Core = require('./core.js');
const { replaceFile } = require('./project.js');

const FILES = { 'index.html': 'text/html', 'viewer.html': 'text/html', ...Object.fromEntries(['runtime', 'geom', 'psd', 'encode', 'core', 'sample', 'editor', 'viewport', 'timeline', 'panels', 'film'].map(n => [n + '.js', 'text/javascript'])) };
const stamp = file => { const s = fs.statSync(file); return `${s.mtimeMs}-${s.size}`; };

function serve(file, { port = 0, browser = true, page = '' } = {}) {
  const open = new Set();
  const server = http.createServer((req, res) => {
    const end = (code, body = '', head = {}) => { res.writeHead(code, { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...head }); res.end(body); };
    const at = server.address().port, url = req.url.split('?')[0];
    // 다른 웹사이트가 주소를 속여 들어오거나(Host) 몰래 저장하는 것(X-Bone)을 막는다
    if (![`127.0.0.1:${at}`, `localhost:${at}`].includes(req.headers.host)) return end(403);
    try {
      if (req.method === 'GET' && url === '/project') {
        if (!fs.existsSync(file)) return end(404);
        const version = stamp(file); // 읽는 사이에 바뀌어도 다음 저장이 막히도록 먼저 적는다
        return end(200, fs.readFileSync(file), { 'Content-Type': 'application/json', 'X-Version': version, 'X-Name': encodeURIComponent(path.basename(file)) }); // 흘려보내면 그동안 파일이 열려 있어 저장을 막는다
      }
      if (req.method === 'GET' && url === '/events') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
        res.write(': 연결됨\n\n'); open.add(res);
        return void req.on('close', () => open.delete(res));
      }
      if (req.method === 'PUT' && url === '/project') {
        if (!req.headers['x-bone']) return end(403);
        const parts = [];
        req.on('data', d => parts.push(d));
        return void req.on('end', () => {
          try {
            if (fs.existsSync(file) && req.headers['x-bone'] !== stamp(file) && req.headers['x-bone'] !== 'force') return end(409);
            const bytes = Buffer.concat(parts);
            Core.read(bytes); // 깨진 내용으로 덮지 않는다
            replaceFile(file, [bytes]);
            end(200, '', { 'X-Version': last = stamp(file) });
          } catch (e) { end(500, e.message); }
        });
      }
      const name = url.slice(1) || 'index.html';
      if (req.method === 'GET' && Object.hasOwn(FILES, name)) return end(200, fs.readFileSync(path.join(__dirname, name)), { 'Content-Type': FILES[name] + '; charset=utf-8' });
      end(404);
    } catch (e) { end(500, e.message); }
  });
  let last = fs.existsSync(file) ? stamp(file) : '';
  // 저장은 파일을 통째로 바꾸므로 fs.watch 대신 시각을 본다
  const timer = setInterval(() => {
    const now = fs.existsSync(file) ? stamp(file) : last;
    if (now !== last) { last = now; for (const r of open) r.write(`data: ${now}\n\n`); }
  }, 500);
  server.on('close', () => clearInterval(timer));
  return new Promise((ok, no) => {
    server.on('error', e => no(e.code === 'EADDRINUSE' ? new Error(`포트 ${port}은(는) 이미 쓰고 있습니다. 다른 번호를 주세요`) : e));
    server.listen(port, '127.0.0.1', () => {
      const url = `http://127.0.0.1:${server.address().port}/${page}#project`;
      const show = () => {
        const [cmd, ...args] = { win32: ['rundll32', 'url.dll,FileProtocolHandler', url], darwin: ['open', url] }[process.platform] || ['xdg-open', url];
        spawn(cmd, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
      };
      if (browser) show();
      ok({ url, server, show, watched: () => open.size > 0 });
    });
  });
}
module.exports = { serve };
