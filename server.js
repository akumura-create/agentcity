import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createStore, localDay } from './lib/store.js';
import { createEngine } from './lib/engine.js';
import { fetchSales, fetchProducts } from './lib/gumroad.js';
import { youtubeViews } from './lib/outcomes.js';
import { createStripe } from './lib/stripe.js';
import { createVidiq } from './lib/vidiq.js';
import { createWindsor } from './lib/windsor.js';
import { createStudio } from './lib/video.js';
import { createPosts } from './lib/posts.js';
import { createWorkshop } from './lib/workshop.js';
import { createAwake } from './lib/awake.js';
import { claudeAvailable, createClaudeRunner, createDemoRunner } from './lib/runner.js';
import { createOpenRouterRunner, OPENROUTER_KEY } from './lib/openrouter.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
const FILE_TYPES = { ...TYPES, '.pdf': 'application/pdf', '.md': 'text/plain; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json' };

export function createApp({ dataDir, outbox, demo, run, awake, vidiq, windsor, renderVideo, pdf, fetchFn, root = ROOT, siteDir = path.join(ROOT, '..', 'fresh-start', 'site'), videoDir = path.join(ROOT, '..', 'fresh-start', 'videos') }) {
  const store = createStore(dataDir);
  const orFile = path.join(dataDir, 'openrouter-key.txt');
  const openrouterKey = () => { try { return fs.readFileSync(orFile, 'utf8').trim(); } catch { return ''; } };
  const clients = new Set();
  // Keep the PC awake (Windows only) while a workday or autopilot shifts are on; off in demo.
  awake ??= createAwake({ enabled: !demo, onChange: on => console.log(on ? 'Keeping this PC awake while the team works.' : 'This PC may sleep again.') });
  let engine;
  const keepAwake = () => { if (engine) awake.set(engine.wantsAwake()); };
  const push = () => { keepAwake(); for (const res of clients) res.write('data: changed\n\n'); };
  let studio, workshop;
  const isVideoAgent = item => /video/i.test(store.config.agents.find(a => a.id === item.agentId)?.role ?? '');
  engine = createEngine({
    store, outbox, demo, seedFocus: !demo, onChange: push,
    // Scripts filed by autopilot become videos straight away. Making a video only writes a file.
    onApproved: item => {
      if (isVideoAgent(item) && studio) studio.make(item).catch(() => {});
      else workshop?.build(item).catch(e => console.error('Workshop:', e.message));
    },
    onAction: item => workshop.run(item),
    run: run ?? (demo ? createDemoRunner() : (() => {
      // Claude or OpenRouter, picked in the top bar; read on every call so a switch applies to the next agent run.
      const claude = createClaudeRunner(path.join(dataDir, 'sandbox'));
      const viaOpenRouter = createOpenRouterRunner({ key: openrouterKey, config: store.config, ...(fetchFn ? { fetchFn } : {}) });
      return opts => (store.config.aiProvider === 'openrouter' ? viaOpenRouter : claude)(opts);
    })()),
  });

  const posts = createPosts({
    file: path.join(dataDir, 'posts.json'), videoDir, onChange: push,
    call: vidiq ?? (demo ? async () => { throw new Error('Posting is off in demo mode'); } : createVidiq(path.join(dataDir, 'sandbox'))),
  });

  workshop = createWorkshop({ engine, store, root, posts, demo, videoDir, windsor: windsor ?? (demo ? null : createWindsor(path.join(dataDir, 'sandbox'))), ...(pdf ? { pdf } : {}), ...(fetchFn ? { fetchFn } : {}) });
  studio = createStudio({
    ask: engine.planVideo, log: engine.note, videoDir, siteDir, onChange: push, onVideo: v => workshop.video(v),
    renderVideo: renderVideo ?? (demo ? async () => { throw new Error('Video making is off in demo mode'); } : undefined),
  });
  const approvedItem = itemId => {
    const item = store.state.items.find(i => i.id === itemId);
    if (!item) throw new Error('No such item');
    return item;
  };
  // Approving a draft from a video agent starts its video straight away.
  const decide = (itemId, decision, note) => {
    return engine.decide(itemId, decision, note);
  };
  engine.setPostsSource(() => posts.snapshot().posts);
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
      if (req.method === 'GET' && url.pathname === '/api/state') return send(res, 200, { ...engine.snapshot(), publishReady: workshop.publishReady(), sellReady: workshop.sellReady(), openrouterReady: !!openrouterKey() });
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
        if (url.pathname === '/api/day') {
          if (b.stop) engine.stopDay(); else { engine.startDay(b.hours); setTimeout(work, 10); }
          return send(res, 200, { ok: true });
        }
        if (url.pathname === '/api/shift') {
          const snap = engine.snapshot();
          if (snap.shift) return send(res, 409, { error: 'A shift is already running' });
          if (!demo && snap.config.maxRunsPerDay - snap.runsToday < 2) return send(res, 429, { error: `All ${snap.config.maxRunsPerDay} agent runs for today are used. They reset at midnight, or raise the limit in Settings.` });
          engine.runShift().catch(e => console.error('Shift:', e.message));
          return send(res, 202, { ok: true });
        }
        if (url.pathname === '/api/open-folder') return send(res, 200, { dir: workshop.openFolder(b.slug) });
        if (url.pathname === '/api/decide') return send(res, 200, decide(b.id, b.decision, b.note));
        if (url.pathname === '/api/chat') return send(res, 200, { reply: await engine.chat(b.agentId, b.message) });
        if (url.pathname === '/api/revenue') { engine.addRevenue(b.amount, b.label); return send(res, 200, { ok: true }); }
        if (url.pathname === '/api/result') { engine.addResult(b.text); return send(res, 200, { ok: true }); }
        if (url.pathname === '/api/settings') {
          const { githubToken, stripeKey, openrouterKey: orKey, ...rest } = b;
          if (stripeKey) workshop.saveStripeKey(stripeKey);
          if (orKey) {
            if (!OPENROUTER_KEY.test(String(orKey).trim())) return send(res, 400, { error: 'That does not look like an OpenRouter key (it starts with sk-or-)' });
            fs.writeFileSync(orFile, String(orKey).trim(), { mode: 0o600 });
          }
          if (rest.aiProvider === 'openrouter' && !openrouterKey()) return send(res, 400, { error: 'Add an OpenRouter key first: get one at openrouter.ai/keys, then paste it in Settings.' });
          engine.updateSettings(rest);
          if (githubToken) workshop.saveToken(githubToken); else workshop.publishWaiting();
          if (typeof rest.googleVerification === 'string') workshop.refreshHub().catch(e => console.error('Home page:', e.message));
          return send(res, 200, { ok: true });
        }
        if (url.pathname === '/api/runs/reset') { engine.resetRuns(); setTimeout(work, 10); return send(res, 200, { ok: true }); }
        if (url.pathname === '/api/backup/test') return send(res, 200, await workshop.testBackup());
        if (url.pathname === '/api/outcomes/refresh') { await checkOutcomes(); return send(res, 200, { ok: true }); }
        if (url.pathname === '/api/evolve') {
          if (engine.snapshot().shift || evolving) return send(res, 409, { error: 'The team is busy. Try again after this shift.' });
          evolving = true;
          engine.evolve().catch(e => console.error('Review:', e.message)).finally(() => { evolving = false; });
          return send(res, 202, { ok: true });
        }
        if (url.pathname === '/api/evolve/rollback') { engine.rollbackEvolution(b.id); return send(res, 200, { ok: true }); }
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
      // What the team built. Sites run in a sandbox, so their scripts cannot call this API.
      const made = /^\/(sites|products)\/([a-z0-9][a-z0-9-]{0,80})\/([A-Za-z0-9._-]*)$/.exec(url.pathname);
      if (req.method === 'GET' && made) {
        const dir = made[1] === 'sites' ? workshop.sitesDir : workshop.productsDir;
        const file = path.join(dir, made[2], made[3] || 'index.html');
        if (file.startsWith(dir + path.sep) && FILE_TYPES[path.extname(file)] && fs.existsSync(file)) {
          res.writeHead(200, { 'content-type': FILE_TYPES[path.extname(file)], 'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
            'content-security-policy': 'sandbox allow-scripts allow-forms allow-popups allow-modals; connect-src \'none\'' });
          return res.end(fs.readFileSync(file));
        }
        return send(res, 404, { error: 'Not found' });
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

  function work() {
    keepAwake();
    if (engine.workdayDue()) {
      engine.workdayTry(); // one attempt per gap, even if it fails
      engine.runShift().catch(e => console.error('Workday shift:', e.message));
    } else if (engine.scheduleDue()) {
      store.state.lastShiftDay = localDay(); // one attempt per day, even if it fails
      store.save();
      engine.runShift().catch(e => console.error('Scheduled shift:', e.message));
    } else if (!demo && engine.autoDue()) {
      store.state.lastShiftAt = Date.now(); // one attempt per window, even if it fails
      store.save();
      engine.runShift().catch(e => console.error('Autopilot shift:', e.message));
    }
  }
  const tick = setInterval(work, 30000);
  tick.unref();

  // Sales sync is on once you put your Gumroad access token in data/gumroad-token.txt.
  let lastError = '';
  async function syncSales() {
    if (!demo && workshop.sellReady()) {
      const since = localDay().slice(0, 7) + '-01';
      try { engine.setStripeSales(await createStripe(workshop.stripeKey(), fetchFn ?? fetch).sales(since), since); } catch (e) { console.error('Stripe:', e.message); }
    }
    let token = '';
    try { token = fs.readFileSync(path.join(dataDir, 'gumroad-token.txt'), 'utf8').trim(); } catch { return; }
    if (!token) return;
    const since = localDay().slice(0, 7) + '-01';
    try {
      engine.setGumroadSales(await fetchSales(token, since), since);
      engine.setListings(await fetchProducts(token)); // public product links for pages, videos and captions
      lastError = '';
    } catch (e) {
      if (e.message !== lastError) console.error('Gumroad:', e.message);
      lastError = e.message;
    }
  }
  const sales = setInterval(syncSales, 10 * 60 * 1000);
  sales.unref();
  if (!demo) server.on('listening', syncSales);

  // Outcomes: public YouTube view counts, and where each post landed. Read only.
  let evolving = false, checking = null;
  function checkOutcomes() {
    if (demo) return Promise.resolve();
    return checking ??= (async () => {
      try { await posts.refresh(); } catch (e) { console.error('Post status:', e.message); }
      const ids = [...new Set(engine.shipped().map(s => s.youtubeId).filter(Boolean))].slice(0, 40);
      const views = {};
      for (const vid of ids) {
        try { views[vid] = await youtubeViews(vid, fetchFn ?? fetch); } catch (e) { console.error('Views:', vid, e.message); }
      }
      engine.setViews(views);
      // Store links must open, or the funnel is broken.
      for (const l of engine.links().filter(x => x.kind === 'listing').slice(0, 10)) {
        const r = await (fetchFn ?? fetch)(l.url, { signal: AbortSignal.timeout(20000) }).catch(() => null);
        if (!r?.ok) engine.log('ledger', `Store link not loading (${r?.status ?? 'no answer'}): ${l.url}`);
      }
    })().finally(() => { checking = null; });
  }
  const outcomes = setInterval(() => checkOutcomes().catch(() => {}), 6 * 3600 * 1000);
  outcomes.unref();
  if (!demo) server.on('listening', () => setTimeout(() => checkOutcomes().catch(() => {}), 20000).unref());
  // Cards held for steps the city now does by itself are taken over by autopilot.
  if (!demo) server.on('listening', () => setTimeout(() => { try { engine.releaseHeld(); } catch (e) { console.error('Release:', e.message); } }, 5000).unref());
  if (!demo) server.on('listening', keepAwake);
  server.on('close', () => { awake.stop(); clearInterval(tick); clearInterval(sales); clearInterval(outcomes); });

  return { server, engine, store, workshop };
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
  // Ctrl+C: exit normally, so the keep-awake helper is stopped too.
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGBREAK']) process.on(sig, () => process.exit(0));
}
