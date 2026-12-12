// Where drafts become real things: live web tools, sellable PDFs, ready-to-tap posts, published sites.
// Anything public or under the owner's accounts becomes a one-tap card; the tap is the go-ahead.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import { createStripe, STRIPE_KEY } from './stripe.js';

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

// Screenshots of HTML at exact sizes (covers, thumbnails, icons). Same offline browser as the PDFs.
export async function renderShots(shots) {
  let chromium;
  try { ({ chromium } = await import('playwright-core')); } catch { throw new Error('Image tools are missing. Run npm install in the agent-city folder.'); }
  const browser = await chromium.launch({ channel: 'msedge' });
  try {
    for (const s of shots) {
      const page = await browser.newPage({ viewport: { width: s.width, height: s.height } });
      await page.route('**/*', r => r.request().url().startsWith('data:') ? r.continue() : r.abort());
      await page.setContent(s.html, { waitUntil: 'load' });
      if (s.file) await page.screenshot({ path: s.file, clip: { x: 0, y: 0, width: s.width, height: s.height } });
      else s.buffer = await page.screenshot({ clip: { x: 0, y: 0, width: s.width, height: s.height } });
      await page.close();
    }
  } finally { await browser.close(); }
  return shots;
}

// Opens a page the way a visitor would and reports what is broken. Nothing leaves the computer.
export async function checkPage(html) {
  let chromium;
  try { ({ chromium } = await import('playwright-core')); } catch { return null; }
  const browser = await chromium.launch({ channel: 'msedge' });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const problems = [];
    page.on('pageerror', e => problems.push(`Script error: ${String(e.message).slice(0, 120)}`));
    await page.route('**/*', r => r.request().url().startsWith('data:') ? r.continue() : r.abort());
    await page.setContent(html, { waitUntil: 'load' });
    await page.waitForTimeout(500);
    const info = await page.evaluate(() => ({ text: document.body?.innerText.length ?? 0, wide: document.documentElement.scrollWidth > window.innerWidth + 4, dead: [...document.querySelectorAll('a[href]')].filter(a => /^(#|javascript:)?$/.test(a.getAttribute('href').trim())).length }));
    if (info.text < 200) problems.push('Almost no text on the page');
    if (info.wide) problems.push('Wider than a phone screen');
    if (info.dead > 2) problems.push(`${info.dead} buttons or links go nowhere`);
    if (/\[[A-Z][A-Z0-9 _/-]{1,40}(LINK|URL|ADDRESS|PAGE)\]/.test(html)) problems.push('A placeholder link is still in the page');
    return problems;
  } finally { await browser.close(); }
}

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
// A colour pair per product, picked from its name, so every product looks different but stays on-brand.
const PALETTES = [['#0f3d2e', '#3dff9a'], ['#2a1a3d', '#c08bff'], ['#3d2a12', '#ffb35c'], ['#10263d', '#64d2ff'], ['#3d1220', '#ff6b8a'], ['#1d2a12', '#c6f26b']];
const palette = name => PALETTES[[...String(name)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % PALETTES.length];

// Store art: a cover with the first page shown as a print, a square thumbnail, and an icon.
export function artPages({ title, desc = '', kind = 'Printable PDF', preview = '' }) {
  const [bg, accent] = palette(title);
  const base = `*{box-sizing:border-box;margin:0}body{width:100vw;height:100vh;overflow:hidden;font-family:"Segoe UI",system-ui,-apple-system,sans-serif;color:#fff;
    background:radial-gradient(120% 90% at 85% 10%,${accent}33,transparent 60%),linear-gradient(160deg,${bg},#07090a)}
    .tag{display:inline-block;padding:8px 16px;border-radius:999px;background:${accent};color:#08110c;font-weight:700;letter-spacing:.04em;text-transform:uppercase}
    h1{font-weight:800;letter-spacing:-.02em;line-height:1.02}p{opacity:.82;line-height:1.35}
    .sheet{background:#fff;border-radius:10px;box-shadow:0 30px 80px #000a,0 0 0 1px #0002;overflow:hidden}.sheet img{display:block;width:100%}`;
  const sheet = w => preview ? `<div class="sheet" style="width:${w}px"><img src="${preview}"></div>` : '';
  const initials = esc(String(title).split(/\s+/).filter(w => /^[A-Za-z0-9]/.test(w)).slice(0, 2).map(w => w[0].toUpperCase()).join('') || '★');
  return {
    cover: { width: 1280, height: 720, html: `<!doctype html><style>${base}.wrap{display:flex;height:100%;align-items:center;padding:0 80px;gap:70px}
      .txt{flex:1}h1{font-size:68px;margin:22px 0 18px}p{font-size:26px;max-width:620px}.pic{transform:rotate(4deg)}</style>
      <div class="wrap"><div class="txt"><span class="tag" style="font-size:18px">${esc(kind)}</span><h1>${esc(title)}</h1><p>${esc(desc).slice(0, 160)}</p></div>
      <div class="pic">${sheet(360)}</div></div>` },
    thumbnail: { width: 600, height: 600, html: `<!doctype html><style>${base}.wrap{height:100%;display:flex;flex-direction:column;justify-content:space-between;padding:44px}
      h1{font-size:${title.length > 28 ? 42 : 52}px;text-shadow:0 4px 24px #000a}.pic{position:absolute;right:-120px;bottom:-190px;transform:rotate(-8deg);opacity:.95}</style>
      <div class="pic">${sheet(300)}</div><div class="wrap" style="position:relative"><span class="tag" style="font-size:15px;align-self:flex-start">${esc(kind)}</span><h1 style="max-width:${preview ? 300 : 520}px">${esc(title)}</h1></div>` },
    pin: { width: 1000, height: 1500, html: `<!doctype html><style>${base}.wrap{height:100%;display:flex;flex-direction:column;padding:80px 70px;gap:34px}
      h1{font-size:${title.length > 40 ? 76 : 92}px}p{font-size:34px}.pic{margin-top:auto;align-self:center;transform:rotate(-3deg)}</style>
      <div class="wrap"><span class="tag" style="font-size:24px;align-self:flex-start">${esc(kind)}</span><h1>${esc(title)}</h1><p>${esc(desc).slice(0, 140)}</p><div class="pic">${sheet(620)}</div></div>` },
    icon: { width: 512, height: 512, html: `<!doctype html><style>${base}body{display:grid;place-items:center;border-radius:0}
      .m{width:400px;height:400px;border-radius:96px;display:grid;place-items:center;background:linear-gradient(150deg,${accent},${bg});box-shadow:inset 0 0 0 6px #ffffff22}
      .m b{font-size:190px;font-weight:800;color:#fff;text-shadow:0 8px 30px #0006}</style><div class="m"><b>${initials}</b></div>` },
  };
}

// The next 6 PM that has no post yet, at least 15 minutes away.
export function nextSlot(takenIso = [], now = new Date()) {
  const taken = new Set(takenIso.map(t => new Date(t).toDateString()));
  const slot = new Date(now);
  slot.setHours(18, 0, 0, 0);
  while (slot - now < 15 * 60000 || taken.has(slot.toDateString())) slot.setDate(slot.getDate() + 1);
  return slot.toISOString();
}

// YouTube's upload count through vidIQ resets at midnight Pacific Time, so days are counted there.
export const pacificDay = t => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(t);
export function nextPacificMidnight(t) {
  const day = pacificDay(t), [y, m, d] = day.split('-').map(Number);
  for (const h of [7, 8]) { const c = Date.UTC(y, m - 1, d + 1, h); if (pacificDay(c) !== day && pacificDay(c - 1) === day) return c; }
  return Date.UTC(y, m - 1, d + 1, 8);
}
const YT_PER_DAY = 3; // YouTube uploads vidIQ allows in one day

export function createWorkshop({ engine, store, root, posts, demo = false, pdf = renderPdf, fetchFn = fetch, stripeFor = createStripe, shoot = renderShots, check = checkPage, windsor = null, videoDir = '', wait = ms => new Promise(r => setTimeout(r, ms)), now = () => Date.now() }) {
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

  // ---- Selling with no hands: Stripe makes the product, price and checkout link; the buyer lands on a download page. ----
  const stripeKey = () => { try { return fs.readFileSync(path.join(store.dir, 'stripe-key.txt'), 'utf8').trim(); } catch { return ''; } };
  const sellReady = () => STRIPE_KEY.test(stripeKey()) && publishReady() && !demo;

  function saveStripeKey(value) {
    const k = String(value ?? '').trim();
    if (!STRIPE_KEY.test(k)) throw new Error('That does not look like a Stripe key (it starts with rk_live_ or sk_live_)');
    fs.writeFileSync(path.join(store.dir, 'stripe-key.txt'), k, { mode: 0o600 });
    engine.log(engine.snapshot().config.agents[0].id, 'Stripe checkout is set up. Products go on sale by themselves.');
    sellWaiting().catch(e => engine.log('maple', `Selling waiting products: ${e.message}`));
  }

  async function sellProduct(slug) {
    const b = store.state.built.find(x => x.key === `product:${slug}`);
    if (!b || b.listedUrl) return b?.listedUrl ?? null;
    if (!sellReady()) { engine.addBuilt({ key: b.key, sale: 'waiting' }); throw new Error('add a Stripe key in Settings once, then every product goes on sale by itself'); }
    const dir = path.join(productsDir, slug);
    const html = fs.existsSync(path.join(dir, 'source.html')) ? fs.readFileSync(path.join(dir, 'source.html'), 'utf8') : '';
    const { price, desc } = b.price ? b : sellSteps(slug, b.title, html);
    // The download page lives at a long random address that only buyers are sent to.
    const token = b.dl ?? crypto.randomBytes(12).toString('hex');
    engine.addBuilt({ key: b.key, dl: token });
    const pdfUrl = await hostFile(path.join(dir, `${slug}.pdf`), `dl/${token}/${slug}.pdf`);
    const page = path.join(dir, 'download.html');
    fs.writeFileSync(page, `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Thank you: ${esc(b.title)}</title>
<style>body{font-family:system-ui,sans-serif;background:#0b0f0d;color:#eef;display:grid;place-items:center;min-height:100vh;margin:0;padding:20px;text-align:center}a{display:inline-block;margin-top:18px;padding:16px 26px;border-radius:12px;background:#3dff9a;color:#08110c;font-weight:700;text-decoration:none}</style></head>
<body><main><h1>Thank you!</h1><p>Your copy of <b>${esc(b.title)}</b> is ready.</p><a href="${esc(pdfUrl)}" download>Download the PDF</a><p style="opacity:.7;margin-top:22px">Bookmark this page to download it again.</p></main></body></html>`);
    const downloadUrl = await hostFile(page, `dl/${token}/index.html`).then(u => u.replace(/index\.html$/, ''));
    let image = null;
    if (fs.existsSync(path.join(dir, 'cover.png'))) image = await hostFile(path.join(dir, 'cover.png'), `media/covers/${slug}.png`).catch(() => null);
    const sale = await stripeFor(stripeKey(), fetchFn).sell({ slug, title: b.title, description: desc, price, image, downloadUrl });
    engine.addBuilt({ key: b.key, listedUrl: sale.url, listedAt: Date.now(), sale: 'on sale', stripe: { product: sale.productId, link: sale.linkId } });
    engine.log('maple', `On sale: ${b.title} for $${price} at ${sale.url}`);
    queuePins();
    return sale.url;
  }

  async function sellWaiting() {
    let n = 0;
    for (const b of store.state.built.filter(x => x.kind === 'product' && !x.listedUrl && x.slug)) {
      try { await sellProduct(b.slug); n++; } catch (e) { engine.log('maple', `Could not put ${b.title} on sale: ${e.message}`); break; }
    }
    return n;
  }
  // Products made before checkout was automatic: their manual listing cards go, and they are sold by the city.
  for (const i of store.state.items) if (i.action?.type === 'list_product' && ['waiting', 'held', 'failed'].includes(i.status)) {
    Object.assign(i, { status: 'rejected', result: 'Replaced by automatic Stripe checkout', decidedAt: Date.now() });
  }
  if (!demo) setTimeout(() => { if (sellReady()) sellWaiting().catch(() => {}); }, 15000).unref?.();
  // Anything that failed to go on sale is tried again every hour, so one Stripe hiccup never leaves a product stuck.
  if (!demo) setInterval(() => { if (sellReady()) sellWaiting().catch(() => {}); }, 60 * 60 * 1000).unref?.();

  // Sites that were waiting for publishing to be set up go out by themselves once it is.
  function publishWaiting() {
    if (!store.config.autoPublish || demo || !publishReady()) return 0;
    const waiting = store.state.items.filter(i => i.action?.type === 'publish_site' && ['waiting', 'held'].includes(i.status));
    for (const i of waiting) engine.decide(i.id, 'approve', '', 'autopilot');
    return waiting.length;
  }
  const name = item => `${slugify(item.title)}-${item.id.slice(0, 4)}`;

  // Step-by-step for listing a PDF on Gumroad, with the text to paste. The agent's HTML suggests description and price.
  function sellSteps(slug, title, html = '') {
    const meta = n => new RegExp(`<meta\\s+name=["']${n}["']\\s+content=["']([^"']*)["']`, 'i').exec(html)?.[1];
    const desc = (meta('description') || `${title}: a print-ready PDF you can fill in by hand or on a tablet.`).trim();
    const price = Math.max(1, Math.min(Number(meta('price')) || 5, 99));
    return { price, desc, steps: [
      { text: "Open Gumroad's new product page and sign in if asked.", link: 'https://app.gumroad.com/products/new', label: 'Open Gumroad' },
      { text: 'Under Name, paste this, pick "Digital product", and click Next: Customize.', copy: title },
      { text: `Set the price to $${price} (the team's suggestion, change it if you like).`, copy: String(price) },
      { text: 'Under Description, paste this.', copy: desc },
      { text: 'Under Content, click Upload. The PDF is at the path below: copy it, paste it into the "File name" box of the file picker and press Enter. Or open its folder and drag the PDF in.', copy: path.join(productsDir, slug, `${slug}.pdf`), folder: slug, link: `/products/${slug}/${slug}.pdf`, label: 'Download a copy' },
      ...(fs.existsSync(path.join(productsDir, slug, 'cover.png')) ? [
        { text: 'Under Cover, click Upload images or videos and paste this path into "File name" (1280×720, made by the team).', copy: path.join(productsDir, slug, 'cover.png'), link: `/products/${slug}/cover.png`, label: 'See the cover' },
        { text: 'Under Thumbnail, click Upload and paste this path (600×600 square).', copy: path.join(productsDir, slug, 'thumbnail.png'), link: `/products/${slug}/thumbnail.png`, label: 'See the thumbnail' },
      ] : []),
      { text: 'Click Publish at the top right. Then come back here and tap Done.' },
    ] };
  }

  const artist = fallback => store.config.agents.some(a => a.id === 'hana') ? 'hana' : fallback;
  // Cover, thumbnail and icon for a product, next to its PDF. The first page of the product is shown as a print.
  async function makeArt(dir, { title, desc, html, kind }) {
    const [first] = await shoot([{ width: 816, height: 1056, html }]);
    const preview = first?.buffer ? `data:image/png;base64,${Buffer.from(first.buffer).toString('base64')}` : '';
    const pages = artPages({ title, desc, kind, preview });
    await shoot(['cover', 'thumbnail', 'icon', 'pin'].map(k => ({ ...pages[k], file: path.join(dir, `${k}.png`) })));
  }
  // Products made before the team drew covers get them in the background, then their steps are refreshed.
  if (!demo) setTimeout(async () => {
    for (const i of store.state.items) {
      const slug = i.action?.slug;
      if (i.action?.type !== 'list_product' || !['waiting', 'held'].includes(i.status) || !SAFE_SLUG.test(slug ?? '')) continue;
      const dir = path.join(productsDir, slug);
      if (fs.existsSync(path.join(dir, 'cover.png'))) continue;
      let html = '';
      try { html = fs.readFileSync(path.join(dir, 'source.html'), 'utf8'); } catch { continue; }
      const title = i.title.replace(/^Put "|" up for sale$/g, '');
      try {
        await makeArt(dir, { title, desc: sellSteps(slug, title, html).desc, html, kind: 'Printable PDF' });
        i.steps = sellSteps(slug, title, html).steps;
        engine.addBuilt({ key: `product:${slug}`, image: `/products/${slug}/thumbnail.png` });
        engine.log(artist(i.agentId), `Made a cover, thumbnail and icon for ${title}`);
      } catch (e) { engine.log(artist(i.agentId), `Cover art failed: ${e.message}`); break; }
    }
  }, 5000).unref?.();

  // Cards made before steps existed get them now.
  for (const i of store.state.items) {
    if (i.action?.type !== 'list_product' || i.steps?.some(s => s.folder && s.copy) || !['waiting', 'held'].includes(i.status) || !SAFE_SLUG.test(i.action.slug ?? '')) continue;
    let html = '';
    try { html = fs.readFileSync(path.join(productsDir, i.action.slug, 'source.html'), 'utf8'); } catch { /* no source kept */ }
    i.steps = sellSteps(i.action.slug, i.title.replace(/^Put "|" up for sale$/g, ''), html).steps;
  }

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
      engine.addBuilt({ key: `product:${slug}`, kind: 'product', title: item.title, slug, open: `/products/${slug}/${slug}.pdf`, ventureId: item.ventureId, image: `/products/${slug}/thumbnail.png` });
      engine.log(item.agentId, `Made a sellable PDF: ${item.title}`);
      const descFor = sellSteps(slug, item.title, item.body).desc;
      try {
        await makeArt(dir, { title: item.title, desc: descFor, html: item.body, kind: 'Printable PDF' });
        engine.log(artist(item.agentId), `Made a cover, thumbnail and icon for ${item.title}`);
      } catch (e) { engine.log(artist(item.agentId), `Cover art failed: ${e.message}`); }
      const { price, desc, steps } = sellSteps(slug, item.title, item.body);
      fs.writeFileSync(path.join(dir, 'listing.md'), `# ${item.title}\n\nPrice: $${price}\n\n${desc}\n\nFile: ${slug}.pdf\n`);
      void steps;
      engine.addBuilt({ key: `product:${slug}`, price, desc });
      await sellProduct(slug).catch(e => engine.log(item.agentId, `Checkout not ready for ${item.title}: ${e.message}`));
      return;
    }
    const dir = path.join(sitesDir, slug);
    fs.mkdirSync(dir, { recursive: true });
    let page = item.body;
    if (!/<link[^>]+rel=["'][^"']*icon/i.test(page)) {
      try {
        const [ic] = await shoot([{ ...artPages({ title: item.title }).icon }]);
        const tag = `<link rel="icon" href="data:image/png;base64,${Buffer.from(ic.buffer).toString('base64')}">`;
        page = /<\/head>/i.test(page) ? page.replace(/<\/head>/i, `${tag}</head>`) : page.replace(/<html[^>]*>/i, m => `${m}<head>${tag}</head>`);
        engine.log(artist(item.agentId), `Made an icon for ${item.title}`);
      } catch { /* the page works without one */ }
    }
    fs.writeFileSync(path.join(dir, 'index.html'), page);
    engine.addBuilt({ key: `site:${slug}`, kind: 'site', title: item.title, slug, open: `/sites/${slug}/`, ventureId: item.ventureId, ...(item.make === 'article' ? { article: true } : {}) });
    engine.log(item.agentId, `Put live on this computer: ${item.title}`);
    // The city tests the page itself; a broken page is not published, and the team sees why.
    let problems = null;
    try { problems = await check(page); } catch { problems = null; }
    if (problems?.length) {
      engine.addBuilt({ key: `site:${slug}`, problems });
      engine.log(item.agentId, `Not publishing "${item.title}" yet. The city's test found: ${problems.join('; ')}`);
      return;
    }
    if (problems) engine.addBuilt({ key: `site:${slug}`, problems: [] });
    const [owner, repo] = (store.config.publishRepo ?? '').split('/');
    engine.addAction({ agentId: item.agentId, ventureId: item.ventureId, key: `publish:${slug}`,
      title: `Publish "${item.title}" to the web`,
      summary: publishReady() ? `Goes live at https://${owner}.github.io/${repo}/${slug}/ (GitHub Pages, free).` : 'Publishing needs a one-time GitHub setup first (about 2 minutes).',
      ...(publishReady() ? {} : { steps: [
        { text: 'Make a public repository called "sites" (the name and Public are filled in). Click Create repository.', link: 'https://github.com/new?name=sites&visibility=public', label: 'Make the repo' },
        { text: 'Make a token (the permissions are filled in). Under Repository access pick "Only select repositories" and choose sites. Click Generate token and copy it.', link: 'https://github.com/settings/personal-access-tokens/new?name=Agent+City+publishing&description=Publishes+Agent+City+sites+to+GitHub+Pages&contents=write&pages=write&administration=write&expires_in=90', label: 'Make the token' },
        { text: 'Open Settings here. Put your-github-name/sites in the publish repo box, paste the token in the GitHub token box, and Save. Waiting sites then go live by themselves.' },
      ] }),
      risk: 'Goes public under your name', action: { type: 'publish_site', slug, open: `/sites/${slug}/` },
      auto: !!store.config.autoPublish && !demo && publishReady() });
  }

  // Called for every finished video.
  // Every video points at what it sells, with a tag so sales can be traced back to the video.
  function withLink(caption, ventureId, file) {
    if (/https?:\/\//.test(caption ?? '')) return caption;
    const mine = engine.links().filter(l => l.ventureId === ventureId);
    const l = mine.find(x => x.kind === 'listing') ?? mine.find(x => x.kind === 'site');
    if (!l) return caption;
    const u = new URL(l.url);
    u.searchParams.set('utm_source', 'shorts');
    u.searchParams.set('utm_campaign', file.replace(/\.mp4$/i, '').slice(0, 60));
    return `${caption}\n\n${l.kind === 'listing' ? 'Get it here' : 'More here'}: ${u.href}`;
  }

  function video({ name: file, title, caption, ventureId = '', design = '' }) {
    caption = withLink(caption, ventureId, file);
    engine.addBuilt({ key: `video:${file}`, kind: 'video', title, open: `/videos/${encodeURIComponent(file)}`, ventureId, ...(design ? { design } : {}) });
    const at = nextSlot([...posts.snapshot().posts.filter(p => p.state !== 'problem').map(p => p.at),
      ...store.state.items.filter(i => i.action?.type === 'schedule_post' && ['waiting', 'held', 'running'].includes(i.status)).map(i => i.action.at)]);
    engine.addAction({ key: `post:${file}`, ventureId, title: `Post "${title}"`,
      summary: `To ${posts.snapshot().accounts.map(a => a.name).join(' and ') || 'your connected accounts'} on ${new Date(at).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}. YouTube posts are public.`,
      body: `${title}\n\n${caption}`, risk: 'Posts publicly under your name',
      action: { type: 'schedule_post', video: file, title, caption, at, open: `/videos/${encodeURIComponent(file)}` } });
    const card = store.state.items.find(i => i.key === `post:${file}` && i.status === 'waiting');
    if (card && store.config.autoPost && !demo) { card.queued = true; postNext(); }
  }

  // Auto posts go out one at a time. A limit (YouTube's 3 uploads a day through vidIQ, or a post still sending)
  // puts the card back in line with a time to try again, instead of failing.
  function postNext(now = Date.now()) {
    if (demo || !store.config.autoPost || !(posts.snapshot().accounts.length || backupReady())) return false;
    if (store.state.items.some(i => i.action?.type === 'schedule_post' && i.status === 'running')) return false;
    const next = store.state.items.find(i => i.action?.type === 'schedule_post' && i.status === 'waiting' && i.queued && !(i.retryAt > now));
    if (!next) return false;
    engine.decide(next.id, 'approve', '', 'autopilot');
    return true;
  }
  // Post cards made before posting was automatic join the line, so nobody has to tap them.
  if (store.config.autoPost && !demo) for (const i of store.state.items) {
    if (i.action?.type !== 'schedule_post') continue;
    if (['waiting', 'held'].includes(i.status) && !i.queued) Object.assign(i, { status: 'waiting', queued: true });
    // A post cut off before vidIQ ever made a draft cannot have gone out, so it simply goes again.
    const sentBefore = posts.snapshot().posts.some(p => p.video === i.action.video && (p.postId || ['scheduled', 'posted'].includes(p.state)));
    if (i.status === 'failed' && !sentBefore && /interrupted|restart|took too long|did not answer|credit|quota|limit|still being sent/i.test(i.result ?? '')) Object.assign(i, { status: 'waiting', queued: true, result: '' });
  }
  const postTimer = setInterval(() => { try { postNext(); } catch { /* next minute */ } }, 60 * 1000);
  postTimer.unref?.();

  async function ghCall(method, url, body) {
    const r = await fetchFn(`https://api.github.com${url}`, { method, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(30000),
      headers: { authorization: `Bearer ${token()}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': 'agent-city', ...(body ? { 'content-type': 'application/json' } : {}) } });
    if (r.status === 404) return null;
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(`GitHub said ${r.status}${j.message ? `: ${j.message}` : ''}`), { status: r.status });
    return j;
  }
  // Reads run side by side. Anything that changes the repo waits its turn in one line, so two pages
  // published at the same moment do not trip over each other's file versions.
  let ghLine = Promise.resolve();
  function gh(method, url, body) {
    if (method === 'GET') return ghCall(method, url, body);
    const run = ghLine.then(() => ghWrite(method, url, body));
    ghLine = run.catch(() => {});
    return run;
  }
  // If GitHub says the file changed since we looked (409, or 422 about the sha), look again and retry a few times.
  async function ghWrite(method, url, body) {
    for (let tries = 0; ; tries++) {
      try { return await ghCall(method, url, body); } catch (e) {
        const stale = e.status === 409 || (e.status === 422 && /sha/i.test(e.message));
        if (!stale || method !== 'PUT' || !url.includes('/contents/') || tries >= 3) throw e;
        await wait(500 * (tries + 1));
        const now = await ghCall('GET', body.branch ? `${url}?ref=${encodeURIComponent(body.branch)}` : url);
        if (now?.content && now.content.replace(/\s/g, '') === body.content) return { content: now };
        const { sha, ...rest } = body;
        body = now?.sha ? { ...rest, sha: now.sha } : rest;
      }
    }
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
    try { await publishHub(repo, info.default_branch, base); } catch (e) { engine.log('forge', `Could not update the store home page: ${e.message}`); }
    queuePins();
    return `Live at ${url} (GitHub can take a minute)`;
  }

  // ---- Backup poster (Windsor.ai): Instagram only, when vidIQ cannot post. ----
  const backupAccounts = () => store.config.windsorAccounts ?? {};
  const backupReady = () => !!(windsor && store.config.backupPost && store.config.windsorServer && (backupAccounts().INSTAGRAM || backupAccounts().YOUTUBE));
  // vidIQ being unavailable, as opposed to a post that may have gone out (never retried blindly).
  const UNAVAILABLE = /credit|not connected|did not answer|took too long|no accounts|quota|uploads .*used|daily limit|resets at|refused the post/i;

  // Instagram fetches the video from a public address, so it goes to the GitHub Pages repo first.
  async function hostVideo(file) {
    if (!publishReady()) throw new Error('The backup poster needs GitHub publishing set up (Settings) to host the video');
    if (!/^[\w.-]+\.mp4$/i.test(file)) throw new Error('Bad video name');
    const full = path.join(videoDir, file);
    if (!fs.existsSync(full)) throw new Error('That video is no longer on this computer');
    const repo = store.config.publishRepo;
    const info = await gh('GET', `/repos/${repo}`);
    if (!info) throw new Error(`GitHub repo ${repo} not found`);
    const target = `/repos/${repo}/contents/media/${file}`;
    const existing = await gh('GET', `${target}?ref=${encodeURIComponent(info.default_branch)}`);
    if (!existing) await gh('PUT', target, { message: `Video ${file} from Agent City`, content: fs.readFileSync(full).toString('base64'), branch: info.default_branch });
    let pages = await gh('GET', `/repos/${repo}/pages`);
    if (!pages) pages = await gh('POST', `/repos/${repo}/pages`, { source: { branch: info.default_branch, path: '/' } });
    const url = `${(pages?.html_url ?? `https://${repo.split('/')[0].toLowerCase()}.github.io/${repo.split('/')[1]}/`).replace(/\/?$/, '/')}media/${encodeURIComponent(file)}`;
    for (let n = 0; n < 12; n++) { // GitHub Pages takes a minute or two
      const r = await fetchFn(url, { method: 'HEAD', signal: AbortSignal.timeout(15000) }).catch(() => null);
      if (r?.ok) return url;
      await wait(15000);
    }
    throw new Error('The video did not appear on GitHub Pages in time');
  }

  async function backupPost(a, platform) {
    const account = backupAccounts()[platform]?.id;
    if (!account) throw new Error(`No ${platform.toLowerCase()} account in Windsor.ai`);
    const videoUrl = await hostVideo(a.video);
    const server = backupAccounts()[platform]?.server ?? store.config.windsorServer;
    const r = platform === 'INSTAGRAM'
      ? await windsor.publishReel(server, account, { videoUrl, caption: a.caption })
      : await windsor.uploadYouTube(server, account, { videoUrl, title: a.title, description: a.caption });
    posts.record({ video: a.video, title: a.title, caption: a.caption, platform, url: r.url, via: 'Windsor.ai' });
    (a.done ??= []).push(platform);
    engine.log('quill', `Backup poster (Windsor.ai) put "${a.title}" on ${platform === 'INSTAGRAM' ? 'Instagram' : 'YouTube'}`);
    return r;
  }

  // ---- Pinterest: people search it for planners and printables, so every product gets pins that link to its page. ----
  // A few pins a day, every day, beats many at once. Each pin is a tall image made by the city.
  const pinReady = () => !!(windsor && store.config.autoPin !== false && backupAccounts().PINTEREST && publishReady() && !demo);
  function queuePins() {
    const s = store.state;
    s.pins ??= [];
    const have = new Set(s.pins.map(p => p.key));
    const target = ventureId => {
      const mine = engine.links().filter(l => l.ventureId === ventureId);
      return (mine.find(l => l.kind === 'listing') ?? mine.find(l => l.kind === 'site'))?.url ?? null;
    };
    for (const b of s.built) {
      const link = b.kind === 'site' ? b.published : b.kind === 'product' ? (b.listedUrl ?? target(b.ventureId)) : null;
      if (!link) continue;
      // Two angles per thing: what it is, and the problem it solves.
      for (const angle of ['what', 'why']) {
        const key = `${b.key}:${angle}`;
        if (have.has(key)) continue;
        s.pins.push({ key, builtKey: b.key, kind: b.kind, article: !!b.article, slug: b.slug, title: b.title, ventureId: b.ventureId ?? '', link, angle, status: 'queued', at: Date.now() });
      }
    }
    s.pins = s.pins.slice(-400);
  }

  async function pinImage(p) {
    const venture = store.state.ventures.find(v => v.id === p.ventureId);
    const local = p.kind === 'product' && p.slug ? path.join(productsDir, p.slug, 'pin.png') : null;
    if (p.angle === 'what' && local && fs.existsSync(local)) return local;
    const dir = path.join(store.dir, 'pins');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${p.key.replace(/[^\w-]+/g, '-').slice(0, 80)}.png`);
    if (fs.existsSync(file)) return file;
    let preview = '';
    if (local) try { const src = fs.readFileSync(path.join(productsDir, p.slug, 'source.html'), 'utf8'); const [first] = await shoot([{ width: 816, height: 1056, html: src }]); preview = first?.buffer ? `data:image/png;base64,${Buffer.from(first.buffer).toString('base64')}` : ''; } catch { /* no preview */ }
    const desc = p.angle === 'why' ? (venture?.thesis || 'Simple, ready to use, made to help you keep going.') : (p.article ? 'A simple step-by-step guide.' : p.kind === 'site' ? 'Free and works on your phone.' : 'Instant download. Print at home.');
    const kind = p.article ? 'Guide' : p.kind === 'site' ? 'Free tool' : p.angle === 'why' ? 'Printable' : 'Instant download';
    await shoot([{ ...artPages({ title: p.title, desc, kind, preview }).pin, file }]);
    return file;
  }

  async function hostFile(local, remote) {
    const repo = store.config.publishRepo;
    const info = await gh('GET', `/repos/${repo}`);
    if (!info) throw new Error(`GitHub repo ${repo} not found`);
    const target = `/repos/${repo}/contents/${remote}`;
    const existing = await gh('GET', `${target}?ref=${encodeURIComponent(info.default_branch)}`);
    if (!existing) await gh('PUT', target, { message: `${remote} from Agent City`, content: fs.readFileSync(local).toString('base64'), branch: info.default_branch });
    const pages = await gh('GET', `/repos/${repo}/pages`);
    const url = `${(pages?.html_url ?? `https://${repo.split('/')[0].toLowerCase()}.github.io/${repo.split('/')[1]}/`).replace(/\/?$/, '/')}${remote}`;
    for (let n = 0; n < 12; n++) {
      const r = await fetchFn(url, { method: 'HEAD', signal: AbortSignal.timeout(15000) }).catch(() => null);
      if (r?.ok) return url;
      await wait(15000);
    }
    throw new Error('The image did not appear on GitHub Pages in time');
  }

  let pinning = false;
  async function pinNext(now = Date.now()) {
    if (!pinReady() || pinning) return false;
    const s = store.state;
    const day = new Date(now).toDateString();
    const today = (s.pins ?? []).filter(p => p.status === 'pinned' && new Date(p.pinnedAt).toDateString() === day).length;
    if (today >= (store.config.pinsPerDay ?? 5)) return false;
    const p = (s.pins ?? []).find(x => x.status === 'queued' && !(x.retryAt > now));
    if (!p) return false;
    pinning = true;
    const acc = backupAccounts().PINTEREST, server = acc.server ?? store.config.windsorServer;
    try {
      const venture = s.ventures.find(v => v.id === p.ventureId);
      const boardName = venture?.name ?? (store.config.storeName || 'Fresh Start Studio');
      s.pinBoards ??= {};
      let boardId = s.pinBoards[boardName];
      if (!boardId) {
        boardId = await windsor.createBoard(server, acc.id, { name: boardName, description: venture?.thesis ?? '' });
        s.pinBoards[boardName] = boardId;
      }
      const file = await pinImage(p);
      const imageUrl = await hostFile(file, `media/pins/${path.basename(file)}`);
      const link = new URL(p.link);
      link.searchParams.set('utm_source', 'pinterest');
      link.searchParams.set('utm_campaign', String(p.slug ?? p.builtKey).slice(0, 60));
      const desc = `${p.title}. ${venture?.thesis ?? ''} ${p.kind === 'site' ? 'Free, works on your phone.' : 'Instant download, print at home.'}`.trim();
      const r = await windsor.createPin(server, acc.id, { boardId, imageUrl, title: p.title, description: desc, link: link.href });
      Object.assign(p, { status: 'pinned', pinnedAt: Date.now(), url: r.url });
      engine.log(artist('hana'), `Pinned "${p.title}" on Pinterest`);
    } catch (e) {
      p.tries = (p.tries ?? 0) + 1;
      Object.assign(p, p.tries >= 3 ? { status: 'failed', note: e.message } : { retryAt: Date.now() + 3 * 3600 * 1000, note: e.message });
      engine.log(artist('hana'), `Pinterest pin waits: ${e.message}`);
    } finally { pinning = false; store.save(); }
    return true;
  }
  const pinTimer = setInterval(() => { queuePins(); pinNext().catch(() => {}); }, 45 * 60 * 1000);
  pinTimer.unref?.();

  async function testBackup() {
    if (!windsor) throw new Error('The backup poster is off in demo mode');
    const r = await windsor.test();
    engine.updateSettings({ windsorServer: r.server, windsorAccounts: r.accounts, backupPost: r.instagram || r.youtube });
    if (r.pinterest) queuePins();
    return r;
  }

  // YouTube uploads counted per Pacific day: made, or booked for a later day once today's 3 are used.
  const ytDays = () => {
    const days = (store.state.youtubeDays ??= {}), today = pacificDay(now());
    for (const k of Object.keys(days)) if (k < today) delete days[k];
    return days;
  };
  // The first day with room gets this post's YouTube upload; posts that wait longest get the earliest days.
  function bookYoutube() {
    const days = ytDays();
    let start = now(), day = pacificDay(start);
    while ((days[day] ?? 0) >= YT_PER_DAY) { start = nextPacificMidnight(start); day = pacificDay(start); }
    days[day] = (days[day] ?? 0) + 1;
    return { day, at: start + (5 + (days[day] - 1) * 15) * 60000 }; // a few minutes apart after the reset
  }
  const yourDay = at => new Date(at).toLocaleDateString([], { month: 'short', day: 'numeric' });
  const NAMES = { INSTAGRAM: 'Instagram', YOUTUBE: 'YouTube' };

  // vidIQ first; if it cannot post, Windsor.ai puts it on Instagram; whatever is left waits in line.
  async function postVideo(a) {
    const platforms = [...new Set(posts.snapshot().accounts.map(x => x.platform))];
    const left = (platforms.length ? platforms : ['INSTAGRAM', 'YOUTUBE']).filter(p => !(a.done ?? []).includes(p));
    if (!left.length) return 'Already posted everywhere';
    const today = pacificDay(now()), days = ytDays(), booked = a.youtubeDay === today;
    let failure;
    // Today's 3 YouTube uploads are already used: skip the refusal and go straight to the rest.
    if (left.includes('YOUTUBE') && !booked && (days[today] ?? 0) >= YT_PER_DAY) return youtubeLater(a, left);
    try {
      if (!posts.snapshot().accounts.length) throw new Error('No accounts found in vidIQ');
      await scheduleWithVidiq(a, left);
      if (left.includes('YOUTUBE') && !booked) days[today] = (days[today] ?? 0) + 1;
      (a.done ??= []).push(...left);
      delete a.youtubeDay; delete a.youtubeAt;
      return `Scheduled for ${new Date(a.at).toLocaleString()}`;
    } catch (e) {
      if (e.limit) return youtubeLater(a, left);
      if (e.retryAt) throw e; // another post is still sending
      failure = e;
    }
    if (/may or may not/i.test(failure.message) || !UNAVAILABLE.test(failure.message)) throw failure;
    let backupNote = '';
    if (backupReady()) {
      for (const platform of left.filter(p => backupAccounts()[p])) {
        // YouTube's own daily limit can still apply through the backup; a failure here just waits in line.
        try { await backupPost(a, platform); backupNote += ` ${NAMES[platform]} went out through the backup (Windsor.ai).`; }
        catch (e) { backupNote += ` The backup could not post to ${platform.toLowerCase()}: ${e.message}`; if (/changed on the way|took too long/i.test(e.message)) break; }
      }
    }
    const stillLeft = left.filter(p => !(a.done ?? []).includes(p));
    if (!stillLeft.length) return `Posted through the backup (Windsor.ai)`;
    const retryAt = failure.retryAt ?? Date.now() + 2 * 3600 * 1000;
    throw Object.assign(new Error(`${failure.message}${backupNote} ${stillLeft.join(' and ').toLowerCase()} goes out by itself after ${new Date(retryAt).toLocaleString()}.`), { retryAt });
  }

  // YouTube's daily limit only holds back YouTube: the rest (Instagram) is scheduled now through vidIQ,
  // marked done so a retry never posts it twice, and YouTube waits for a day with room.
  async function youtubeLater(a, left) {
    const days = ytDays(), today = pacificDay(now());
    days[today] = Math.max(days[today] ?? 0, YT_PER_DAY);
    if (a.youtubeDay === today) delete a.youtubeDay; // its booked turn was refused, so it books again
    const others = left.filter(p => p !== 'YOUTUBE');
    let note = '';
    if (others.length) {
      try { await scheduleWithVidiq(a, others); (a.done ??= []).push(...others); }
      catch (e) {
        if (/may or may not/i.test(e.message)) throw e; // never sent again blindly
        if (others.includes('INSTAGRAM') && backupReady() && backupAccounts().INSTAGRAM && UNAVAILABLE.test(e.message)) {
          try { await backupPost(a, 'INSTAGRAM'); } catch (e2) { note = ` Instagram could not go out either (${e2.message}), so it tries again then too.`; }
        } else note = ` ${others.map(p => NAMES[p] ?? p).join(' and ')} could not go out either (${e.message.replace(/\.$/, '')}), so it tries again then too.`;
      }
    }
    // A post already booked for a later day (tapped early by hand) keeps that turn instead of taking another.
    const { day, at } = a.youtubeDay > today && a.youtubeAt ? { day: a.youtubeDay, at: a.youtubeAt } : bookYoutube();
    Object.assign(a, { youtubeDay: day, youtubeAt: at });
    const on = (a.done ?? []).filter(p => p !== 'YOUTUBE').map(p => NAMES[p] ?? p);
    throw Object.assign(new Error(`${on.length ? `On ${on.join(' and ')}. ` : ''}YouTube goes out ${yourDay(at)} (daily limit of ${YT_PER_DAY}).${note}`), { retryAt: at });
  }

  async function scheduleWithVidiq(a, only) {
    if (!(Date.parse(a.at) > Date.now() + 15 * 60 * 1000)) a.at = nextSlot(posts.snapshot().posts.filter(p => p.state !== 'problem').map(p => p.at));
    let job;
    try { ({ job } = posts.schedule({ video: a.video, title: a.title, caption: a.caption, at: a.at, confirmed: true, only })); } catch (e) {
      if (/still being sent|current post/i.test(e.message)) throw Object.assign(new Error('Waiting for the post before it to finish'), { retryAt: Date.now() + 2 * 60 * 1000 });
      throw e;
    }
    await job;
    setTimeout(() => { try { postNext(); } catch { /* the timer tries again */ } }, 1000).unref?.();
    const p = posts.snapshot().posts.filter(x => x.video === a.video).at(-1);
    if (p?.state !== 'scheduled') {
      const note = p?.note || 'Not scheduled';
      if (/uploads .*(are )?used|quota|daily limit|resets at/i.test(note) && /nothing was published/i.test(note)) {
        const reset = Date.parse(/\((\d{4}-\d\d-\d\dT[\d:.]+Z)\)/.exec(note)?.[1] ?? '') || Date.now() + 6 * 3600 * 1000;
        throw Object.assign(new Error(`YouTube's daily upload limit through vidIQ is used up.`), { retryAt: reset + 5 * 60 * 1000, limit: true });
      }
      throw new Error(note);
    }
  }

  // A home page that links every live page and product, plus a sitemap, so search engines can find them all.
  async function publishHub(repo, branch, base) {
    const pages = store.state.built.filter(b => b.kind === 'site' && b.published).slice(-100).reverse();
    const listings = (store.state.listings ?? []).slice(0, 50);
    const name = store.config.storeName || 'Fresh Start Studio';
    const card = (href, t, d) => `<a class="c" href="${esc(href)}"><b>${esc(t)}</b>${d ? `<span>${esc(d)}</span>` : ''}</a>`;
    const desc = `${name}: ready-to-print planners, templates and simple free tools. ${pages.slice(0, 5).map(p => p.title).join(', ')}.`.slice(0, 300);
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(name)}: printables, planners and simple tools</title>
<meta name="description" content="${esc(desc)}">${store.config.googleVerification ? `\n<meta name="google-site-verification" content="${esc(store.config.googleVerification)}">` : ''}
<style>body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;background:#0b0f0d;color:#eef;padding:40px 20px}main{max-width:860px;margin:auto}h1{font-size:34px;margin:0 0 6px}p{opacity:.75}
.g{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:14px;margin:24px 0}.c{display:block;padding:18px;border-radius:14px;background:#151c18;color:#eef;text-decoration:none;border:1px solid #233}.c:hover{border-color:#3dff9a}.c span{display:block;opacity:.7;font-size:14px;margin-top:6px}h2{margin-top:36px}</style></head>
<body><main><h1>${esc(name)}</h1><p>Planners, printables and small tools that help you start and keep going.</p>
${listings.length ? `<h2>Products</h2><div class="g">${listings.map(l => card(l.url, l.name, l.price ? `$${l.price}` : '')).join('')}</div>` : ''}
<h2>Pages and tools</h2><div class="g">${pages.map(p => card(p.published, p.title, '')).join('')}</div></main></body></html>`;
    const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${[base, ...pages.map(p => p.published)].map(u => `  <url><loc>${esc(u)}</loc></url>`).join('\n')}\n</urlset>\n`;
    // IndexNow: a key file on the site lets the city tell Bing, Yandex and others about new pages by itself (no account needed).
    const key = (store.state.indexNowKey ??= crypto.randomBytes(16).toString('hex'));
    const files = { 'index.html': html, 'sitemap.xml': sitemap, 'robots.txt': `User-agent: *\nAllow: /\nSitemap: ${base}sitemap.xml\n`, [`${key}.txt`]: key };
    for (const [f, body] of Object.entries(files)) {
      const target = `/repos/${repo}/contents/${f}`;
      const existing = await gh('GET', `${target}?ref=${encodeURIComponent(branch)}`);
      if (existing?.content && Buffer.from(existing.content, 'base64').toString('utf8') === body) continue;
      await gh('PUT', target, { message: `Update ${f} from Agent City`, content: Buffer.from(body).toString('base64'), branch, ...(existing?.sha ? { sha: existing.sha } : {}) });
    }
    await announce(base, key, [base, ...pages.map(p => p.published)]).catch(e => engine.log('echo', `Could not announce new pages to search engines: ${e.message}`));
  }

  // Tell search engines about pages they have not heard of yet. Google reads the sitemap on its own schedule.
  async function announce(base, key, urls) {
    if (demo) return;
    const sent = new Set(store.state.indexNowSent ?? []);
    const fresh = [...new Set(urls)].filter(u => u && u.startsWith(base) && !sent.has(u));
    if (!fresh.length) return;
    const host = new URL(base).host;
    const r = await fetchFn('https://api.indexnow.org/indexnow', { method: 'POST', headers: { 'content-type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ host, key, keyLocation: `${base}${key}.txt`, urlList: fresh.slice(0, 1000) }), signal: AbortSignal.timeout(20000) });
    if (!r.ok && r.status !== 202) throw new Error(`IndexNow answered ${r.status}`);
    store.state.indexNowSent = [...sent, ...fresh].slice(-2000);
    engine.log('echo', `Told search engines about ${fresh.length} new page${fresh.length === 1 ? '' : 's'}`);
  }

  // Rebuild the store home page now (after a Settings change such as the Google verification code).
  async function refreshHub() {
    if (!publishReady() || demo) return;
    const repo = store.config.publishRepo;
    const info = await gh('GET', `/repos/${repo}`);
    if (!info) return;
    const pages = await gh('GET', `/repos/${repo}/pages`);
    if (!pages?.html_url) return;
    await publishHub(repo, info.default_branch, pages.html_url.replace(/\/?$/, '/'));
  }

  async function run(item) {
    const a = item.action ?? {};
    if (a.type === 'publish_site') return publish(a.slug);
    if (a.type === 'list_product') { engine.addBuilt({ key: `product:${a.slug}`, listedAt: Date.now() }); return 'Marked as listed'; }
    if (a.type === 'schedule_post') return postVideo(a);
    throw new Error('Unknown action');
  }

  // Opens a product's folder in Explorer (Windows) or Finder, so the owner can drag the PDF into Gumroad.
  function openFolder(slug) {
    if (!SAFE_SLUG.test(String(slug))) throw new Error('Bad name');
    const dir = path.join(productsDir, slug);
    if (!fs.existsSync(dir)) throw new Error('That folder is no longer there');
    const cmd = process.platform === 'win32' ? 'explorer' : process.platform === 'darwin' ? 'open' : 'xdg-open';
    spawn(cmd, [dir], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
    return dir;
  }

  return { sellProduct, sellWaiting, saveStripeKey, sellReady, stripeKey, refreshHub, pinNext, queuePins, build, video, run, postNext, testBackup, backupReady, publishReady, saveToken, openFolder, publishWaiting, sitesDir, productsDir };
}
