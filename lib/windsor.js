// Backup poster: Windsor.ai for Social Media, through your own Claude connector.
// Used only when vidIQ cannot post (daily limit, out of credits, not connected).
// Instagram: create_video_post (a Reel, published now). YouTube: upload_video.
// Each call may use only one Windsor tool, with exactly the arguments given here.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';

// Claude Code names claude.ai connectors mcp__claude_ai_<name>__<tool>.
export const SERVER_NAMES = ['Windsor_ai_for_Social_Media', 'Windsor_ai'];
const prefix = server => `mcp__claude_ai_${server}__`;
const TOOLS = new Set(['get_connectors', 'execute_action']);

export function windsorArgs(server, tool) {
  if (!/^[A-Za-z0-9_]+$/.test(server)) throw new Error('Bad connector name');
  if (!TOOLS.has(tool)) throw new Error(`Tool not allowed: ${tool}`);
  return ['-p', '--model', 'haiku', '--setting-sources', '', '--disable-slash-commands', '--no-session-persistence',
    '--tools', 'ToolSearch', '--permission-mode', 'dontAsk', '--allowedTools', prefix(server) + tool, '--output-format', 'stream-json', '--verbose'];
}

const trim = (got, want) => Object.fromEntries(Object.entries(got ?? {}).filter(([k, v]) => k in want || !(v === '' || v === null)));

// The answer is read from the tool's own result, and the call must be exactly the one asked for.
export function readResult(lines, server, tool, input) {
  let id = null;
  for (const line of lines) {
    let m;
    try { m = JSON.parse(line); } catch { continue; }
    for (const part of Array.isArray(m.message?.content) ? m.message.content : []) {
      if (part.type === 'tool_use' && part.name === prefix(server) + tool) {
        const got = { ...trim(part.input, input) };
        if (typeof got.params === 'string') try { got.params = JSON.parse(got.params); } catch { /* compared as is */ }
        if (!isDeepStrictEqual(got, input)) throw new Error('The request was changed on the way to Windsor.ai. Check the account before trying again.');
        id = part.id;
      } else if (id && part.type === 'tool_result' && part.tool_use_id === id) {
        const text = Array.isArray(part.content) ? part.content.map(c => c.text ?? '').join('') : String(part.content ?? '');
        if (part.is_error) throw new Error(`Windsor.ai: ${text.slice(0, 300)}`);
        try { return JSON.parse(text); } catch { return { text }; }
      }
    }
  }
  return null; // the tool was never called: usually the connector is not there under this name
}

export function createWindsor(sandbox, { timeoutMs = 6 * 60 * 1000, spawnFn = spawn } = {}) {
  fs.mkdirSync(sandbox, { recursive: true });
  function call(server, tool, input) {
    return new Promise((resolve, reject) => {
      const env = { ...process.env };
      for (const k of Object.keys(env)) if (k.startsWith('CLAUDE') || k.startsWith('MCP_')) delete env[k];
      env.ENABLE_TOOL_SEARCH = 'true';
      env.MCP_CONNECTION_NONBLOCKING = '0';
      const child = spawnFn('claude', windsorArgs(server, tool), { cwd: path.resolve(sandbox), env, windowsHide: true });
      let out = '';
      const timer = setTimeout(() => { child.kill(); reject(new Error('Windsor.ai took too long. Check the account before trying again.')); }, timeoutMs);
      child.stdout.setEncoding('utf8').on('data', d => { out += d; });
      child.on('error', e => { clearTimeout(timer); reject(e); });
      child.on('close', () => { clearTimeout(timer); try { resolve(readResult(out.split('\n'), server, tool, input)); } catch (e) { reject(e); } });
      child.stdin.on('error', () => {});
      child.stdin.end(`Call the tool ${prefix(server) + tool} exactly once, with exactly this JSON as its arguments and nothing added:\n${JSON.stringify(input)}\nThen reply "done".`, 'utf8');
    });
  }

  // Finds the Windsor connectors and the connected Instagram, YouTube and Pinterest accounts. Reads only.
  async function test(names = SERVER_NAMES) {
    const accounts = {};
    let found = '';
    for (const server of names) {
      const r = await call(server, 'get_connectors', { include_options: false });
      if (!r) continue;
      found ||= server;
      const list = Array.isArray(r.result) ? r.result : Array.isArray(r) ? r : [];
      for (const [platform, id] of [['INSTAGRAM', 'instagram'], ['YOUTUBE', 'youtube'], ['PINTEREST', 'pinterest_organic']]) {
        const a = list.find(c => c.id === id)?.accounts?.[0];
        if (a && !accounts[platform]) accounts[platform] = { id: String(a.id), name: a.name ?? '', server };
      }
    }
    if (!found) throw new Error('The Windsor.ai connector was not found in Claude. Connect it at claude.ai (Settings, Connectors) and sign in.');
    const label = { INSTAGRAM: 'Instagram', YOUTUBE: 'YouTube', PINTEREST: 'Pinterest' };
    const ready = Object.entries(accounts).map(([p, a]) => `${label[p]} (${a.name || a.id})`);
    const missing = ['YOUTUBE', 'PINTEREST'].filter(p => !accounts[p]).map(p => label[p]);
    return { server: found, accounts, instagram: !!accounts.INSTAGRAM, youtube: !!accounts.YOUTUBE, pinterest: !!accounts.PINTEREST,
      note: ready.length ? `Ready: ${ready.join(', ')}.${missing.length ? ` Connect ${missing.join(' and ')} in Windsor.ai to use ${missing.length > 1 ? 'them' : 'it'} too.` : ''}` : 'Windsor.ai is connected, but no Instagram, YouTube or Pinterest account is. Connect them in Windsor.ai.' };
  }

  const link = (r, re) => re.exec(JSON.stringify(r ?? ''))?.[0] ?? null;

  // A Reel, published now. The video must be at a public https address.
  async function publishReel(server, account, { videoUrl, caption }) {
    if (!/^https:\/\/[^\s"'<>]+\.mp4$/i.test(videoUrl)) throw new Error('The video needs a public https .mp4 address');
    const input = { connector: 'instagram', action: 'create_video_post', account: String(account), params: { video_url: videoUrl, caption: String(caption ?? '').slice(0, 2200), share_to_feed: true } };
    const r = await call(server, 'execute_action', input);
    if (!r) throw new Error('Windsor.ai did not answer. Check that the connector is connected in Claude.');
    return { url: link(r, /https:\/\/(www\.)?instagram\.com\/(reel|p)\/[A-Za-z0-9_-]+\/?/), raw: JSON.stringify(r).slice(0, 400) };
  }

  // A public YouTube upload.
  async function uploadYouTube(server, account, { videoUrl, title, description }) {
    if (!/^https:\/\/[^\s"'<>]+\.mp4$/i.test(videoUrl)) throw new Error('The video needs a public https .mp4 address');
    const input = { connector: 'youtube', action: 'upload_video', account: String(account), params: { video_url: videoUrl, title: String(title).slice(0, 100), description: String(description ?? '').slice(0, 5000), made_for_kids: false, privacy_status: 'public' } };
    const r = await call(server, 'execute_action', input);
    if (!r) throw new Error('Windsor.ai did not answer. Check that the connector is connected in Claude.');
    return { url: link(r, /https:\/\/(www\.)?(youtube\.com\/(watch\?v=|shorts\/)|youtu\.be\/)[A-Za-z0-9_-]{11}/), raw: JSON.stringify(r).slice(0, 400) };
  }

  // Pinterest: a board per venture, and image Pins that link to what we sell.
  async function createBoard(server, account, { name, description }) {
    const input = { connector: 'pinterest_organic', action: 'create_board', account: String(account), params: { name: String(name).slice(0, 50), description: String(description ?? '').slice(0, 400) } };
    const r = await call(server, 'execute_action', input);
    const id = /"(?:board_)?id"\s*:\s*"?(\d{5,})/.exec(JSON.stringify(r ?? ''))?.[1];
    if (!id) throw new Error('Pinterest did not return a board');
    return id;
  }
  async function createPin(server, account, { boardId, imageUrl, title, description, link }) {
    if (!/^\d+$/.test(boardId)) throw new Error('Bad board');
    if (!/^https:\/\/[^\s"'<>]+\.(png|jpe?g)$/i.test(imageUrl)) throw new Error('The pin needs a public https image');
    const input = { connector: 'pinterest_organic', action: 'create_pin', account: String(account), params: { board_id: boardId, image_url: imageUrl, title: String(title).slice(0, 100), description: String(description ?? '').slice(0, 800), alt_text: String(title).slice(0, 500), link } };
    const r = await call(server, 'execute_action', input);
    if (!r) throw new Error('Windsor.ai did not answer');
    return { url: link && /https:\/\/(www\.)?pinterest\.[a-z.]+\/pin\/\d+/.exec(JSON.stringify(r))?.[0] || null };
  }

  return { test, publishReel, uploadYouTube, createBoard, createPin };
}
