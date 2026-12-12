import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createStore } from '../lib/store.js';
import { createEngine } from '../lib/engine.js';
import { createWorkshop, nextSlot, nextPacificMidnight } from '../lib/workshop.js';
import { createApp } from '../server.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'workshop-'));
const HTML = '<!doctype html><html><head><title>Tip jar</title></head><body>hi</body></html>';

function setup({ fetchFn, scheduled = [], auto = false, schedule, wait } = {}) {
  const root = tmp(), store = createStore(path.join(root, 'data'));
  Object.assign(store.config, { autoPost: auto, autoPublish: auto });
  let workshop;
  const engine = createEngine({ store, demo: false, outbox: path.join(root, 'outbox'), run: async () => '', onAction: item => workshop.run(item) });
  const posts = {
    snapshot: () => ({ posts: scheduled, accounts: [{ name: 'me', platform: 'YOUTUBE' }] }),
    schedule: schedule ?? (p => { scheduled.push({ ...p, at: new Date(p.at).toISOString(), state: 'scheduled' }); return { job: Promise.resolve() }; }),
  };
  workshop = createWorkshop({ engine, store, root, posts, pdf: async (html, file) => fs.writeFileSync(file, '%PDF'), fetchFn, wait,
    shoot: async shots => shots.map(x => { if (x.file) fs.writeFileSync(x.file, 'PNG'); else x.buffer = Buffer.from('PNG'); return x; }) });
  return { root, store, engine, workshop, scheduled };
}
const item = (over = {}) => ({ id: 'abcd1234', agentId: 'forge', title: 'Tip jar', task: 't', body: HTML, ventureId: 'v1', make: 'site', ...over });

test('a built page goes live on this computer and offers a one-tap publish', async () => {
  const { root, engine, workshop } = setup();
  await workshop.build(item());
  assert.ok(fs.existsSync(path.join(root, 'sites', 'tip-jar-abcd', 'index.html')));
  const s = engine.snapshot();
  assert.equal(s.built[0].open, '/sites/tip-jar-abcd/');
  const card = s.items.find(i => i.action?.type === 'publish_site');
  assert.match(card.risk, /public/);
  await workshop.build(item());
  assert.equal(engine.snapshot().items.filter(i => i.action?.type === 'publish_site').length, 1, 'no duplicate cards');
});

test('a printable becomes a PDF and waits for checkout, with no card for the owner', async () => {
  const { root, engine, workshop, store } = setup();
  await workshop.build(item({ make: 'printable', title: '2027 Planner' }));
  assert.ok(fs.existsSync(path.join(root, 'products', '2027-planner-abcd', '2027-planner-abcd.pdf')));
  assert.equal(engine.snapshot().items.filter(i => i.action?.type === 'list_product').length, 0);
  assert.equal(store.state.built.find(b => b.key === 'product:2027-planner-abcd').sale, 'waiting');
});

test('with a Stripe key, a finished product goes on sale by itself: download page, product, price, link', async () => {
  const stripeCalls = [];
  const ok = body => ({ ok: true, status: 200, json: async () => body });
  const fetchFn = async (url, o = {}) => {
    if (url.startsWith('https://api.stripe.com')) {
      if (o.method === 'GET') return ok({ data: [] }); // no product from an earlier try
      stripeCalls.push([url.replace('https://api.stripe.com/v1', ''), o.body, o.headers['idempotency-key']]);
      if (url.endsWith('/products')) return ok({ id: 'prod_1' });
      if (url.endsWith('/prices')) return ok({ id: 'price_1' });
      if (url.endsWith('/payment_links')) return ok({ id: 'plink_1', url: 'https://buy.stripe.com/abc' });
    }
    if (o.method === 'HEAD') return { ok: true };
    if (url.endsWith('/repos/me/sites')) return ok({ default_branch: 'main' });
    if (url.includes('/contents/') && (o.method ?? 'GET') === 'GET') return { ok: false, status: 404, json: async () => ({}) };
    if (url.endsWith('/pages')) return ok({ html_url: 'https://me.github.io/sites/' });
    return ok({});
  };
  const { root, store, workshop } = setup({ fetchFn });
  Object.assign(store.config, { publishRepo: 'me/sites' });
  fs.writeFileSync(path.join(store.dir, 'github-token.txt'), 'github_pat_x');
  fs.writeFileSync(path.join(store.dir, 'stripe-key.txt'), 'rk_live_' + 'a'.repeat(30));
  const body = '<!doctype html><html><head><title>Habit Grid</title><meta name="description" content="A 31-day habit grid."><meta name="price" content="12"></head><body>x</body></html>';
  await workshop.build(item({ make: 'printable', body, title: 'Habit Grid' }));
  const b = store.state.built.find(x => x.key === 'product:habit-grid-abcd');
  assert.equal(b.listedUrl, 'https://buy.stripe.com/abc');
  assert.equal(b.sale, 'on sale');
  assert.deepEqual(stripeCalls.map(c => c[0]), ['/products', '/prices', '/payment_links']);
  assert.match(stripeCalls[1][1], /unit_amount=1200/);
  assert.match(stripeCalls[0][1], /tax_code=txcd_10503000/); // Managed Payments needs a digital-goods tax code
  assert.match(decodeURIComponent(stripeCalls[2][1]), new RegExp(`after_completion\\[redirect\\]\\[url\\]=https://me\\.github\\.io/sites/dl/${b.dl}/`));
  assert.ok(stripeCalls.every(c => /^agentcity-habit-grid-abcd-/.test(c[2])), 'a retry never makes a second product');
  assert.match(fs.readFileSync(path.join(root, 'products', 'habit-grid-abcd', 'download.html'), 'utf8'), /noindex/);
});

test('publishing pushes the page to GitHub Pages only after the tap', async () => {
  const calls = [];
  const fetchFn = async (url, opts) => {
    calls.push([opts.method, url.replace('https://api.github.com', '')]);
    if (url.includes('indexnow')) { assert.equal(opts.headers.authorization, undefined); return { ok: true, status: 202 }; } // never sent the GitHub token
    assert.equal(opts.headers.authorization, 'Bearer tok');
    const ok = body => ({ ok: true, status: 200, json: async () => body });
    if (url.endsWith('/repos/me/sites')) return ok({ default_branch: 'main' });
    if (opts.method === 'GET' && url.includes('/contents/')) return { ok: false, status: 404, json: async () => ({}) };
    if (opts.method === 'GET' && url.endsWith('/pages')) return { ok: false, status: 404, json: async () => ({}) };
    if (opts.method === 'POST') return ok({ html_url: 'https://me.github.io/sites/' });
    return ok({});
  };
  const { store, engine, workshop } = setup({ fetchFn });
  fs.writeFileSync(path.join(store.dir, 'github-token.txt'), 'tok');
  engine.updateSettings({ publishRepo: 'me/sites' });
  await workshop.build(item());
  assert.equal(calls.length, 0);
  const card = engine.snapshot().items.find(i => i.action?.type === 'publish_site');
  assert.match(card.summary, /me\.github\.io\/sites\/tip-jar-abcd/);
  engine.decide(card.id, 'approve');
  await new Promise(r => setTimeout(r, 20));
  assert.deepEqual(calls.slice(0, 5).map(c => c[0]), ['GET', 'GET', 'PUT', 'GET', 'POST']);
  // then the store home page, sitemap and robots file, so search engines find every page
  const hub = calls.slice(5).filter(c => c[0] === 'PUT').map(c => c[1].split('/contents/')[1]);
  assert.deepEqual(hub.slice(0, 3), ['index.html', 'sitemap.xml', 'robots.txt']);
  assert.match(hub[3], /^[0-9a-f]{32}\.txt$/); // the IndexNow key file
  // and search engines are told about the new pages, once
  assert.ok(calls.some(c => c[0] === 'POST' && c[1] === 'https://api.indexnow.org/indexnow'));
  assert.equal(store.state.indexNowSent.length, 2);
  const s = engine.snapshot();
  assert.equal(s.items.find(i => i.id === card.id).status, 'approved');
  assert.equal(s.built[0].published, 'https://me.github.io/sites/tip-jar-abcd/');
});

test('publishing without a token fails cleanly and says why', async () => {
  const { engine, workshop } = setup();
  await workshop.build(item());
  const card = engine.snapshot().items.find(i => i.action?.type === 'publish_site');
  engine.decide(card.id, 'approve');
  await new Promise(r => setTimeout(r, 10));
  const after = engine.snapshot().items.find(i => i.id === card.id);
  assert.equal(after.status, 'failed');
  assert.match(after.result, /token/);
});

test('a finished video becomes a ready post, scheduled only on the tap', async () => {
  const { engine, workshop, scheduled } = setup();
  workshop.video({ name: 'city-a-1.mp4', title: 'T', caption: 'C' });
  const card = engine.snapshot().items.find(i => i.action?.type === 'schedule_post');
  assert.equal(scheduled.length, 0);
  assert.throws(() => engine.decide(card.id, 'redo', 'x'), /action/);
  engine.decide(card.id, 'approve');
  await new Promise(r => setTimeout(r, 10));
  assert.equal(scheduled.length, 1);
  assert.equal(engine.snapshot().items.find(i => i.id === card.id).status, 'approved');
});

test('the next post slot skips days already taken', () => {
  const now = new Date(2026, 11, 10, 12, 0);
  const first = nextSlot([], now);
  assert.equal(new Date(first).getHours(), 18);
  assert.equal(new Date(nextSlot([first], now)).getDate(), 11);
});

test('built sites are served sandboxed so they cannot drive the city', async t => {
  const root = tmp();
  const { server, workshop } = createApp({ dataDir: path.join(root, 'data'), outbox: path.join(root, 'out'), demo: true, root });
  fs.mkdirSync(path.join(workshop.sitesDir, 'tip-jar-abcd'), { recursive: true });
  fs.writeFileSync(path.join(workshop.sitesDir, 'tip-jar-abcd', 'index.html'), HTML);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const r = await fetch(base + '/sites/tip-jar-abcd/');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-security-policy'), /sandbox/);
  assert.equal((await fetch(base + '/sites/..%2f..%2fserver.js/')).status, 404);
  assert.equal((await fetch(base + '/sites/tip-jar-abcd/..%2f..%2fx.html')).status, 404);
  // a sandboxed page sends Origin: null, which the API refuses
  assert.equal((await fetch(base + '/api/state', { headers: { origin: 'null' } })).status, 403);
});

test('fully automatic: sites publish and videos get scheduled with no tap', async () => {
  const calls = [];
  const fetchFn = async (url, opts) => {
    calls.push(opts.method);
    const ok = body => ({ ok: true, status: 200, json: async () => body });
    if (url.endsWith('/repos/me/sites')) return ok({ default_branch: 'main' });
    if (opts.method === 'GET') return { ok: false, status: 404, json: async () => ({}) };
    return ok({ html_url: 'https://me.github.io/sites/' });
  };
  const { store, engine, workshop, scheduled } = setup({ fetchFn, auto: true });
  fs.writeFileSync(path.join(store.dir, 'github-token.txt'), 'tok');
  engine.updateSettings({ publishRepo: 'me/sites' });
  await workshop.build(item());
  workshop.video({ name: 'clip.mp4', title: 'Clip', caption: 'c' });
  await new Promise(r => setTimeout(r, 20));
  const s = engine.snapshot();
  assert.equal(s.items.filter(i => i.status === 'waiting').length, 0);
  assert.ok(s.items.every(i => i.auto && i.status === 'approved'), JSON.stringify(s.items.map(i => [i.status, i.result])));
  assert.equal(scheduled.length, 1);
  assert.equal(calls.length, 14); // the page (5 calls), the store home page, sitemap, robots and IndexNow key files (8), and the IndexNow ping (1)
});

test('two pages published at the same moment both go live when GitHub says a file changed under them', async () => {
  const files = {}, conflicted = new Set();
  let busy = 0, overlap = false;
  const ok = body => ({ ok: true, status: 200, json: async () => body });
  const fetchFn = async (url, opts) => {
    const u = url.replace('https://api.github.com', '').replace(/\?.*/, '');
    if (u === '/repos/me/sites') return ok({ default_branch: 'main' });
    if (u.includes('/contents/') && opts.method === 'GET') return files[u] ? ok(files[u]) : { ok: false, status: 404, json: async () => ({}) };
    if (u.includes('/contents/') && opts.method === 'PUT') {
      if (busy++) overlap = true;
      await new Promise(r => setTimeout(r, 1));
      busy--;
      const b = JSON.parse(opts.body);
      // The first write of each file loses a race with someone else, as GitHub reports it.
      if (!conflicted.has(u)) { conflicted.add(u); files[u] = { sha: 'other', content: Buffer.from('someone else').toString('base64') }; return { ok: false, status: 409, json: async () => ({ message: 'is at other but expected nothing' }) }; }
      if ((files[u]?.sha ?? undefined) !== b.sha) return { ok: false, status: 409, json: async () => ({ message: `is at ${files[u]?.sha} but expected ${b.sha}` }) };
      files[u] = { sha: `s${Object.keys(files).length}${Math.random()}`, content: b.content };
      return ok({ content: files[u] });
    }
    if (opts.method === 'GET') return { ok: false, status: 404, json: async () => ({}) };
    return ok({ html_url: 'https://me.github.io/sites/' });
  };
  const { store, engine, workshop } = setup({ fetchFn, auto: true, wait: async () => {} });
  const logs = [], log = engine.log;
  engine.log = (id, text) => { logs.push(text); return log(id, text); };
  fs.writeFileSync(path.join(store.dir, 'github-token.txt'), 'tok');
  engine.updateSettings({ publishRepo: 'me/sites' });
  await Promise.all([workshop.build(item()), workshop.build(item({ id: 'efgh5678', title: 'Barbershop fill-ins' }))]);
  await new Promise(r => setTimeout(r, 100));
  const cards = engine.snapshot().items.filter(i => i.action?.type === 'publish_site');
  assert.equal(cards.length, 2);
  assert.ok(cards.every(c => c.status === 'approved'), JSON.stringify(cards.map(c => [c.status, c.result])));
  assert.equal(engine.snapshot().built.filter(b => b.published).length, 2);
  assert.ok(!logs.some(l => /Could not|409/.test(l)), logs.join('\n'));
  assert.ok(!overlap, 'writes go one at a time');
  assert.ok(files['/repos/me/sites/contents/tip-jar-abcd/index.html'] && files['/repos/me/sites/contents/barbershop-fill-ins-efgh/index.html']);
});

test('a token pasted in Settings is saved locally and releases waiting sites', async () => {
  const calls = [];
  const fetchFn = async (url, opts) => {
    calls.push(opts.method);
    const ok = body => ({ ok: true, status: 200, json: async () => body });
    if (url.endsWith('/repos/me/sites')) return ok({ default_branch: 'main' });
    if (opts.method === 'GET') return { ok: false, status: 404, json: async () => ({}) };
    return ok({ html_url: 'https://me.github.io/sites/' });
  };
  const { store, engine, workshop } = setup({ fetchFn, auto: true });
  engine.updateSettings({ publishRepo: 'me/sites' });
  await workshop.build(item());
  assert.equal(engine.snapshot().items.find(i => i.action?.type === 'publish_site').status, 'waiting');
  assert.throws(() => workshop.saveToken('hello'), /GitHub token/);
  workshop.saveToken('github_pat_' + 'a'.repeat(40));
  assert.equal(fs.readFileSync(path.join(store.dir, 'github-token.txt'), 'utf8'), 'github_pat_' + 'a'.repeat(40));
  await new Promise(r => setTimeout(r, 20));
  assert.equal(engine.snapshot().items.find(i => i.action?.type === 'publish_site').status, 'approved');
  assert.equal(calls.length, 14); // the page (5 calls), the store home page, sitemap, robots and IndexNow key files (8), and the IndexNow ping (1)
  assert.ok(!JSON.stringify(engine.snapshot()).includes('github_pat_'));
});

test('a product gets its cover art, price and listing notes', async () => {
  const { workshop, root } = setup();
  const body = '<!doctype html><html><head><title>Habit Grid</title><meta name="description" content="A 31-day habit grid."><meta name="price" content="7"></head><body>x</body></html>';
  await workshop.build(item({ make: 'printable', body, title: 'Habit Grid' }));
  for (const f of ['cover.png', 'thumbnail.png', 'icon.png', 'pin.png']) assert.ok(fs.existsSync(path.join(root, 'products', 'habit-grid-abcd', f)), f);
  assert.match(fs.readFileSync(path.join(root, 'products', 'habit-grid-abcd', 'listing.md'), 'utf8'), /Price: \$7/);
  assert.throws(() => workshop.openFolder('../etc'), /Bad name/);
});

test('a new site gets an icon built in', async () => {
  const { workshop, root } = setup();
  await workshop.build(item());
  assert.match(fs.readFileSync(path.join(root, 'sites', 'tip-jar-abcd', 'index.html'), 'utf8'), /<link rel="icon" href="data:image\/png;base64,/);
});

test('YouTube\'s daily limit only holds back YouTube: Instagram goes now, YouTube later, 3 a day, oldest first', async () => {
  const root = tmp(), store = createStore(path.join(root, 'data'));
  Object.assign(store.config, { autoPost: true });
  let workshop, clock = Date.parse('2030-01-01T20:00:00Z'), full = true; // noon Pacific, today's uploads used
  const engine = createEngine({ store, demo: false, outbox: path.join(root, 'outbox'), run: async () => '', onAction: item => workshop.run(item) });
  const list = [], tries = [];
  const posts = {
    snapshot: () => ({ posts: list, accounts: [{ platform: 'YOUTUBE' }, { platform: 'INSTAGRAM' }] }),
    schedule: p => {
      const refused = full && p.only.includes('YOUTUBE');
      tries.push({ video: p.video, only: p.only });
      list.push({ video: p.video, at: p.at, state: refused ? 'problem' : 'scheduled',
        note: refused ? "May or may not be scheduled, so check vidIQ first. Nothing was published: today's 3 YouTube uploads through vidIQ are used. The count resets at midnight Pacific Time (2030-01-02T08:00:00.000Z)." : '' });
      return { job: Promise.resolve() };
    },
  };
  workshop = createWorkshop({ engine, store, root, posts, now: () => clock });
  const drain = async () => { for (let n = 0; n < 20; n++) { await new Promise(r => setTimeout(r, 5)); if (!workshop.postNext(clock) && !store.state.items.some(i => i.status === 'running')) return; } };
  for (const v of ['a', 'b', 'c', 'd']) workshop.video({ name: `${v}.mp4`, title: v.toUpperCase(), caption: 'c' });
  await drain();
  const cards = () => store.state.items.filter(i => i.action?.type === 'schedule_post');
  assert.deepEqual(tries.map(t => `${t.video} ${t.only}`), ['a.mp4 YOUTUBE,INSTAGRAM', 'a.mp4 INSTAGRAM', 'b.mp4 INSTAGRAM', 'c.mp4 INSTAGRAM', 'd.mp4 INSTAGRAM'],
    'once the limit is known, the others go straight to Instagram');
  assert.ok(cards().every(c => c.status === 'waiting' && c.action.done.join() === 'INSTAGRAM'));
  assert.match(cards()[0].result, /^On Instagram\. YouTube goes out .+ \(daily limit of 3\)\.$/);
  assert.deepEqual(cards().map(c => new Date(c.retryAt).toISOString()),
    ['2030-01-02T08:05:00.000Z', '2030-01-02T08:20:00.000Z', '2030-01-02T08:35:00.000Z', '2030-01-03T08:05:00.000Z'], 'at most 3 a day, oldest first');
  // After the reset, the retries post only YouTube; Instagram is never posted twice.
  full = false; tries.length = 0; clock = Date.parse('2030-01-02T09:00:00Z');
  await drain();
  assert.deepEqual(tries.map(t => `${t.video} ${t.only}`), ['a.mp4 YOUTUBE', 'b.mp4 YOUTUBE', 'c.mp4 YOUTUBE']);
  assert.deepEqual(cards().map(c => c.status), ['approved', 'approved', 'approved', 'waiting']);
  clock = Date.parse('2030-01-03T09:00:00Z');
  await drain();
  assert.deepEqual(tries.at(-1), { video: 'd.mp4', only: ['YOUTUBE'] });
  assert.equal(cards()[3].status, 'approved');
});

test('YouTube\'s limit with no Instagram account just waits for the next Pacific day', async () => {
  const scheduled = [];
  const schedule = p => { scheduled.push({ video: p.video, state: 'problem', note: "Nothing was published: today's 3 YouTube uploads through vidIQ are used. The count resets at midnight Pacific Time." }); return { job: Promise.resolve() }; };
  const { workshop, store } = setup({ auto: true, scheduled, schedule });
  workshop.video({ name: 'a.mp4', title: 'A', caption: 'c' });
  await new Promise(r => setTimeout(r, 20));
  const card = store.state.items.find(i => i.action?.type === 'schedule_post');
  assert.equal(card.status, 'waiting');
  assert.equal(card.retryAt, nextPacificMidnight(Date.now()) + 5 * 60000);
  assert.match(card.result, /^YouTube goes out .+ \(daily limit of 3\)\.$/);
});

test('Pacific midnight follows daylight saving', () => {
  assert.equal(new Date(nextPacificMidnight(Date.parse('2030-01-01T20:00:00Z'))).toISOString(), '2030-01-02T08:00:00.000Z');
  assert.equal(new Date(nextPacificMidnight(Date.parse('2030-07-01T20:00:00Z'))).toISOString(), '2030-07-02T07:00:00.000Z');
  assert.equal(new Date(nextPacificMidnight(Date.parse('2030-03-09T20:00:00Z'))).toISOString(), '2030-03-10T08:00:00.000Z');
  assert.equal(new Date(nextPacificMidnight(Date.parse('2030-03-10T20:00:00Z'))).toISOString(), '2030-03-11T07:00:00.000Z');
});

test('when vidIQ cannot post, Windsor.ai puts it on Instagram and YouTube waits in line', async () => {
  const root = tmp(), store = createStore(path.join(root, 'data'));
  Object.assign(store.config, { autoPost: true, backupPost: true, windsorServer: 'Windsor_ai', windsorAccounts: { INSTAGRAM: { id: '178' } }, publishRepo: 'me/sites' });
  fs.writeFileSync(path.join(store.dir, 'github-token.txt'), 'github_pat_x');
  const videoDir = path.join(root, 'videos'); fs.mkdirSync(videoDir); fs.writeFileSync(path.join(videoDir, 'a.mp4'), 'MP4');
  let workshop;
  const engine = createEngine({ store, demo: false, outbox: path.join(root, 'outbox'), run: async () => '', onAction: item => workshop.run(item) });
  const list = [], recorded = [], tries = [];
  let vidiqDown = true;
  const posts = {
    snapshot: () => ({ posts: list, accounts: [{ platform: 'YOUTUBE' }, { platform: 'INSTAGRAM' }] }),
    schedule: p => { tries.push(p.only); list.push({ video: p.video, state: vidiqDown ? 'problem' : 'scheduled', note: vidiqDown ? 'Not scheduled. Not enough credits.' : '' }); return { job: Promise.resolve() }; },
    record: r => recorded.push(r),
  };
  const ok = body => ({ ok: true, status: 200, json: async () => body });
  const fetchFn = async (url, o = {}) => {
    if (o.method === 'HEAD') return { ok: true };
    if (url.endsWith('/repos/me/sites')) return ok({ default_branch: 'main' });
    if (url.includes('/contents/') && (o.method ?? 'GET') === 'GET') return { ok: false, status: 404, json: async () => ({}) };
    if (url.endsWith('/pages')) return ok({ html_url: 'https://me.github.io/sites/' });
    return ok({});
  };
  const reels = [];
  const windsor = { publishReel: async (server, account, r) => { reels.push({ server, account, ...r }); return { url: 'https://www.instagram.com/reel/abc/' }; } };
  workshop = createWorkshop({ engine, store, root, posts, fetchFn, windsor, videoDir, wait: async () => {} });
  workshop.video({ name: 'a.mp4', title: 'A', caption: 'cap' });
  await new Promise(r => setTimeout(r, 30));
  const card = store.state.items.find(i => i.action?.type === 'schedule_post');
  assert.deepEqual(reels, [{ server: 'Windsor_ai', account: '178', videoUrl: 'https://me.github.io/sites/media/a.mp4', caption: 'cap' }]);
  assert.equal(recorded[0].platform, 'INSTAGRAM');
  assert.equal(card.status, 'waiting');
  assert.ok(card.retryAt > Date.now());
  vidiqDown = false;
  workshop.postNext(card.retryAt + 1); await new Promise(r => setTimeout(r, 30));
  assert.deepEqual(tries.at(-1), ['YOUTUBE'], 'Instagram is not posted twice');
  assert.equal(card.status, 'approved');
  assert.equal(reels.length, 1);
});

test('a post that may already have gone out is never retried or sent through the backup', async () => {
  const scheduled = [];
  const { store, workshop } = setup({ auto: true, scheduled, schedule: p => { scheduled.push({ video: p.video, state: 'problem', note: 'May or may not be scheduled, so check vidIQ first. vidIQ took too long.' }); return { job: Promise.resolve() }; } });
  const reels = [];
  store.config.backupPost = true;
  workshop.video({ name: 'a.mp4', title: 'A', caption: 'c' });
  await new Promise(r => setTimeout(r, 20));
  const card = store.state.items.find(i => i.action?.type === 'schedule_post');
  assert.equal(card.status, 'failed');
  assert.equal(reels.length, 0);
});

test('every video caption links to what its venture sells, tagged per video', () => {
  const { store, workshop } = setup();
  store.state.built.push({ key: 'site:p', kind: 'site', title: 'Planner', ventureId: 'v1', published: 'https://me.github.io/sites/planner/', at: Date.now() });
  workshop.video({ name: 'clip-1.mp4', title: 'T', caption: 'Start today #plan', ventureId: 'v1' });
  const card = store.state.items.find(i => i.key === 'post:clip-1.mp4');
  assert.match(card.action.caption, /More here: https:\/\/me\.github\.io\/sites\/planner\/\?utm_source=shorts&utm_campaign=clip-1$/);
  workshop.video({ name: 'clip-2.mp4', title: 'T', caption: 'See https://x.y', ventureId: 'v1' });
  assert.equal(store.state.items.find(i => i.key === 'post:clip-2.mp4').action.caption, 'See https://x.y');
});

test('Pinterest: each live page gets pins a few a day, on a board per venture, linking back with a tag', async () => {
  const root = tmp(), store = createStore(path.join(root, 'data'));
  Object.assign(store.config, { publishRepo: 'me/sites', pinsPerDay: 2, windsorServer: 'Windsor_ai_for_Social_Media', windsorAccounts: { PINTEREST: { id: 'p1', server: 'Windsor_ai' } } });
  fs.writeFileSync(path.join(store.dir, 'github-token.txt'), 'github_pat_x');
  store.state.ventures = [{ id: 'v1', name: 'Planners', status: 'testing', thesis: 'People who want a fresh start' }];
  store.state.built = [{ key: 'site:a', kind: 'site', title: 'Habit tracker', slug: 'a', ventureId: 'v1', published: 'https://me.github.io/sites/a/', at: Date.now() },
    { key: 'site:b', kind: 'site', title: 'Goal sheet', slug: 'b', ventureId: 'v1', published: 'https://me.github.io/sites/b/', at: Date.now() }];
  const engine = createEngine({ store, demo: false, outbox: path.join(root, 'out'), run: async () => '' });
  const ok = body => ({ ok: true, status: 200, json: async () => body });
  const fetchFn = async (url, o = {}) => o.method === 'HEAD' ? { ok: true } : url.endsWith('/repos/me/sites') ? ok({ default_branch: 'main' })
    : url.includes('/contents/') && (o.method ?? 'GET') === 'GET' ? { ok: false, status: 404, json: async () => ({}) } : url.endsWith('/pages') ? ok({ html_url: 'https://me.github.io/sites/' }) : ok({});
  const boards = [], pins = [];
  const windsor = { createBoard: async (server, acc, b) => { boards.push({ server, acc, ...b }); return '555'; }, createPin: async (server, acc, p) => { pins.push({ server, ...p }); return { url: null }; } };
  const posts = { snapshot: () => ({ posts: [], accounts: [] }) };
  const workshop = createWorkshop({ engine, store, root, posts, fetchFn, windsor, wait: async () => {},
    shoot: async shots => shots.map(x => { if (x.file) fs.writeFileSync(x.file, 'PNG'); else x.buffer = Buffer.from('PNG'); return x; }) });
  workshop.queuePins();
  assert.equal(store.state.pins.length, 4, 'two angles for each page');
  for (let n = 0; n < 4; n++) await workshop.pinNext();
  assert.equal(pins.length, 2, 'daily cap');
  assert.equal(boards.length, 1);
  assert.equal(boards[0].name, 'Planners');
  assert.equal(pins[0].server, 'Windsor_ai');
  assert.equal(pins[0].boardId, '555');
  assert.match(pins[0].imageUrl, /^https:\/\/me\.github\.io\/sites\/media\/pins\/.+\.png$/);
  assert.match(pins[0].link, /utm_source=pinterest/);
  workshop.queuePins();
  assert.equal(store.state.pins.length, 4, 'nothing is pinned twice');
});

test('a Stripe product from an earlier failed try gets its tax code and keeps its price, no duplicate', async () => {
  const { createStripe } = await import('../lib/stripe.js');
  const posts = [];
  const fetchFn = async (url, o) => {
    const ok = b => ({ ok: true, status: 200, json: async () => b });
    if (o.method === 'GET' && url.includes('/products/search')) return ok({ data: [{ id: 'prod_old', tax_code: null }] });
    if (o.method === 'GET' && url.includes('/prices?product=prod_old')) return ok({ data: [{ id: 'price_old', unit_amount: 1200, currency: 'usd' }] });
    posts.push([url.replace('https://api.stripe.com/v1', ''), o.body]);
    if (url.endsWith('/products/prod_old')) return ok({ id: 'prod_old', tax_code: 'txcd_10503000' });
    if (url.endsWith('/payment_links')) return ok({ id: 'plink', url: 'https://buy.stripe.com/x' });
    return ok({});
  };
  const r = await createStripe('rk_live_' + 'a'.repeat(30), fetchFn).sell({ slug: 's', title: 'T', price: 12, downloadUrl: 'https://x/dl/' });
  assert.deepEqual(posts.map(p => p[0]), ['/products/prod_old', '/payment_links']);
  assert.match(posts[0][1], /tax_code=txcd_10503000/);
  assert.equal(r.priceId, 'price_old');
});
