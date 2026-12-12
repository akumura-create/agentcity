// One small line icon per agent, drawn as SVG so it stays sharp everywhere.
const PATHS = {
  crown: 'M3 19h18M4 16.5 5.5 7l4.5 4.5L12 5l2 6.5L18.5 7 20 16.5z',
  spark: 'M12 2.5l2.3 6.2 6.2 2.3-6.2 2.3L12 19.5l-2.3-6.2-6.2-2.3 6.2-2.3zM19 17l.8 2.2L22 20l-2.2.8L19 23l-.8-2.2L16 20l2.2-.8z',
  hammer: 'M14.5 3.5l6 6-2.5 2.5-6-6zM12 6l-9 9 3 3 9-9M2.5 21.5l3-3',
  search: 'M10.5 4a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13zM15.5 15.5 21 21',
  film: 'M3.5 8.5h17v11h-17zM3.5 8.5l2.5-4h14.5l-2.5 4M10 4.5l-2.5 4M16 4.5l-2.5 4M10.5 12v5l4-2.5z',
  tag: 'M3 12.5V4h8.5L21 13.5 13.5 21zM7.5 7.5h.01',
  megaphone: 'M3 10v4h3.5L14 18.5v-13L6.5 10zM17.5 9a4 4 0 0 1 0 6M20 6.5a7.5 7.5 0 0 1 0 11',
  chart: 'M3 21h18M6 17v-5M11 17V7M16 17v-8M20 17V4',
  bolt: 'M13 2 4 14h7l-1 8 9-12h-7z',
  brush: 'M18.5 3.5a2.1 2.1 0 0 1 3 3L12 16l-3-3zM9 13c-2.5 0-4 1.6-4 3.8 0 1.4-.8 2.4-2.5 2.7 1.3 1.3 3 2 4.8 2 2.9 0 4.7-2 4.7-4.5'
};
const BY_ID = { atlas: 'crown', nova: 'spark', forge: 'hammer', scout: 'search', quill: 'film', maple: 'tag', echo: 'megaphone', ledger: 'chart', hana: 'brush' };
const BY_ROLE = [[/manag|lead|boss/i, 'crown'], [/venture|idea|strateg/i, 'spark'], [/build|dev|engineer/i, 'hammer'], [/research|scout/i, 'search'], [/video|script/i, 'film'], [/listing|product|shop|store/i, 'tag'], [/social|post|market/i, 'megaphone'], [/analy|financ|ledger/i, 'chart'], [/art|design/i, 'brush']];

export function iconName(a) {
  return BY_ID[a.id] ?? BY_ROLE.find(([re]) => re.test(a.role ?? ''))?.[1] ?? 'bolt';
}

export function icon(a, size = 18) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor', 'stroke-width': 2.2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) svg.setAttribute(k, v);
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', PATHS[iconName(a)]);
  svg.append(p);
  return svg;
}
