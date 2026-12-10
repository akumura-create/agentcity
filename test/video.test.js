import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createStudio, parsePlan, timeWords, wavSeconds } from '../lib/video.js';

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

test('captions come 2 or 3 words at a time, in order, filling the spoken time', () => {
  const chunks = timeWords('Most goals die by February. Here is why it happens', 4, 1);
  assert.ok(chunks.every(c => c.length >= 1 && c.length <= 3));
  assert.equal(chunks.flat().map(x => x.w).join(' '), 'Most goals die by February. Here is why it happens');
  assert.equal(chunks[0][0].s, 1);
  assert.ok(Math.abs(chunks.at(-1).at(-1).e - 5) < 1e-9);
  assert.ok(chunks.some(c => c.at(-1).w === 'February.'));
});

test('wav length is read from the header', () => {
  const rate = 24000, data = Buffer.alloc(rate * 2 * 3);
  const head = Buffer.alloc(44);
  head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVE', 8);
  head.write('fmt ', 12); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34);
  head.write('data', 36); head.writeUInt32LE(data.length, 40);
  assert.equal(wavSeconds(Buffer.concat([head, data])), 3);
});

test('plans keep a style and a highlight word', () => {
  const [v] = parsePlan(JSON.stringify({ videos: [{ title: 'T', caption: 'C', style: 'pov', scenes: [{ cap: 'a', say: 'a b', hot: 'b' }, { cap: 'c', say: 'd' }] }] }));
  assert.equal(v.style, 'pov');
  assert.equal(v.scenes[0].hot, 'b');
  assert.equal(parsePlan(JSON.stringify({ videos: [{ title: 'T', caption: 'C', style: 'weird', scenes: [{ cap: 'a', say: 'a' }, { cap: 'c', say: 'd' }] }] }))[0].style, 'story');
});
