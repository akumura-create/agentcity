import fs from 'node:fs';
import path from 'node:path';

export const DEFAULT_CONFIG = {
  business: 'Small web apps and digital products, promoted with short-form video.',
  monthlyGoal: 500,
  currency: '$',
  dailyShiftAt: '',
  maxRunsPerDay: 30,
  maxTasksPerShift: 4,
  agents: [
    { id: 'atlas', name: 'Atlas', role: 'Manager', color: '#3b6fd8', model: 'sonnet', tools: [],
      brief: 'You run the team. You set priorities, hand out work and write the morning brief.' },
    { id: 'forge', name: 'Forge', role: 'Builder', color: '#46566b', model: 'sonnet', tools: [], output: 'html',
      brief: 'You build small, complete, single-file web tools and pages: inline CSS and JavaScript, no external files or network calls, works on a phone.' },
    { id: 'scout', name: 'Scout', role: 'Research', color: '#2a9d8f', model: 'haiku', tools: ['WebSearch'],
      brief: 'You find real demand: what people search for, complain about and pay for. Cite where you saw it.' },
    { id: 'quill', name: 'Quill', role: 'Video scripts', color: '#8a63c9', model: 'sonnet', tools: [],
      brief: 'You write short-form video scripts: a hook in the first line, spoken words, on-screen text, caption. The city builds them from app screens and text with a voiceover, so nothing may need filming.' },
    { id: 'maple', name: 'Maple', role: 'Product listings', color: '#d9822b', model: 'sonnet', tools: [],
      brief: 'You draft product or store listings: title, price suggestion, description, tags.' },
    { id: 'echo', name: 'Echo', role: 'Social posts', color: '#d1546b', model: 'haiku', tools: [],
      brief: 'You write social posts and replies in a plain, human voice. No hype words.' },
    { id: 'ledger', name: 'Ledger', role: 'Analyst', color: '#5c8f3a', model: 'haiku', tools: [],
      brief: 'You read the goal, the logged revenue and the decisions so far, and say what to change.' },
  ],
};

const EMPTY_STATE = { items: [], events: [], briefs: [], revenue: [], results: [], lessons: {}, chats: {}, runs: {}, lastShiftDay: '' };

export function localDay(d = new Date()) {
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function readJson(file, fallback) {
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); } catch (e) {
    if (e.code === 'ENOENT') return structuredClone(fallback);
    throw e;
  }
  // A broken file must stop the app rather than be silently overwritten.
  try { return JSON.parse(raw); } catch (e) { throw new Error(`${file} is not valid JSON: ${e.message}`); }
}

function writeJson(file, data) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, file);
}

export function createStore(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const cfgFile = path.join(dir, 'config.json');
  const stateFile = path.join(dir, 'state.json');
  const config = { ...structuredClone(DEFAULT_CONFIG), ...readJson(cfgFile, {}) };
  const state = { ...structuredClone(EMPTY_STATE), ...readJson(stateFile, {}) };
  if (!fs.existsSync(cfgFile)) writeJson(cfgFile, config);
  return {
    dir, config, state,
    save() { writeJson(stateFile, state); },
    saveConfig() { writeJson(cfgFile, config); },
  };
}
