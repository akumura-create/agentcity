import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createOpenRouterRunner, pickModel } from '../lib/openrouter.js';
import { createApp } from '../server.js';

const MODELS = [
  { id: 'deepseek/deepseek-chat-v3.1', created: 2 }, { id: 'deepseek/deepseek-chat', created: 1 },
  { id: 'google/gemini-2.5-pro', created: 3 }, { id: 'google/gemini-9-pro-preview', created: 9 }, { id: 'deepseek/deepseek-chat-v3.1:free', created: 5 },
];
const ok = b => ({ ok: true, status: 200, json: async () => b });

test('picks the newest matching OpenRouter model, skipping free and preview ones', () => {
  assert.equal(pickModel(MODELS, 'fast'), 'deepseek/deepseek-chat-v3.1');
  assert.equal(pickModel(MODELS, 'smart'), 'google/gemini-2.5-pro');
});

test('free models are the default: no credits, no paid web search', async () => {
  const models = [...MODELS, { id: 'meta-llama/llama-3.3-70b-instruct:free', created: 4, context_length: 131072 }, { id: 'qwen/qwen3-235b-a22b:free', created: 6, context_length: 131072 }];
  assert.equal(pickModel(models, 'fast', true), 'deepseek/deepseek-chat-v3.1:free');
  assert.equal(pickModel(models, 'smart', true), 'deepseek/deepseek-chat-v3.1:free');
  assert.equal(pickModel(models.filter(m => !m.id.startsWith('deepseek')), 'smart', true), 'qwen/qwen3-235b-a22b:free');
  const sent = [];
  const fetchFn = async (url, o) => url.endsWith('/models') ? ok({ data: models }) : (sent.push(JSON.parse(o.body)), ok({ choices: [{ message: { content: 'hi' } }] }));
  const run = createOpenRouterRunner({ key: () => 'sk-or-v1-' + 'x'.repeat(30), config: {}, fetchFn });
  await run({ system: 's', prompt: 'p', model: 'haiku', tools: ['WebSearch'] });
  assert.ok(sent[0].model.endsWith(':free'));
  assert.equal(sent[0].plugins, undefined);
});

test('agents run through OpenRouter: model by tier, web search for researchers, plain errors', async () => {
  const sent = [];
  let status = 200;
  const fetchFn = async (url, o) => {
    if (url.endsWith('/models')) return ok({ data: MODELS });
    sent.push(JSON.parse(o.body));
    assert.equal(o.headers.authorization, 'Bearer sk-or-v1-' + 'x'.repeat(30));
    if (status !== 200) return { ok: false, status, json: async () => ({ error: { message: 'nope' } }) };
    return ok({ choices: [{ message: { content: 'hello' } }] });
  };
  const run = createOpenRouterRunner({ key: () => 'sk-or-v1-' + 'x'.repeat(30), config: { openrouterFree: false }, fetchFn, wait: async () => {} });
  assert.equal(await run({ system: 's', prompt: 'p', model: 'haiku', tools: ['WebSearch'] }), 'hello');
  assert.equal(sent[0].model, 'deepseek/deepseek-chat-v3.1');
  assert.deepEqual(sent[0].plugins, [{ id: 'web', max_results: 5 }]);
  await run({ system: 's', prompt: 'p', model: 'sonnet' });
  assert.equal(sent[1].model, 'google/gemini-2.5-pro');
  assert.equal(sent[1].plugins, undefined);
  status = 402;
  await assert.rejects(run({ system: 's', prompt: 'p', model: 'haiku' }), /out of credits.*openrouter\.ai\/credits/);
  const none = createOpenRouterRunner({ key: () => '', fetchFn });
  await assert.rejects(none({ system: 's', prompt: 'p' }), /openrouter\.ai\/keys/);
});

test('the top-bar switch needs a key first, and the key is saved only on this computer', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agentcity-'));
  const { server } = createApp({ dataDir: dir, outbox: path.join(dir, 'out'), demo: true });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const set = body => fetch(base + '/api/settings', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });
  assert.equal((await set({ aiProvider: 'openrouter' })).status, 400);
  assert.equal((await set({ openrouterKey: 'not-a-key' })).status, 400);
  assert.equal((await set({ openrouterKey: 'sk-or-v1-' + 'y'.repeat(40), aiProvider: 'openrouter' })).status, 200);
  const s = await (await fetch(base + '/api/state')).json();
  assert.equal(s.config.aiProvider, 'openrouter');
  assert.equal(s.openrouterReady, true);
  assert.ok(!JSON.stringify(s).includes('yyyyyyyy'), 'the key never leaves the computer through the API');
  assert.ok(!fs.readFileSync(path.join(dir, 'config.json'), 'utf8').includes('sk-or-'), 'the key is not in config.json');
});
