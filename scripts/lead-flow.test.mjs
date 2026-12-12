// Tests for the ZyoraERP WhatsApp lead questions (deploy/supabase/functions/meta-webhook/lead-flow.ts).
// Node 22.6+ strips the TypeScript types, so the Edge Function's own file is tested as is.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  TRIAL_LINK,
  firstTurn,
  leadSource,
  nextTurn,
  readIncoming,
  toPayload,
} from '../deploy/supabase/functions/meta-webhook/lead-flow.ts';

let n = 0;
const text = (body) => ({ id: `wamid.${++n}`, kind: 'text', text: body, choiceId: null });
const choice = (id, title = id) => ({ id: `wamid.${++n}`, kind: 'choice', text: title, choiceId: id });
const other = () => ({ id: `wamid.${++n}`, kind: 'other', text: '', choiceId: null });

/** Plays a conversation and returns the lead and every turn. */
function play(...inputs) {
  const turns = [];
  const first = firstTurn(inputs[0]);
  turns.push(first);
  let lead = { wa_id: '94770000000', ...first.patch };
  for (const input of inputs.slice(1)) {
    const turn = nextTurn(lead, input);
    turns.push(turn);
    lead = { ...lead, ...turn.patch };
  }
  return { lead, turns };
}

test('a new chat gets the intro and the shop type list', () => {
  const turn = firstTurn(text('Hi! ZyoraERP dina 30k free trial eka gana visthara denna puluwanda?'));
  assert.equal(turn.handled, true);
  assert.equal(turn.patch.step, 'shop_type');
  assert.equal(turn.patch.status, 'new');
  assert.equal(turn.send.length, 2);
  assert.equal(turn.send[1].type, 'list');
});

test('tells ad chats from direct chats', () => {
  assert.equal(leadSource('Hi! ZyoraERP dina 30k free trial eka gana visthara denna puluwanda?', false), 'fb_ad');
  assert.equal(leadSource('hello', true), 'fb_ad');
  assert.equal(leadSource('hello', false), 'direct');
});

test('full flow to a free trial ends qualified with the trial link', () => {
  const { lead, turns } = play(
    text('Hi'),
    choice('type_grocery', 'Grocery'),
    text('Silva Stores'),
    choice('outlets_1'),
    choice('users_1'),
    text('Kandy'),
    choice('need_billing', 'Billing'),
    choice('next_trial'),
  );
  assert.equal(lead.step, 'done');
  assert.equal(lead.status, 'qualified');
  assert.equal(lead.next_step, 'trial');
  assert.equal(lead.shop_name, 'Silva Stores');
  assert.equal(lead.city, 'Kandy');
  assert.ok(turns.every((turn) => turn.handled));
  assert.ok(turns.at(-1).send[0].body.includes(TRIAL_LINK));
});

test('demo path asks for a slot and ends demo_booked', () => {
  const { lead } = play(
    text('Hi'), text('pharmacy'), text('Lanka Pharmacy'), choice('outlets_2_3'), choice('users_2_3'), text('Galle'),
    text('stock'), choice('next_demo'), choice('slot_today_eve', 'Today evening'),
  );
  assert.equal(lead.step, 'done');
  assert.equal(lead.status, 'demo_booked');
  assert.ok(lead.demo_slot);
});

test('a price question gets the price and the same question again', () => {
  const { lead, turns } = play(text('Hi'), text('mila kiyada?'));
  assert.equal(lead.step, 'shop_type');
  assert.ok(turns[1].handled);
  assert.match(turns[1].send[0].body, /1,000/);
  assert.equal(turns[1].send[1].type, 'list');
});

test('asking for a person hands the chat to the owner and stops the bot', () => {
  const { lead, turns } = play(text('Hi'), text('mata call ekak ganna puluwanda? kenek ekka katha karanna ona'));
  assert.equal(lead.step, 'human');
  assert.equal(lead.status, 'needs_human');
  assert.equal(turns[1].handled, false);
  const after = nextTurn(lead, text('hello?'));
  assert.equal(after.handled, false);
  assert.equal(after.send.length, 0);
});

test('two unclear answers in a row hand over to the owner instead of looping', () => {
  const { lead, turns } = play(text('Hi'), text('x'), other(), other());
  // "x" is a free-text shop type, so the bot moved on; then a sticker and a photo.
  assert.equal(turns[2].handled, true);
  assert.equal(lead.step, 'human');
  assert.equal(turns[3].handled, false);
});

test('a count question refuses free text it cannot read', () => {
  const { lead, turns } = play(text('Hi'), text('hardware'), text('Perera Hardware'), text('ane danne na'));
  assert.equal(lead.step, 'outlets');
  assert.equal(lead.unclear_count, 1);
  assert.equal(turns[3].handled, true);
});

test('a retried webhook for the same message sends nothing twice', () => {
  const start = text('Hi');
  const first = firstTurn(start);
  const lead = { wa_id: '9477', ...first.patch };
  const retry = nextTurn(lead, start);
  assert.equal(retry.handled, true);
  assert.equal(retry.send.length, 0);
});

test('a finished lead goes back to the Inbox agent', () => {
  const turn = nextTurn({ wa_id: '9477', step: 'done', status: 'qualified' }, text('thanks'));
  assert.equal(turn.handled, false);
  assert.equal(turn.send.length, 0);
});

test('builds Cloud API payloads within WhatsApp limits', () => {
  const t = toPayload('9477', { type: 'text', body: 'hi' });
  assert.equal(t.type, 'text');
  assert.equal(t.to, '9477');
  const b = toPayload('9477', { type: 'buttons', body: 'pick', buttons: [{ id: 'a', title: 'A' }] });
  assert.equal(b.interactive.type, 'button');
  const l = firstTurn(text('Hi')).send[1];
  const list = toPayload('9477', l);
  assert.equal(list.interactive.type, 'list');
  const rows = list.interactive.action.sections.flatMap((section) => section.rows);
  assert.ok(rows.length <= 10);
  assert.ok(rows.every((row) => row.title.length <= 24));
});

test('every question stays within WhatsApp button and list limits', async () => {
  const { question } = await import('../deploy/supabase/functions/meta-webhook/lead-flow.ts');
  for (const step of ['shop_type', 'shop_name', 'outlets', 'billing_users', 'city', 'need', 'next_step', 'demo_slot']) {
    const q = question(step);
    assert.ok(q, step);
    if (q.type === 'buttons') {
      assert.ok(q.buttons.length <= 3, step);
      assert.ok(q.buttons.every((button) => button.title.length <= 20), step);
    }
    if (q.type === 'list') {
      assert.ok(q.rows.length <= 10, step);
      assert.ok(q.rows.every((row) => row.title.length <= 24), step);
      assert.ok(q.button.length <= 20, step);
    }
  }
});

test('reads text, button, list and other message types', () => {
  assert.deepEqual(readIncoming({ id: 'w1', type: 'text', text: { body: ' hi ' } }).kind, 'text');
  const button = readIncoming({ id: 'w2', type: 'interactive', interactive: { type: 'button_reply', button_reply: { id: 'next_trial', title: 'Free trial' } } });
  assert.equal(button.kind, 'choice');
  assert.equal(button.choiceId, 'next_trial');
  const list = readIncoming({ id: 'w3', type: 'interactive', interactive: { type: 'list_reply', list_reply: { id: 'type_grocery', title: 'Grocery' } } });
  assert.equal(list.choiceId, 'type_grocery');
  assert.equal(readIncoming({ id: 'w4', type: 'image', image: {} }).kind, 'other');
});
