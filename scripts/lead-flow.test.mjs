// Tests for the ZyoraERP WhatsApp lead questions (deploy/supabase/functions/meta-webhook/lead-flow.ts).
// Node 22.6+ strips the TypeScript types, so the Edge Function's own file is tested as is.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  TRIAL_LINK,
  firstLang,
  firstTurn,
  question,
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
  assert.match(turns[1].send[0].body, /Rs\. 800/);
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

test('every question stays within WhatsApp button and list limits, in both languages', () => {
  for (const lang of ['si', 'ta'])
  for (const step of ['shop_type', 'shop_name', 'outlets', 'billing_users', 'city', 'need', 'next_step', 'demo_slot']) {
    const q = question(step, lang);
    assert.ok(q, step);
    assert.ok(q.body.length <= 1024, step);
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

// ---- Tamil ------------------------------------------------------------------------------------

const TAMIL = /[\u0B80-\u0BFF]/;
const playFrom = (lead, ...inputs) => {
  const turns = [];
  for (const input of inputs) {
    const turn = nextTurn(lead, input);
    turns.push(turn);
    lead = { ...lead, ...turn.patch };
  }
  return { lead, turns };
};

test('a Singlish chat stays Singlish and the intro says how to switch to Tamil', () => {
  const turn = firstTurn(text('Hi'));
  assert.equal(turn.patch.lang, undefined); // column default si, so older tables keep working
  assert.match(turn.send[0].body, /Ayubowan/);
  assert.match(turn.send[0].body, /தமிழ்/);
  assert.equal(turn.send[1].rows[0].title, 'Grocery / sillara');
});

test('a first message in Tamil script or romanised Tamil starts in Tamil', () => {
  for (const body of ['வணக்கம், விலை என்ன?', 'Vanakkam, ZyoraERP pathi sollunga', 'tamil']) {
    const turn = firstTurn(text(body));
    assert.equal(turn.patch.lang, 'ta', body);
    assert.match(turn.send[0].body, /வணக்கம்/);
    assert.ok(TAMIL.test(turn.send[1].body));
    assert.equal(turn.send[1].rows[0].title, 'மளிகைக் கடை');
  }
  assert.equal(firstLang('Hi! ZyoraERP dina 30k free trial eka gana visthara denna puluwanda?'), 'si');
  assert.equal(firstLang('ආයුබෝවන්'), 'si');
});

test('a full Tamil chat with typed Tamil answers saves the same values as a Singlish one', () => {
  const { lead, turns } = play(
    text('வணக்கம்'),
    text('மளிகை'),
    text('ராஜா ஸ்டோர்ஸ்'),
    text('ஒரு கடை'),
    text('இரண்டு பேர்'),
    text('யாழ்ப்பாணம்'),
    text('ஸ்டாக்'),
    text('ட்ரயல் லிங்க் வேண்டும்'),
  );
  assert.equal(lead.lang, 'ta');
  assert.equal(lead.step, 'done');
  assert.equal(lead.status, 'qualified');
  assert.equal(lead.shop_type, 'Grocery / sillara');
  assert.equal(lead.shop_name, 'ராஜா ஸ்டோர்ஸ்');
  assert.equal(lead.outlets, '1');
  assert.equal(lead.billing_users, '2-3');
  assert.equal(lead.need, 'Stock / badu ganan');
  assert.ok(turns.every((turn) => turn.handled));
  for (const turn of turns) for (const message of turn.send) assert.ok(TAMIL.test(message.body), message.body);
  assert.ok(turns.at(-1).send[0].body.includes(TRIAL_LINK));
});

test('a Tamil demo booking shows the Tamil time and saves the Singlish one', () => {
  const start = { wa_id: '9477', step: 'next_step', status: 'new', lang: 'ta', unclear_count: 0 };
  const { lead, turns } = playFrom(start, choice('next_demo'), choice('slot_tmrw_am', 'நாளை காலை 9-12'));
  assert.equal(turns[0].send[0].rows[1].title, 'நாளை காலை 9-12');
  assert.equal(lead.status, 'demo_booked');
  assert.equal(lead.demo_slot, 'Heta udee 9-12');
  assert.match(turns[1].send[0].body, /நாளை காலை 9-12/);
});

test('"Tamil" or "Sinhala" on its own switches language and repeats the same question', () => {
  const start = { wa_id: '9477', step: 'outlets', status: 'new', unclear_count: 1 };
  const { lead, turns } = playFrom(start, text('தமிழ்'));
  assert.equal(lead.lang, 'ta');
  assert.equal(lead.step, 'outlets');
  assert.equal(lead.unclear_count, 1); // a switch is not an unclear answer
  assert.ok(turns[0].handled);
  assert.equal(turns[0].send[1].type, 'buttons');
  assert.ok(TAMIL.test(turns[0].send[1].body));

  const back = playFrom(lead, text('Sinhala'));
  assert.equal(back.lead.lang, 'si');
  assert.equal(back.lead.step, 'outlets');
  assert.match(back.turns[0].send[1].body, /keeyak/);
});

test('a typed answer in Tamil script moves a Singlish chat to Tamil and still counts', () => {
  const start = { wa_id: '9477', step: 'city', status: 'new', unclear_count: 0 };
  const { lead, turns } = playFrom(start, text('மட்டக்களப்பு'));
  assert.equal(lead.lang, 'ta');
  assert.equal(lead.city, 'மட்டக்களப்பு');
  assert.equal(lead.step, 'need');
  assert.equal(turns[0].send[0].rows[0].title, 'பில் போட (POS)');
});

test('Tamil price and person words work like the Singlish ones', () => {
  const start = { wa_id: '9477', step: 'shop_name', status: 'new', lang: 'ta', unclear_count: 0 };
  const price = playFrom(start, text('விலை எவ்வளவு?'));
  assert.equal(price.lead.step, 'shop_name');
  assert.match(price.turns[0].send[0].body, /Rs\. 800/);
  assert.ok(TAMIL.test(price.turns[0].send[0].body));
  const roman = playFrom(start, text('evlo price?'));
  assert.match(roman.turns[0].send[0].body, /Rs\. 800/);

  const person = playFrom(start, text('ஒரு ஆள் வேண்டும், பேச வேண்டும்'));
  assert.equal(person.lead.step, 'human');
  assert.equal(person.turns[0].handled, false);
  assert.ok(TAMIL.test(person.turns[0].send[0].body));
});

test('unclear answers in a Tamil chat are asked again in Tamil, then handed over', () => {
  const start = { wa_id: '9477', step: 'billing_users', status: 'new', lang: 'ta', unclear_count: 0 };
  const { lead, turns } = playFrom(start, text('தெரியாது'), other());
  assert.ok(TAMIL.test(turns[0].send[0].body));
  assert.equal(lead.step, 'human');
  assert.ok(TAMIL.test(turns[1].send[0].body));
});
