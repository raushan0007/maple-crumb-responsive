// Screen Console server for the Maple & Crumb starter.
// Serves the bakery site, the original copy and the console, saves your design
// and the console's latest results, and tells the console when a file changes.
// No packages needed: run it with `npm start` or `node tools/server.js`.

const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const FIRST_PORT = Number(process.env.PORT) || 4817;
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2', '.woff': 'font/woff'
};

function newestChange(dir) {
  let newest = 0;
  let stack = [dir];
  while (stack.length) {
    const d = stack.pop();
    let entries = [];
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { continue; }
    for (const e of entries) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) stack.push(p);
      else { try { newest = Math.max(newest, fs.statSync(p).mtimeMs); } catch (err) {} }
    }
  }
  return newest;
}

function version() {
  let designTime = 0;
  try { designTime = fs.statSync(path.join(ROOT, 'design.json')).mtimeMs; } catch (e) {}
  return { site: Math.round(newestChange(path.join(ROOT, 'site'))), design: Math.round(designTime) };
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', c => { data += c; if (data.length > 2e6) req.destroy(); });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

function send(res, code, body, type) {
  res.writeHead(code, { 'Content-Type': type || 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

// Push a message to every open console when a file changes.
const listeners = new Set();
let lastSeen = JSON.stringify(version());
setInterval(() => {
  const now = JSON.stringify(version());
  if (now === lastSeen) return;
  lastSeen = now;
  for (const res of listeners) res.write(`data: ${now}\n\n`);
}, 700);
setInterval(() => { for (const res of listeners) res.write(': still here\n\n'); }, 25000);

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname === '/api/version') return send(res, 200, version());
    if (url.pathname === '/api/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
      res.write(`data: ${JSON.stringify(version())}\n\n`);
      listeners.add(res);
      req.on('close', () => listeners.delete(res));
      return;
    }
    if (url.pathname === '/api/design' && req.method === 'POST') {
      const design = JSON.parse(await readBody(req));
      fs.writeFileSync(path.join(ROOT, 'design.json'), JSON.stringify(design, null, 2) + '\n');
      return send(res, 200, { ok: true });
    }
    if (url.pathname === '/api/state' && req.method === 'POST') {
      const state = JSON.parse(await readBody(req));
      fs.writeFileSync(path.join(ROOT, 'console', 'state.json'), JSON.stringify(state, null, 2) + '\n');
      return send(res, 200, { ok: true });
    }
    // Static files
    let rel = decodeURIComponent(url.pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    const file = path.resolve(ROOT, '.' + rel);
    if (!file.startsWith(ROOT + path.sep)) return send(res, 403, 'Forbidden', 'text/plain');
    const base = path.relative(ROOT, file).split(path.sep)[0];
    if (!['site', 'original', 'console', 'design.json', 'index.html'].includes(base)) return send(res, 404, 'Not found', 'text/plain');
    fs.readFile(file, (err, data) => {
      if (err) return send(res, 404, 'Not found', 'text/plain');
      send(res, 200, data, TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream');
    });
  } catch (e) {
    send(res, 400, { ok: false, error: String(e.message || e) });
  }
});

function openBrowser(link) {
  if (process.env.NO_OPEN) return;
  const cmd = process.platform === 'darwin' ? ['open', [link]]
    : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', link]]
    : ['xdg-open', [link]];
  try { spawn(cmd[0], cmd[1], { stdio: 'ignore', detached: true }).unref(); } catch (e) {}
}

function listen(port, triesLeft) {
  server.once('error', err => {
    if (err.code === 'EADDRINUSE' && triesLeft > 0) return listen(port + 1, triesLeft - 1);
    console.error('Could not start the Screen Console: ' + err.message);
    process.exit(1);
  });
  server.listen(port, '127.0.0.1', () => {
    const link = `http://localhost:${port}/console/`;
    console.log(`Screen Console running at ${link}`);
    console.log(`The bakery site on its own: http://localhost:${port}/site/index.html`);
    console.log('Leave this running while you work. Press Ctrl+C to stop it.');
    openBrowser(link);
  });
}

listen(FIRST_PORT, 10);
