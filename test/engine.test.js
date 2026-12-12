import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createStore } from '../lib/store.js';
import { createEngine, extractJson } from '../lib/engine.js';
import { fetchSales } from '../lib/gumroad.js';
import { claudeArgs, createDemoRunner } from '../lib/runner.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'agentcity-'));
function setup(run = createDemoRunner({ delayMs: 0 }), demo = true, autopilot = false) {
  const dir = tmp(), store = createStore(dir);
  store.config.autopilot = autopilot;
  return { dir, store, engine: createEngine({ store, run, demo, outbox: path.join(dir, 'outbox') }) };
}

test('extractJson copes with chatter and fences', () => {
  assert.deepEqual(extractJson('Sure!\n```json\n{"a":{"b":1}}\n```\ndone }'), { a: { b: 1 } });
  assert.equal(extractJson('no json'), null);
});

test('agents are locked down', () => {
  const args = claudeArgs({ system: 's', model: 'haiku', tools: ['Bash', 'Write', 'WebSearch'] });
  assert.equal(args[args.indexOf('--tools') + 1], 'WebSearch');
  for (const f of ['--restricted', '--safe-mode', '--strict-mcp-config']) assert.ok(args.includes(f));
  assert.equal(claudeArgs({ system: 's' }).at(-1), '');
});

test('with autopilot off, a shift produces drafts and a brief, and nothing is auto-approved', async () => {
  const { engine, dir } = setup();
  await engine.runShift();
  const s = engine.snapshot();
  const drafts = s.items.filter(i => !i.action); // new ideas are cards of their own
  assert.equal(drafts.length, 4);
  assert.ok(drafts.every(i => i.status === 'waiting'));
  assert.equal(s.brief.assignments.length, 4);
  assert.equal(s.shift, null);
  assert.equal(fs.existsSync(path.join(dir, 'outbox')), false);
});

test('only approval writes to the outbox; notes become lessons', async () => {
  const { engine, store } = setup();
  await engine.runShift();
  const [a, b, c] = engine.snapshot().items.filter(i => !i.action);
  assert.ok(fs.existsSync(engine.decide(a.id, 'approve').file));
  engine.decide(b.id, 'reject', 'too long');
  assert.deepEqual(store.state.lessons[b.agentId], ['too long']);
  engine.decide(c.id, 'hold');
  assert.throws(() => engine.decide(a.id, 'approve'), /Already decided/);
  assert.throws(() => engine.decide(c.id, 'redo', ''), /what to change/);
  assert.throws(() => engine.decide(c.id, 'publish'), /Unknown/);
});

test('the builder saves a real html file, and results reach the team', async () => {
  const prompts = [];
  const { engine } = setup(async ({ system, prompt }) => {
    prompts.push(prompt);
    if (prompt.includes('"assignments"')) return '{"headline":"x","assignments":[{"agent":"forge","task":"page"}]}';
    return 'Here:\n<!doctype html><title>Tip jar</title><p>hi</p></html>';
  });
  engine.addResult('Video 1: 200 views');
  await engine.runShift();
  const [item] = engine.snapshot().items;
  assert.equal(item.title, 'Tip jar');
  const { file } = engine.decide(item.id, 'approve');
  assert.match(file, /\.html$/);
  assert.ok(fs.readFileSync(file, 'utf8').startsWith('<!doctype html>'));
  assert.match(prompts[0], /200 views/);
});

test('gumroad sales count once, and refunds drop off', async () => {
  const { engine } = setup();
  const day = new Date().toISOString().slice(0, 10), since = day.slice(0, 7) + '-01';
  const page = refunded => async (url, opts) => {
    assert.ok(url.startsWith('https://api.gumroad.com/') && !url.includes('secret'));
    assert.equal(opts.headers.authorization, 'Bearer secret');
    return { ok: true, json: async () => ({ success: true, sales: [{ id: 'a', price: 500, created_at: day + 'T10:00:00Z' }, { id: 'b', price: 500, created_at: day + 'T11:00:00Z', refunded }] }) };
  };
  engine.addRevenue(2);
  engine.setGumroadSales(await fetchSales('secret', since, page(false)), since);
  engine.setGumroadSales(await fetchSales('secret', since, page(false)), since);
  assert.equal(engine.snapshot().revenue, 12);
  engine.setGumroadSales(await fetchSales('secret', since, page(true)), since);
  assert.equal(engine.snapshot().revenue, 7);
});

test('daily run limit stops live agents', async () => {
  const { engine, store } = setup(async () => 'hi', false);
  store.config.maxRunsPerDay = 1;
  await engine.chat('scout', 'one');
  await assert.rejects(engine.chat('scout', 'two'), /Daily limit/);
});

test('a failing manager ends the shift cleanly', async () => {
  const { engine } = setup(async () => 'nonsense');
  await assert.rejects(engine.runShift(), /usable tasks/);
  assert.equal(engine.snapshot().shift, null);
});

test('revenue counts only what was entered', () => {
  const { engine } = setup();
  assert.equal(engine.snapshot().revenue, 0);
  engine.addRevenue('12.50');
  engine.addRevenue(-2.5);
  assert.equal(engine.snapshot().revenue, 10);
  assert.throws(() => engine.addRevenue('abc'));
});

test('the daily schedule fires once, after the set time', () => {
  const { engine, store } = setup();
  assert.equal(engine.scheduleDue(), false);
  engine.updateSettings({ dailyShiftAt: '07:00' });
  assert.equal(engine.scheduleDue(new Date(2026, 0, 5, 6, 59)), false);
  assert.equal(engine.scheduleDue(new Date(2026, 0, 5, 7, 0)), true);
  store.state.lastShiftDay = '2026-01-05';
  assert.equal(engine.scheduleDue(new Date(2026, 0, 5, 9, 0)), false);
});

test('a broken data file is never silently overwritten', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'state.json'), '{oops');
  assert.throws(() => createStore(dir), /not valid JSON/);
});

test('autopilot files safe drafts and holds anything that spends money or goes public', async () => {
  let n = 0;
  const { engine, dir } = setup(async ({ prompt }) => {
    if (prompt.includes('"assignments"')) return JSON.stringify({ headline: 'h', assignments: [{ agent: 'scout', task: 'a' }, { agent: 'maple', task: 'b' }, { agent: 'ledger', task: 'c' }] });
    n++;
    if (n === 1) return '{"title":"Research note","summary":"three ideas","body":"x","needsOwner":""}';
    if (n === 2) return '{"title":"Store plan","summary":"s","body":"x","needsOwner":"Needs $29 for a Shopify plan"}';
    return '{"title":"Buy 20 thrifted lamps to flip","summary":"s","body":"x"}';
  }, true, true);
  await engine.runShift();
  const items = engine.snapshot().items;
  const filed = items.filter(i => i.status === 'approved');
  assert.equal(filed.length, 1);
  assert.ok(filed[0].auto && fs.existsSync(filed[0].file));
  assert.ok(fs.existsSync(path.join(dir, 'outbox')));
  // Fully automatic: anything that needs the owner's hands is dropped, and the agent learns not to do it.
  const dropped = items.filter(i => i.status === 'rejected');
  assert.equal(dropped.length, 2);
  assert.ok(dropped.every(i => i.risk));
  assert.equal(items.filter(i => i.status === 'waiting').length, 0);
});

test('with the fully-automatic rule off, risky drafts wait for the owner', async () => {
  const { engine, store } = setup(async ({ prompt }) => prompt.includes('"assignments"') ? '{"headline":"h","assignments":[{"agent":"scout","task":"a"}]}' : '{"title":"Store plan","summary":"s","body":"x","needsOwner":"Needs $29 for a Shopify plan"}', true, true);
  store.config.noManual = false;
  await engine.runShift();
  assert.equal(engine.snapshot().items[0].status, 'waiting');
});

test('the manager runs a portfolio of ventures and a playbook', async () => {
  const { engine, store } = setup();
  await engine.runShift();
  const s = engine.snapshot();
  assert.equal(s.ventures.length, 3);
  assert.ok(new Set(s.ventures.map(v => v.model)).size >= 3);
  assert.ok(s.items.some(i => i.ventureId === s.ventures[0].id));
  assert.equal(s.playbook.length, 1);
  assert.ok(store.config.agents.some(a => a.id === 'nova'));
  // updates by id, never duplicates, and dropping keeps the reason
  let prompt = '';
  const again = createEngine({ store, demo: true, outbox: tmp(), run: async p => {
    if (p.prompt.includes('"assignments"')) { prompt = p.prompt; return JSON.stringify({ headline: 'h', assignments: [{ agent: 'scout', task: 't' }], ventures: [{ id: s.ventures[2].id, status: 'dropped', reason: 'no margin' }] }); }
    return '{"title":"t","body":"b"}';
  } });
  await again.runShift();
  assert.match(prompt, /Printable planners/);
  const dropped = again.snapshot().ventures.find(v => v.id === s.ventures[2].id);
  assert.equal(dropped.status, 'dropped');
  assert.equal(dropped.reason, 'no margin');
});

test('autopilot shifts come every few hours and only when a whole shift fits', () => {
  const { engine, store } = setup(undefined, true, true);
  store.config.autoShiftEveryHours = 4;
  assert.equal(engine.autoDue(), true);
  store.state.lastShiftAt = Date.now() - 3600 * 1000;
  assert.equal(engine.autoDue(), false);
  store.state.lastShiftAt = Date.now() - 5 * 3600 * 1000;
  store.state.runs = { [new Date().toISOString().slice(0, 10)]: 0 };
  assert.equal(engine.autoDue(), true);
  store.config.maxRunsPerDay = 3;
  assert.equal(engine.autoDue(), false);
  store.config.maxRunsPerDay = 30;
  engine.updateSettings({ autopilot: false });
  assert.equal(engine.autoDue(), false);
});

test('next steps never wait on the owner, and the shift shows who is on what', async () => {
  let seen;
  const { engine, store } = setup(async ({ prompt }) => {
    if (prompt.includes('"assignments"')) return JSON.stringify({ headline: 'go', assignments: [{ agent: 'scout', task: 'dig', venture: 'Mugs' }],
      ventures: [{ name: 'Mugs', model: 'store', nextStep: 'Owner confirms the supplier' }, { name: 'Pins', nextStep: 'Build a landing page' }] });
    seen = structuredClone(engine.snapshot());
    return '{"title":"Notes","summary":"s","body":"b","needsOwner":"Review the draft"}';
  }, true, true);
  await engine.runShift();
  const [mugs, pins] = store.state.ventures;
  assert.doesNotMatch(mugs.nextStep, /owner|confirm/i);
  assert.equal(pins.nextStep, 'Build a landing page');
  assert.equal(seen.status.scout.state, 'working');
  assert.equal(seen.status.scout.ventureId, mugs.id);
  assert.equal(seen.shift.jobs[0].state, 'working');
  assert.equal(engine.snapshot().items[0].status, 'approved');
});

test('one click starts a workday that paces shifts until it ends', async () => {
  const { engine, store } = setup(undefined, false, true);
  store.config.maxRunsPerDay = 25; store.config.maxTasksPerShift = 4; store.config.shiftGapMinutes = 0;
  assert.equal(engine.workdayDue(), false);
  engine.startDay(10);
  const t0 = Date.now();
  assert.equal(engine.workdayDue(t0), true);
  engine.workdayTry();
  assert.equal(engine.autoDue(), false);
  await engine.runShift();
  assert.equal(store.state.workday.shifts, 1);
  // 20 runs left = 4 more shifts over ~10 hours: about two hours apart.
  const next = engine.snapshot().nextShiftAt;
  assert.ok(next - t0 > 100 * 60e3 && next - t0 < 140 * 60e3, String((next - t0) / 60e3));
  assert.equal(engine.workdayDue(t0 + 30 * 60e3), false);
  assert.equal(engine.workdayDue(next + 1000), true);
  assert.equal(engine.workdayDue(t0 + 11 * 3600e3), false);
  assert.equal(store.state.workday, null);
});

test('out of runs: no wasted standups, and the workday waits for midnight', async () => {
  const { engine, store } = setup(undefined, false, true);
  store.config.maxRunsPerDay = 10;
  const { localDay } = await import('../lib/store.js');
  store.state.runs = { [localDay()]: 9 };
  await assert.rejects(engine.runShift(), /resets at midnight/);
  assert.equal(engine.snapshot().status.atlas?.state ?? 'idle', 'idle');
  engine.startDay(10);
  assert.equal(engine.workdayDue(), false);
  assert.equal(engine.snapshot().nextShiftAt, null);
  engine.updateSettings({ maxRunsPerDay: 40 });
  assert.equal(engine.workdayDue(), true);
});

test('Start runs shifts back to back with no end until Stop, and a failed try is retried soon', async () => {
  const { engine, store } = setup(undefined, false, true);
  store.config.maxRunsPerDay = 60;
  engine.startDay();
  assert.equal(store.state.workday.until, null);
  engine.workdayTry();
  await engine.runShift();
  const t = Date.now();
  assert.ok(Math.abs(engine.snapshot().nextShiftAt - (t + 10 * 60e3)) < 5000);
  assert.equal(engine.workdayDue(t + 30 * 3600e3), true); // still going the next day
  store.state.workday.lastTry = t + 60 * 60e3; // that try failed
  assert.ok(Math.abs(engine.snapshot().nextShiftAt - (t + 70 * 60e3)) < 5000);
  engine.updateSettings({ shiftGapMinutes: 60 });
  assert.equal(store.config.shiftGapMinutes, 60);
  engine.stopDay();
  assert.equal(engine.workdayDue(), false);
});

test('a draft that needs the owner comes with numbered steps', async () => {
  const { engine } = setup(async ({ prompt }) => {
    if (prompt.includes('"assignments"')) return '{"headline":"h","assignments":[{"agent":"scout","task":"a"}]}';
    return '{"title":"Etsy shop","summary":"s","body":"b","needsOwner":"Needs your Etsy account","ownerSteps":["1. Open https://www.etsy.com/sell","2) Click Get started"]}';
  }, true, false);
  await engine.runShift();
  const i = engine.snapshot().items[0];
  assert.equal(i.status, 'waiting');
  assert.deepEqual(i.steps.map(s => s.text), ['Open https://www.etsy.com/sell', 'Click Get started']);
});

test("hitting the Claude plan's limit pauses the shift instead of failing every task", async () => {
  let n = 0;
  const { engine, store } = setup(async ({ prompt }) => {
    if (prompt.includes('"assignments"')) return JSON.stringify({ headline: 'h', assignments: ['scout', 'maple', 'echo', 'quill'].map(agent => ({ agent, task: 't' })) });
    n++;
    throw new Error("You've hit your 5-hour limit"); // no reset time: rest 30 minutes
  }, false, true);
  store.config.maxRunsPerDay = 60;
  engine.startDay();
  engine.workdayTry();
  await engine.runShift();
  assert.equal(n, 2, 'only the two tasks already started ran into it');
  assert.ok(Object.values(engine.snapshot().status).every(s => s.state !== 'error'));
  const next = engine.snapshot().nextShiftAt;
  assert.ok(next - Date.now() > 25 * 60e3);
});

test('the owner can reset today\'s run count', () => {
  const { store, engine } = setup();
  store.state.runs = { '2026-12-10': 60 };
  engine.resetRuns();
  assert.deepEqual(store.state.runs, {});
  assert.equal(engine.snapshot().runsToday, 0);
});

test('new venture ideas wait for the owner; accept, decline and auto-accept', async () => {
  const plan = JSON.stringify({ headline: 'h', ventures: [{ name: 'Wedding planner pack', model: 'Digital product', thesis: 'Brides pay for checklists', firstProduct: '40-page planner', price: '$19', test: '3 sales in 7 days' }],
    assignments: [{ agent: 'forge', task: 'build the planner', venture: 'Wedding planner pack', make: 'printable' }, { agent: 'scout', task: 'research', venture: '' }] });
  const ran = [];
  const { store, engine } = setup(async ({ prompt }) => { if (/Plan this shift/.test(prompt)) return plan; ran.push(prompt); return '{"title":"t","body":"b"}'; }, false, true);
  await engine.runShift();
  const v = store.state.ventures.find(x => x.name === 'Wedding planner pack');
  assert.equal(v.status, 'proposed');
  const card = store.state.items.find(i => i.action?.type === 'venture_idea');
  assert.equal(card.status, 'waiting');
  assert.match(card.body, /40-page planner \(\$19\)/);
  assert.equal(ran.length, 1, 'no work on an idea that is waiting');
  engine.decide(card.id, 'reject', 'not my thing');
  assert.equal(v.status, 'declined');
  await engine.runShift();
  assert.equal(store.state.items.filter(i => i.action?.type === 'venture_idea').length, 1, 'a declined idea is not proposed again');
  // auto-accept
  store.state.ventures = []; store.state.items = [];
  engine.updateSettings({ autoAcceptIdeas: true });
  await engine.runShift();
  assert.equal(store.state.ventures[0].status, 'testing');
  assert.ok(store.state.ventures[0].acceptedAt);
});

test('a venture launches when product, live page and 2 videos are out, and is dropped after 7 days without', async () => {
  const { store, engine } = setup(async () => '{"headline":"h","assignments":[{"agent":"scout","task":"x"}]}', false, true);
  store.state.ventures = [{ id: 'v1', name: 'A', status: 'testing', acceptedAt: Date.now() }, { id: 'v2', name: 'B', status: 'testing', acceptedAt: Date.now() - 8 * 86400000 }];
  engine.addBuilt({ key: 'product:a', kind: 'product', ventureId: 'v1', title: 'A' });
  engine.addBuilt({ key: 'site:a', kind: 'site', ventureId: 'v1', title: 'A', published: 'https://x/' });
  engine.addBuilt({ key: 'video:1', kind: 'video', ventureId: 'v1', title: '1' });
  assert.equal(store.state.ventures[0].status, 'testing');
  engine.addBuilt({ key: 'video:2', kind: 'video', ventureId: 'v1', title: '2' });
  assert.equal(store.state.ventures[0].status, 'active');
  await engine.runShift();
  assert.equal(store.state.ventures[1].status, 'dropped');
});

test('Echo markets launched products with article pages, and launched ventures with no traction are dropped', async () => {
  const { engine, store } = setup(async ({ prompt }) => prompt.includes('"assignments"')
    ? JSON.stringify({ headline: 'h', assignments: [{ agent: 'echo', task: 'Write an article', venture: 'v1', make: 'article' }] })
    : '<!doctype html><html><head><title>How to plan meals on night shifts</title></head><body><h1>How</h1></body></html>', true, true);
  const echo = store.config.agents.find(a => a.id === 'echo');
  assert.equal(echo.role, 'Marketing');
  assert.equal(echo.output, 'html');
  const day = 24 * 3600 * 1000;
  store.state.ventures.push({ id: 'v1', name: 'Night shift meals', model: 'printables', status: 'active', thesis: 't', score: 5, createdAt: Date.now() - 20 * day },
    { id: 'v2', name: 'Flat one', model: 'printables', status: 'active', thesis: 't', score: 5, createdAt: Date.now() - 20 * day });
  store.state.built.push({ key: 'site:flat', kind: 'site', title: 'Flat', slug: 'flat', published: 'https://x.github.io/sites/flat/', ventureId: 'v2', at: Date.now() - 12 * day });
  await engine.runShift();
  const item = engine.snapshot().items.find(i => i.agentId === 'echo');
  assert.equal(item.make, 'article');
  assert.equal(store.state.ventures.find(v => v.id === 'v2').status, 'dropped');
  assert.match(store.state.ventures.find(v => v.id === 'v2').reason, /No traction/);
  assert.notEqual(store.state.ventures.find(v => v.id === 'v1').status, 'dropped');
});

test('focus mode: the whole team works on The Walk Desk, other ventures pause, owner-only steps become cards', async () => {
  const dir = tmp(), store = createStore(dir);
  store.config.autopilot = true; store.config.autoPost = true; store.config.autoPublish = true;
  store.state.ventures.push({ id: 'v-old', name: 'Old planner', model: 'printables', status: 'active', thesis: 't', score: 5, createdAt: Date.now() });
  let n = 0;
  const run = async ({ prompt }) => {
    if (prompt.includes('"assignments"')) {
      assert.match(prompt, /FOCUS/); assert.match(prompt, /The Walk Desk/); assert.match(prompt, /Focus mode/);
      return JSON.stringify({ headline: 'h', assignments: [{ agent: 'scout', task: 'Research dog walkers', venture: 'Old planner' }, { agent: 'maple', task: 'Breed tote listing' }],
        ventures: [{ name: 'Brand new idea', model: 'x', thesis: 't' }, { id: 'v-old', status: 'active' }] });
    }
    n++;
    return n === 1 ? '{"title":"Dog walk research","summary":"s","body":"x","needsOwner":""}' : '{"title":"Add the Corgi tote in Printify","summary":"s","body":"x","needsOwner":"Create the product in your Printify account"}';
  };
  const engine = createEngine({ store, run, outbox: path.join(dir, 'outbox'), seedFocus: true });
  const s0 = engine.snapshot();
  assert.equal(s0.config.focusVenture, 'v-walkdesk');
  assert.equal(store.state.ventures.find(v => v.id === 'v-old').status, 'paused');
  engine.updateSettings({ focusStoreUrl: 'https://the-walk-desk.printify.me/' });
  assert.ok(engine.links().some(l => l.ventureId === 'v-walkdesk' && l.url === 'https://the-walk-desk.printify.me/'));
  await engine.runShift();
  const s = engine.snapshot();
  assert.ok(!s.ventures.some(v => v.name === 'Brand new idea'), 'no new ideas in focus mode');
  assert.equal(store.state.ventures.find(v => v.id === 'v-old').status, 'paused');
  assert.ok(s.items.every(i => i.ventureId === 'v-walkdesk'));
  const card = s.items.find(i => /Corgi/.test(i.title));
  assert.equal(card.status, 'waiting', 'Printify steps go to the owner instead of being dropped');
  engine.updateSettings({ focusVenture: '' });
  assert.equal(store.state.ventures.find(v => v.id === 'v-old').status, 'active', 'paused ventures come back when focus ends');
});

test('focus mode: design tests are tracked per design, and a free email-list card is offered once', async () => {
  const dir = tmp(), store = createStore(dir);
  store.config.autopilot = true; store.config.autoPost = true; store.config.autoPublish = true;
  const run = async ({ prompt }) => prompt.includes('"assignments"')
    ? (assert.match(prompt, /"design"/), assert.match(prompt, /Design tests/), JSON.stringify({ headline: 'h', assignments: [{ agent: 'scout', task: 'Find what corgi owners share', design: 'Corgi tote' }] }))
    : '{"title":"Corgi research","summary":"s","body":"x","needsOwner":""}';
  const engine = createEngine({ store, run, outbox: path.join(dir, 'outbox'), seedFocus: true });
  await new Promise(r => setTimeout(r, 0));
  const card = engine.snapshot().items.find(i => i.key === 'walkdesk-email');
  assert.ok(card && card.status === 'waiting' && card.steps.length >= 4, 'the email-list setup card waits for the owner');
  await engine.runShift();
  assert.equal(engine.snapshot().items.find(i => i.title === 'Corgi research').design, 'Corgi tote');
  engine.addBuilt({ key: 'video:a.mp4', kind: 'video', title: 'A', ventureId: 'v-walkdesk', design: 'Corgi tote' });
  engine.addBuilt({ key: 'video:b.mp4', kind: 'video', title: 'B', ventureId: 'v-walkdesk', design: 'Dog mom mug' });
  const designs = engine.snapshot().config.designs;
  assert.deepEqual(designs.map(d => d.design).sort(), ['Corgi tote', 'Dog mom mug']);
  engine.updateSettings({ focusSignupAction: 'https://app.kit.com/forms/123/subscriptions' });
  assert.ok(engine.links().some(l => l.kind === 'signup'));
  const again = createEngine({ store, run, outbox: path.join(dir, 'outbox'), seedFocus: true });
  await new Promise(r => setTimeout(r, 0));
  assert.equal(again.snapshot().items.filter(i => i.key === 'walkdesk-email').length, 1, 'never offered twice');
});
