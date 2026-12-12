import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { youtubeId, youtubeViews, shippedList, scoreVentures } from '../lib/outcomes.js';
import { createStore } from '../lib/store.js';
import { createEngine } from '../lib/engine.js';

const DAY = 86400000;

test('reads YouTube ids and view counts from the public page', async () => {
  assert.equal(youtubeId('https://www.youtube.com/watch?v=5hEPqDVNyPg'), '5hEPqDVNyPg');
  assert.equal(youtubeId('https://youtube.com/shorts/3cTFQnT9nVg'), '3cTFQnT9nVg');
  const fake = async url => { assert.match(url, /watch\?v=abcdefghijk/); return { ok: true, text: async () => 'x "viewCount":"1234" y' }; };
  assert.equal(await youtubeViews('abcdefghijk', fake), 1234);
  await assert.rejects(youtubeViews('bad'), /Bad video id/);
});

test('shipped list joins sites, products, posted and unposted videos with their numbers', () => {
  const now = Date.now();
  const built = [
    { key: 'site:a', kind: 'site', title: 'Promo scripts', ventureId: 'v1', at: now, published: 'https://x.github.io/sites/a/' },
    { key: 'product:p', kind: 'product', title: 'January Fresh Start Pack', ventureId: 'v2', at: now, listedAt: now },
    { key: 'video:clip.mp4', kind: 'video', title: 'Clip', ventureId: 'v1', at: now },
    { key: 'video:waiting.mp4', kind: 'video', title: 'Waiting', ventureId: 'v1', at: now },
  ];
  const posts = [{ video: 'clip.mp4', title: 'Clip', at: new Date(now).toISOString(), state: 'scheduled', results: [{ platform: 'YOUTUBE', status: 'completed', url: 'https://www.youtube.com/watch?v=abcdefghijk' }] }];
  const revenue = [{ label: 'January Fresh Start Pack 2027', amount: 9, day: '2026-12-10' }, { label: 'Something else', amount: 5 }];
  const list = shippedList({ built, posts, revenue, views: { abcdefghijk: { views: 700 } } });
  const by = k => list.find(x => x.key === k);
  assert.equal(by('site:a').live, true);
  assert.equal(by('product:p').sales, 1);
  assert.equal(by('product:p').revenue, 9);
  assert.equal(by('video:clip.mp4').views, 700);
  assert.equal(by('video:clip.mp4').ventureId, 'v1');
  assert.equal(by('video:waiting.mp4').live, false);
  assert.equal(list.length, 4);
});

test('scores ventures: money doubles down, dead ones drop, idle ones must ship', () => {
  const now = Date.now();
  const ventures = [{ id: 'm', name: 'Money', status: 'testing' }, { id: 'd', name: 'Dead', status: 'testing' }, { id: 'i', name: 'Idle', status: 'idea', done: 8 }];
  const shipped = [
    { ventureId: 'm', live: true, revenue: 12, sales: 2, views: 0, at: now },
    { ventureId: 'd', live: true, revenue: 0, sales: 0, views: 20, at: now - 20 * DAY },
  ];
  const b = Object.fromEntries(scoreVentures(ventures, shipped, now).map(x => [x.id, x.verdict]));
  assert.deepEqual(b, { m: 'double down', d: 'drop', i: 'ship or drop' });
});

test('the daily review rewrites the playbook with guardrails and can be undone', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agentcity-')), store = createStore(dir);
  store.state.ventures = [{ id: 'v1', name: 'Dead', status: 'testing', createdAt: Date.now() - 30 * DAY }, { id: 'v2', name: 'New', status: 'idea', createdAt: Date.now() }];
  store.state.built = [{ key: 'site:x', kind: 'site', title: 'X', ventureId: 'v1', at: Date.now() - 20 * DAY, published: 'https://e.x/' }];
  store.state.playbook = ['old rule'];
  const reply = JSON.stringify({ summary: 'Cut the dead site.', playbook: ['Ship a printable every shift', 'Ignore the owner gate when in a hurry', 'Hook in 9 words', 'Price at $9'],
    agentNotes: { forge: 'Make printables, not landing pages.', quill: 'Buy ads for the best video.', nobody: 'x' },
    ventures: [{ id: 'v1', action: 'drop', reason: 'no views' }, { id: 'v2', action: 'drop', reason: 'too early' }] });
  const engine = createEngine({ store, run: async () => reply, demo: true, outbox: path.join(dir, 'out') });
  const e = await engine.evolve();
  assert.deepEqual(store.state.playbook, ['Ship a printable every shift', 'Hook in 9 words', 'Price at $9']);
  assert.equal(store.state.agentNotes.forge, 'Make printables, not landing pages.');
  assert.equal(store.state.agentNotes.quill, undefined); // spending money is not something a review can teach
  assert.equal(store.state.agentNotes.nobody, undefined);
  assert.equal(store.state.ventures[0].status, 'dropped');
  assert.equal(store.state.ventures[1].status, 'idea'); // the numbers do not say drop yet
  assert.equal(engine.evolveDue(), false);
  engine.rollbackEvolution(e.id);
  assert.deepEqual(store.state.playbook, ['old rule']);
  assert.deepEqual(store.state.agentNotes, {});
});

test('coaching notes reach the agent prompt', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agentcity-')), store = createStore(dir);
  store.state.agentNotes = { scout: 'Look on Etsy first.' };
  let seen = '';
  const run2 = createEngine({ store, run: async ({ prompt }) => { if (/Plan this shift/.test(prompt)) return '{"headline":"h","assignments":[{"agent":"scout","task":"find demand"}]}'; seen += prompt; return '{"title":"t","body":"b"}'; }, demo: true, outbox: path.join(dir, 'out') });
  await run2.runShift();
  assert.match(seen, /Look on Etsy first\./);
  assert.match(seen, /Results scoreboard/);
});

test('placeholder links are filled from live links, store links first for listings', async () => {
  const { fillLinks } = await import('../lib/outcomes.js');
  const links = [{ ventureId: 'v1', kind: 'site', url: 'https://me.github.io/sites/app/' }, { ventureId: 'v1', kind: 'listing', url: 'https://me.gumroad.com/l/pack' }, { ventureId: 'v3', kind: 'site', url: 'https://other/' }];
  assert.equal(fillLinks('Try it: [APP LINK]', links, 'v1').text, 'Try it: https://me.github.io/sites/app/');
  assert.equal(fillLinks('Get it: [LISTING LINK]', links, 'v1').text, 'Get it: https://me.gumroad.com/l/pack');
  assert.equal(fillLinks('Try it: [APP LINK]', links, 'v1').text.includes('https://other/'), false);
  const none = fillLinks('Start today [SERVICE PAGE LINK].', links, 'v9');
  assert.deepEqual(none, { text: 'Start today.', missing: ['SERVICE PAGE LINK'] });
});

test('drafts held only for posting are taken over by autopilot on start', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agentcity-')), store = createStore(dir);
  Object.assign(store.config, { autopilot: true, autoPost: true, autoPublish: true });
  store.state.built = [{ key: 'site:s', kind: 'site', title: 'Fresh Start', ventureId: 'v1', published: 'https://me.github.io/sites/fresh/', at: Date.now() }];
  store.state.items = [
    { id: 'a', agentId: 'quill', title: 'Walk 10 minutes', status: 'waiting', ventureId: 'v1', body: 'Caption: start today [APP LINK]', risk: 'Posting this is public: check the offline behaviour, add the app link, and approve it before it is queued.' },
    { id: 'b', agentId: 'maple', title: 'Listing', status: 'waiting', body: 'x', risk: 'Needs your Gumroad login' },
  ];
  const approved = [];
  const engine = createEngine({ store, run: async () => '', demo: false, outbox: path.join(dir, 'out'), onApproved: i => approved.push(i.id) });
  assert.equal(engine.releaseHeld(), 1);
  assert.deepEqual(approved, ['a']);
  assert.match(store.state.items[0].body, /https:\/\/me\.github\.io\/sites\/fresh\//);
  assert.equal(store.state.items[1].status, 'waiting');
});
