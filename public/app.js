// Control Center. All agent text is added with textContent, never as HTML.
import { icon } from '/icons.js';
const $ = id => document.getElementById(id);
let S = null, city = null, open = null, tab = 'overview', minimized = false;

function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'style') n.style.cssText = v;
    else if (k in n) n[k] = v;
    else n.setAttribute(k, v);
  }
  n.append(...kids.flat().filter(k => k !== null && k !== undefined && k !== false));
  return n;
}
const svg = (tag, attrs = {}, ...kids) => {
  const n = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  n.append(...kids);
  return n;
};

function toast(text) {
  const t = $('toast');
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { t.hidden = true; }, 4500);
}

async function post(url, body = {}) {
  try {
    const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error);
    return j;
  } catch (e) { toast(e.message || 'Something went wrong'); return null; }
}

const agent = id => S.config.agents.find(a => a.id === id) ?? { id, name: id, role: '', color: '#888' };
// Posts that go out by themselves are not the owner's job, so they stay out of Needs you (they show in Shipped).
const selfGoing = i => i.action?.type === 'schedule_post' && S.config.autoPost && i.status !== 'failed';
const pending = () => S.items.filter(i => (['waiting', 'held', 'running'].includes(i.status) || (i.action && i.status === 'failed')) && !selfGoing(i)).reverse();
// Red means the owner has to do something with their own hands, not just tap.
const youDo = i => i.status === 'failed' || i.action?.type === 'list_product' || (i.action?.type === 'publish_site' && !S.publishReady) || (!i.action && !!i.risk);
const money = n => `${S.config.currency}${Number(n).toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
const when = t => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const ago = t => {
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return 'now';
  if (m < 60) return `${m}m ago`;
  if (m < 1440) return `${Math.round(m / 60)}h ago`;
  return new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' });
};
const venture = id => S.ventures.find(v => v.id === id);
const since = t => { const m = Math.max(0, Math.round((Date.now() - t) / 60000)); return m < 1 ? 'just started' : m < 60 ? `for ${m} min` : `for ${Math.floor(m / 60)}h ${m % 60}m`; };
const upNext = id => S.shift?.jobs?.filter(j => j.agentId === id && j.state === 'queued') ?? [];

// One line on what an agent is doing at this moment, in plain words.
function nowLine(a) {
  const st = S.status[a.id] ?? { state: 'idle' };
  const v = venture(st.ventureId);
  if (st.state === 'working') return { hot: true, text: st.task, sub: `${v ? `${v.name} · ` : ''}${since(st.since)}` };
  if (st.state === 'meeting') return { hot: true, text: a.id === S.config.agents[0].id ? 'Running the standup, picking today\'s work' : 'In the standup', sub: `${since(st.since)}` };
  if (st.state === 'error' && /Daily limit/.test(st.task)) return { text: 'Out of agent runs for today', sub: 'Resets at midnight · raise the limit in Settings' };
  if (st.state === 'error') return { text: 'Hit a problem', sub: st.task, bad: true };
  const next = upNext(a.id)[0];
  if (next) return { text: `Up next: ${next.task}`, sub: venture(next.ventureId)?.name ?? 'queued this shift' };
  const last = S.items.filter(i => i.agentId === a.id && i.status === 'approved').at(-1);
  if (!last && a.id === S.config.agents[0].id && S.brief) return { text: `Planned: ${S.brief.headline}`, sub: `${ago(S.brief.at)} · ${S.workday ? (S.nextShiftAt ? `next standup ${when(S.nextShiftAt)}` : 'done for the day') : 'off shift'}` };
  const rest = S.workday ? (S.nextShiftAt ? `Back at it ${when(S.nextShiftAt)}` : 'Done for the day') : 'Off shift';
  return { text: last ? `Last: ${last.title}` : 'Nothing yet', sub: last ? `${ago(last.decidedAt ?? last.createdAt)} · ${rest}` : rest };
}

function nowCell(a) {
  const n = nowLine(a);
  return el('button', { className: `cell now${n.hot ? ' hot' : ''}`, onclick: () => showAgent(a.id) }, avatar(a, true),
    el('span', { style: 'min-width:0' }, el('span', { className: 't' }, el('b', {}, a.name), ' ', n.text),
      el('span', { className: `s${n.bad ? ' bad' : ''}` }, n.sub)),
    el('span', { className: 'chev' }, '›'));
}

function workdayCard() {
  const w = S.workday;
  if (!w) return el('div', { className: 'card day' },
    el('b', {}, 'The team is resting'),
    el('p', { className: 'muted small' }, `One tap and they work ${S.config.workdayHours ? `the next ${S.config.workdayHours} hours` : 'until you press Stop'}, shift after shift: plan, build, publish, post, learn. If the day's runs run out they carry on after midnight. You only hear about money, accounts and legal.`),
    el('button', { className: 'primary big', onclick: async () => { if (await post('/api/day', {})) toast('The team is on it'); } }, 'Start'));
  const pct = w.until ? Math.min(100, (Date.now() - w.startedAt) / (w.until - w.startedAt) * 100) : Math.min(100, S.runsToday / S.config.maxRunsPerDay * 100);
  return el('div', { className: 'card day on' },
    el('div', { className: 'top' }, el('span', { className: 'live' }), el('b', { className: 'grow' }, S.shift ? (S.shift.phase === 'meeting' ? 'Standup in progress' : 'Team is working') : 'On the clock'),
      el('span', { className: 'muted small' }, w.until ? `until ${when(w.until)}` : `since ${when(w.startedAt)}`)),
    S.shift?.headline ? el('p', { className: 'small' }, S.shift.headline) : null,
    el('div', { className: 'meter' }, el('i', { style: `width:${pct}%` })),
    el('div', { className: 'row small muted' }, el('span', { className: 'grow' }, `${w.shifts ?? 0} shift${w.shifts === 1 ? '' : 's'} done · ${S.stats.today} things finished today`),
      el('span', {}, S.shift ? 'shift running' : S.nextShiftAt ? `next shift ${when(S.nextShiftAt)}` : 'out of runs, back after midnight')),
    el('button', { className: 'big', style: 'margin-top:10px;width:100%', onclick: async () => { if (await post('/api/day', { stop: true })) toast('Stopped after the current shift'); } }, 'Stop'));
}

function avatar(a, small = false) {
  const st = S.status[a.id]?.state ?? 'idle';
  return el('span', { className: `avatar${small ? ' sm' : ''}`, style: `--c:${a.color}`, title: a.name }, icon(a, small ? 15 : 20), el('i', { className: st }));
}

function ring(pct) {
  const r = 32, c = 2 * Math.PI * r;
  return svg('svg', { class: 'ring', viewBox: '0 0 76 76', 'aria-hidden': 'true' },
    svg('circle', { cx: 38, cy: 38, r, stroke: 'rgb(48 209 88 / .2)' }),
    svg('circle', { cx: 38, cy: 38, r, stroke: '#30d158', 'stroke-dasharray': `${c * Math.min(pct, 100) / 100} ${c}`, transform: 'rotate(-90 38 38)' }));
}

const widget = (k, v, sub, color = 'var(--text)') => el('div', { className: 'widget' },
  el('span', { className: 'k' }, k), el('span', { className: 'v', style: `color:${color}` }, v, sub ? el('small', {}, ` ${sub}`) : null));

// ---- tabs ----
function overview() {
  const pct = S.revenue / S.config.monthlyGoal * 100;
  const b = S.brief;
  const auto = el('button', { className: 'switch', role: 'switch', 'aria-checked': String(!!S.config.autopilot), 'aria-label': 'Autopilot',
    onclick: async () => { if (await post('/api/settings', { autopilot: !S.config.autopilot })) toast(S.config.autopilot ? 'Autopilot off: every draft waits for you' : 'Autopilot on'); } });
  const recent = S.items.filter(i => i.status === 'approved').slice(-5).reverse();
  return [
    el('div', { className: 'widgets' },
      el('div', { className: 'widget wide', onclick: showSale, title: 'Log a sale or a result' },
        ring(pct),
        el('div', {},
          el('span', { className: 'k' }, 'This month'),
          el('div', { className: 'v' }, money(S.revenue), el('small', {}, ` of ${money(S.config.monthlyGoal)}`)),
          el('span', { className: 'muted small' }, `${Math.round(pct)}% of goal · tap to log a sale`))),
      widget('Done today', S.stats.today, 'drafts', 'var(--blue)'),
      widget('Needs you', pending().length, pending().some(youDo) ? `${pending().filter(youDo).length} for your hands` : '', pending().some(youDo) ? 'var(--red)' : pending().length ? 'var(--orange)' : 'var(--text)'),
      widget('Live ventures', S.stats.live, `of ${S.ventures.filter(v => v.status !== 'dropped').length}`, 'var(--purple)'),
      el('div', { className: 'widget', onclick: () => { tab = 'shipped'; render(); }, title: 'See everything that went out' },
        el('span', { className: 'k' }, 'Live now'), el('span', { className: 'v', style: 'color:var(--green)' }, (S.shipped ?? []).filter(x => x.live).length, el('small', {}, ' tap to see')))),
    workdayCard(),
    el('h3', {}, 'Right now'),
    el('div', { className: 'list' }, ...S.config.agents.map(nowCell)),
    el('h3', {}, 'Autopilot'),
    el('div', { className: 'list' },
      el('div', { className: 'row' }, el('div', { className: 'grow' }, el('b', {}, 'Run on its own'),
        el('div', { className: 'muted small' }, S.config.autopilot
          ? `Files safe work by itself${S.config.autoPublish ? ', publishes sites' : ''}${S.config.autoPost ? ', posts videos' : ''}. Only money, accounts and legal come to you.`
          : 'Every draft waits for your OK.')), auto),
      el('div', { className: 'row' }, el('span', { className: 'grow' }, 'Agent runs today'), el('span', { className: 'muted', style: S.runsToday >= S.config.maxRunsPerDay - 1 ? 'color:var(--orange)' : '' }, `${S.runsToday} of ${S.config.maxRunsPerDay} · resets at midnight`))),
    b && el('h3', {}, 'Latest shift'),
    b && el('div', { className: 'card' }, el('p', {}, b.headline), el('p', { className: 'muted small' }, `${b.day} · planned by ${S.config.agents[0].name}`),
      b.improvements?.length ? el('div', { style: 'margin-top:8px' }, ...b.improvements.map(s => el('p', { className: 'small' }, `• ${s}`))) : null),
    el('h3', {}, 'Recently done'),
    recent.length ? el('div', { className: 'list' }, ...recent.map(workCell)) : el('p', { className: 'muted small', style: 'margin:0 4px' }, 'Nothing filed yet.'),
    el('h3', {}, 'Built by the team'),
    S.built.length ? el('div', { className: 'list' }, ...S.built.slice(0, 8).map(builtCell)) : el('p', { className: 'muted small', style: 'margin:0 4px' }, 'Web pages, product PDFs and videos show up here as soon as they are made.'),
    S.playbook.length ? el('h3', {}, 'What the team has learned') : null,
    S.playbook.length ? el('div', { className: 'list' }, ...S.playbook.slice().reverse().map(p => el('div', { className: 'small' }, p))) : null,
  ];
}

function workCell(i) {
  const a = agent(i.agentId), v = venture(i.ventureId);
  return el('button', { className: 'cell', onclick: () => showItem(i.id) }, avatar(a, true),
    el('span', { style: 'min-width:0' }, el('span', { className: 't' }, i.title),
      el('span', { className: 's' }, `${a.name}${v ? ` · ${v.name}` : ''} · ${i.auto ? 'autopilot' : i.status} · ${ago(i.decidedAt ?? i.createdAt)}`)),
    el('span', { className: 'chev' }, '›'));
}

function ventures() {
  const order = { proposed: 0, active: 1, testing: 2, idea: 3, paused: 4, dropped: 5, declined: 6 };
  const list = [...S.ventures].sort((a, b) => order[a.status] - order[b.status] || b.score - a.score);
  if (!list.length) return [el('div', { className: 'empty' }, el('b', {}, 'No ventures yet'), 'The next shift starts a portfolio: a store, a flip, a digital product, and more.')];
  const f = S.config.focusVenture ? venture(S.config.focusVenture) : null;
  const storeUrl = el('input', { type: 'url', style: 'width:100%', placeholder: 'Paste the store link (https://...)', value: S.config.focusStoreUrl ?? '', maxLength: 300 });
  const signup = el('input', { type: 'url', style: 'width:100%', placeholder: 'Email signup form (https://app.kit.com/forms/.../subscriptions)', value: S.config.focusSignupAction ?? '', maxLength: 300 });
  const focusCard = f ? el('div', { className: 'card focus' },
    el('div', { className: 'top' }, el('b', { className: 'grow' }, `Focus: ${f.name}`), el('span', { className: 'stage active' }, 'whole team')),
    el('p', { className: 'small' }, 'Every agent works only on this. Other ventures are paused, not deleted, and come back when you end focus.'),
    el('div', { style: 'margin-top:8px' }, storeUrl),
    el('div', { className: 'row', style: 'margin-top:8px;justify-content:flex-end' },
      el('button', { onclick: async () => { if (await post('/api/settings', { focusStoreUrl: storeUrl.value.trim() })) toast('Store link saved: videos and pages now point to it'); } }, 'Save link'),
      el('button', { onclick: async () => { if (await post('/api/settings', { focusVenture: '' })) toast('Focus ended'); } }, 'End focus')),
    S.config.focusStoreUrl ? null : el('p', { className: 'muted small' }, 'Add the store link so videos and pages send people to it.'),
    el('div', { style: 'margin-top:10px' }, signup),
    el('div', { className: 'row', style: 'margin-top:8px;justify-content:flex-end' },
      el('button', { onclick: async () => { if (await post('/api/settings', { focusSignupAction: signup.value.trim() })) toast('Email signup saved: the team builds the signup page next'); } }, 'Save signup form')),
    el('p', { className: 'muted small' }, S.config.focusSignupAction ? 'Email list is set up. The team builds the signup page and writes the emails.' : 'Email list: follow the card in Needs you, then paste the Kit form address here.'),
    el('h3', { style: 'margin:12px 0 4px' }, 'Design tests'),
    ...(S.config.designs?.length ? S.config.designs.slice(0, 8).map((d, n) => el('div', { className: 'row small' }, el('span', { className: 'grow' }, `${n < 2 && d.views ? '★ ' : ''}${d.design}`), el('span', { className: 'muted' }, `${d.videos} video${d.videos === 1 ? '' : 's'} · ${d.views} views`)))
      : [el('p', { className: 'muted small' }, 'Each week Hana and Scout pick new designs; videos test them and the leaders get more.')])) : null;
  return [
    focusCard,
    el('p', { className: 'muted small', style: 'margin:4px 4px 12px' }, f ? 'Paused ventures wait here until focus ends.' : 'Each venture is a different way to make money. The team tests cheap ideas, keeps what works and drops what does not.'),
    ...list.map(v => el('div', { className: 'card', style: v.status === 'dropped' ? 'opacity:.6' : '' },
      el('div', { className: 'top' }, el('b', { className: 'grow' }, v.name), el('span', { className: `stage ${v.status}` }, v.status)),
      el('p', { className: 'muted small' }, v.model),
      el('p', { className: 'small' }, ['dropped', 'declined'].includes(v.status) && v.reason ? `${v.status === 'declined' ? 'Declined' : 'Dropped'}: ${v.reason}` : v.thesis),
      v.launch && ['testing', 'idea'].includes(v.status) ? el('p', { className: 'small', style: 'margin-top:4px' },
        `Launch: ${v.launch.product ? '✓' : '○'} paid product · ${v.launch.page ? '✓' : '○'} live page · ${Math.min(v.launch.videos, 2)}/2 videos${v.acceptedAt ? ` · day ${Math.floor((Date.now() - v.acceptedAt) / 86400000) + 1} of 7` : ''}`) : null,
      el('div', { className: 'meter' }, el('i', { style: `width:${v.score * 10}%` })),
      el('div', { className: 'row small muted' }, el('span', { className: 'grow' }, `Score ${v.score}/10 · ${v.done ?? 0} pieces of work`),
        el('span', {}, v.updatedAt ? ago(v.updatedAt) : '')),
      crew(v),
      v.nextStep && v.status !== 'dropped' ? el('p', { className: 'small muted', style: 'margin-top:6px' }, `Team's next move: ${v.nextStep}`) : null,
      !['dropped', 'declined', 'proposed'].includes(v.status) && v.id !== S.config.focusVenture ? el('button', { className: 'small', style: 'margin-top:8px', onclick: async () => { if (await post('/api/settings', { focusVenture: v.id })) toast(`The whole team now works on ${v.name}`); } }, 'Focus the team on this') : null)),
  ];
}

// Who is on a venture right now, and who is queued for it this shift.
function crew(v) {
  const on = S.config.agents.filter(a => S.status[a.id]?.state === 'working' && S.status[a.id].ventureId === v.id);
  const queued = S.config.agents.filter(a => !on.includes(a) && upNext(a.id).some(j => j.ventureId === v.id));
  if (!on.length && !queued.length) return null;
  return el('div', { className: 'crew' }, ...on.map(a => el('span', { className: 'mate on' }, avatar(a, true), `${a.name}: ${S.status[a.id].task}`)),
    ...queued.map(a => el('span', { className: 'mate' }, avatar(a, true), `${a.name} is up next`)));
}

// Numbered steps for anything only the owner can do, with links, copy buttons and a way to find the file.
function stepList(steps) {
  return el('ol', { className: 'steps' }, ...steps.map(s => el('li', {},
    el('span', {}, ...s.text.split(/(https:\/\/[^\s)]+)/).map((part, n) => n % 2 ? el('a', { href: part, target: '_blank', rel: 'noopener noreferrer' }, part.replace(/^https:\/\//, '')) : part)),
    s.copy ? el('div', { className: 'paste' }, el('code', {}, s.copy),
      el('button', { className: 'small', onclick: () => navigator.clipboard.writeText(s.copy).then(() => toast('Copied')) }, 'Copy')) : null,
    s.link || s.folder ? el('div', { className: 'row small' },
      s.link ? el('a', { href: s.link, target: '_blank', rel: 'noopener noreferrer' }, s.label ?? 'Open') : null,
      s.folder ? el('button', { className: 'small', onclick: () => post('/api/open-folder', { slug: s.folder }).then(r => r && toast('Opened the folder')) }, 'Show the PDF in its folder') : null) : null)));
}

// Plain words on what the green button really does, and what is left for the owner.
function approveDoes(i) {
  const t = i.action?.type, a = agent(i.agentId);
  if (i.status === 'failed') return 'Try again repeats the step that failed.';
  if (t === 'publish_site') return S.publishReady ? 'Publish puts it live on the web (GitHub Pages) right away. Nothing else for you to do.' : 'Publishing is not set up yet: paste your GitHub token in Settings first. After that this goes out by itself.';
  if (t === 'schedule_post') return `Schedule books the post in vidIQ for ${new Date(i.action.at).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}. Nothing else for you to do.`;
  if (t === 'venture_idea') return 'Accept starts a 5-day sprint: the team builds the paid product, a landing page and 2 videos, then launches. Decline drops it and the team will not suggest it again.';
  if (t === 'list_product') return 'The app cannot do this one. Open Gumroad, add a product, upload the PDF, set the price, publish. Then tap Done, which only checks it off.';
  const then = a.id === 'quill' ? 'turns it into a finished video' : i.body?.startsWith('<!doctype') ? 'puts it live on this computer' : 'saves it and the team builds on it next shift';
  return `Approve ${then}. It does not buy, send or post anything.${i.risk ? ' If it involves money, an account or contacting people, that real-world step is yours.' : ''}`;
}

const APPROVE = { publish_site: 'Publish', schedule_post: 'Schedule', list_product: "Done, it's listed", venture_idea: 'Accept' };

function itemCard(i) {
  const a = agent(i.agentId), v = venture(i.ventureId), act0 = i.action;
  const red = youDo(i);
  const note = act0 ? null : el('input', { placeholder: 'Note for the agent (needed for Redo)', ariaLabel: 'Note for the agent', maxLength: 400, id: `note-${i.id}` });
  const act = decision => async () => {
    const r = await post('/api/decide', { id: i.id, decision, note: note?.value ?? '' });
    if (r && decision === 'approve') toast(act0 ? 'On it' : 'Approved and saved to the outbox folder');
  };
  const links = [];
  if (act0?.open) links.push(el('a', { href: act0.open, target: '_blank', rel: 'noopener' }, act0.type === 'schedule_post' ? 'Watch video' : act0.type === 'list_product' ? 'Open the PDF' : 'Open it'));
  if (act0?.url) links.push(el('a', { href: act0.url, target: '_blank', rel: 'noopener noreferrer' }, 'Open Gumroad'));
  return el('div', { className: `card${red ? ' you' : ''}` },
    red && el('div', { className: 'you-banner' }, i.status === 'failed' ? 'Did not work. Check and retry' : 'You need to do this'),
    el('div', { className: 'top' }, avatar(a, true), el('span', { className: 'muted small grow' }, `${a.name}${v ? ` · ${v.name}` : ''} · ${ago(i.createdAt)}`),
      i.status === 'held' && el('span', { className: 'stage paused' }, 'Later')),
    el('button', { className: 'item-title', onclick: () => showItem(i.id) }, i.title),
    i.summary && el('p', { className: 'muted small' }, i.summary),
    act0?.type === 'venture_idea' && el('pre', { className: 'small' }, i.body),
    act0?.type === 'schedule_post' && el('video', { src: act0.open, controls: true, preload: 'metadata', className: 'preview' }),
    act0?.type === 'schedule_post' && el('pre', { className: 'small' }, `${act0.title}\n\n${act0.caption}`),
    i.status === 'failed' && i.result && el('p', { className: 'risk' }, '✕', i.result),
    i.risk && i.status !== 'failed' && el('p', { className: 'risk' }, '⚠', i.risk),
    i.steps?.length && i.status !== 'failed' ? stepList(i.steps) : el('p', { className: 'small does' }, approveDoes(i)),
    links.length && !i.steps?.length ? el('div', { className: 'row small', style: 'margin-top:6px' }, ...links) : null,
    note && el('div', { style: 'margin-top:8px' }, note),
    i.queued && i.status === 'waiting' ? el('div', { className: 'actions' }, el('span', { className: 'muted small grow' }, i.retryAt ? `Goes out by itself after ${new Date(i.retryAt).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}. Nothing for you to do.` : 'In line, goes out by itself. Nothing for you to do.'),
      el('button', { className: 'danger', onclick: act('reject') }, 'Skip')) :
    i.status === 'running' ? el('p', { className: 'muted small' }, 'Working on it…') : el('div', { className: 'actions' },
      el('button', { className: 'primary', onclick: act('approve') }, i.status === 'failed' ? 'Try again' : act0 ? APPROVE[act0.type] ?? 'Go' : 'Approve'),
      i.status === 'waiting' && el('button', { onclick: act('hold') }, 'Later'),
      !act0 && el('button', { onclick: act('redo') }, 'Redo'),
      el('button', { className: 'danger', onclick: act('reject') }, act0?.type === 'venture_idea' ? 'Decline' : act0 ? 'Skip' : 'Reject')));
}

const KIND = { site: 'Live web page', product: 'Product file (PDF)', video: 'Video' };
function builtCell(b) {
  return el('div', { className: 'row' },
    b.image ? el('img', { src: b.image, className: 'thumb', alt: '', onerror: e => e.target.replaceWith(el('span', { className: `kind ${b.kind}` }, '▤')) })
      : el('span', { className: `kind ${b.kind}` }, b.kind === 'site' ? '◎' : b.kind === 'product' ? '▤' : '▶'),
    el('div', { className: 'grow', style: 'min-width:0' }, el('div', { className: 'cell' }, el('span', { className: 't' }, b.title)),
      el('div', { className: 'small muted' }, `${KIND[b.kind] ?? b.kind}${b.published ? ' · on the web' : ''} · ${ago(b.at)}`)),
    el('a', { href: b.open, target: '_blank', rel: 'noopener', className: 'small' }, 'Open'),
    b.published && el('a', { href: b.published, target: '_blank', rel: 'noopener noreferrer', className: 'small' }, 'Live'));
}

function approvals() {
  const list = pending();
  const on = !!S.config.autoAcceptIdeas;
  const ideaSwitch = el('div', { className: 'list', style: 'margin-bottom:10px' }, el('div', { className: 'row' },
    el('div', { className: 'grow' }, el('b', {}, 'Auto-accept new ideas'),
      el('div', { className: 'muted small' }, on ? 'On: new venture ideas start straight away. Turn off when you are back.' : 'Off: each new venture idea waits here for you to accept or decline.')),
    el('button', { className: 'switch', role: 'switch', 'aria-checked': String(on), 'aria-label': 'Auto-accept new ideas',
      onclick: async () => { if (await post('/api/settings', { autoAcceptIdeas: !on })) toast(on ? 'New ideas will wait for you' : 'New ideas start by themselves'); } })));
  if (!list.length) return [ideaSwitch, el('div', { className: 'empty' }, el('b', {}, 'All clear'),
    S.config.autopilot ? 'New venture ideas, and things only you can do (money, logins, legal), show up here.' : 'Nothing waiting. Run a shift to put the team to work.')];
  // Things that need your own hands come first, then ideas to accept.
  const idea = i => i.action?.type === 'venture_idea';
  return [ideaSwitch, ...[...list.filter(youDo), ...list.filter(i => !youDo(i) && idea(i)), ...list.filter(i => !youDo(i) && !idea(i))].map(itemCard)];
}

function activity() {
  const events = S.events.slice().reverse();
  return [
    S.briefs.length ? el('h3', {}, 'Shifts') : null,
    S.briefs.length ? el('div', { className: 'list' }, ...S.briefs.slice(0, 5).map(b => el('div', {},
      el('div', { className: 'small muted' }, `${b.day} · ${when(b.at)}`), el('div', { className: 'small' }, b.headline)))) : null,
    el('h3', {}, 'Everything that happened'),
    events.length ? el('div', { className: 'timeline' }, ...events.map(e => {
      const a = agent(e.agentId);
      return el('div', { className: 'tl', style: `--c:${a.color}` }, el('div', { className: 'when' }, `${when(e.at)} · ${a.name}`), el('div', { className: 'small' }, e.text));
    })) : el('p', { className: 'muted small' }, 'Quiet so far.'),
  ];
}

// Everything that went out into the world, with the numbers it earned.
const VERDICT = { 'double down': 'var(--green)', 'keep testing': 'var(--blue)', 'ship something': 'var(--orange)', 'ship or drop': 'var(--orange)', drop: 'var(--red)' };
function postLine(key) {
  const c = S.items.find(i => i.key === `post:${key.slice('video:'.length)}`);
  if (!c) return 'Made, waiting to post';
  if (c.status === 'running') return 'Posting now';
  if (c.status === 'failed') return `Could not post: ${c.result ?? ''}`.slice(0, 140);
  if (c.retryAt) return `Goes out by itself after ${new Date(c.retryAt).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}`;
  return 'In line, goes out by itself';
}
function shippedTab() {
  const list = S.shipped ?? [];
  const live = list.filter(s => s.live);
  const views = list.reduce((n, s) => n + (s.views || 0), 0);
  const sold = list.reduce((n, s) => n + (s.sales || 0), 0);
  const earned = list.reduce((n, s) => n + (s.revenue || 0), 0);
  const waiting = list.filter(s => !s.live);
  const checked = S.outcomes?.checkedAt;
  const row = s => el('div', { className: 'row' },
    s.image ? el('img', { src: s.image, className: 'thumb', alt: '', onerror: e => e.target.replaceWith(el('span', { className: `kind ${s.kind}` }, '▤')) })
      : el('span', { className: `kind ${s.kind}` }, s.kind === 'site' ? '◎' : s.kind === 'product' ? '▤' : '▶'),
    el('div', { className: 'grow', style: 'min-width:0' }, el('div', { className: 'cell' }, el('span', { className: 't' }, s.title)),
      el('div', { className: 'small', style: `color:${s.live ? 'var(--green)' : 'var(--orange)'}` }, s.status === 'Made, waiting to post' ? postLine(s.key) : s.status),
      el('div', { className: 'small muted' }, [venture(s.ventureId)?.name, s.views != null ? `${s.views.toLocaleString()} views` : s.kind === 'video' && s.live ? 'views not checked yet' : '',
        s.kind === 'product' ? `${s.sales} sales${s.revenue ? ` · ${money(s.revenue)}` : ''}` : '', s.at > Date.now() ? `scheduled for ${new Date(s.at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : ago(s.at)].filter(Boolean).join(' · '))),
    s.url && el('a', { href: s.url, target: '_blank', rel: 'noopener noreferrer', className: 'small' }, 'Live'),
    s.local && el('a', { href: s.local, target: '_blank', rel: 'noopener', className: 'small' }, 'Open'));
  const evo = S.evolution ?? [];
  return [
    el('div', { className: 'widgets' },
      widget('Live now', live.length, `of ${list.length} made`, 'var(--green)'),
      widget('Views', views.toLocaleString(), 'YouTube', 'var(--blue)'),
      widget('Sales', sold, earned ? money(earned) : '', sold ? 'var(--green)' : 'var(--text)'),
      widget('Not out yet', waiting.length, S.config.pins ? `${S.config.pins} Pinterest pins` : '', waiting.length ? 'var(--orange)' : 'var(--text)')),
    el('div', { className: 'row', style: 'margin:4px' }, el('span', { className: 'muted small grow' }, checked ? `Numbers checked ${ago(checked)}. They refresh every 6 hours.` : 'Numbers have not been checked yet.'),
      el('button', { onclick: async () => { toast('Checking views and post status…'); if (await post('/api/outcomes/refresh')) toast('Numbers updated'); } }, 'Check now')),
    el('h3', {}, 'What is working'),
    (S.board ?? []).length ? el('div', { className: 'list' }, ...S.board.map(b => el('div', { className: 'row' },
      el('div', { className: 'grow' }, el('b', {}, b.name), el('div', { className: 'small muted' }, `${b.live} live · ${b.views.toLocaleString()} views · ${b.sales} sales · ${b.why}`)),
      el('span', { className: 'small', style: `color:${VERDICT[b.verdict] ?? 'var(--text)'};font-weight:600` }, b.verdict))))
      : el('p', { className: 'muted small', style: 'margin:0 4px' }, 'No ventures yet.'),
    el('h3', {}, 'Shipped'),
    list.length ? el('div', { className: 'list' }, ...list.map(row)) : el('p', { className: 'muted small', style: 'margin:0 4px' }, 'Nothing has gone out yet.'),
    el('h3', {}, 'How the team is changing itself'),
    el('p', { className: 'muted small', style: 'margin:0 4px 8px' }, 'Once a day the manager reviews real views and sales, rewrites the playbook, coaches each agent and drops ventures the numbers say are dead. The safety rules and what needs you cannot be changed by it.'),
    el('div', { className: 'row', style: 'margin:0 4px 8px' }, el('span', { className: 'grow' }),
      el('button', { onclick: async () => { if (await post('/api/evolve')) toast('Review started. It uses one agent run.'); } }, 'Review results now')),
    evo.length ? el('div', { className: 'list' }, ...evo.map(e => el('div', {},
      el('div', { className: 'small muted' }, `${ago(e.at)}${e.dropped?.length ? ` · dropped ${e.dropped.join(', ')}` : ''}${e.rolledBack ? ' · rolled back' : ''}`),
      el('div', { className: 'small' }, e.summary || 'Review done.'),
      ...Object.entries(e.notes ?? {}).slice(0, 8).map(([aid, n]) => el('div', { className: 'small muted' }, `${agent(aid).name}: ${n}`)),
      !e.rolledBack && el('button', { className: 'small', style: 'margin-top:6px', onclick: () => post('/api/evolve/rollback', { id: e.id }) }, 'Undo this review'))))
      : el('p', { className: 'muted small', style: 'margin:0 4px' }, 'The first review runs at the start of the next shift, or tap Review results now.'),
  ];
}

const TABS = { overview, shipped: shippedTab, ventures, approvals, activity };

function render() {
  $('demoTag').hidden = !S.demo;
  const pilot = $('pilot');
  pilot.className = `chip${S.config.autopilot ? ' on' : ''}`;
  pilot.replaceChildren(...(S.config.autopilot ? [el('span', { className: 'live' }), 'Autopilot'] : ['Manual']));
  const aiPick = $('aiPick');
  if (document.activeElement !== aiPick) aiPick.value = S.config.aiProvider ?? 'claude';
  aiPick.onchange = async () => {
    const v = aiPick.value;
    if (v === 'openrouter' && !S.openrouterReady) { aiPick.value = 'claude'; toast('Add an OpenRouter key in Settings first (get one at openrouter.ai/keys)'); showSettings(); return; }
    if (await post('/api/settings', { aiProvider: v })) toast(v === 'openrouter' ? 'Agents now use OpenRouter: no Claude usage' : 'Agents now use Claude');
    else aiPick.value = S.config.aiProvider ?? 'claude';
  };
  $('subtitle').textContent = S.shift ? 'The team is on shift' : S.workday ? (S.workday.until ? `Working until ${when(S.workday.until)}` : 'Working until you press Stop') : `${S.stats.done} pieces of work done · ${S.ventures.filter(v => v.status !== 'dropped').length} ventures`;
  const n = pending().length;
  $('count').hidden = !n;
  $('count').textContent = n;
  $('count').classList.toggle('hot', pending().some(youDo));
  for (const b of document.querySelectorAll('.segmented button')) b.setAttribute('aria-selected', String(b.dataset.tab === tab));

  // Keep half-typed notes, the cursor and the scroll position when the panel redraws.
  const body = $('tab');
  const typed = new Map([...body.querySelectorAll('input')].map(x => [x.id, x.value]));
  const focused = document.activeElement?.id, scroll = body.scrollTop;
  body.replaceChildren(...TABS[tab]().filter(Boolean));
  for (const [id, v] of typed) if (id && $(id)) $(id).value = v;
  if (focused?.startsWith('note-')) $(focused)?.focus();
  body.scrollTop = scroll;

  $('dock').replaceChildren(...S.config.agents.map(a => {
    const st = S.status[a.id];
    const line = st && st.state !== 'idle' ? (st.state === 'error' ? `Problem: ${st.task}` : st.task) : a.role;
    return el('button', { title: `${a.name}, ${a.role}: ${line}`, onclick: () => showAgent(a.id) }, avatar(a), el('span', {}, a.name));
  }));

  const waiting = {};
  for (const i of pending()) waiting[i.agentId] = (waiting[i.agentId] ?? 0) + 1;
  city?.update(S.status, waiting, { shift: S.shift, done: S.stats.done, ventures: S.ventures });
  if (open?.type === 'agent') { renderAgent(); renderChat(); }
  if (open?.type === 'posts') loadPosts();
}

for (const b of document.querySelectorAll('.segmented button')) b.addEventListener('click', () => { tab = b.dataset.tab; $('tab').scrollTop = 0; if (S) render(); });

function show(kind, ...nodes) {
  open = kind;
  minimized = false;
  $('restoreDialog').hidden = true;
  $('dialogBody').replaceChildren(...nodes.filter(Boolean));
  if (!$('dialog').open) $('dialog').showModal();
}

function showItem(id) {
  const i = S.items.find(x => x.id === id);
  if (!i) return;
  const v = venture(i.ventureId);
  show({ type: 'item' }, el('h2', {}, i.title),
    el('p', { className: 'muted small' }, `${agent(i.agentId).name}${v ? ` · ${v.name}` : ''} · ${i.auto ? 'filed by autopilot' : i.status}`),
    el('p', { className: 'muted small' }, `Task: ${i.task}`),
    i.risk && el('p', { className: 'risk' }, '⚠', i.risk),
    el('pre', {}, i.body),
    el('div', { className: 'row' }, el('button', { onclick: () => navigator.clipboard.writeText(i.body).then(() => toast('Copied')) }, 'Copy text'),
      i.file ? el('button', { onclick: () => navigator.clipboard.writeText(i.file).then(() => toast('File location copied')) }, 'Copy file location') : null),
    i.file ? el('p', { className: 'muted small' }, `Saved at ${i.file}`) : null);
}

// The live part of an agent's card: what they are on now, what is queued, what they finished.
function renderAgent() {
  const box = $('agentNow');
  if (!box) return;
  const a = agent(open.id), st = S.status[a.id] ?? { state: 'idle' }, n = nowLine(a);
  const v = venture(st.ventureId);
  const done = S.items.filter(i => i.agentId === a.id && i.status !== 'running').slice(-12).reverse();
  const log = S.events.filter(e => e.agentId === a.id).slice(-6).reverse();
  box.replaceChildren(
    el('h3', {}, 'Right now'),
    el('div', { className: `card nowcard${n.hot ? ' hot' : ''}` },
      el('div', { className: 'top' }, n.hot ? el('span', { className: 'live' }) : null, el('b', { className: 'grow' }, ['working', 'meeting'].includes(st.state) ? st.task || n.text : n.text)),
      el('p', { className: `muted small${n.bad ? ' bad' : ''}` }, n.sub),
      v ? el('p', { className: 'small' }, `Project: ${v.name} (${v.status}) · ${v.thesis}`) : null),
    ...upNext(a.id).map(j => el('p', { className: 'small muted' }, `Queued: ${j.task}`)),
    el('h3', {}, `Work (${S.items.filter(i => i.agentId === a.id && i.status === 'approved').length} done)`),
    done.length ? el('div', { className: 'list' }, ...done.map(workCell)) : el('p', { className: 'muted small' }, 'Nothing yet.'),
    log.length ? el('h3', {}, 'Latest moves') : null,
    log.length ? el('div', { className: 'timeline' }, ...log.map(e => el('div', { className: 'small' }, el('span', { className: 'muted' }, `${when(e.at)}  `), e.text))) : null);
}

function renderChat() {
  const box = $('chatLog');
  if (!box) return;
  const history = S.chats[open.id] ?? [];
  box.replaceChildren(...history.map(m => el('div', { className: m.from === 'you' ? 'msg you' : 'msg' }, m.text)));
  box.scrollTop = box.scrollHeight;
}

function showAgent(id) {
  const a = agent(id);
  const input = el('input', { placeholder: `Message ${a.name}`, maxLength: 2000, ariaLabel: 'Message' });
  const send = el('button', { className: 'primary' }, 'Send');
  const form = el('form', { className: 'row', style: 'flex-wrap:nowrap;margin-top:10px', onsubmit: async e => {
    e.preventDefault();
    const message = input.value.trim();
    if (!message || send.disabled) return;
    send.disabled = true;
    input.value = '';
    if (!await post('/api/chat', { agentId: id, message })) input.value = message;
    send.disabled = false;
  } }, input, send);
  show({ type: 'agent', id },
    el('div', { className: 'row', style: 'margin-bottom:10px' }, avatar(a), el('div', {}, el('h2', { style: 'margin:0' }, a.name), el('div', { className: 'muted small' }, a.role))),
    el('div', { id: 'agentNow' }),
    el('h3', {}, 'Talk'), el('div', { className: 'chat', id: 'chatLog' }), form,
    el('p', { className: 'muted small', style: 'margin-top:10px' }, a.tools?.length ? 'Can search the web. Cannot touch files, money or accounts.' : 'Writes drafts and pages. No web, files, money or accounts.'));
  renderAgent();
  renderChat();
}

const field = (label, input) => el('label', {}, el('h3', {}, label), input);

function showSettings() {
  const c = S.config;
  const mission = el('textarea', { rows: 3, value: c.mission ?? '', maxLength: 600 });
  const business = el('textarea', { rows: 3, value: c.business, maxLength: 600 });
  const goal = el('input', { type: 'number', min: 1, value: c.monthlyGoal });
  const every = el('select', {}, ...[0, 2, 3, 4, 6, 8, 12, 24].map(h => el('option', { value: h, selected: Number(c.autoShiftEveryHours) === h }, h ? `Every ${h} hours` : 'Only when I press Run')));
  const at = el('input', { type: 'time', value: c.dailyShiftAt });
  const repo = el('input', { value: c.publishRepo ?? '', placeholder: 'your-github-name/sites', maxLength: 120 });
  const ghToken = el('input', { type: 'password', autocomplete: 'off', placeholder: S.publishReady ? 'Saved. Paste a new one to replace it.' : 'Paste the token (github_pat_...)', maxLength: 300 });
  const gap = el('select', {}, ...[[10, 'Back to back (10 min break)'], [30, 'Every 30 minutes'], [60, 'Every hour'], [90, 'Every 90 minutes'], [120, 'Every 2 hours'], [0, 'Spread over the whole workday']]
    .map(([v, t]) => el('option', { value: v, selected: Number(c.shiftGapMinutes ?? 10) === v }, t)));
  const runs = el('input', { type: 'number', min: 5, max: 500, step: 5, value: c.maxRunsPerDay });
  const hours = el('select', {}, ...[0, 8, 12, 16, 24].map(h => el('option', { value: h, selected: Number(c.workdayHours ?? 0) === h }, h ? `${h} hours` : 'Until I press Stop')));
  const check = (label, on) => { const x = el('input', { type: 'checkbox', checked: !!on }); return [x, el('label', { className: 'row small' }, x, label)]; };
  const [autoPost, postRow] = check('Post finished videos by itself (one a day, 6 PM)', c.autoPost);
  const [autoPublish, pubRow] = check('Publish finished sites to the web by itself', c.autoPublish);
  const [autoPin, pinRow] = check(`Pin every product and page to Pinterest (up to ${c.pinsPerDay ?? 5} a day, needs Pinterest connected in Windsor.ai)`, c.autoPin);
  const [keepAwake, awakeRow] = check('Keep this PC awake during the workday', c.keepAwake !== false);
  const orKey = el('input', { type: 'password', autocomplete: 'off', placeholder: S.openrouterReady ? 'Saved. Paste a new one to replace it.' : 'Paste your OpenRouter key (sk-or-...)', maxLength: 300 });
  const [orFree, orFreeRow] = check('Only use free OpenRouter models (no credits needed, about 50 runs a day)', c.openrouterFree !== false);
  const orFast = el('input', { placeholder: 'Automatic (a fast, cheap model)', value: c.openrouterFast ?? '', maxLength: 80 });
  const orSmart = el('input', { placeholder: 'Automatic (a stronger model for building)', value: c.openrouterSmart ?? '', maxLength: 80 });
  const stripe = el('input', { type: 'password', autocomplete: 'off', placeholder: S.sellReady ? 'Saved. Paste a new one to replace it.' : 'Paste the restricted key (rk_live_...)', maxLength: 300 });
  const gsc = el('input', { placeholder: 'Paste the HTML tag or code from Google Search Console', value: c.googleVerification ?? '', maxLength: 300 });
  const [backupPost, backupRow] = check('If vidIQ cannot post, post through Windsor.ai instead (Instagram, YouTube)', c.backupPost);
  const backupNote = el('p', { className: 'muted small' }, c.windsorServer ? (c.backupPost ? `Backup poster is ready (Windsor.ai: ${Object.keys(c.windsorAccounts ?? {}).map(p => p === 'INSTAGRAM' ? 'Instagram' : 'YouTube').join(', ') || 'no accounts'}).` : 'Windsor.ai found. Tick the box above to use it.') : 'Backup poster not set up. Connect Windsor.ai in Claude, then tap Test backup.');
  const testBackup = el('button', { onclick: async () => { backupNote.textContent = 'Looking for Windsor.ai… (about a minute)'; const r = await post('/api/backup/test'); backupNote.textContent = r ? r.note : 'Windsor.ai was not found. See the steps in README.'; if (r) backupPost.checked = !!(r.instagram || r.youtube); } }, 'Test backup');
  show({ type: 'settings' }, el('h2', {}, 'Settings'),
    field('Mission (what the whole city is for)', mission),
    field('What exists already', business), field('Monthly goal', goal),
    field('A workday lasts', hours),
    field('During a workday, start a shift', gap),
    field('Agent runs per day (each shift uses about 5, each video 1)', runs),
    postRow, pubRow, pinRow, awakeRow, backupRow, el('div', { className: 'row' }, el('span', { className: 'grow' }, backupNote), testBackup),
    field('Between workdays, autopilot shifts (while the app is open)', every),
    field('Also run a shift every day at (empty = off)', at),
    field('Publish sites to this GitHub repo (owner/name)', repo),
    field('GitHub token for publishing', ghToken),
    field('OpenRouter key (pick OpenRouter in the top bar to stop using Claude)', orKey),
    el('p', { className: 'muted small' }, S.openrouterReady ? `Saved. ${c.aiProvider === 'openrouter' ? 'The team uses OpenRouter now.' : 'Switch AI to OpenRouter in the top bar to use it.'} With free models nothing is charged.` : 'Get a key at openrouter.ai/keys and add a few dollars of credit at openrouter.ai/credits.'),
    orFreeRow,
    field('OpenRouter model for quick work (optional, e.g. deepseek/deepseek-chat)', orFast),
    field('OpenRouter model for building pages and products (optional)', orSmart),
    field('Stripe key for selling (products go on sale by themselves)', stripe),
    el('p', { className: 'muted small' }, S.sellReady ? 'Checkout is set up. New products go on sale by themselves.' : 'Not set up: finished products wait until a Stripe key is added (see README).'),
    field('Google Search Console verification (optional)', gsc),
    el('p', { className: 'muted small' }, S.publishReady ? (c.autoPublish ? 'Publishing is set up. New sites go live by themselves.' : 'Publishing is set up. Each new site asks you once before it goes public.') : 'Paste a GitHub token above (see README). It is saved only on this computer. Until then, Publish cards are red.'),
    el('div', { className: 'row' }, el('p', { className: 'muted small grow' }, `Agent runs today: ${S.runsToday} of ${c.maxRunsPerDay}. Each run uses your Claude plan. The count resets at midnight. A workday that runs out waits for midnight, then carries on.`),
      el('button', { onclick: async () => { if (await post('/api/runs/reset')) { toast('Runs reset. The team carries on.'); $('dialog').close(); } } }, "Reset today's runs")),
    el('button', { className: 'primary big', onclick: async () => {
      if (await post('/api/settings', { mission: mission.value, business: business.value, monthlyGoal: goal.value, autoShiftEveryHours: Number(every.value), workdayHours: Number(hours.value), shiftGapMinutes: Number(gap.value), maxRunsPerDay: Number(runs.value), autoPost: autoPost.checked, autoPublish: autoPublish.checked, backupPost: backupPost.checked, autoPin: autoPin.checked, keepAwake: keepAwake.checked, googleVerification: gsc.value, openrouterFree: orFree.checked, openrouterFast: orFast.value, openrouterSmart: orSmart.value, ...(orKey.value.trim() ? { openrouterKey: orKey.value.trim() } : {}), dailyShiftAt: at.value, publishRepo: repo.value.trim(), ...(ghToken.value.trim() ? { githubToken: ghToken.value.trim() } : {}), ...(stripe.value.trim() ? { stripeKey: stripe.value.trim() } : {}) })) { $('dialog').close(); toast('Saved'); }
    } }, 'Save'));
}

function showSale() {
  const amount = el('input', { type: 'number', step: '0.01', placeholder: '12.00' });
  const label = el('input', { placeholder: 'What was it? (optional)', maxLength: 80 });
  const result = el('input', { placeholder: 'Video 2: 340 views, 6 link taps', maxLength: 300 });
  show({ type: 'sale' }, el('h2', {}, 'Log a sale'), el('p', { className: 'muted small' }, 'Only what you enter here (and Gumroad, if connected) counts toward the goal. A negative number corrects a mistake.'),
    field('Amount', amount), field('Label', label),
    el('p', {}, el('button', { className: 'primary', onclick: async () => {
      if (await post('/api/revenue', { amount: amount.value, label: label.value })) { $('dialog').close(); toast('Logged'); }
    } }, 'Add')),
    field('Or note a result (views, clicks, comments)', result),
    el('p', {}, el('button', { onclick: async () => {
      if (await post('/api/result', { text: result.value })) { $('dialog').close(); toast('The team will see this'); }
    } }, 'Save result')));
}

let P = null;
const day = t => new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const names = () => P.accounts.map(a => `${a.name} (${a.platform === 'YOUTUBE' ? 'YouTube' : 'Instagram'})`).join(' and ');

function renderPosts() {
  const list = $('postList');
  if (!list || !P) return;
  $('making').textContent = P.studio.making ? `Making: ${P.studio.making}` : P.studio.error ? `Last video failed: ${P.studio.error}` : '';
  $('postTo').textContent = P.accounts.length ? `Posts go to ${names()}. YouTube videos are public.` : 'Press Check status to find your accounts.';
  $('postBtn').disabled = P.busy || !P.accounts.length || !P.videos.length;
  $('checkBtn').disabled = P.busy;
  $('checkBtn').textContent = P.busy ? 'Working…' : 'Check status';
  list.replaceChildren(...(P.posts.length ? P.posts.map(p => el('div', { className: 'card' },
    el('div', { className: 'row' }, el('b', {}, p.title), el('span', { className: 'chip' }, p.state)),
    el('p', { className: 'muted' }, `${day(p.at)} · ${p.video}`),
    p.note && el('p', {}, p.note),
    ...p.results.map(r => el('p', { className: 'muted' }, `${r.platform === 'YOUTUBE' ? 'YouTube' : 'Instagram'}: ${r.reason || r.status} `,
      r.url && el('a', { href: r.url, target: '_blank', rel: 'noopener noreferrer' }, 'open'))))) : [el('p', { className: 'muted' }, 'No posts yet.')]));
}

async function loadPosts() {
  P = await (await fetch('/api/posts')).json();
  const select = $('videoPick');
  if (select) for (const v of P.videos) if (![...select.options].some(o => o.value === v)) select.append(el('option', { value: v }, P.meta[v]?.title ?? v));
  renderPosts();
}

async function showPosts() {
  await loadPosts();
  const video = el('select', { id: 'videoPick' }, ...P.videos.map(v => el('option', { value: v }, P.meta[v]?.title ?? v)));
  const title = el('input', { maxLength: 100, placeholder: 'Missed a day? Carry on' });
  const caption = el('textarea', { rows: 3, maxLength: 2000, placeholder: 'Caption and hashtags. Used on Instagram and as the YouTube description.' });
  const at = el('input', { type: 'datetime-local' });
  const confirmBox = el('div', {});
  const preview = el('video', { controls: true, preload: 'metadata', style: 'max-height:300px;max-width:100%;display:block;margin:8px auto 0' });
  // A video made by the city brings its own title and caption. The suggested time is the next free 6 PM.
  const pick = () => {
    preview.src = video.value ? `/videos/${encodeURIComponent(video.value)}` : '';
    title.value = P.meta[video.value]?.title ?? '';
    caption.value = P.meta[video.value]?.caption ?? '';
    confirmBox.replaceChildren();
  };
  const slot = new Date();
  slot.setHours(18, 0, 0, 0);
  const taken = new Set(P.posts.filter(p => p.state !== 'problem').map(p => new Date(p.at).toDateString()));
  while (slot - Date.now() < 15 * 60000 || taken.has(slot.toDateString())) slot.setDate(slot.getDate() + 1);
  at.value = new Date(slot - slot.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  video.addEventListener('change', pick);
  const fresh = [...P.videos].reverse().find(v => P.meta[v] && !P.posts.some(p => p.video === v && p.state !== 'problem'));
  if (fresh) video.value = fresh;
  const scripts = S.items.filter(i => i.status === 'approved' && !/^<!doctype html/i.test(i.body)).reverse();
  const script = el('select', {}, ...scripts.map(i => el('option', { value: i.id }, `${agent(i.agentId).name}: ${i.title}`)));
  const makeBtn = el('button', { disabled: !scripts.length, onclick: async () => { if (await post('/api/video', { id: script.value })) { toast('Making the video. This takes a few minutes.'); loadPosts(); } } }, 'Make video');
  const ask = el('button', { className: 'primary', id: 'postBtn', onclick: () => {
    const time = new Date(at.value);
    if (!title.value.trim() || !caption.value.trim() || !at.value) return toast('Fill in the title, caption and time');
    // What is shown here is exactly what gets sent, even if the form changes afterwards.
    const draft = { video: video.value, title: title.value.trim(), caption: caption.value.trim(), at: time.toISOString(), confirmed: true };
    confirmBox.replaceChildren(el('div', { className: 'card' },
      el('p', {}, `Post ${draft.video} publicly to ${names()} on ${day(draft.at)}?`),
      el('pre', {}, `${draft.title}\n\n${draft.caption}`),
      el('div', { className: 'row' },
        el('button', { className: 'primary', onclick: async () => { confirmBox.replaceChildren(); if (await post('/api/posts/schedule', draft)) { toast('Sending to vidIQ. This takes a minute.'); loadPosts(); } } }, 'Yes, schedule it'),
        el('button', { onclick: () => confirmBox.replaceChildren() }, 'Cancel'))));
  } }, 'Schedule');
  const check = el('button', { id: 'checkBtn', onclick: async () => { check.disabled = true; await post('/api/posts/refresh'); loadPosts(); } }, 'Check status');
  show({ type: 'posts' }, el('h2', {}, 'Posts'), el('p', { className: 'muted', id: 'postTo' }),
    field('Make a video from an approved draft', script), el('p', {}, makeBtn), el('p', { className: 'muted', id: 'making' }),
    field('Video', video), preview, field('YouTube title', title), field('Caption', caption), field('When', at),
    el('div', { className: 'row', style: 'margin-top:10px' }, ask, check), confirmBox,
    el('h3', {}, 'Scheduled and posted'), el('div', { id: 'postList' }));
  pick();
  renderPosts();
}

$('postsBtn').addEventListener('click', () => S && showPosts());
$('dialog').addEventListener('close', () => { if (!minimized) open = null; });

// Window buttons, like on a Mac: red closes, yellow tucks it away into the top bar, green makes it big.
const panel = $('panel'), dialog = $('dialog');
$('panelClose').addEventListener('click', () => { panel.hidden = true; $('restorePanel').hidden = false; });
$('panelMin').addEventListener('click', () => { panel.classList.toggle('mini'); panel.classList.remove('max'); });
$('panelMax').addEventListener('click', () => { panel.classList.toggle('max'); panel.classList.remove('mini'); });
$('restorePanel').addEventListener('click', () => { panel.hidden = false; panel.classList.remove('mini'); $('restorePanel').hidden = true; });
$('dialogClose').addEventListener('click', () => dialog.close());
$('dialogMin').addEventListener('click', () => {
  minimized = true;
  dialog.close();
  const r = $('restoreDialog');
  r.textContent = `↑ ${dialog.querySelector('h2')?.textContent ?? 'Window'}`;
  r.hidden = false;
});
$('dialogMax').addEventListener('click', () => dialog.classList.toggle('max'));
$('restoreDialog').addEventListener('click', () => { minimized = false; $('restoreDialog').hidden = true; dialog.showModal(); if (S) render(); });

// Links open in their own window, so Agent City stays on screen.
document.addEventListener('click', e => {
  const a = e.target.closest?.('a[href]');
  if (!a || e.ctrlKey || e.metaKey || e.shiftKey) return;
  e.preventDefault();
  window.open(a.href, '_blank', 'popup,width=1200,height=860,noopener');
});
$('settingsBtn').addEventListener('click', () => S && showSettings());

let loading = false, again = false;
async function refresh() {
  if (loading) { again = true; return; }
  loading = true;
  try {
    S = await (await fetch('/api/state')).json();
    if (!city) {
      try {
        const { createCity } = await import('/city.js');
        city = createCity($('city'), $('labels'), S.config.agents, showAgent);
      } catch (e) {
        city = { update() {} };
        toast('3D view is not available here. Everything else still works.');
        console.error(e);
      }
    }
    render();
  } catch (e) { console.error(e); toast('Lost connection to Agent City'); }
  loading = false;
  if (again) { again = false; refresh(); }
}

new EventSource('/api/stream').onmessage = refresh;
setInterval(() => { if (!S) return; if (!open && tab === 'overview') render(); else if (open?.type === 'agent') renderAgent(); }, 30000);
refresh();
