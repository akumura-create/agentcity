import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createPosts } from '../lib/posts.js';
import { vidiqArgs, readToolResult } from '../lib/vidiq.js';

function setup(change = d => d) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'posts-'));
  fs.writeFileSync(path.join(dir, 'a.mp4'), 'x');
  const calls = [];
  const call = async (tool, input) => {
    calls.push(tool);
    if (tool === 'vidiq_social_account_list') return { accounts: input.platform === 'YOUTUBE' ? [{ platform: 'YOUTUBE', platformAccountId: 'y', displayName: 'Y', canPublish: true }] : [] };
    if (tool === 'vidiq_video_upload') return input.uploadId ? { status: 'ready' } : { uploadId: 'u', command: 'c' };
    if (tool === 'vidiq_social_post_draft_create') return change({ ready: true, postId: 'p', revision: 'r', destinations: input.destinations.map(d => ({ ...d, scheduledFor: d.publishAt })) });
    if (tool === 'vidiq_social_post_publish') return { destinations: [{ platform: 'YOUTUBE', status: 'submitted' }] };
  };
  const posts = createPosts({ file: path.join(dir, 'posts.json'), videoDir: dir, call, upload: async () => {} });
  const good = { video: 'a.mp4', title: 't', caption: 'c', at: new Date(Date.now() + 3600e3).toISOString(), confirmed: true };
  return { posts, calls, good };
}

test('a confirmed post is uploaded, checked and scheduled', async () => {
  const { posts, calls, good } = setup();
  await posts.refresh();
  assert.throws(() => posts.schedule({ ...good, confirmed: false }), /Confirm/);
  assert.throws(() => posts.schedule({ ...good, video: '../a.mp4' }), /Pick a video/);
  await posts.schedule(good).job;
  assert.equal(posts.snapshot().posts[0].state, 'scheduled');
  assert.equal(calls.filter(c => c === 'vidiq_social_post_publish').length, 1);
});

test('nothing is published if the draft differs from what was confirmed', async () => {
  const { posts, calls, good } = setup(d => ({ ...d, destinations: d.destinations.map(x => ({ ...x, text: 'something else' })) }));
  await posts.refresh();
  await posts.schedule(good).job;
  assert.equal(posts.snapshot().posts[0].state, 'problem');
  assert.ok(!calls.includes('vidiq_social_post_publish'));
});

test('each vidIQ call can use one tool, and a changed request is rejected', () => {
  const args = vidiqArgs('vidiq_social_post_status');
  assert.equal(args[args.indexOf('--allowedTools') + 1], 'mcp__claude_ai_vidIQ__vidiq_social_post_status');
  assert.equal(args[args.indexOf('--permission-mode') + 1], 'dontAsk');
  assert.throws(() => vidiqArgs('vidiq_update_video'), /not allowed/);
  const lines = input => [
    JSON.stringify({ message: { content: [{ type: 'tool_use', id: '1', name: 'mcp__claude_ai_vidIQ__vidiq_social_post_status', input }] } }),
    JSON.stringify({ message: { content: [{ type: 'tool_result', tool_use_id: '1', content: '{"ok":1}' }] } }),
  ];
  assert.deepEqual(readToolResult(lines({ postId: 'a' }), 'vidiq_social_post_status', { postId: 'a' }), { ok: 1 });
  assert.throws(() => readToolResult(lines({ postId: 'b' }), 'vidiq_social_post_status', { postId: 'a' }), /changed/);
});
