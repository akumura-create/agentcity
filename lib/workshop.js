// Where drafts become real things: live web tools, sellable PDFs, ready-to-tap posts, published sites.
// Anything public or under the owner's accounts becomes a one-tap card; the tap is the go-ahead.
import fs from 'node:fs';
import path from 'node:path';

export const slugify = s => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'page';
const SAFE_SLUG = /^[a-z0-9][a-z0-9-]{0,80}$/;
const REPO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

// Print-ready HTML to PDF, using the same browser as the video maker. Nothing may load from the web.
export async function renderPdf(html, file) {
  let chromium;
  try { ({ chromium } = await import('playwright-core')); } catch { throw new Error('PDF tools are missing. Run npm install in the agent-city folder.'); }
  const browser = await chromium.launch({ channel: 'msedge' });
  try {
    const page = await browser.newPage();
    await page.route('**/*', r => r.request().url().startsWith('data:') ? r.continue() : r.abort());
    await page.setContent(html, { waitUntil: 'load' });
    await page.pdf({ path: file, format: 'Letter', printBackground: true, preferCSSPageSize: true });
  } finally { await browser.close(); }
}

// The next 6 PM that has no post yet, at least 15 minutes away.
export function nextSlot(takenIso = [], now = new Date()) {
  const taken = new Set(takenIso.map(t => new Date(t).toDateString()));
  const slot = new Date(now);
  slot.setHours(18, 0, 0, 0);
  while (slot - now < 15 * 60000 || taken.has(slot.toDateString())) slot.setDate(slot.getDate() + 1);
  return slot.toISOString();
}

export function createWorkshop({ engine, store, root, posts, demo = false, pdf = renderPdf, fetchFn = fetch }) {
  const sitesDir = path.join(root, 'sites'), productsDir = path.join(root, 'products');
  const token = () => { try { return fs.readFileSync(path.join(store.dir, 'github-token.txt'), 'utf8').trim(); } catch { return ''; } };
  const publishReady = () => !!token() && REPO.test(store.config.publishRepo ?? '');

  // The token is pasted once in Settings and only ever written to data/github-token.txt, never sent back out.
  function saveToken(value) {
    const t = String(value ?? '').trim();
    if (!/^(github_pat_|ghp_)[A-Za-z0-9_]{20,}$/.test(t)) throw new Error('That does not look like a GitHub token (it starts with github_pat_)');
    fs.writeFileSync(path.join(store.dir, 'github-token.txt'), t, { mode: 0o600 });
    engine.log(engine.snapshot().config.agents[0].id, 'GitHub publishing is set up');
    publishWaiting();
  }

  // Sites that were waiting for publishing to be set up go out by themselves once it is.
  function publishWaiting() {
    if (!store.config.autoPublish || demo || !publishReady()) return 0;
    const waiting = store.state.items.filter(i => i.action?.type === 'publish_site' && ['waiting', 'held'].includes(i.status));
    for (const i of waiting) engine.decide(i.id, 'approve', '', 'autopilot');
    return waiting.length;
  }
  const name = item => `${slugify(item.title)}-${item.id.slice(0, 4)}`;

  // Called for every draft that is filed (by autopilot or by the owner).
  async function build(item) {
    if (!/^<!doctype html/i.test(item.body ?? '')) return;
    const slug = name(item);
    if (item.make === 'printable') {
      if (demo) return;
      const dir = path.join(productsDir, slug);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'source.html'), item.body);
      try {
        await pdf(item.body, path.join(dir, `${slug}.pdf`));
      } catch (e) { engine.log(item.agentId, `PDF failed: ${e.message}`); return; }
      fs.writeFileSync(path.join(dir, 'listing.md'), `# ${item.title}\n\nMade by Agent City on ${new Date().toISOString().slice(0, 10)}.\nFile: ${slug}.pdf\n\nTask: ${item.task}\n`);
      engine.addBuilt({ key: `product:${slug}`, kind: 'product', title: item.title, slug, open: `/products/${slug}/${slug}.pdf`, ventureId: item.ventureId });
      engine.log(item.agentId, `Made a sellable PDF: ${item.title}`);
      engine.addAction({ agentId: item.agentId, ventureId: item.ventureId, key: `list:${slug}`,
        title: `Put "${item.title}" up for sale`,
        summary: 'The PDF is ready. Gumroad does not let apps create products, so this step is yours (about 2 minutes): open Gumroad, add a product, upload the PDF, then tap Done.',
        risk: 'Selling under your account', action: { type: 'list_product', slug, file: `/products/${slug}/${slug}.pdf`, url: 'https://app.gumroad.com/products/new' } });
      return;
    }
    const dir = path.join(sitesDir, slug);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'index.html'), item.body);
    engine.addBuilt({ key: `site:${slug}`, kind: 'site', title: item.title, slug, open: `/sites/${slug}/`, ventureId: item.ventureId });
    engine.log(item.agentId, `Put live on this computer: ${item.title}`);
    const [owner, repo] = (store.config.publishRepo ?? '').split('/');
    engine.addAction({ agentId: item.agentId, ventureId: item.ventureId, key: `publish:${slug}`,
      title: `Publish "${item.title}" to the web`,
      summary: publishReady() ? `Goes live at https://${owner}.github.io/${repo}/${slug}/ (GitHub Pages, free).` : 'Publishing needs a GitHub token first. See "Publishing sites" in the README, then tap Publish.',
      risk: 'Goes public under your name', action: { type: 'publish_site', slug, open: `/sites/${slug}/` },
      auto: !!store.config.autoPublish && !demo && publishReady() });
  }

  // Called for every finished video.
  function video({ name: file, title, caption, ventureId = '' }) {
    engine.addBuilt({ key: `video:${file}`, kind: 'video', title, open: `/videos/${encodeURIComponent(file)}`, ventureId });
    const at = nextSlot([...posts.snapshot().posts.filter(p => p.state !== 'problem').map(p => p.at),
      ...store.state.items.filter(i => i.action?.type === 'schedule_post' && ['waiting', 'held', 'running'].includes(i.status)).map(i => i.action.at)]);
    engine.addAction({ key: `post:${file}`, ventureId, title: `Post "${title}"`,
      summary: `To ${posts.snapshot().accounts.map(a => a.name).join(' and ') || 'your connected accounts'} on ${new Date(at).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}. YouTube posts are public.`,
      body: `${title}\n\n${caption}`, risk: 'Posts publicly under your name',
      action: { type: 'schedule_post', video: file, title, caption, at, open: `/videos/${encodeURIComponent(file)}` },
      auto: !!store.config.autoPost && !demo && posts.snapshot().accounts.length > 0 });
  }

  async function gh(method, url, body) {
    const r = await fetchFn(`https://api.github.com${url}`, { method, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(30000),
      headers: { authorization: `Bearer ${token()}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': 'agent-city', ...(body ? { 'content-type': 'application/json' } : {}) } });
    if (r.status === 404) return null;
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`GitHub said ${r.status}${j.message ? `: ${j.message}` : ''}`);
    return j;
  }

  async function publish(slug) {
    if (!SAFE_SLUG.test(slug)) throw new Error('Bad site name');
    if (!publishReady()) throw new Error('Add data/github-token.txt and a publish repo in Settings first (see README).');
    const file = path.join(sitesDir, slug, 'index.html');
    if (!fs.existsSync(file)) throw new Error('That site is no longer on this computer');
    const repo = store.config.publishRepo;
    const info = await gh('GET', `/repos/${repo}`);
    if (!info) throw new Error(`GitHub repo ${repo} not found, or the token cannot see it`);
    const target = `/repos/${repo}/contents/${slug}/index.html`;
    const existing = await gh('GET', `${target}?ref=${encodeURIComponent(info.default_branch)}`);
    await gh('PUT', target, { message: `Publish ${slug} from Agent City`, content: fs.readFileSync(file).toString('base64'), branch: info.default_branch, ...(existing?.sha ? { sha: existing.sha } : {}) });
    let pages = await gh('GET', `/repos/${repo}/pages`);
    if (!pages) pages = await gh('POST', `/repos/${repo}/pages`, { source: { branch: info.default_branch, path: '/' } });
    const base = (pages?.html_url ?? `https://${repo.split('/')[0].toLowerCase()}.github.io/${repo.split('/')[1]}/`).replace(/\/?$/, '/');
    const url = `${base}${slug}/`;
    engine.addBuilt({ key: `site:${slug}`, published: url });
    return `Live at ${url} (GitHub can take a minute)`;
  }

  async function run(item) {
    const a = item.action ?? {};
    if (a.type === 'publish_site') return publish(a.slug);
    if (a.type === 'list_product') return 'Marked as listed';
    if (a.type === 'schedule_post') {
      const { job } = posts.schedule({ video: a.video, title: a.title, caption: a.caption, at: a.at, confirmed: true });
      await job;
      const p = posts.snapshot().posts.find(x => x.video === a.video && x.at === new Date(a.at).toISOString());
      if (p?.state !== 'scheduled') throw new Error(p?.note || 'Not scheduled');
      return `Scheduled for ${new Date(a.at).toLocaleString()}`;
    }
    throw new Error('Unknown action');
  }

  return { build, video, run, publishReady, saveToken, publishWaiting, sitesDir, productsDir };
}
