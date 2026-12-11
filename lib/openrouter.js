// Agents through OpenRouter instead of the Claude plan, so shifts stop using Claude usage.
// The key lives in data/openrouter-key.txt (never in config, never pushed). OpenRouter bills per use.
const API = 'https://openrouter.ai/api/v1';
export const OPENROUTER_KEY = /^sk-or-(v1-)?[A-Za-z0-9_-]{20,}$/;

// When no model is set in Settings, pick the newest one that matches, from the live model list.
const PICK = {
  fast: [/^deepseek\/deepseek-(chat|v)[\w.-]*$/, /^google\/gemini-[\d.]+-flash$/, /^qwen\/qwen[\w.-]*-instruct$/],
  smart: [/^google\/gemini-[\d.]+-pro$/, /^deepseek\/deepseek-(chat|v)[\w.-]*$/, /^anthropic\/claude-sonnet[\w.-]*$/],
};
export function pickModel(models, tier) {
  const live = models.filter(m => m?.id && !m.id.endsWith(':free') && !/preview|exp|beta/i.test(m.id));
  for (const re of PICK[tier]) {
    const hit = live.filter(m => re.test(m.id)).sort((a, b) => (b.created ?? 0) - (a.created ?? 0))[0];
    if (hit) return hit.id;
  }
  return null;
}

export function createOpenRouterRunner({ key, config = {}, fetchFn = fetch, wait = ms => new Promise(r => setTimeout(r, ms)), timeoutMs = 6 * 60 * 1000 }) {
  let models = null;
  async function list() {
    if (models) return models;
    const r = await fetchFn(`${API}/models`, { signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(`OpenRouter model list failed (${r.status})`);
    models = (await r.json()).data ?? [];
    return models;
  }
  async function modelFor(claudeModel) {
    const tier = /haiku/i.test(claudeModel ?? 'haiku') ? 'fast' : 'smart';
    const chosen = tier === 'fast' ? config.openrouterFast : config.openrouterSmart;
    if (chosen) return chosen;
    const id = pickModel(await list(), tier);
    if (!id) throw new Error('No suitable OpenRouter model found; set one in Settings');
    return id;
  }
  async function run({ system, prompt, model, tools = [] }) {
    const k = key();
    if (!k) throw new Error('No OpenRouter key yet: get one at openrouter.ai/keys and paste it in Settings');
    const body = { model: await modelFor(model), messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }], max_tokens: 16000,
      // Research agents get live web results (OpenRouter's web plugin, a few cents a search).
      ...(tools.includes('WebSearch') ? { plugins: [{ id: 'web', max_results: 5 }] } : {}) };
    for (let n = 0; ; n++) {
      const r = await fetchFn(`${API}/chat/completions`, {
        method: 'POST', signal: AbortSignal.timeout(timeoutMs),
        headers: { authorization: `Bearer ${k}`, 'content-type': 'application/json', 'x-title': 'Agent City' },
        body: JSON.stringify(body),
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok && !j.error) {
        const text = j.choices?.[0]?.message?.content;
        if (typeof text === 'string' && text.trim()) return text;
        if (n < 1) { await wait(3000); continue; }
        throw new Error('OpenRouter returned an empty answer');
      }
      const msg = j.error?.message ?? `status ${r.status}`;
      if (r.status === 402) throw new Error(`OpenRouter is out of credits: add some at openrouter.ai/credits (${msg})`);
      if (r.status === 401) throw new Error('OpenRouter refused the key: paste a new one from openrouter.ai/keys in Settings');
      if ((r.status === 429 || r.status >= 500) && n < 2) { await wait(10000 * (n + 1)); continue; }
      throw new Error(`OpenRouter said ${r.status}: ${String(msg).slice(0, 200)}`);
    }
  }
  run.models = async () => ({ fast: await modelFor('haiku'), smart: await modelFor('sonnet') });
  return run;
}
