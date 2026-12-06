import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { adLimits, claimProposal, committedThisMonth, groupProposals, listProposals, minorUnits, parseAdApproval, readProposal, writeLimits, writeProposal } from '../lib/ads.mjs';
import { adsReadiness, adsSettings, createAdsApi, targetingFor } from '../lib/ads-api.mjs';
import { approveProposal, pauseCampaign, refreshCampaigns, rejectProposal } from '../lib/ads-run.mjs';

const NOW = Date.UTC(2026, 11, 6, 10);
const LIMITS = { currency: 'LKR', dailyCap: 1500, monthlyCap: 20000 };
const POST = '20261201-0123456789';

function form(values = {}) {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, String(value));
  return data;
}

function tempContent() {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'zq-ads-'));
  for (const name of ['posts', 'media', 'ads']) mkdirSync(path.join(dir, name));
  writeFileSync(path.join(dir, 'media', `${POST}.png`), Buffer.from([1, 2, 3, 4]));
  writeFileSync(
    path.join(dir, 'posts', `${POST}.json`),
    JSON.stringify({
      v: 1,
      id: POST,
      status: 'published',
      createdAt: 1,
      updatedAt: 1,
      platforms: ['facebook', 'instagram'],
      caption: 'Billing in 3 clicks.',
      captions: {},
      media: { file: `${POST}.png`, kind: 'image', mimeType: 'image/png', bytes: 4 },
      results: { facebook: { status: 'published', id: '555_777' }, instagram: { status: 'published', id: '999000' } },
    }),
  );
  return dir;
}

let counter = 0;
function proposal(dir, overrides = {}) {
  counter += 1;
  const value = {
    v: 1,
    id: `ad-20261206-${String(counter).padStart(10, '0')}`,
    status: 'pending',
    kind: 'boost',
    createdAt: NOW + counter,
    updatedAt: NOW + counter,
    name: 'Boost billing post',
    rationale: 'Top post this week.',
    postId: POST,
    platform: 'facebook',
    audience: { countries: ['LK'], ageMin: 21, ageMax: 55, genders: 'all' },
    budget: { currency: 'LKR', daily: 1000, days: 5, total: 5000 },
    ...overrides,
  };
  writeProposal(dir, value);
  return value;
}

const SETTINGS = { token: 'ads-token', account: '123456', pageId: '555', igUserId: '888', whatsappNumber: '94771234567', version: 'v25.0' };

/** A fake Graph API: records every call and answers by path. */
function fakeGraph({ currency = 'LKR', failOn } = {}) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const pathName = url.replace('https://graph.facebook.com/v25.0/', '');
    const body = init.body instanceof URLSearchParams ? Object.fromEntries(init.body) : init.body instanceof FormData ? 'form-data' : undefined;
    calls.push({ method: init.method, path: pathName, body, auth: init.headers?.Authorization });
    const json = (data, ok = true) => ({ ok, status: ok ? 200 : 400, json: async () => data });
    if (failOn && pathName.startsWith(failOn)) return json({ error: { message: 'Invalid parameter', error_user_msg: 'The post cannot be promoted.' } }, false);
    if (init.method === 'GET' && pathName.startsWith('act_123456?')) return json({ name: 'Zyqentra', currency, account_status: 1 });
    if (pathName === 'act_123456/campaigns') return json({ id: '1001' });
    if (pathName === 'act_123456/adsets') return json({ id: '2002' });
    if (pathName === 'act_123456/adimages') return json({ images: { 'x.png': { hash: 'abc123' } } });
    if (pathName === 'act_123456/adcreatives') return json({ id: '3003' });
    if (pathName === 'act_123456/ads') return json({ id: '4004' });
    if (pathName.startsWith('1001/insights')) return json({ data: [{ spend: '1200.50', reach: '3400', impressions: '5000', clicks: '90' }] });
    if (pathName === '1001') return json({ success: true });
    return json({ error: { message: `unexpected ${pathName}` } }, false);
  };
  return { calls, api: createAdsApi({ settings: SETTINGS, fetchImpl }) };
}

test('caps come from the console environment, with placeholders until set', () => {
  assert.deepEqual(adLimits({}), { currency: 'LKR', dailyCap: 1500, monthlyCap: 20000 });
  assert.deepEqual(adLimits({ ZYQENTRA_ADS_CURRENCY: 'usd', ZYQENTRA_ADS_DAILY_CAP: '5', ZYQENTRA_ADS_MONTHLY_CAP: '60' }), { currency: 'USD', dailyCap: 5, monthlyCap: 60 });
  assert.deepEqual(adLimits({ ZYQENTRA_ADS_DAILY_CAP: '-1', ZYQENTRA_ADS_MONTHLY_CAP: 'lots' }), { currency: 'LKR', dailyCap: 1500, monthlyCap: 20000 });
  assert.throws(() => adLimits({ ZYQENTRA_ADS_CURRENCY: 'JPY' }), /not supported/);
  const dir = tempContent();
  writeLimits(dir, LIMITS);
  assert.deepEqual(JSON.parse(readFileSync(path.join(dir, 'ads', 'limits.json'), 'utf8')), LIMITS);
  assert.equal(minorUnits(5000), 500000);
  assert.equal(minorUnits(12.345), 1235);
});

test('approval is checked against the daily and monthly caps, whatever the proposal says', () => {
  const dir = tempContent();
  const item = proposal(dir);
  const check = (values, committed = 0) => parseAdApproval(item, form(values), { limits: LIMITS, committed });
  assert.deepEqual(check().budget, { currency: 'LKR', daily: 1000, days: 5, total: 5000 });
  assert.deepEqual(check({ daily: 500, days: 3 }).budget, { currency: 'LKR', daily: 500, days: 3, total: 1500 });
  assert.match(check({ daily: 1501 }).error, /over your cap of LKR 1500/);
  assert.match(check({ days: 31 }).error, /1 to 30 days/);
  assert.match(check({ daily: 0 }).error, /above zero/);
  assert.match(check({}, 16000).error, /only LKR 4000 is left/);
  // A proposal file edited to carry a huge budget is still refused.
  assert.match(parseAdApproval({ ...item, budget: { currency: 'LKR', daily: 99999, days: 30, total: 1 } }, form(), { limits: LIMITS, committed: 0 }).error, /over your cap/);
  assert.match(parseAdApproval({ ...item, budget: { ...item.budget, currency: 'USD' } }, form(), { limits: LIMITS, committed: 0 }).error, /console is set to LKR/);
  assert.deepEqual(parseAdApproval({ ...item, kind: 'pause', budget: undefined }, form(), { limits: LIMITS, committed: 0 }), { budget: null });
});

test('only approved spend in the current month counts against the cap', () => {
  const base = { budget: { total: 4000 }, updatedAt: NOW };
  const proposals = [
    { id: 'a', status: 'active', approvedAt: NOW, ...base },
    { id: 'b', status: 'pending', ...base },
    { id: 'c', status: 'failed', ...base },
    { id: 'd', status: 'ended', approvedAt: Date.UTC(2026, 10, 3), ...base },
    { id: 'e', status: 'creating', approvedAt: NOW, ...base },
    { id: 'f', status: 'rejected', ...base },
  ];
  assert.equal(committedThisMonth(proposals, NOW), 8000);
  assert.equal(committedThisMonth(proposals, NOW, 'a'), 4000);
  const groups = groupProposals(proposals);
  assert.deepEqual([groups.review.length, groups.running.length, groups.history.length], [2, 2, 2]);
});

test('launching a boost creates a paused campaign with a lifetime budget and an end date, then switches it on', async () => {
  const dir = tempContent();
  const item = proposal(dir);
  const { api, calls } = fakeGraph();
  const result = await approveProposal({ dir, id: item.id, form: form({ daily: 800, days: 4 }), limits: LIMITS, api, now: () => NOW });
  assert.equal(result.ok, true, result.message);

  const saved = readProposal(dir, item.id);
  assert.equal(saved.status, 'active');
  assert.deepEqual(saved.budget, { currency: 'LKR', daily: 800, days: 4, total: 3200 });
  assert.deepEqual(saved.meta, { campaignId: '1001', adsetId: '2002', creativeId: '3003', adId: '4004', endsAt: new Date(NOW + 4 * 86_400_000 + 600_000).toISOString() });
  assert.equal(saved.approvedAt, NOW);

  assert.deepEqual(calls.map((call) => `${call.method} ${call.path.split('?')[0]}`), [
    'GET act_123456',
    'POST act_123456/campaigns',
    'POST act_123456/adsets',
    'POST act_123456/adcreatives',
    'POST act_123456/ads',
    'POST 1001',
  ]);
  assert.ok(calls.every((call) => call.auth === 'Bearer ads-token'));
  const [, campaign, adset, creative, ad, activate] = calls;
  assert.equal(campaign.body.status, 'PAUSED');
  assert.equal(campaign.body.objective, 'OUTCOME_ENGAGEMENT');
  assert.equal(campaign.body.special_ad_categories, '[]');
  assert.equal(adset.body.lifetime_budget, '320000');
  assert.equal('daily_budget' in adset.body, false);
  assert.equal(adset.body.end_time, saved.meta.endsAt);
  assert.equal(adset.body.optimization_goal, 'POST_ENGAGEMENT');
  assert.deepEqual(JSON.parse(adset.body.targeting), { geo_locations: { countries: ['LK'] }, age_min: 21, age_max: 55, targeting_automation: { advantage_audience: 0 } });
  assert.equal(creative.body.object_story_id, '555_777');
  assert.deepEqual(JSON.parse(ad.body.creative), { creative_id: '3003' });
  assert.deepEqual(activate.body, { status: 'ACTIVE' });
});

test('an Instagram boost uses the Instagram media, a chat ad uploads the image and opens WhatsApp', async () => {
  const dir = tempContent();
  const insta = proposal(dir, { platform: 'instagram' });
  const first = fakeGraph();
  assert.equal((await approveProposal({ dir, id: insta.id, form: form(), limits: LIMITS, api: first.api, now: () => NOW })).ok, true);
  const creative = first.calls.find((call) => call.path === 'act_123456/adcreatives').body;
  assert.equal(creative.source_instagram_media_id, '999000');
  assert.equal(creative.instagram_user_id, '888');
  assert.equal(creative.object_id, '555');

  const chat = proposal(dir, { kind: 'messages', destination: 'whatsapp', platform: undefined, headline: 'Chat with us', primaryText: 'Need a website?' });
  const second = fakeGraph();
  assert.equal((await approveProposal({ dir, id: chat.id, form: form(), limits: LIMITS, api: second.api, now: () => NOW })).ok, true);
  const adset = second.calls.find((call) => call.path === 'act_123456/adsets').body;
  assert.equal(adset.destination_type, 'WHATSAPP');
  assert.equal(adset.optimization_goal, 'CONVERSATIONS');
  assert.deepEqual(JSON.parse(adset.promoted_object), { page_id: '555', whatsapp_phone_number: '94771234567' });
  assert.ok(second.calls.some((call) => call.path === 'act_123456/adimages' && call.body === 'form-data'));
  const spec = JSON.parse(second.calls.find((call) => call.path === 'act_123456/adcreatives').body.object_story_spec);
  assert.deepEqual(spec, {
    page_id: '555',
    link_data: {
      image_hash: 'abc123',
      link: 'https://api.whatsapp.com/send',
      message: 'Need a website?',
      name: 'Chat with us',
      call_to_action: { type: 'WHATSAPP_MESSAGE', value: { app_destination: 'WHATSAPP' } },
    },
  });
});

test('a failed launch deletes the half-made campaign, frees the budget and can be retried', async () => {
  const dir = tempContent();
  const item = proposal(dir);
  const broken = fakeGraph({ failOn: 'act_123456/adcreatives' });
  const result = await approveProposal({ dir, id: item.id, form: form(), limits: LIMITS, api: broken.api, now: () => NOW });
  assert.equal(result.ok, false);
  assert.match(result.message, /cannot be promoted/);
  assert.deepEqual(broken.calls.at(-1), { method: 'DELETE', path: '1001', body: undefined, auth: 'Bearer ads-token' });
  assert.ok(!broken.calls.some((call) => call.method === 'POST' && call.path === '1001'));
  const saved = readProposal(dir, item.id);
  assert.equal(saved.status, 'failed');
  assert.equal('approvedAt' in saved, false);
  assert.equal(committedThisMonth(listProposals(dir), NOW), 0);
  assert.equal((await approveProposal({ dir, id: item.id, form: form(), limits: LIMITS, api: fakeGraph().api, now: () => NOW })).ok, true);
});

test('nothing launches over a cap, in the wrong currency, twice, or without a connection', async () => {
  const dir = tempContent();
  const big = proposal(dir, { budget: { currency: 'LKR', daily: 1500, days: 10, total: 15000 } });
  const second = proposal(dir, { budget: { currency: 'LKR', daily: 1500, days: 10, total: 15000 } });
  const graph = fakeGraph();
  assert.equal((await approveProposal({ dir, id: big.id, form: form(), limits: LIMITS, api: graph.api, now: () => NOW })).ok, true);
  const over = await approveProposal({ dir, id: second.id, form: form(), limits: LIMITS, api: graph.api, now: () => NOW });
  assert.match(over.message, /only LKR 5000 is left/);
  assert.equal(readProposal(dir, second.id).status, 'pending');
  assert.match((await approveProposal({ dir, id: big.id, form: form(), limits: LIMITS, api: graph.api, now: () => NOW })).message, /is active/);

  const usd = fakeGraph({ currency: 'USD' });
  const small = proposal(dir, { budget: { currency: 'LKR', daily: 100, days: 1, total: 100 } });
  assert.match((await approveProposal({ dir, id: small.id, form: form(), limits: LIMITS, api: usd.api, now: () => NOW })).message, /bills in USD/);
  assert.ok(!usd.calls.some((call) => call.method === 'POST'));
  assert.match((await approveProposal({ dir, id: small.id, form: form(), limits: LIMITS, api: null, now: () => NOW })).message, /not connected/);

  const held = claimProposal(dir, small.id, ['pending', 'failed'], NOW);
  assert.throws(() => claimProposal(dir, small.id, ['pending', 'failed'], NOW), /already being handled/);
  held.release();
  assert.throws(() => readProposal(dir, '../posts/x'), /Unknown proposal/);
});

test('pausing, rejecting and refreshing', async () => {
  const dir = tempContent();
  const running = proposal(dir);
  const graph = fakeGraph();
  await approveProposal({ dir, id: running.id, form: form(), limits: LIMITS, api: graph.api, now: () => NOW });

  assert.equal(await refreshCampaigns({ dir, api: graph.api, now: () => NOW + 3_600_000 }), 1);
  assert.deepEqual(readProposal(dir, running.id).results, { spend: 1200.5, reach: 3400, impressions: 5000, clicks: 90, at: NOW + 3_600_000 });

  const request = proposal(dir, { kind: 'pause', targetId: running.id, budget: undefined, audience: undefined, postId: undefined });
  const paused = await approveProposal({ dir, id: request.id, form: form(), limits: LIMITS, api: graph.api, now: () => NOW });
  assert.equal(paused.ok, true, paused.message);
  assert.equal(readProposal(dir, running.id).status, 'paused');
  assert.equal(readProposal(dir, request.id).status, 'ended');
  assert.deepEqual(graph.calls.at(-1).body, { status: 'PAUSED' });
  assert.match((await pauseCampaign({ dir, id: running.id, api: graph.api })).message, /is paused/);

  const other = proposal(dir);
  await approveProposal({ dir, id: other.id, form: form({ daily: 100, days: 1 }), limits: LIMITS, api: graph.api, now: () => NOW });
  assert.equal((await pauseCampaign({ dir, id: other.id, api: graph.api })).ok, true);

  const ending = proposal(dir);
  await approveProposal({ dir, id: ending.id, form: form({ daily: 100, days: 1 }), limits: LIMITS, api: graph.api, now: () => NOW });
  await refreshCampaigns({ dir, api: graph.api, now: () => NOW + 2 * 86_400_000 });
  assert.equal(readProposal(dir, ending.id).status, 'ended');

  const unwanted = proposal(dir);
  assert.equal(rejectProposal({ dir, id: unwanted.id, note: '  Colombo only  ' }).ok, true);
  assert.deepEqual(readProposal(dir, unwanted.id).review.note, 'Colombo only');
  assert.match(rejectProposal({ dir, id: unwanted.id }).message, /is rejected/);
});

test('ads settings and targeting', () => {
  assert.equal(adsSettings({}), null);
  assert.deepEqual(adsSettings({ META_ADS_ACCESS_TOKEN: 't', META_AD_ACCOUNT_ID: 'act_42000', META_PAGE_ID: '5', META_WHATSAPP_NUMBER: '+94 77 123 4567' }), {
    token: 't', account: '42000', pageId: '5', igUserId: undefined, whatsappNumber: '94771234567', version: 'v25.0',
  });
  assert.match(adsReadiness({}), /META_ADS_ACCESS_TOKEN/);
  assert.match(adsReadiness({ META_ADS_ACCESS_TOKEN: 't' }), /META_AD_ACCOUNT_ID/);
  assert.equal(adsReadiness({ META_ADS_ACCESS_TOKEN: 't', META_AD_ACCOUNT_ID: '1', META_PAGE_ID: '2' }), null);
  assert.deepEqual(targetingFor({ countries: ['LK'], ageMin: 25, ageMax: 45, genders: 'women' }).genders, [2]);
  assert.throws(() => createAdsApi({ settings: { ...SETTINGS, account: '12/../me' } }), /numeric id/);
});
