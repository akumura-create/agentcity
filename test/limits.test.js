import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { createStore } from '../lib/store.js';
import { createEngine, parseReset } from '../lib/engine.js';
import { createAwake } from '../lib/awake.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'agentcity-'));
function setup(run, demo = false) {
  const dir = tmp(), store = createStore(dir);
  store.config.autopilot = true;
  return { store, engine: createEngine({ store, run, demo, outbox: path.join(dir, 'outbox') }) };
}
const plan = JSON.stringify({ headline: 'h', assignments: [{ agent: 'scout', task: 't' }] });

test('reads the reset time from Claude plan limit messages', () => {
  const now = Date.parse('2026-12-11T22:00:00Z'); // 5 PM in New York
  assert.equal(parseReset("You've hit your 5-hour limit · resets 8:40pm (America/New_York)", now), Date.parse('2026-12-12T01:40:00Z'));
  assert.equal(parseReset('resets 9am (Europe/London)', now), Date.parse('2026-12-12T09:00:00Z'), 'past today means tomorrow');
  assert.equal(parseReset('resets 11:30pm (UTC)', now), Date.parse('2026-12-11T23:30:00Z'));
  assert.equal(parseReset('limit · resets Dec 13, 8:40pm (Asia/Tokyo)', now), Date.parse('2026-12-13T11:40:00Z'));
  assert.equal(parseReset('resets Jan 2 at 1am (UTC)', Date.parse('2026-12-30T12:00:00Z')), Date.parse('2027-01-02T01:00:00Z'), 'a date early next year');
  assert.equal(parseReset('resets Jan 2 at 1am (UTC)', now), null, 'weeks away is not a plan reset');
  // No zone, or a zone this PC does not know: this PC's own clock.
  const local = new Date(now); local.setHours(20, 0, 0, 0); if (local.getTime() <= now) local.setDate(local.getDate() + 1);
  assert.equal(parseReset("You've hit your limit · resets 8pm", now), local.getTime());
  assert.equal(parseReset('resets 8pm (Not/AZone)', now), local.getTime());
  local.setHours(20, 40);
  assert.ok(parseReset('resets at 20:40', now) > now);
  for (const t of ["You've hit your 5-hour limit", 'resets in 5 hours', 'resets 8', 'resets 25:00', 'resets 13pm', '']) assert.equal(parseReset(t, now), null, t);
});

test('a plan limit pauses until just after the reset, says so once, and the manager is not called meanwhile', async () => {
  const reset = new Date(Date.now() + 3 * 3600e3);
  const at = reset.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });
  let manager = 0, tasks = 0;
  const { store, engine } = setup(async ({ prompt }) => {
    if (prompt.includes('"assignments"')) { manager++; return JSON.stringify({ headline: 'h', assignments: ['scout', 'maple', 'echo', 'quill'].map(agent => ({ agent, task: 't' })) }); }
    tasks++;
    throw new Error(`You've hit your 5-hour limit · resets ${at} (UTC)`);
  });
  store.config.maxRunsPerDay = 100;
  engine.startDay();
  engine.workdayTry();
  await engine.runShift();
  const until = engine.snapshot().pausedUntil;
  const expect = Math.floor(reset.getTime() / 60000) * 60000 + 60000;
  assert.equal(until, expect, 'one minute after the reset');
  assert.equal(engine.snapshot().nextShiftAt, until);
  const notes = store.state.events.filter(e => /^Paused until/.test(e.text));
  assert.equal(notes.length, 1, 'said once');
  assert.match(notes[0].text, /^Paused until (\w{3} )?\d{1,2}:\d\d [AP]M: the Claude plan's usage limit was reached\.$/);
  assert.equal(tasks, 2);
  assert.equal(engine.workdayDue(), false);
  assert.equal(engine.workdayDue(until + 1000), true);
  await assert.rejects(engine.runShift(), /Paused until/);
  await assert.rejects(engine.chat('scout', 'hi'), /Paused until/);
  assert.equal(manager, 1, 'no standups while paused');
  engine.resetRuns();
  assert.equal(engine.snapshot().pausedUntil, 0, 'the owner can clear it');
});

test('an unreadable limit message rests 30 minutes', async () => {
  const { engine } = setup(async () => { throw new Error('usage limit reached'); });
  await assert.rejects(engine.runShift());
  const left = engine.snapshot().pausedUntil - Date.now();
  assert.ok(left > 29 * 60e3 && left <= 30 * 60e3);
});

test('pacing: the 31st run within 5 hours waits, and the next shift time shows it', async () => {
  let runs = 0;
  const { store, engine } = setup(async ({ prompt }) => { runs++; return prompt.includes('"assignments"') ? plan : '{"title":"t","body":"b"}'; });
  store.config.maxRunsPerDay = 500;
  const old = Date.now() - 4 * 3600e3;
  store.state.runTimes = Array.from({ length: 29 }, (_, n) => old + n * 1000);
  store.state.runTimes.push(Date.now() - 6 * 3600e3); // older than 5 hours: does not count
  await engine.chat('scout', 'run 30');
  assert.equal(runs, 1);
  assert.equal(engine.snapshot().runsLast5h, 30);
  await assert.rejects(engine.chat('scout', 'run 31'), /Pacing: 30 agent runs/);
  assert.equal(runs, 1, 'the 31st run did not happen');
  await assert.rejects(engine.runShift(), /Pacing/);
  engine.startDay();
  engine.workdayTry();
  const next = engine.snapshot().nextShiftAt;
  // A shift needs room for its tasks plus the standup: that many of the oldest runs must age out first.
  const need = store.config.maxTasksPerShift + 1;
  assert.equal(next, old + (need - 1) * 1000 + 5 * 3600e3);
  assert.equal(engine.workdayDue(), false);
  assert.equal(engine.workdayDue(next + 1), true);
  engine.updateSettings({ maxRunsPer5h: 60 });
  assert.ok(engine.snapshot().nextShiftAt < next, 'a higher pace lets it run sooner');
  engine.updateSettings({ maxRunsPer5h: 999, keepAwake: 'yes' });
  assert.equal(store.config.maxRunsPer5h, 200);
  assert.equal(store.config.keepAwake, undefined);
});

test('keep awake: one hidden helper while the workday runs, stopped when it ends', async () => {
  const spawned = [];
  const spawn = (cmd, args, opts) => { const c = Object.assign(new EventEmitter(), { cmd, args, opts, killed: false, kill() { this.killed = true; this.emit('exit'); }, unref() {} }); spawned.push(c); return c; };
  const awake = createAwake({ spawn, platform: 'win32' });
  const { store, engine } = setup(async () => '{}', true);
  store.config.autopilot = false;
  const sync = () => awake.set(engine.wantsAwake());
  sync();
  assert.equal(spawned.length, 0);
  engine.startDay(); sync(); sync();
  assert.equal(spawned.length, 1, 'only one helper');
  assert.match(spawned[0].cmd, /powershell/i);
  assert.ok(spawned[0].opts.windowsHide);
  assert.match(spawned[0].args.at(-1), /SetThreadExecutionState\(\[uint32\]2147483649\)/);
  assert.match(spawned[0].args.at(-1), /Start-Sleep/);
  engine.stopDay(); sync();
  assert.ok(spawned[0].killed);
  assert.equal(awake.running(), false);
  engine.updateSettings({ keepAwake: false });
  engine.startDay(); sync();
  assert.equal(spawned.length, 1, 'off in Settings');
  engine.updateSettings({ keepAwake: true }); sync();
  assert.equal(spawned.length, 2);
  awake.stop();
  assert.ok(spawned[1].killed);
  // Not Windows: nothing happens.
  const mac = createAwake({ spawn, platform: 'darwin' });
  assert.equal(mac.set(true), false);
  assert.equal(spawned.length, 2);
});
