import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ALLOWED_TOOLS = new Set(['WebSearch']);

// Agents get no shell, no file access, no connectors, no personal settings.
// Their only output is text that waits for a human decision.
export function claudeArgs({ system, model, tools = [] }) {
  const safe = tools.filter(t => ALLOWED_TOOLS.has(t));
  const args = ['-p', '--restricted', '--safe-mode', '--strict-mcp-config', '--disable-slash-commands',
    '--no-session-persistence', '--output-format', 'json', '--model', model || 'haiku',
    '--system-prompt', system, '--tools', safe.join(',')];
  if (safe.length) args.push('--allowedTools', safe.join(','));
  return args;
}

export function claudeAvailable() {
  return spawnSync('claude', ['--version'], { encoding: 'utf8', timeout: 20000 }).status === 0;
}

export function createClaudeRunner(sandbox, { timeoutMs = 6 * 60 * 1000 } = {}) {
  fs.mkdirSync(sandbox, { recursive: true });
  return function run({ system, prompt, model, tools }) {
    return new Promise((resolve, reject) => {
      const env = { ...process.env };
      for (const k of Object.keys(env)) if (k.startsWith('CLAUDECODE') || k === 'CLAUDE_CODE_ENTRYPOINT') delete env[k];
      const child = spawn('claude', claudeArgs({ system, model, tools }), { cwd: path.resolve(sandbox), env, windowsHide: true });
      let out = '', err = '';
      const timer = setTimeout(() => { child.kill(); reject(new Error('Agent timed out')); }, timeoutMs);
      child.stdout.setEncoding('utf8').on('data', d => { out += d; });
      child.stderr.setEncoding('utf8').on('data', d => { err += d; });
      child.on('error', e => { clearTimeout(timer); reject(e); });
      child.on('close', code => {
        clearTimeout(timer);
        let body;
        try { body = JSON.parse(out); } catch { return reject(new Error((err || out || `claude exited ${code}`).slice(0, 400))); }
        if (body.is_error || code !== 0) return reject(new Error(String(body.result || err || 'Agent failed').slice(0, 400)));
        resolve(String(body.result ?? ''));
      });
      child.stdin.on('error', () => {});
      child.stdin.end(prompt, 'utf8');
    });
  };
}

// Canned answers so the whole app can be tried without spending any usage.
export function createDemoRunner({ delayMs = 1500 } = {}) {
  return async function run({ system, prompt }) {
    await new Promise(r => setTimeout(r, delayMs));
    const name = /You are (\w+)/.exec(system)?.[1] ?? 'Agent';
    if (prompt.includes('"assignments"')) {
      return JSON.stringify({
        headline: '[DEMO] The team has a plan for today.',
        assignments: [
          { agent: 'nova', task: 'Size up a print-on-demand desk-setup store', venture: 'Desk setup store' },
          { agent: 'quill', task: 'Write one 30-second video script', venture: 'Printable planners' },
          { agent: 'forge', task: 'Build a free tip calculator page that links to the planner', venture: 'Printable planners', make: 'site' },
          { agent: 'scout', task: 'Price-check 10 thrifted items worth flipping', venture: 'Weekend flips' },
        ],
        ventures: [
          { name: 'Printable planners', model: 'Digital downloads', status: 'testing', thesis: '[DEMO] Students buy cheap printable planners in January.', nextStep: 'List 3 on Etsy', score: 6 },
          { name: 'Desk setup store', model: 'Shopify / print on demand', status: 'idea', thesis: '[DEMO] Desk-setup fans buy mats and stands.', nextStep: 'Find 5 products with margin', score: 5 },
          { name: 'Weekend flips', model: 'Flipping', status: 'idea', thesis: '[DEMO] Thrifted electronics resell for 2-3x.', nextStep: 'Price-check 10 items', score: 4 },
        ],
        playbook: ['[DEMO] Every venture ends a shift with one next step the team can do in under an hour.'],
        improvements: ['[DEMO] Log sales as they happen so the analyst has real numbers.'],
      });
    }
    if (prompt.includes('Reply with only the complete HTML file')) {
      return `<!doctype html><html><head><meta charset="utf-8"><title>[DEMO] ${name}'s page</title></head><body style="font-family:system-ui;background:#111;color:#eee;padding:40px"><h1>[DEMO] ${name}'s page</h1><p>Switch demo mode off to have a real agent build this.</p></body></html>`;
    }
    if (prompt.includes('"title"')) {
      return JSON.stringify({ title: `[DEMO] ${name}'s draft`, summary: 'Sample output, not real work.',
        body: `This is a demo draft from ${name}.\n\nSwitch demo mode off to have a real agent do the task.` });
    }
    return `[DEMO] ${name} here. Switch demo mode off and I will answer for real.`;
  };
}
