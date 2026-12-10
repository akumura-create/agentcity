// What the team has shipped and how it did. Views come from public YouTube pages, sales from Gumroad.
// Nothing here posts or changes anything: it only reads.

const YT = /(?:youtube\.com\/(?:watch\?v=|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/;
export const youtubeId = url => YT.exec(String(url ?? ''))?.[1] ?? null;

// The public watch page carries the view count. No key, no account.
export async function youtubeViews(videoId, fetchFn = fetch) {
  if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) throw new Error('Bad video id');
  const r = await fetchFn(`https://www.youtube.com/watch?v=${videoId}&hl=en`, {
    headers: { 'accept-language': 'en-US,en;q=0.9', 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36' },
    signal: AbortSignal.timeout(20000),
  });
  if (!r.ok) throw new Error(`YouTube answered ${r.status}`);
  const html = await r.text();
  const m = /"viewCount":"(\d+)"/.exec(html) ?? /"viewCount":\{"simpleText":"([\d,]+)/.exec(html);
  if (!m) throw new Error('No view count on the page');
  return Number(m[1].replaceAll(',', ''));
}

const words = s => new Set(String(s ?? '').toLowerCase().match(/[a-z0-9]{4,}/g) ?? []);
// A Gumroad sale belongs to a product when most of the product name's words appear in it.
function salesFor(title, revenue) {
  const want = words(title);
  if (!want.size) return [];
  return revenue.filter(r => {
    const got = words(r.label);
    let hit = 0;
    for (const w of want) if (got.has(w)) hit++;
    return hit / want.size >= 0.6;
  });
}

// One list of everything that went out: sites, products, videos (posted or not).
export function shippedList({ built = [], posts = [], revenue = [], views = {}, now = Date.now() }) {
  const out = [];
  for (const b of built) {
    if (b.kind === 'video') continue; // videos come from the post log below, plus unposted ones
    const sales = b.kind === 'product' ? salesFor(b.title, revenue) : [];
    out.push({
      key: b.key, kind: b.kind, title: b.title, ventureId: b.ventureId ?? '', at: b.at, image: b.image ?? null,
      local: b.open, url: b.published ?? b.listed ?? null,
      status: b.kind === 'site' ? (b.published ? 'Live on the web' : 'On this computer only')
        : b.kind === 'product' ? (b.listed || b.listedAt ? 'Listed on Gumroad' : 'PDF ready, not listed yet') : 'Made',
      live: b.kind === 'site' ? !!b.published : b.kind === 'product' ? !!(b.listed || b.listedAt) : false,
      sales: sales.length, revenue: Math.round(sales.reduce((s, r) => s + r.amount, 0) * 100) / 100,
    });
  }
  const postedVideos = new Set();
  for (const p of posts) {
    if (!['scheduled', 'posted'].includes(p.state)) continue;
    postedVideos.add(p.video);
    const yt = (p.results ?? []).find(d => d.platform === 'YOUTUBE');
    const ig = (p.results ?? []).find(d => d.platform === 'INSTAGRAM');
    const id = youtubeId(yt?.url);
    const builtRec = built.find(b => b.key === `video:${p.video}`);
    out.push({
      key: `video:${p.video}`, kind: 'video', title: p.title, ventureId: builtRec?.ventureId ?? '', at: Date.parse(p.at) || now,
      url: yt?.url ?? ig?.url ?? null, local: `/videos/${encodeURIComponent(p.video)}`, image: null,
      status: [yt && (yt.status === 'completed' ? 'On YouTube' : `YouTube ${yt.status}`), ig && (ig.status === 'completed' ? 'On Instagram' : `Instagram ${ig.status}`)].filter(Boolean).join(' · ') || 'Scheduled',
      live: (p.results ?? []).some(d => d.status === 'completed'),
      views: id && views[id] ? views[id].views : null, youtubeId: id, sales: 0, revenue: 0,
    });
  }
  for (const b of built) {
    if (b.kind !== 'video') continue;
    const file = b.key.slice('video:'.length);
    if (postedVideos.has(file)) continue;
    out.push({ key: b.key, kind: 'video', title: b.title, ventureId: b.ventureId ?? '', at: b.at, local: b.open, url: null, image: null,
      status: 'Made, waiting to post', live: false, sales: 0, revenue: 0 });
  }
  return out.sort((a, b) => b.at - a.at);
}

const DAY = 24 * 3600 * 1000;
// Simple, explainable scoring. Money counts most, then attention, then simply having shipped.
export function scoreVentures(ventures, shipped, now = Date.now()) {
  return ventures.filter(v => !['dropped', 'declined', 'proposed'].includes(v.status)).map(v => {
    const mine = shipped.filter(s => s.ventureId === v.id);
    const live = mine.filter(s => s.live);
    const revenue = mine.reduce((s, x) => s + (x.revenue || 0), 0);
    const sales = mine.reduce((s, x) => s + (x.sales || 0), 0);
    const views = mine.reduce((s, x) => s + (x.views || 0), 0);
    const ageDays = Math.floor((now - (v.createdAt ?? now)) / DAY);
    const oldestLive = live.length ? Math.min(...live.map(x => x.at)) : null;
    const liveDays = oldestLive ? Math.floor((now - oldestLive) / DAY) : 0;
    let verdict, why;
    if (revenue > 0) { verdict = 'double down'; why = `${sales} sale${sales === 1 ? '' : 's'}, $${revenue}`; }
    else if (views >= 500) { verdict = 'double down'; why = `${views} views, no sales yet: add a product or link`; }
    else if (!live.length && v.acceptedAt && now - v.acceptedAt > 5 * DAY) { verdict = 'ship or drop'; why = `day ${Math.floor((now - v.acceptedAt) / DAY) + 1} of its 7-day sprint and nothing live`; }
    else if (!live.length && (v.done ?? 0) >= 6) { verdict = 'ship or drop'; why = `${v.done} pieces of work and nothing live`; }
    else if (live.length && liveDays >= 14 && views < 100) { verdict = 'drop'; why = `live ${liveDays} days, ${views} views, no sales`; }
    else if (live.length) { verdict = 'keep testing'; why = `judged at 14 days live (now day ${liveDays})`; }
    else { verdict = 'ship something'; why = 'nothing live yet'; }
    const score = Math.round(Math.min(100, revenue * 10 + Math.log10(1 + views) * 15 + live.length * 5));
    return { id: v.id, name: v.name, status: v.status, shipped: mine.length, live: live.length, views, sales, revenue, ageDays, score, verdict, why };
  }).sort((a, b) => b.score - a.score);
}

export function scoreboardText(board) {
  if (!board.length) return '- no ventures yet';
  return board.map(b => `- [${b.id}] ${b.name}: ${b.shipped} shipped, ${b.live} live, ${b.views} views, ${b.sales} sales ($${b.revenue}). Verdict: ${b.verdict} (${b.why}).`).join('\n');
}

// Placeholders like [APP LINK] or [LISTING LINK] are filled from links the city knows, so no one has to paste them.
const PH = /\[([A-Z][A-Z0-9 _/-]{1,40}(LINK|URL|ADDRESS|PAGE))\]/g;
export function fillLinks(text, links, ventureId = '') {
  if (!text) return { text, missing: [] };
  const mine = links.filter(l => l.ventureId === ventureId);
  const pick = name => {
    const wantsShop = /LISTING|GUMROAD|STORE|SHOP|PRODUCT|CHECKOUT|BUY|PACK/.test(name);
    const want = wantsShop ? 'listing' : 'site', other = wantsShop ? 'site' : 'listing';
    for (const [pool, kind] of [[mine, want], [mine, other]]) { // only this venture's own links, never someone else's
      const hit = pool.find(l => l.kind === kind);
      if (hit) return hit.url;
    }
    return null;
  };
  const missing = [];
  // With no link for this venture yet, the placeholder is taken out rather than left for someone to fill.
  const out = String(text).replace(PH, (all, name) => { const u = pick(name); if (!u) missing.push(name); return u ?? ''; }).replace(/[ \t]+([.,!?)])/g, '$1').replace(/[ \t]{2,}/g, ' ');
  return { text: out, missing };
}

export function liveLinks(built) {
  const out = [];
  for (const b of built) {
    if (b.listedUrl) out.push({ ventureId: b.ventureId ?? '', kind: 'listing', url: b.listedUrl, title: b.title });
    if (b.published) out.push({ ventureId: b.ventureId ?? '', kind: 'site', url: b.published, title: b.title });
  }
  return out.reverse(); // newest first
}
