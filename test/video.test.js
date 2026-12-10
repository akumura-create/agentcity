import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createStudio, parsePlan } from '../lib/video.js';

const plan = JSON.stringify({ videos: [{ title: 'T', caption: 'C', scenes: [{ screen: 'card', cap: '<b>a</b>', say: 'a' }, { screen: 'rm -rf', cap: 'b', say: 'b' }] }] });

test('a plan can only use known screens and plain text', () => {
  const [v] = parsePlan(plan);
  assert.equal(v.scenes[1].screen, 'card');
  assert.ok(!v.scenes[0].cap.includes('<'));
  assert.throws(() => parsePlan('no idea'), /No usable video/);
});

test('only approved scripts become videos, with their caption saved beside them', async () => {
  const videoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-'));
  const studio = createStudio({ ask: async () => plan, videoDir, renderVideo: async (v, file) => fs.writeFileSync(file, 'x') });
  assert.throws(() => studio.make({ id: 'a', status: 'waiting', body: 's' }), /Approve/);
  await studio.make({ id: 'a', status: 'approved', body: 's', title: 'S' });
  assert.equal(studio.meta('city-a-1.mp4').caption, 'C');
});
