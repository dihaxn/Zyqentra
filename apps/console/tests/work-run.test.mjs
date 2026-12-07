import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { assertAllowedMethod } from '../lib/gateway-methods.mjs';
import { AUTO_WORK_AGENTS, autoWorkEnabled, cardsToPromote, startTeamWork } from '../lib/work-run.mjs';
import { createWorker } from '../lib/worker.mjs';

const card = (id, overrides = {}) => ({ id, title: `Card ${id}`, status: 'todo', agentId: 'marketer', metadata: {}, ...overrides });

test('only assigned To do cards for working agents are promoted', () => {
  const cards = [
    card('a'),
    card('b', { agentId: 'ads' }),
    card('c', { status: 'backlog' }),
    card('d', { status: 'blocked' }),
    card('e', { agentId: 'inbox' }),
    card('f', { agentId: undefined }),
    card('g', { agentId: 'stranger' }),
    card('h', { metadata: { archivedAt: 1 } }),
    card('i', { metadata: { claim: { by: 'marketer' } } }),
  ];
  assert.deepEqual(cardsToPromote(cards).map((c) => c.id), ['a', 'b']);
  assert.equal(AUTO_WORK_AGENTS.includes('inbox'), false);
  assert.deepEqual(cardsToPromote(undefined), []);
});

test('auto work is on unless switched off', () => {
  assert.equal(autoWorkEnabled({}), true);
  for (const value of ['off', 'OFF', 'false', '0', 'no', ' off ']) assert.equal(autoWorkEnabled({ ZYQENTRA_AUTO_WORK: value }), false, value);
  assert.equal(autoWorkEnabled({ ZYQENTRA_AUTO_WORK: 'on' }), true);
});

function fakeGateway({ pages, heldIds = [], dispatch }) {
  const calls = [];
  const callGateway = async (method, params) => {
    assertAllowedMethod(method);
    calls.push([method, params]);
    if (method === 'workboard.cards.list') return pages[params.after ?? 'first'];
    if (method === 'workboard.cards.promote') {
      if (heldIds.includes(params.id)) throw new Error('Card is waiting on its parents.');
      return { card: { id: params.id, status: 'ready' } };
    }
    if (method === 'workboard.cards.dispatch') return dispatch;
    throw new Error(`unexpected ${method}`);
  };
  return { calls, callGateway };
}

test('a pass promotes across pages, keeps held cards waiting, then dispatches once', async () => {
  const { calls, callGateway } = fakeGateway({
    pages: { first: { cards: [card('a'), card('b', { status: 'done' })], nextCursor: 'p2' }, p2: { cards: [card('c', { agentId: 'ads' })] } },
    heldIds: ['c'],
    dispatch: { started: [{ cardId: 'a', title: 'Card a' }], startFailures: [{ cardId: 'x', title: 'Card x', error: 'no worker' }] },
  });
  const report = await startTeamWork({ callGateway });
  assert.deepEqual(report.promoted, ['Card a']);
  assert.equal(report.held.length, 1);
  assert.match(report.held[0], /Card c: .*parents/);
  assert.deepEqual(report.started, ['Card a']);
  assert.deepEqual(report.errors, ['could not start Card x: no worker']);
  assert.deepEqual(
    calls.map(([method]) => method),
    ['workboard.cards.list', 'workboard.cards.list', 'workboard.cards.promote', 'workboard.cards.promote', 'workboard.cards.dispatch'],
  );
  // Nothing beyond the board: no chat, no sessions, no publishing.
  assert.equal(calls.some(([method]) => !method.startsWith('workboard.')), false);
});

test('the background worker runs the pass every two minutes, and not when switched off', async () => {
  // An empty content folder, so the inbox, posts and ads passes have nothing to do.
  const dir = mkdtempSync(path.join(os.tmpdir(), 'zq-work-'));
  for (const sub of ['posts', 'media']) mkdirSync(path.join(dir, sub));
  process.env.ZYQENTRA_CONTENT_DIR = dir;
  let clock = 1_000_000;
  const quiet = { error: () => {}, info: () => {} };
  const make = (env) => {
    const gateway = fakeGateway({ pages: { first: { cards: [] } }, dispatch: { started: [] } });
    const worker = createWorker({ env, callGateway: gateway.callGateway, now: () => clock, log: quiet, fetchImpl: async () => ({ ok: false }) });
    return { gateway, worker };
  };
  const on = make({});
  const dispatches = () => on.gateway.calls.filter(([method]) => method === 'workboard.cards.dispatch').length;
  await on.worker.tick();
  assert.equal(dispatches(), 1);
  clock += 30_000;
  await on.worker.tick();
  assert.equal(dispatches(), 1);
  clock += 120_000;
  await on.worker.tick();
  assert.equal(dispatches(), 2);

  const off = make({ ZYQENTRA_AUTO_WORK: 'off' });
  await off.worker.tick();
  assert.equal(off.gateway.calls.some(([method]) => method === 'workboard.cards.dispatch'), false);
});
