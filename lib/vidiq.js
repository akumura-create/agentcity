// Calls one vidIQ tool through your own Claude Code connector. Each call may use only that tool:
// no shell, files, other connectors or personal permission rules.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';

const PREFIX = 'mcp__claude_ai_vidIQ__';
const ALLOWED = new Set(['vidiq_social_account_list', 'vidiq_video_upload', 'vidiq_social_post_draft_create', 'vidiq_social_post_publish', 'vidiq_social_post_status']);

export function vidiqArgs(tool) {
  if (!ALLOWED.has(tool)) throw new Error(`Tool not allowed: ${tool}`);
  return ['-p', '--model', 'haiku', '--setting-sources', '', '--disable-slash-commands', '--no-session-persistence',
    '--tools', 'ToolSearch', '--permission-mode', 'dontAsk', '--allowedTools', PREFIX + tool, '--output-format', 'stream-json', '--verbose'];
}

// A model may add blank optional fields or a note about the goal. Anything else must match exactly.
const trim = (got, want) => Object.fromEntries(Object.entries(got).filter(([k, v]) => k in want || !(v === "" || v === null || k === "userGoal")));

// The answer is read from the tool's own result, never from what the model says about it.
export function readToolResult(lines, tool, input) {
  let id = null;
  for (const line of lines) {
    let m;
    try { m = JSON.parse(line); } catch { continue; }
    for (const part of Array.isArray(m.message?.content) ? m.message.content : []) {
      if (part.type === 'tool_use' && part.name === PREFIX + tool) {
        if (!isDeepStrictEqual(trim(part.input, input), input)) throw new Error('The request was changed on the way to vidIQ. Check vidIQ before trying again.');
        id = part.id;
      } else if (id && part.type === 'tool_result' && part.tool_use_id === id) {
        const text = Array.isArray(part.content) ? part.content.map(c => c.text ?? '').join('') : String(part.content);
        if (part.is_error) throw new Error(text.slice(0, 300));
        try { return JSON.parse(text); } catch { throw new Error(text.slice(0, 300)); }
      }
    }
  }
  throw new Error('vidIQ did not answer. Check that the vidIQ connector is connected in Claude.');
}

export function createVidiq(sandbox, { timeoutMs = 4 * 60 * 1000 } = {}) {
  fs.mkdirSync(sandbox, { recursive: true });
  return function call(tool, input = {}) {
    return new Promise((resolve, reject) => {
      const env = { ...process.env };
      for (const k of Object.keys(env)) if (k.startsWith('CLAUDE') || k.startsWith('MCP_')) delete env[k];
      env.ENABLE_TOOL_SEARCH = 'true';
      env.MCP_CONNECTION_NONBLOCKING = '0'; // wait for the connector before asking
      const child = spawn('claude', vidiqArgs(tool), { cwd: path.resolve(sandbox), env, windowsHide: true });
      let out = '';
      const timer = setTimeout(() => { child.kill(); reject(new Error('vidIQ took too long. Check vidIQ before trying again.')); }, timeoutMs);
      child.stdout.setEncoding('utf8').on('data', d => { out += d; });
      child.on('error', e => { clearTimeout(timer); reject(e); });
      child.on('close', () => {
        clearTimeout(timer);
        try { resolve(readToolResult(out.split('\n'), tool, input)); } catch (e) { reject(e); }
      });
      child.stdin.on('error', () => {});
      child.stdin.end(`Call the tool ${PREFIX + tool} exactly once, with exactly this JSON as its arguments and nothing added:\n${JSON.stringify(input)}\nThen reply "done".`, 'utf8');
    });
  };
}
