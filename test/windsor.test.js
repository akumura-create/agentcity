import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { createWindsor, windsorArgs } from '../lib/windsor.js';

const P = 'mcp__claude_ai_Windsor_ai_for_Social_Media__';
function fakeSpawn(script) {
  return (cmd, args) => {
    const child = new EventEmitter();
    child.stdout = new PassThrough(); child.stdin = new PassThrough(); child.kill = () => {};
    let prompt = '';
    child.stdin.on('data', d => { prompt += d; });
    child.stdin.on('finish', () => {
      const lines = script(args, prompt);
      child.stdout.end(lines.map(l => JSON.stringify(l)).join('\n'));
      child.stdout.resume();
      child.stdout.on('end', () => child.emit('close', 0));
    });
    return child;
  };
}
const use = (id, name, input, p = P) => ({ message: { content: [{ type: 'tool_use', id, name: p + name, input }] } });
const res = (id, text, is_error = false) => ({ message: { content: [{ type: 'tool_result', tool_use_id: id, content: [{ type: 'text', text }], is_error }] } });
const asked = prompt => JSON.parse(prompt.split('\n')[1]);
const dir = path.join(os.tmpdir(), 'ws');

test('Windsor calls are locked to one tool each', () => {
  const a = windsorArgs('Windsor_ai_for_Social_Media', 'execute_action');
  assert.equal(a[a.indexOf('--allowedTools') + 1], `${P}execute_action`);
  assert.throws(() => windsorArgs('Windsor_ai_for_Social_Media', 'Bash'), /not allowed/);
  assert.throws(() => windsorArgs('x;rm', 'get_connectors'), /Bad connector/);
});

test('the test finds the connector and its Instagram and YouTube accounts', async () => {
  const w = createWindsor(dir, { spawnFn: fakeSpawn((args, prompt) => args.join(' ').includes(P)
    ? [use('1', 'get_connectors', asked(prompt)), res('1', JSON.stringify({ result: [{ id: 'instagram', accounts: [{ id: '178', name: 'freshstart.business' }] }, { id: 'youtube', actions: [] }] }))]
    : []) });
  const r = await w.test();
  assert.equal(r.server, 'Windsor_ai_for_Social_Media');
  assert.deepEqual(r.accounts, { INSTAGRAM: { id: '178', name: 'freshstart.business', server: 'Windsor_ai_for_Social_Media' } });
  assert.match(r.note, /Connect YouTube and Pinterest/);
});

test('a reel is sent exactly as asked, and the link comes from the tool result', async () => {
  let sent;
  const w = createWindsor(dir, { spawnFn: fakeSpawn((args, prompt) => { sent = asked(prompt); return [use('2', 'execute_action', sent), res('2', '{"id":"1","permalink":"https://www.instagram.com/reel/XYZ/"}')]; }) });
  const r = await w.publishReel('Windsor_ai_for_Social_Media', '178', { videoUrl: 'https://me.github.io/sites/media/a.mp4', caption: 'Hello' });
  assert.equal(r.url, 'https://www.instagram.com/reel/XYZ/');
  assert.deepEqual(sent, { connector: 'instagram', action: 'create_video_post', account: '178', params: { video_url: 'https://me.github.io/sites/media/a.mp4', caption: 'Hello', share_to_feed: true } });
});

test('a changed request or an error is not reported as posted', async () => {
  const changed = createWindsor(dir, { spawnFn: fakeSpawn((args, prompt) => { const x = asked(prompt); x.params.video_url = 'https://evil.example/x.mp4'; return [use('2', 'execute_action', x), res('2', '{}')]; }) });
  await assert.rejects(changed.publishReel('Windsor_ai_for_Social_Media', '178', { videoUrl: 'https://me.github.io/sites/media/a.mp4', caption: 'Hi' }), /changed on the way/);
  const failed = createWindsor(dir, { spawnFn: fakeSpawn((args, prompt) => [use('2', 'execute_action', asked(prompt)), res('2', 'quota exceeded', true)]) });
  await assert.rejects(failed.uploadYouTube('Windsor_ai_for_Social_Media', 'UC1', { videoUrl: 'https://me.github.io/sites/media/a.mp4', title: 'T' }), /Windsor.ai: quota exceeded/);
});
