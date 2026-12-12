import fs from 'node:fs';
import path from 'node:path';

export const ECHO_BRIEF = 'You are the marketer. Your job is to get launched products found by the people who already search for them, with no ads and no messaging anyone. You write helpful article pages that answer one exact question a buyer types into Google or Pinterest, in a plain, human voice with real steps, and point to the paid product where it truly helps. You pick keywords people actually type, never invent numbers or reviews, and never use hype words.';
export const VENTURES_BRIEF = 'You find and size new ways to make money online that the city can run with no human hands: paid printables and digital downloads sold through its own checkout, micro web tools and landing pages, and faceless short-form videos that send people to them. For each idea give: who pays and why, proof of demand you actually found, money and hours to start, time to first dollar, risks, and a 7-day test with a clear pass or fail number. Prefer ideas that cost nothing to test.';

export const DEFAULT_CONFIG = {
  mission: 'Build several small, honest online income streams and keep testing new ones. Prefer ideas that are free to test; drop what does not work.',
  business: 'Small web apps and digital products, promoted with short-form video.',
  monthlyGoal: 500,
  currency: '$',
  dailyShiftAt: '',
  // Autopilot: safe drafts are approved on their own and shifts run every few hours while the app is open.
  // Anything that spends money, goes public, or touches accounts or legal still waits for the owner.
  autopilot: true,
  autoPost: true,
  autoPublish: true,
  workdayHours: 0, // 0 = keep going until stopped
  shiftGapMinutes: 10, // back to back, with a short breather
  autoShiftEveryHours: 4,
  maxRunsPerDay: 30,
  maxTasksPerShift: 4,
  agents: [
    { id: 'atlas', name: 'Atlas', role: 'Manager', color: '#3b6fd8', model: 'sonnet', tools: [],
      brief: 'You run the team. You set priorities, hand out work and write the morning brief.' },
    { id: 'forge', name: 'Forge', role: 'Builder', color: '#46566b', model: 'sonnet', tools: [], output: 'html',
      brief: 'You build small, complete, single-file web tools and pages: inline CSS and JavaScript, no external files or network calls, works on a phone.' },
    { id: 'nova', name: 'Nova', role: 'Ventures', color: '#bf5af2', model: 'sonnet', tools: ['WebSearch'],
      brief: VENTURES_BRIEF },
    { id: 'hana', name: 'Hana', role: 'Art director', color: '#8fb8ff', model: 'sonnet', tools: [],
      brief: 'You are calm, precise and quietly exacting about taste. You own how everything the team sells looks: product covers, store thumbnails, icons and the visual style of each venture. The city renders a cover, a thumbnail and an icon for every product by itself; your work is art direction: colour palettes, type, layout rules, mockup ideas and short critiques of what looks cheap and how to fix it. Be specific (hex colours, font styles, sizes).' },
    { id: 'scout', name: 'Scout', role: 'Research', color: '#2a9d8f', model: 'haiku', tools: ['WebSearch'],
      brief: 'You find real demand: what people search for, complain about and pay for. Cite where you saw it.' },
    { id: 'quill', name: 'Quill', role: 'Video scripts', color: '#8a63c9', model: 'sonnet', tools: [],
      brief: 'You write short-form video scripts built for retention: a hook of at most 9 words that opens a question, one new beat per line, a small twist, a payoff, and a last line that loops back to the first. Formats that work: story, list, POV. The city turns them into split-screen videos with big word-by-word captions, so nothing may need filming. Give a title and a caption with 3 hashtags.' },
    { id: 'maple', name: 'Maple', role: 'Product listings', color: '#d9822b', model: 'sonnet', tools: [],
      brief: 'You draft product or store listings: title, price suggestion, description, tags.' },
    { id: 'echo', name: 'Echo', role: 'Marketing', color: '#d1546b', model: 'sonnet', tools: [], output: 'html',
      brief: ECHO_BRIEF },
    { id: 'ledger', name: 'Ledger', role: 'Analyst', color: '#5c8f3a', model: 'haiku', tools: [],
      brief: 'You read the goal, the logged revenue and the decisions so far, and say what to change.' },
  ],
};

const EMPTY_STATE = { items: [], events: [], briefs: [], revenue: [], results: [], lessons: {}, chats: {}, runs: {}, lastShiftDay: '', lastShiftAt: 0, ventures: [], playbook: [], built: [], workday: null };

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
  // Older teams get the ventures agent once, so the city can start new projects.
  // and the art director, who owns covers, thumbnails and icons
  if (!config.agents.some(a => a.id === 'hana') && !config.noArtAgent) {
    const at = config.agents.findIndex(a => a.id === 'forge');
    config.agents.splice(at >= 0 ? at + 1 : config.agents.length, 0, structuredClone(DEFAULT_CONFIG.agents.find(a => a.id === 'hana')));
    if (fs.existsSync(cfgFile)) writeJson(cfgFile, config);
  }
  if (!config.agents.some(a => a.id === 'nova') && !config.noVenturesAgent) {
    config.agents.splice(1, 0, structuredClone(DEFAULT_CONFIG.agents.find(a => a.id === 'nova')));
    if (fs.existsSync(cfgFile)) writeJson(cfgFile, config);
  }
  // Echo used to write social posts that nothing posted; now Echo markets launched products with article pages.
  const echo = config.agents.find(a => a.id === 'echo');
  if (echo && echo.role === 'Social posts') {
    Object.assign(echo, { role: 'Marketing', model: 'sonnet', output: 'html', brief: ECHO_BRIEF });
    if (fs.existsSync(cfgFile)) writeJson(cfgFile, config);
  }
  const state = { ...structuredClone(EMPTY_STATE), ...readJson(stateFile, {}) };
  if (!fs.existsSync(cfgFile)) writeJson(cfgFile, config);
  return {
    dir, config, state,
    save() { writeJson(stateFile, state); },
    saveConfig() { writeJson(cfgFile, config); },
  };
}
