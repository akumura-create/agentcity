// All agent text is added with textContent, never as HTML.
const $ = id => document.getElementById(id);
let S = null, city = null, open = null;
const faces = new Map();
let portraitUrl = null;
function face(a) {
  if (!portraitUrl) return el('span', { className: 'dot', style: `background:${a.color};color:${a.color}` });
  if (!faces.has(a.id)) faces.set(a.id, portraitUrl(a.id, a.color));
  return el('img', { className: 'face', src: faces.get(a.id), alt: '', style: `--tone:${a.color}66` });
}

function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'style') n.style.cssText = v;
    else if (k in n) n[k] = v;
    else n.setAttribute(k, v);
  }
  n.append(...kids.filter(k => k !== null && k !== undefined && k !== false));
  return n;
}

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

const agent = id => S.config.agents.find(a => a.id === id) ?? { name: id, role: '', color: '#888' };
const pending = () => S.items.filter(i => i.status === 'waiting' || i.status === 'held').reverse();
const money = n => `${S.config.currency}${Number(n).toLocaleString()}`;
const when = t => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

function itemCard(i) {
  const a = agent(i.agentId);
  const note = el('input', { placeholder: 'Note (needed for Redo)', ariaLabel: 'Note for the agent', maxLength: 400, id: `note-${i.id}` });
  const act = decision => async () => {
    const r = await post('/api/decide', { id: i.id, decision, note: note.value });
    if (r && decision === 'approve') toast('Approved and saved to the outbox folder');
  };
  return el('div', { className: 'item' },
    el('div', { className: 'row' }, el('span', { className: 'dot', style: `background:${a.color}` }),
      el('span', { className: 'muted' }, `${a.name} · ${when(i.createdAt)}`), i.status === 'held' && el('span', { className: 'tag' }, 'Held')),
    el('button', { className: 'title', onclick: () => showItem(i.id) }, i.title),
    el('p', { className: 'muted' }, i.summary),
    note,
    el('div', { className: 'row', style: 'margin-top:6px' },
      el('button', { className: 'primary', onclick: act('approve') }, 'Approve'),
      i.status === 'waiting' && el('button', { onclick: act('hold') }, 'Hold'),
      el('button', { onclick: act('redo') }, 'Redo'),
      el('button', { onclick: act('reject') }, 'Reject')));
}

function render() {
  $('demoTag').hidden = !S.demo;
  const pct = Math.min(100, Math.max(0, S.revenue / S.config.monthlyGoal * 100));
  $('goalText').textContent = `${money(S.revenue)} of ${money(S.config.monthlyGoal)} this month · ${Math.round(pct)}%`;
  $('goalBar').style.width = `${pct}%`;
  $('shiftBtn').disabled = !!S.shift;
  $('shiftBtn').textContent = S.shift ? (S.shift.phase === 'meeting' ? 'In standup…' : 'Working…') : 'Run shift';

  $('team').replaceChildren(...S.config.agents.map(a => {
    const st = S.status[a.id];
    const line = st && st.state !== 'idle' ? (st.state === 'error' ? `Problem: ${st.task}` : st.task) : a.role;
    return el('button', { title: line, onclick: () => showAgent(a.id) }, face(a),
      el('span', { className: 'who' }, el('b', {}, a.name), el('small', {}, line)));
  }));

  // Keep half-typed notes and the cursor when the list redraws.
  const typed = new Map([...$('items').querySelectorAll('input')].map(n => [n.id, n.value]));
  const focused = document.activeElement?.id;
  const list = pending();
  $('count').textContent = list.length;
  $('items').replaceChildren(...(list.length ? list.map(itemCard) : [el('p', { className: 'muted' }, 'Nothing waiting. Press Run shift to put the team to work.')]));
  for (const [id, v] of typed) if ($(id)) $(id).value = v;
  if (focused?.startsWith('note-')) $(focused)?.focus();

  const last = S.events.at(-1);
  $('ticker').textContent = last ? `${when(last.at)}  ${agent(last.agentId).name}: ${last.text}` : 'The city is quiet.';

  const waiting = {};
  for (const i of list) waiting[i.agentId] = (waiting[i.agentId] ?? 0) + 1;
  city?.update(S.status, waiting);
  if (open?.type === 'agent') renderChat();
  if (open?.type === 'posts') loadPosts();
}

function show(kind, ...nodes) {
  open = kind;
  $('dialogBody').replaceChildren(...nodes.filter(Boolean));
  if (!$('dialog').open) $('dialog').showModal();
}

function showItem(id) {
  const i = S.items.find(x => x.id === id);
  if (!i) return;
  show({ type: 'item' }, el('h2', {}, i.title), el('p', { className: 'muted' }, `${agent(i.agentId).name} · task: ${i.task}`),
    el('pre', {}, i.body),
    el('button', { onclick: () => navigator.clipboard.writeText(i.body).then(() => toast('Copied')) }, 'Copy text'));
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
  const input = el('input', { placeholder: `Ask ${a.name} something…`, maxLength: 2000, ariaLabel: 'Message' });
  const send = el('button', { className: 'primary' }, 'Send');
  const form = el('form', { className: 'row', style: 'flex-wrap:nowrap;margin-top:8px', onsubmit: async e => {
    e.preventDefault();
    const message = input.value.trim();
    if (!message || send.disabled) return;
    send.disabled = true;
    input.value = '';
    if (!await post('/api/chat', { agentId: id, message })) input.value = message;
    send.disabled = false;
  } }, input, send);
  const done = S.items.filter(i => i.agentId === id).slice(-5).reverse();
  show({ type: 'agent', id },
    el('h2', {}, `${a.name} · ${a.role}`),
    el('p', { className: 'muted' }, a.tools?.length ? 'Can search the web. Cannot touch files or accounts.' : 'Writes drafts only. No web, files or accounts.'),
    el('h3', {}, 'Recent work'),
    ...(done.length ? done.map(i => el('p', {}, el('button', { onclick: () => showItem(i.id) }, i.title), ' ', el('span', { className: 'tag' }, i.status))) : [el('p', { className: 'muted' }, 'Nothing yet.')]),
    el('h3', {}, 'Talk'), el('div', { className: 'chat', id: 'chatLog' }), form);
  renderChat();
}

function showBrief() {
  const b = S.brief;
  const stat = (n, label) => el('div', {}, el('b', {}, String(n)), el('span', { className: 'muted' }, label));
  const approved = S.items.filter(i => i.status === 'approved').length;
  show({ type: 'brief' },
    el('h2', {}, 'Morning brief'),
    el('p', { className: 'muted' }, b ? `${b.day} · compiled by ${S.config.agents[0].name}` : 'No shift has run yet.'),
    b && el('p', {}, b.headline),
    el('div', { className: 'stats' }, stat(money(S.revenue), 'logged this month'), stat(pending().length, 'waiting on you'), stat(approved, 'recently approved')),
    b && el('h3', {}, 'While you were away'),
    ...(b ? b.happened.map(e => el('p', {}, `${when(e.at)}  ${agent(e.agentId).name}: ${e.text}`)) : []),
    b && el('h3', {}, 'Suggestions'),
    ...(b ? b.improvements.map(s => el('p', {}, `• ${s}`)) : []));
}

const field = (label, input) => el('label', {}, el('h3', {}, label), input);

function showSettings() {
  const c = S.config;
  const business = el('textarea', { rows: 3, value: c.business, maxLength: 600 });
  const goal = el('input', { type: 'number', min: 1, value: c.monthlyGoal });
  const at = el('input', { type: 'time', value: c.dailyShiftAt });
  show({ type: 'settings' }, el('h2', {}, 'Settings'),
    field('What is the business?', business), field('Monthly goal', goal),
    field('Run a shift every day at (empty = off, app must be open)', at),
    el('p', { className: 'muted' }, `Agent runs today: ${S.runsToday} of ${c.maxRunsPerDay}. Each run uses your Claude plan.`),
    el('button', { className: 'primary', onclick: async () => {
      if (await post('/api/settings', { business: business.value, monthlyGoal: goal.value, dailyShiftAt: at.value })) { $('dialog').close(); toast('Saved'); }
    } }, 'Save'));
}

function showSale() {
  const amount = el('input', { type: 'number', step: '0.01', placeholder: '12.00' });
  const label = el('input', { placeholder: 'What was it? (optional)', maxLength: 80 });
  const result = el('input', { placeholder: 'Video 2: 340 views, 6 link taps', maxLength: 300 });
  show({ type: 'sale' }, el('h2', {}, 'Log a sale'), el('p', { className: 'muted' }, 'Only what you enter here counts toward the goal. A negative number corrects a mistake.'),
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
  list.replaceChildren(...(P.posts.length ? P.posts.map(p => el('div', { className: 'item' },
    el('div', { className: 'row' }, el('b', {}, p.title), el('span', { className: 'tag' }, p.state)),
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
    confirmBox.replaceChildren(el('div', { className: 'item' },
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
$('dialog').addEventListener('close', () => { open = null; });
$('shiftBtn').addEventListener('click', () => post('/api/shift'));
$('briefBtn').addEventListener('click', () => S && showBrief());
$('settingsBtn').addEventListener('click', () => S && showSettings());
$('goal').addEventListener('click', () => S && showSale());

let loading = false, again = false;
async function refresh() {
  if (loading) { again = true; return; }
  loading = true;
  try {
    S = await (await fetch('/api/state')).json();
    if (!city) {
      try {
        ({ portraitUrl } = await import('/textures.js'));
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
refresh();
