import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createStore, localDay } from './lib/store.js';
import { createEngine } from './lib/engine.js';
import { fetchSales } from './lib/gumroad.js';
import { createVidiq } from './lib/vidiq.js';
import { createStudio } from './lib/video.js';
import { createPosts } from './lib/posts.js';
import { claudeAvailable, createClaudeRunner, createDemoRunner } from './lib/runner.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };

export function createApp({ dataDir, outbox, demo, run, vidiq, renderVideo, siteDir = path.join(ROOT, '..', 'fresh-start', 'site'), videoDir = path.join(ROOT, '..', 'fresh-start', 'videos') }) {
  const store = createStore(dataDir);
  const clients = new Set();
  const push = () => { for (const res of clients) res.write('data: changed\n\n'); };
  const engine = createEngine({
    store, outbox, demo, onChange: push,
    run: run ?? (demo ? createDemoRunner() : createClaudeRunner(path.join(dataDir, 'sandbox'))),
  });

  const posts = createPosts({
    file: path.join(dataDir, 'posts.json'), videoDir, onChange: push,
    call: vidiq ?? (demo ? async () => { throw new Error('Posting is off in demo mode'); } : createVidiq(path.join(dataDir, 'sandbox'))),
  });

  const studio = createStudio({
    ask: engine.planVideo, log: engine.note, videoDir, siteDir, onChange: push,
    renderVideo: renderVideo ?? (demo ? async () => { throw new Error('Video making is off in demo mode'); } : undefined),
  });
  const approvedItem = itemId => {
    const item = store.state.items.find(i => i.id === itemId);
    if (!item) throw new Error('No such item');
    return item;
  };
  // Approving a draft from a video agent starts its video straight away.
  const decide = (itemId, decision, note) => {
    const item = engine.decide(itemId, decision, note);
    if (decision === 'approve' && /video/i.test(store.config.agents.find(a => a.id === item.agentId)?.role ?? '')) studio.make(item).catch(() => {});
    return item;
  };
  const postsView = () => {
    const view = posts.snapshot();
    return { ...view, studio: studio.snapshot(), meta: Object.fromEntries(view.videos.map(v => [v, studio.meta(v)]).filter(([, m]) => m)) };
  };

  const send = (res, code, body, type = 'application/json') => {
    res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
    res.end(type === 'application/json' ? JSON.stringify(body) : body);
  };

  const readBody = req => new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', d => { raw += d; if (raw.length > 20000) { reject(new Error('Too large')); req.destroy(); } });
    req.on('end', () => { try { resolve(JSON.parse(raw || '{}')); } catch { reject(new Error('Bad JSON')); } });
  });

  const server = http.createServer(async (req, res) => {
    // Loopback only, and refuse other host names or origins so a website cannot drive the agents.
    const host = req.headers.host ?? '';
    if (!/^(127\.0\.0\.1|localhost):\d+$/.test(host)) return send(res, 403, { error: 'Forbidden' });
    if (req.headers.origin && req.headers.origin !== `http://${host}`) return send(res, 403, { error: 'Forbidden' });
    const url = new URL(req.url, `http://${host}`);
    try {
      if (req.method === 'GET' && url.pathname === '/api/state') return send(res, 200, engine.snapshot());
      if (req.method === 'GET' && url.pathname === '/api/posts') return send(res, 200, postsView());
      if (req.method === 'GET' && url.pathname === '/api/stream') {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
        res.write('data: hello\n\n');
        clients.add(res);
        return req.on('close', () => clients.delete(res));
      }
      if (req.method === 'POST') {
        if (!/^application\/json/.test(req.headers['content-type'] ?? '')) return send(res, 415, { error: 'JSON only' });
        const b = await readBody(req);
        if (url.pathname === '/api/shift') {
          if (engine.snapshot().shift) return send(res, 409, { error: 'A shift is already running' });
          engine.runShift().catch(e => console.error('Shift:', e.message));
          return send(res, 202, { ok: true });
        }
        if (url.pathname === '/api/decide') return send(res, 200, decide(b.id, b.decision, b.note));
        if (url.pathname === '/api/chat') return send(res, 200, { reply: await engine.chat(b.agentId, b.message) });
        if (url.pathname === '/api/revenue') { engine.addRevenue(b.amount, b.label); return send(res, 200, { ok: true }); }
        if (url.pathname === '/api/result') { engine.addResult(b.text); return send(res, 200, { ok: true }); }
        if (url.pathname === '/api/settings') { engine.updateSettings(b); return send(res, 200, { ok: true }); }
        if (url.pathname === '/api/posts/schedule') { posts.schedule(b); return send(res, 202, { ok: true }); }
        if (url.pathname === '/api/posts/refresh') { await posts.refresh(); return send(res, 200, postsView()); }
        if (url.pathname === '/api/video') { studio.make(approvedItem(b.id)).catch(() => {}); return send(res, 202, { ok: true }); }
        return send(res, 404, { error: 'Not found' });
      }
      // Preview of a finished video. Only names that are in the video folder are served.
      if (req.method === 'GET' && url.pathname.startsWith('/videos/')) {
        const name = decodeURIComponent(url.pathname.slice(8));
        if (posts.snapshot().videos.includes(name)) return send(res, 200, fs.readFileSync(path.join(videoDir, name)), 'video/mp4');
      }
      if (req.method === 'GET') {
        const file = path.join(PUBLIC, url.pathname === '/' ? 'index.html' : url.pathname);
        if (file.startsWith(PUBLIC + path.sep) && TYPES[path.extname(file)] && fs.existsSync(file)) {
          return send(res, 200, fs.readFileSync(file), TYPES[path.extname(file)]);
        }
      }
      return send(res, 404, { error: 'Not found' });
    } catch (e) {
      return send(res, 400, { error: e.message });
    }
  });

  const tick = setInterval(() => {
    if (engine.scheduleDue()) {
      store.state.lastShiftDay = localDay(); // one attempt per day, even if it fails
      store.save();
      engine.runShift().catch(e => console.error('Scheduled shift:', e.message));
    }
  }, 30000);
  tick.unref();

  // Sales sync is on once you put your Gumroad access token in data/gumroad-token.txt.
  let lastError = '';
  async function syncSales() {
    let token = '';
    try { token = fs.readFileSync(path.join(dataDir, 'gumroad-token.txt'), 'utf8').trim(); } catch { return; }
    if (!token) return;
    const since = localDay().slice(0, 7) + '-01';
    try {
      engine.setGumroadSales(await fetchSales(token, since), since);
      lastError = '';
    } catch (e) {
      if (e.message !== lastError) console.error('Gumroad:', e.message);
      lastError = e.message;
    }
  }
  const sales = setInterval(syncSales, 10 * 60 * 1000);
  sales.unref();
  if (!demo) server.on('listening', syncSales);
  server.on('close', () => { clearInterval(tick); clearInterval(sales); });

  return { server, engine, store };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let demo = process.argv.includes('--demo');
  if (!demo && !claudeAvailable()) {
    console.log('Claude Code was not found, starting in demo mode.');
    demo = true;
  }
  const port = Number(process.env.PORT) || (demo ? 5191 : 5190);
  const dataDir = path.join(ROOT, demo ? 'data-demo' : 'data');
  const { server } = createApp({ dataDir, outbox: path.join(ROOT, demo ? 'outbox-demo' : 'outbox'), demo });
  const url = `http://localhost:${port}`;
  const openBrowser = () => {
    if (process.argv.includes('--open') && process.platform === 'win32') spawn('cmd', ['/c', 'start', '', url], { stdio: 'ignore', windowsHide: true });
  };
  server.on('error', e => { if (e.code === 'EADDRINUSE') openBrowser(); console.error(e.code === 'EADDRINUSE' ? `Port ${port} is already in use. Is Agent City already open?` : e.message); process.exit(1); });
  server.listen(port, '127.0.0.1', () => { console.log(`Agent City${demo ? ' (demo)' : ''} on ${url}`); openBrowser(); });
}
