// Reads sales from Gumroad. Only ever sends GET requests.
const API = 'https://api.gumroad.com';

export async function fetchSales(token, after, fetchFn = fetch) {
  const sales = [];
  let url = new URL(`/v2/sales?after=${after}`, API);
  for (let page = 0; url && page < 50; page++) {
    const r = await fetchFn(url.href, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(r.status === 401 ? 'Gumroad refused the token' : `Gumroad answered ${r.status}`);
    const body = await r.json();
    if (!body.success || !Array.isArray(body.sales)) throw new Error('Unexpected answer from Gumroad');
    sales.push(...body.sales);
    url = body.next_page_url ? new URL(body.next_page_url, API) : null;
    if (url && url.origin !== API) throw new Error('Unexpected page address from Gumroad');
  }
  return sales
    .filter(s => !s.refunded && !s.chargedback && !(s.disputed && !s.dispute_won))
    .map(s => ({ id: `gumroad-${s.id}`, day: String(s.created_at).slice(0, 10), amount: Number(s.price) / 100, label: String(s.product_name ?? 'Gumroad sale').slice(0, 80), source: 'gumroad' }))
    .filter(s => Number.isFinite(s.amount));
}

// Your Gumroad products and their public links. Read only.
export async function fetchProducts(token, fetchFn = fetch) {
  const r = await fetchFn(`${API}/v2/products`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(r.status === 401 ? 'Gumroad refused the token' : `Gumroad answered ${r.status}`);
  const body = await r.json();
  if (!body.success || !Array.isArray(body.products)) throw new Error('Unexpected answer from Gumroad');
  return body.products.filter(p => p.published !== false && /^https:\/\//.test(p.short_url ?? ''))
    .map(p => ({ name: String(p.name ?? '').slice(0, 120), url: p.short_url, price: Number(p.price) / 100 }));
}
