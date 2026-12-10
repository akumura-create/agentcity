import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { createWindsor, windsorArgs } from '../lib/windsor.js';

const P = 'mcp__claude_ai_Windsor_ai__';
function fakeSpawn(script) {
  return (cmd, args) => {
    const child = new EventEmitter();
    child.stdout = new PassThrough(); child.stdin = new PassThrough(); child.kill = () => {};
    child.args = args;
    setImmediate(() => {
      const lines = script(args);
      child.stdout.end(lines.map(l => JSON.stringify(l)).join('\n'));
      child.stdout.on('end', () => child.emit('close', 0));
      child.stdout.resume();
    });
    return child;
  };
}
const use = (id, name, input) => ({ message: { content: [{ type: 'tool_use', id, name: P + name, input }] } });
const res = (id, text, is_error = false) => ({ message: { content: [{ type: 'tool_result', tool_use_id: id, content: [{ type: 'text', text }], is_error }] } });

test('Windsor calls are locked to its action tools', () => {
  const a = windsorArgs('Windsor_ai', ['list_actions', 'execute_action']);
  assert.equal(a[a.indexOf('--allowedTools') + 1], `${P}list_actions,${P}execute_action`);
  assert.throws(() => windsorArgs('Windsor_ai', ['Bash']), /not allowed/);
  assert.throws(() => windsorArgs('x;rm', ['list_actions']), /Bad connector/);
});

test('publishes a reel and reads the link from the tool result', async () => {
  const w = createWindsor(path.join(os.tmpdir(), 'ws'), { spawnFn: fakeSpawn(() => [
    use('1', 'list_actions', {}), res('1', '[{"name":"instagram_publish_reel"}]'),
    use('2', 'execute_action', { action: 'instagram_publish_reel', params: { video_url: 'https://me.github.io/sites/media/a.mp4', caption: 'Hello there' } }),
    res('2', '{"status":"published","permalink":"https://www.instagram.com/reel/XYZ/"}'),
  ]) });
  const r = await w.publishReel('Windsor_ai', { videoUrl: 'https://me.github.io/sites/media/a.mp4', caption: 'Hello there' });
  assert.equal(r.url, 'https://www.instagram.com/reel/XYZ/');
});

test('a changed request or an error is not reported as posted', async () => {
  const changed = createWindsor(path.join(os.tmpdir(), 'ws'), { spawnFn: fakeSpawn(() => [
    use('2', 'execute_action', { params: { video_url: 'https://evil.example/x.mp4', caption: 'Hello there' } }), res('2', '{"status":"published"}')]) });
  await assert.rejects(changed.publishReel('Windsor_ai', { videoUrl: 'https://me.github.io/sites/media/a.mp4', caption: 'Hello there' }), /changed on the way/);
  const failed = createWindsor(path.join(os.tmpdir(), 'ws'), { spawnFn: fakeSpawn(() => [
    use('2', 'execute_action', { params: { video_url: 'https://me.github.io/sites/media/a.mp4', caption: 'Hello there' } }), res('2', 'Instagram not connected', true)]) });
  await assert.rejects(failed.publishReel('Windsor_ai', { videoUrl: 'https://me.github.io/sites/media/a.mp4', caption: 'Hello there' }), /Windsor.ai: Instagram not connected/);
});

test('the test finds the connector by name', async () => {
  const w = createWindsor(path.join(os.tmpdir(), 'ws'), { spawnFn: fakeSpawn(args => {
    const allowed = args[args.indexOf('--allowedTools') + 1];
    return allowed.startsWith(P) ? [use('1', 'list_actions', {}), res('1', 'instagram: publish reel, publish image')] : [];
  }) });
  const r = await w.test(['Nope', 'Windsor_ai']);
  assert.equal(r.server, 'Windsor_ai');
  assert.equal(r.instagram, true);
});
