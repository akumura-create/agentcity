// Decides which drafts the owner must see. Everything else is approved by autopilot.
// Approving only ever saves a file, so the gate is about what a draft asks the owner to do next:
// spend money, go public, contact people, or deal with accounts and the law.
const RULES = [
  [/\b(buy|bought|purchase|pay for|paid (ads?|promotion)|ad (budget|spend)|spend \$?\d|\$\d[\d,.]*\s*(budget|to start|upfront|up front)|inventory|stock up|subscribe to|subscription|credit card|deposit|loan|invest)/i, 'spends money'],
  [/\b(publish(ed)? (it|this|now)|post (it|this|now)|go live|launch (it )?publicly|send (the |an |this )?(email|dm|message)s?|cold (email|dm|outreach)|outreach to|contact (customers|buyers|people))/i, 'goes public or contacts people'],
  [/\b(sign up for|create an? (new )?account|open an? account|register (a|an|the) |business licen[cs]e|llc|trademark|copyright claim|terms of service|lawyer|legal|tax(es)?\b|contract|refund policy|chargeback|personal (data|information))/i, 'accounts or legal'],
];

const SERIOUS = /\$|\b(money|pay|paid|spend|cost|card|bank|login|log in|password|account|sign ?up|publish|public|post|email|contact|legal|law|tax|licen[cs]e|contract)/i;

export function riskOf({ title = '', summary = '', needsOwner = '' } = {}) {
  const declared = String(needsOwner ?? '').trim();
  // A declared need only counts when it is about money, going public, accounts or the law.
  // "Review the draft" or "owner confirms" is not a reason to stop the team.
  if (declared && !/^(no|none|false|n\/a|-)\.?$/i.test(declared)
    && (SERIOUS.test(declared) || RULES.some(([re]) => re.test(declared)))) return declared.slice(0, 160);
  const text = `${title}\n${summary}`;
  for (const [re, why] of RULES) if (re.test(text)) return `Looks like it ${why}`;
  return '';
}
