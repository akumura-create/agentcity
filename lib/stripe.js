// Selling through Stripe Payment Links: products, prices and checkout links are made by the city,
// so a finished product goes on sale with no hands. The key is a restricted key kept in data/stripe-key.txt.
const API = 'https://api.stripe.com/v1';

// Stripe takes form-encoded bodies with bracketed keys.
export function form(obj, prefix = '') {
  const out = [];
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === 'object') out.push(form(v, key));
    else out.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(v))}`);
  }
  return out.filter(Boolean).join('&');
}

export function createStripe(key, fetchFn = fetch) {
  async function call(method, pathname, body) {
    const r = await fetchFn(`${API}${pathname}`, {
      method, signal: AbortSignal.timeout(30000),
      headers: { authorization: `Bearer ${key}`, ...(body ? { 'content-type': 'application/x-www-form-urlencoded' } : {}), 'stripe-version': '2024-06-20' },
      body: body ? form(body) : undefined,
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`Stripe said ${r.status}${j.error?.message ? `: ${j.error.message}` : ''}`);
    return j;
  }

  // One product, one price, one link. Each step is keyed so a retry never makes a second product.
  async function sell({ slug, title, description, price, image, downloadUrl, currency = 'usd' }) {
    const cents = Math.round(Number(price) * 100);
    if (!(cents >= 100 && cents <= 50000)) throw new Error('Price must be between $1 and $500');
    const idem = (step, body) => ({ ...body, _k: `${slug}-${step}-${cents}` });
    const post = async (pathname, step, body) => {
      const { _k, ...rest } = idem(step, body);
      const r = await fetchFn(`${API}${pathname}`, {
        method: 'POST', signal: AbortSignal.timeout(30000),
        headers: { authorization: `Bearer ${key}`, 'content-type': 'application/x-www-form-urlencoded', 'idempotency-key': `agentcity-${_k}`, 'stripe-version': '2024-06-20' },
        body: form(rest),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(`Stripe said ${r.status}${j.error?.message ? `: ${j.error.message}` : ''}`);
      return j;
    };
    const product = await post('/products', 'product', { name: String(title).slice(0, 250), description: String(description ?? '').slice(0, 500) || undefined,
      ...(image ? { images: [image] } : {}), metadata: { agentcity: slug } });
    const priceObj = await post('/prices', 'price', { product: product.id, unit_amount: cents, currency });
    const link = await post('/payment_links', 'link', {
      line_items: [{ price: priceObj.id, quantity: 1 }],
      after_completion: { type: 'redirect', redirect: { url: downloadUrl } },
      // Tell the buyer up front that the download opens right after paying, and let launch codes work.
      custom_text: { submit: { message: 'Instant download: your PDF opens right after payment. Save the page or the file.' } },
      allow_promotion_codes: true,
      metadata: { agentcity: slug },
    });
    if (!/^https:\/\/buy\.stripe\.com\//.test(link.url ?? '')) throw new Error('Stripe did not return a checkout link');
    return { url: link.url, productId: product.id, priceId: priceObj.id, linkId: link.id };
  }

  // Paid checkouts since a date, newest first. Read only.
  async function sales(sinceDay) {
    const since = Math.floor(Date.parse(`${sinceDay}T00:00:00Z`) / 1000);
    const out = [];
    let after = '';
    for (let page = 0; page < 20; page++) {
      const j = await call('GET', `/checkout/sessions?limit=100&status=complete&created[gte]=${since}&expand[]=data.line_items${after ? `&starting_after=${after}` : ''}`);
      for (const s of j.data ?? []) {
        if (s.payment_status !== 'paid') continue;
        out.push({ id: `stripe-${s.id}`, day: new Date(s.created * 1000).toISOString().slice(0, 10), amount: (s.amount_total ?? 0) / 100,
          label: String(s.line_items?.data?.[0]?.description ?? 'Stripe sale').slice(0, 80), source: 'stripe' });
      }
      if (!j.has_more || !j.data?.length) break;
      after = j.data.at(-1).id;
    }
    return out;
  }

  return { sell, sales, check: () => call('GET', '/products?limit=1') };
}

export const STRIPE_KEY = /^(rk|sk)_(live|test)_[A-Za-z0-9]{20,}$/;
