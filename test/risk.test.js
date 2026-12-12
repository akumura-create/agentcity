import test from 'node:test';
import assert from 'node:assert/strict';
import { riskOf, onlyCityWork } from '../lib/risk.js';

test('risky drafts are caught, plain drafts are not', () => {
  assert.equal(riskOf({ title: 'Three hooks for Fresh Start videos', summary: 'scripts' }), '');
  assert.equal(riskOf({ title: 'Research: what sells on Etsy', needsOwner: 'none' }), '');
  assert.match(riskOf({ title: 'Buy 10 lamps to flip' }), /money/);
  assert.match(riskOf({ title: 'Ad budget plan', summary: 'Spend $50 on TikTok ads' }), /money/);
  assert.match(riskOf({ title: 'Cold email 30 cafes' }), /contacts people/);
  assert.match(riskOf({ title: 'Open an account on eBay' }), /legal/);
  assert.equal(riskOf({ title: 'x', needsOwner: 'Needs your Shopify login' }), 'Needs your Shopify login');
  assert.equal(riskOf({ title: 'x', needsOwner: 'Owner reviews the draft and confirms' }), '');
});

test('with fully automatic posting, "goes public" alone does not stop the team', () => {
  const card = 'Posting this is public: check the offline behaviour, add the app link, and approve it before it is queued.';
  assert.ok(riskOf({ title: 'x', needsOwner: card }));
  assert.equal(riskOf({ title: 'x', needsOwner: card, publicOk: true }), '');
  assert.equal(riskOf({ title: 'x', needsOwner: 'Check the script against the finished PDF, supply its page images, and approve before it is posted publicly.', publicOk: true }), '');
  assert.ok(riskOf({ title: 'x', needsOwner: 'Needs your Gumroad login to create the listing', publicOk: true }));
  assert.ok(riskOf({ title: 'Cold email 30 cafes', publicOk: true }));
  assert.ok(riskOf({ title: 'Spend $50 on TikTok ads', publicOk: true }));
});

test('cards whose steps the city can do itself are spotted', () => {
  assert.equal(onlyCityWork(['Open your live Fresh Start site on your phone.', 'Replace [APP LINK] in the caption with your live Fresh Start address.', 'Approve the draft so it can be made into a video.', 'After it is posted, log the video link as live.']), true);
  assert.equal(onlyCityWork(['Log in to Gumroad', 'Approve the listing']), false);
  assert.equal(onlyCityWork([]), false);
});
