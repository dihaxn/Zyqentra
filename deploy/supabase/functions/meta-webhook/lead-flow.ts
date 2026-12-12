// ZyoraERP lead questions for WhatsApp chats, as a pure state machine.
//
// The meta-webhook receiver calls nextTurn() for each customer message on the ZyoraERP number.
// It returns what to save on the lead and which WhatsApp messages to send. No I/O happens here,
// so the flow can be tested with plain Node (scripts/lead-flow.test.mjs).
//
// While a lead is in the flow, the receiver answers it and does not hand the message to the
// console's Inbox agent. Once the flow is done, or the customer asks for a person, or the owner
// replies from the WhatsApp Business app, messages go to the Inbox agent as before.
//
// Offer facts here must match zyoraerp.com: 30 days free, no card, Rs. 1,000 a month or
// Rs. 10,000 a year. SMS and email receipts need a messages plan.

export type Step =
  | "shop_type"
  | "shop_name"
  | "outlets"
  | "billing_users"
  | "city"
  | "need"
  | "next_step"
  | "demo_slot"
  | "done"
  | "human";

export type Lead = {
  wa_id: string;
  step: Step;
  status: string;
  source?: string | null;
  shop_type?: string | null;
  shop_name?: string | null;
  outlets?: string | null;
  billing_users?: string | null;
  city?: string | null;
  need?: string | null;
  next_step?: string | null;
  demo_slot?: string | null;
  unclear_count?: number | null;
  last_wamid?: string | null;
};

/** What the customer sent, reduced to what the flow reads. */
export type Incoming = {
  id: string; // wamid, for retries
  kind: "text" | "choice" | "other"; // choice = button_reply or list_reply
  text: string; // typed text, or the choice title
  choiceId?: string | null;
};

export type Outgoing =
  | { type: "text"; body: string }
  | { type: "buttons"; body: string; buttons: { id: string; title: string }[] }
  | { type: "list"; body: string; button: string; rows: { id: string; title: string }[] };

export type Turn = {
  /** True when the bot answered and the Inbox agent should not draft a reply. */
  handled: boolean;
  /** Fields to save on the lead (always includes step). */
  patch: Partial<Lead>;
  send: Outgoing[];
};

export const TRIAL_LINK = "https://zyoraerp.com/?utm_source=facebook&utm_campaign=dec-trial";

const PRICE_TEXT =
  "Starter plan eka masayakata Rs. 1,000 yi, nathnam awuruddata Rs. 10,000. Mulin dina 30k nomile, card ekak ona na.";

export const SHOP_TYPES = [
  { id: "type_grocery", title: "Grocery / sillara" },
  { id: "type_pharmacy", title: "Pharmacy" },
  { id: "type_hardware", title: "Hardware" },
  { id: "type_boutique", title: "Boutique / clothing" },
  { id: "type_restaurant", title: "Restaurant / bakery" },
  { id: "type_other", title: "Wena ekak" },
];
const COUNTS = [
  { id: "1", title: "1" },
  { id: "2_3", title: "2-3" },
  { id: "4_plus", title: "4+" },
];
export const NEEDS = [
  { id: "need_billing", title: "Bill gahanna (POS)" },
  { id: "need_stock", title: "Stock / badu ganan" },
  { id: "need_cash", title: "Dawase salli ganan" },
  { id: "need_all", title: "Okkoma" },
  { id: "need_looking", title: "Balanna vithrai" },
];
const NEXT = [
  { id: "next_trial", title: "Trial link ewanna" },
  { id: "next_demo", title: "Demo call ekak" },
  { id: "next_later", title: "Passe katha karamu" },
];
export const SLOTS = [
  { id: "slot_today_eve", title: "Ada raa 7-9" },
  { id: "slot_tmrw_am", title: "Heta udee 9-12" },
  { id: "slot_tmrw_pm", title: "Heta dawal 12-5" },
  { id: "slot_other", title: "Wena welawak" },
];

const PRICE_WORDS = /\b(price|prices|pricing|mila|milai|milak|kiyada|kiyadha|how much|cost)\b/i;
const PERSON_WORDS = /\b(human|person|agent|katha karanna|call me|call karanna|manusse|kenek ekka)\b/i;
const AD_TEXT = /dina 30k free trial/i;

/** The question for a step, as one WhatsApp message. */
export function question(step: Step): Outgoing | null {
  switch (step) {
    case "shop_type":
      return { type: "list", body: "Oyage kade mona wage kadeda?", button: "Kade wargaya", rows: SHOP_TYPES };
    case "shop_name":
      return { type: "text", body: "Hondai! Kade nama mokakda?" };
    case "outlets":
      return { type: "buttons", body: "Kade (branch) keeyak thiyenawada?", buttons: COUNTS.map((c) => ({ id: `outlets_${c.id}`, title: c.title })) };
    case "billing_users":
      return { type: "buttons", body: "Bill gahana aya kiyadenekda?", buttons: COUNTS.map((c) => ({ id: `users_${c.id}`, title: c.title })) };
    case "city":
      return { type: "text", body: "Kade thiyena nagaraya mokakda?" };
    case "need":
      return { type: "list", body: "Dan lokuma udaw ona mokatada?", button: "Thoranna", rows: NEEDS };
    case "next_step":
      return { type: "buttons", body: "Sthuthi! Ilaga piyawara mokakda?", buttons: NEXT };
    case "demo_slot":
      return { type: "list", body: "Podi video call ekakin (minithu 15k) pennannam. Hondama welawa kawadda?", button: "Welawa", rows: SLOTS };
    default:
      return null;
  }
}

/** A count answer from a button id or typed text ("2", "3k", "dekak"...). */
function readCount(input: Incoming, prefix: string): string | null {
  if (input.choiceId?.startsWith(prefix)) return input.choiceId.slice(prefix.length).replace("_plus", "+").replace("_", "-");
  const digits = input.text.match(/\d+/);
  if (digits) {
    const n = Number(digits[0]);
    if (n <= 0 || n > 500) return null;
    return n === 1 ? "1" : n <= 3 ? "2-3" : "4+";
  }
  const words: Record<string, string> = { ekai: "1", ekak: "1", one: "1", dekak: "2-3", thunak: "2-3", two: "2-3", three: "2-3" };
  const word = input.text.toLowerCase().match(/\b(ekai|ekak|one|dekak|thunak|two|three)\b/);
  return word ? words[word[1]] : null;
}

function pick(input: Incoming, options: { id: string; title: string }[]): string | null {
  if (input.choiceId) return options.find((o) => o.id === input.choiceId)?.title ?? null;
  const text = input.text.trim().toLowerCase();
  const hit = options.find((o) => text && o.title.toLowerCase().split(/[ /]+/).some((w) => w.length > 3 && text.includes(w)));
  return hit?.title ?? null;
}

const clean = (text: string, max = 80) => text.replace(/\s+/g, " ").trim().slice(0, max);

/** Source of a new lead: the ad (referral or the ad's pre-filled text), or a direct chat. */
export function leadSource(text: string, hasReferral: boolean): string {
  return hasReferral || AD_TEXT.test(text) ? "fb_ad" : "direct";
}

/** Start the flow for a brand-new chat. */
export function firstTurn(input: Incoming): Turn {
  const intro: Outgoing = {
    type: "text",
    body:
      "Ayubowan! ZyoraERP gana ahuwata sthuthi. Oyage kadeta hariyana vidiyata set up karanna podi prashna kihipayak ahannam. " +
      "Dina 30k nomile try karanna puluwan, card ekak ona na.",
  };
  return {
    handled: true,
    patch: { step: "shop_type", status: "new", unclear_count: 0, last_wamid: input.id },
    send: [intro, question("shop_type")!],
  };
}

/** One customer message on an existing lead. */
export function nextTurn(lead: Lead, input: Incoming): Turn {
  if (lead.step === "done" || lead.step === "human") return { handled: false, patch: { step: lead.step }, send: [] };
  if (lead.last_wamid === input.id) return { handled: true, patch: { step: lead.step }, send: [] }; // Meta retry

  const base = { last_wamid: input.id };
  if (input.kind !== "choice" && PERSON_WORDS.test(input.text)) {
    return {
      handled: false, // the Inbox agent and the owner see it
      patch: { ...base, step: "human", status: "needs_human" },
      send: [{ type: "text", body: "Hari, api ikmanatama oyata reply karannam." }],
    };
  }
  if (input.kind !== "choice" && PRICE_WORDS.test(input.text)) {
    const again = question(lead.step);
    return { handled: true, patch: { ...base, step: lead.step }, send: again ? [{ type: "text", body: PRICE_TEXT }, again] : [{ type: "text", body: PRICE_TEXT }] };
  }

  const unclear = (): Turn => {
    const count = (lead.unclear_count ?? 0) + 1;
    if (count >= 2) {
      return {
        handled: false,
        patch: { ...base, step: "human", status: "needs_human", unclear_count: count },
        send: [{ type: "text", body: "Sthuthi! Api ikmanatama oyata reply karannam." }],
      };
    }
    const again = question(lead.step);
    return { handled: true, patch: { ...base, step: lead.step, unclear_count: count }, send: again ? [again] : [] };
  };
  if (input.kind === "other" || !input.text.trim()) return unclear();

  const go = (step: Step, fields: Partial<Lead>, extra: Outgoing[] = []): Turn => {
    const next = question(step);
    return { handled: true, patch: { ...base, ...fields, step, unclear_count: 0 }, send: next ? [...extra, next] : extra };
  };

  switch (lead.step) {
    case "shop_type":
      return go("shop_name", { shop_type: pick(input, SHOP_TYPES) ?? clean(input.text, 40) });
    case "shop_name":
      return go("outlets", { shop_name: clean(input.text) });
    case "outlets": {
      const value = readCount(input, "outlets_");
      return value ? go("billing_users", { outlets: value }) : unclear();
    }
    case "billing_users": {
      const value = readCount(input, "users_");
      return value ? go("city", { billing_users: value }) : unclear();
    }
    case "city":
      return go("need", { city: clean(input.text, 60) });
    case "need":
      return go("next_step", { need: pick(input, NEEDS) ?? clean(input.text, 60) });
    case "next_step": {
      const choice = input.choiceId ?? (/demo|call/i.test(input.text) ? "next_demo" : /trial|link/i.test(input.text) ? "next_trial" : /passe|later/i.test(input.text) ? "next_later" : null);
      if (choice === "next_demo") return go("demo_slot", { next_step: "demo" });
      if (choice === "next_trial") {
        return {
          handled: true,
          patch: { ...base, step: "done", status: "qualified", next_step: "trial", unclear_count: 0 },
          send: [{ type: "text", body: `Me link eken Start free trial click karala shop eka hadanna: ${TRIAL_LINK}\nAda dawasema patan ganna puluwan. Udaw ona nam mata kiyanna.` }],
        };
      }
      if (choice === "next_later") {
        return {
          handled: true,
          patch: { ...base, step: "done", status: "qualified", next_step: "later", unclear_count: 0 },
          send: [{ type: "text", body: `Hari! Ona welawaka message karanna. Kamathi welawaka trial eka patan ganna: ${TRIAL_LINK}` }],
        };
      }
      return unclear();
    }
    case "demo_slot": {
      const slot = pick(input, SLOTS) ?? clean(input.text, 60);
      return {
        handled: true,
        patch: { ...base, step: "done", status: "demo_booked", demo_slot: slot, unclear_count: 0 },
        send: [{ type: "text", body: `Sthuthi! "${slot}" welawa api confirm karala message karannam. E athara trial eka balanna: ${TRIAL_LINK}` }],
      };
    }
  }
  return { handled: false, patch: { step: lead.step }, send: [] };
}

/** WhatsApp Cloud API payload for one outgoing message. */
export function toPayload(to: string, message: Outgoing): Record<string, unknown> {
  const base = { messaging_product: "whatsapp", recipient_type: "individual", to };
  if (message.type === "text") return { ...base, type: "text", text: { body: message.body, preview_url: true } };
  if (message.type === "buttons") {
    return {
      ...base,
      type: "interactive",
      interactive: {
        type: "button",
        body: { text: message.body },
        action: { buttons: message.buttons.map((b) => ({ type: "reply", reply: { id: b.id, title: b.title } })) },
      },
    };
  }
  return {
    ...base,
    type: "interactive",
    interactive: {
      type: "list",
      body: { text: message.body },
      action: { button: message.button, sections: [{ title: "ZyoraERP", rows: message.rows.map((r) => ({ id: r.id, title: r.title })) }] },
    },
  };
}

/** Reduce a Cloud API message object to what the flow reads. */
// deno-lint-ignore no-explicit-any
export function readIncoming(msg: any): Incoming {
  const id = String(msg?.id ?? "");
  if (msg?.type === "text") return { id, kind: "text", text: String(msg.text?.body ?? "") };
  if (msg?.type === "interactive") {
    const reply = msg.interactive?.button_reply ?? msg.interactive?.list_reply;
    if (reply) return { id, kind: "choice", text: String(reply.title ?? ""), choiceId: String(reply.id ?? "") };
  }
  if (msg?.type === "button") return { id, kind: "text", text: String(msg.button?.text ?? "") }; // template quick reply
  return { id, kind: "other", text: "" };
}
