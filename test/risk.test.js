import test from 'node:test';
import assert from 'node:assert/strict';
import { riskOf } from '../lib/risk.js';

test('risky drafts are caught, plain drafts are not', () => {
  assert.equal(riskOf({ title: 'Three hooks for Fresh Start videos', summary: 'scripts' }), '');
  assert.equal(riskOf({ title: 'Research: what sells on Etsy', needsOwner: 'none' }), '');
  assert.match(riskOf({ title: 'Buy 10 lamps to flip' }), /money/);
  assert.match(riskOf({ title: 'Ad budget plan', summary: 'Spend $50 on TikTok ads' }), /money/);
  assert.match(riskOf({ title: 'Cold email 30 cafes' }), /public/);
  assert.match(riskOf({ title: 'Open an account on eBay' }), /legal/);
  assert.equal(riskOf({ title: 'x', needsOwner: 'Needs your Shopify login' }), 'Needs your Shopify login');
  assert.equal(riskOf({ title: 'x', needsOwner: 'Owner reviews the draft and confirms' }), '');
});
