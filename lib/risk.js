// Decides which drafts the owner must see. Everything else is approved by autopilot.
// Approving only ever saves a file, so the gate is about what a draft asks the owner to do next:
// spend money, go public, contact people, or deal with accounts and the law.
// When the owner has chosen automatic posting and publishing, "goes public" alone is not a reason to stop:
// the city posts and publishes by itself. Money, contacting people, accounts and the law always stop.
const MONEY = [/\b(buy|bought|purchase|pay for|paid (ads?|promotion)|ad (budget|spend)|spend \$?\d|\$\d[\d,.]*\s*(budget|to start|upfront|up front)|inventory|stock up|subscribe to|subscription|credit card|deposit|loan|invest)/i, 'spends money'];
const PUBLIC = [/\b(publish(ed)? (it|this|now)|post (it|this|now)|go live|launch (it )?publicly)/i, 'goes public'];
const CONTACT = [/\b(send (the |an |this )?(email|dm|message)s?|cold (email|dm|outreach)|outreach to|contact (customers|buyers|people|businesses|shops))/i, 'contacts people'];
const LEGAL = [/\b(sign up for|create an? (new )?account|open an? account|register (a|an|the) |business licen[cs]e|llc|trademark|copyright claim|terms of service|lawyer|legal|tax(es)?\b|contract|refund policy|chargeback|personal (data|information))/i, 'accounts or legal'];

const SERIOUS = /\$|\b(money|pay|paid|spend|cost|card|bank|login|log in|password|account|sign ?up|email|contact|legal|law|tax|licen[cs]e|contract)/i;
const GOING_PUBLIC = /\b(publish\w*|public\w*|post\w*|go(es)? live|queue\w*|upload\w*)\b/i;

export function riskOf({ title = '', summary = '', needsOwner = '', publicOk = false } = {}) {
  const declared = String(needsOwner ?? '').trim();
  // A declared need only counts when it is about money, going public, accounts or the law.
  // "Review the draft" or "owner confirms" is not a reason to stop the team.
  if (declared && !/^(no|none|false|n\/a|-)\.?$/i.test(declared)) {
    if (SERIOUS.test(declared) || [MONEY, CONTACT, LEGAL].some(([re]) => re.test(declared))) return declared.slice(0, 160);
    if (!publicOk && (GOING_PUBLIC.test(declared) || PUBLIC[0].test(declared))) return declared.slice(0, 160);
  }
  const text = `${title}\n${summary}`;
  for (const [re, why] of publicOk ? [MONEY, CONTACT, LEGAL] : [MONEY, PUBLIC, CONTACT, LEGAL]) if (re.test(text)) return `Looks like it ${why}`;
  return '';
}

// Steps the city does by itself: checking, approving, pasting links, testing pages, logging results.
// A card whose steps are only these never needs the owner.
const CITY_CAN = /\b(approve|confirm|check|review|verify|test|open (the|your) (live|finished|pdf|site|page)|replace \[|paste (the|your) (link|url|address)|copy the (listing |site )?(url|link|address)|log the|turn on airplane|reopen|save images|screenshot|render|queue|re-?read|compare)/i;
const HANDS = /\b(password|log ?in|sign in|pay|card|bank|tax|legal|lawyer|id\b|identity|verify your identity|2fa|code)|gumroad\.com\/products\/new|create (a|the) (listing|product) on/i;
export function onlyCityWork(steps = []) {
  const list = steps.map(s => typeof s === 'string' ? s : s?.text ?? '').filter(Boolean);
  return list.length > 0 && list.every(t => CITY_CAN.test(t) && !HANDS.test(t));
}
