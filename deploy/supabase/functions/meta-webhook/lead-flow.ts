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
// Languages: Singlish (si, the default) and Tamil (ta). A chat starts in Tamil when its first
// message is in Tamil script or common romanised Tamil; a customer can switch any time by sending
// "Tamil" / "தமிழ்" or "Sinhala" / "සිංහල", and a typed answer in the other script switches too.
// Answers are saved in the Singlish option titles whatever the language, so the lead table reads
// the same for every lead. The Tamil wording needs a native speaker's check before it goes live.
//
// Offer facts here must match zyoraerp.com: 30 days free, no card, then Starter at Rs. 800 a
// month or Rs. 6,000 a year, or Retail Core (one shop) at Rs. 2,500 a month or Rs. 20,000 a year.
// SMS and email receipts need a messages plan.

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

export type Lang = "si" | "ta";

export type Lead = {
  wa_id: string;
  step: Step;
  status: string;
  lang?: Lang | null;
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

type Option = { id: string; title: string; ta: string; keys?: string[] };

export const SHOP_TYPES: Option[] = [
  { id: "type_grocery", title: "Grocery / sillara", ta: "மளிகைக் கடை", keys: ["grocery", "sillara", "மளிகை", "maligai", "malligai"] },
  { id: "type_pharmacy", title: "Pharmacy", ta: "மருந்தகம்", keys: ["pharmacy", "மருந்த", "marunthu", "marundhu"] },
  { id: "type_hardware", title: "Hardware", ta: "ஹார்ட்வேர்", keys: ["hardware", "ஹார்ட்வேர்"] },
  { id: "type_boutique", title: "Boutique / clothing", ta: "ஆடைக் கடை", keys: ["boutique", "clothing", "ஆடை", "jawuli", "textile"] },
  { id: "type_restaurant", title: "Restaurant / bakery", ta: "உணவகம் / பேக்கரி", keys: ["restaurant", "bakery", "hotel", "உணவக", "பேக்கரி", "ஹோட்டல்"] },
  { id: "type_other", title: "Wena ekak", ta: "வேறு வகை" },
];
const COUNTS = [
  { id: "1", title: "1" },
  { id: "2_3", title: "2-3" },
  { id: "4_plus", title: "4+" },
];
export const NEEDS: Option[] = [
  { id: "need_billing", title: "Bill gahanna (POS)", ta: "பில் போட (POS)", keys: ["billing", "bill", "pos", "பில்"] },
  { id: "need_stock", title: "Stock / badu ganan", ta: "ஸ்டாக் / பொருட்கள்", keys: ["stock", "badu", "ஸ்டாக்", "பொருள்", "பொருட்"] },
  { id: "need_cash", title: "Dawase salli ganan", ta: "தினசரி பணக் கணக்கு", keys: ["salli", "cash", "பணம்", "பணக்", "கணக்கு"] },
  { id: "need_all", title: "Okkoma", ta: "எல்லாமே", keys: ["okkoma", "everything", "எல்லா", "ellam"] },
  { id: "need_looking", title: "Balanna vithrai", ta: "பார்க்க மட்டும்", keys: ["balanna", "looking", "பார்க்க", "paarkka"] },
];
const NEXT: Option[] = [
  { id: "next_trial", title: "Trial link ewanna", ta: "ட்ரயல் லிங்க்" },
  { id: "next_demo", title: "Demo call ekak", ta: "டெமோ அழைப்பு" },
  { id: "next_later", title: "Passe katha karamu", ta: "பிறகு பேசலாம்" },
];
export const SLOTS: Option[] = [
  { id: "slot_today_eve", title: "Ada raa 7-9", ta: "இன்று இரவு 7-9", keys: ["today", "இன்று", "இரவு", "indru", "inru"] },
  { id: "slot_tmrw_am", title: "Heta udee 9-12", ta: "நாளை காலை 9-12", keys: ["udee", "morning", "காலை", "kaalai", "kalai"] },
  { id: "slot_tmrw_pm", title: "Heta dawal 12-5", ta: "நாளை மதியம் 12-5", keys: ["dawal", "afternoon", "மதியம்", "mathiyam"] },
  { id: "slot_other", title: "Wena welawak", ta: "வேறு நேரம்" },
];

/** Every customer-facing line, per language. */
const TEXT = {
  si: {
    intro:
      "Ayubowan! ZyoraERP gana ahuwata sthuthi. Oyage kadeta hariyana vidiyata set up karanna podi prashna kihipayak ahannam. " +
      "Dina 30k nomile try karanna puluwan, card ekak ona na.\nதமிழில் தொடர \"தமிழ்\" என்று அனுப்புங்கள்.",
    switched: "Hari, Sinhalen katha karamu.",
    price: "Starter plan eka masayakata Rs. 800 yi, nathnam awuruddata Rs. 6,000. Ek kadayakata Retail Core plan eka masayakata Rs. 2,500, nathnam awuruddata Rs. 20,000. Mulin dina 30k nomile, card ekak ona na.",
    human: "Hari, api ikmanatama oyata reply karannam.",
    handover: "Sthuthi! Api ikmanatama oyata reply karannam.",
    trial: (link: string) => `Me link eken Start free trial click karala shop eka hadanna: ${link}\nAda dawasema patan ganna puluwan. Udaw ona nam mata kiyanna.`,
    later: (link: string) => `Hari! Ona welawaka message karanna. Kamathi welawaka trial eka patan ganna: ${link}`,
    booked: (slot: string, link: string) => `Sthuthi! "${slot}" welawa api confirm karala message karannam. E athara trial eka balanna: ${link}`,
    shop_type: ["Oyage kade mona wage kadeda?", "Kade wargaya"],
    shop_name: "Hondai! Kade nama mokakda?",
    outlets: "Kade (branch) keeyak thiyenawada?",
    billing_users: "Bill gahana aya kiyadenekda?",
    city: "Kade thiyena nagaraya mokakda?",
    need: ["Dan lokuma udaw ona mokatada?", "Thoranna"],
    next_step: "Sthuthi! Ilaga piyawara mokakda?",
    demo_slot: ["Podi video call ekakin (minithu 15k) pennannam. Hondama welawa kawadda?", "Welawa"],
  },
  ta: {
    intro:
      "வணக்கம்! ZyoraERP பற்றி கேட்டதற்கு நன்றி. உங்கள் கடைக்கு ஏற்றபடி அமைக்க சில சிறிய கேள்விகள் கேட்கிறோம். " +
      "30 நாட்கள் இலவசமாகப் பயன்படுத்தலாம், கார்டு தேவையில்லை.\nSinhalen katha karanna \"Sinhala\" kiyala ewanna.",
    switched: "சரி, தமிழில் தொடர்வோம்.",
    price: "Starter திட்டம் மாதத்துக்கு Rs. 800, அல்லது வருடத்துக்கு Rs. 6,000. ஒரு கடைக்கான Retail Core திட்டம் மாதத்துக்கு Rs. 2,500, அல்லது வருடத்துக்கு Rs. 20,000. முதல் 30 நாட்கள் இலவசம், கார்டு தேவையில்லை.",
    human: "சரி, விரைவில் உங்களுக்குப் பதில் அனுப்புகிறோம்.",
    handover: "நன்றி! விரைவில் உங்களுக்குப் பதில் அனுப்புகிறோம்.",
    trial: (link: string) => `இந்த லிங்கில் Start free trial அழுத்தி உங்கள் கடையை உருவாக்கலாம்: ${link}\nஇன்றே தொடங்கலாம். உதவி தேவைப்பட்டால் சொல்லுங்கள்.`,
    later: (link: string) => `சரி! எப்போது வேண்டுமானாலும் மெசேஜ் செய்யுங்கள். விரும்பும் நேரத்தில் ட்ரயலைத் தொடங்கலாம்: ${link}`,
    booked: (slot: string, link: string) => `நன்றி! "${slot}" நேரத்தை உறுதிசெய்து மெசேஜ் செய்கிறோம். அதுவரை ட்ரயலைப் பார்க்கலாம்: ${link}`,
    shop_type: ["உங்கள் கடை எந்த வகை?", "கடை வகை"],
    shop_name: "நன்றி! உங்கள் கடையின் பெயர் என்ன?",
    outlets: "உங்களுக்கு எத்தனை கடைகள் (கிளைகள்) உள்ளன?",
    billing_users: "பில் போடுபவர்கள் எத்தனை பேர்?",
    city: "உங்கள் கடை எந்த ஊரில் உள்ளது?",
    need: ["இப்போது எதற்கு அதிக உதவி தேவை?", "தேர்வு செய்க"],
    next_step: "நன்றி! அடுத்து என்ன செய்யலாம்?",
    demo_slot: ["15 நிமிட வீடியோ அழைப்பில் காட்டுகிறோம். உங்களுக்கு வசதியான நேரம் எது?", "நேரம்"],
  },
} as const;

const TAMIL_SCRIPT = /[\u0B80-\u0BFF]/;
const SINHALA_SCRIPT = /[\u0D80-\u0DFF]/;
// Romanised Tamil cues, read only on a chat's first message (shop names and towns later could match).
const TAMIL_ROMAN = /\b(vanakkam|vanakam|evvalavu|evlo|evalo|venum|vendum|irukka|irukku|sollunga|ungal|ungaludaya|tamil|thamil)\b/i;
const TO_TAMIL = /^(tamil|thamil|தமிழ்|தமிழில்)[.!]?$/i;
const TO_SINHALA = /^(sinhala|singhala|singlish|සිංහල|සිංහලෙන්)[.!]?$/i;

const PRICE_WORDS = /\b(price|prices|pricing|mila|milai|milak|kiyada|kiyadha|how much|cost|vilai|evvalavu|evlo|evalo|kattanam)\b|விலை|எவ்வளவு|கட்டணம்/i;
const PERSON_WORDS =
  /\b(human|person|agent|katha karanna|call me|call karanna|manusse|kenek ekka|pesanum|pesa venum|aal venum|call pannunga|call panunga)\b|பேச வேண்டும்|பேசணும்|ஆள் வேண்டும்|அழைக்கவும்|கால் பண்ணுங்க/i;
const AD_TEXT = /dina 30k free trial/i;

/** The chat's language from what the customer typed, when the script shows it. */
export function scriptLang(text: string): Lang | null {
  if (TAMIL_SCRIPT.test(text)) return "ta";
  if (SINHALA_SCRIPT.test(text)) return "si";
  return null;
}

/** Language for a brand-new chat: Tamil script or romanised Tamil starts in Tamil. */
export function firstLang(text: string): Lang {
  return scriptLang(text) ?? (TAMIL_ROMAN.test(text) ? "ta" : "si");
}

const titleIn = (option: Option, lang: Lang) => (lang === "ta" ? option.ta : option.title);
const rowsIn = (options: Option[], lang: Lang) => options.map((o) => ({ id: o.id, title: titleIn(o, lang) }));

/** The question for a step, as one WhatsApp message. */
export function question(step: Step, lang: Lang = "si"): Outgoing | null {
  const t = TEXT[lang];
  switch (step) {
    case "shop_type":
      return { type: "list", body: t.shop_type[0], button: t.shop_type[1], rows: rowsIn(SHOP_TYPES, lang) };
    case "shop_name":
      return { type: "text", body: t.shop_name };
    case "outlets":
      return { type: "buttons", body: t.outlets, buttons: COUNTS.map((c) => ({ id: `outlets_${c.id}`, title: c.title })) };
    case "billing_users":
      return { type: "buttons", body: t.billing_users, buttons: COUNTS.map((c) => ({ id: `users_${c.id}`, title: c.title })) };
    case "city":
      return { type: "text", body: t.city };
    case "need":
      return { type: "list", body: t.need[0], button: t.need[1], rows: rowsIn(NEEDS, lang) };
    case "next_step":
      return { type: "buttons", body: t.next_step, buttons: rowsIn(NEXT, lang) };
    case "demo_slot":
      return { type: "list", body: t.demo_slot[0], button: t.demo_slot[1], rows: rowsIn(SLOTS, lang) };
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
  const words: Record<string, string> = {
    ekai: "1", ekak: "1", one: "1", onnu: "1", ondru: "1", oru: "1",
    dekak: "2-3", thunak: "2-3", two: "2-3", three: "2-3", rendu: "2-3", irandu: "2-3", moonu: "2-3", moondru: "2-3", munru: "2-3",
  };
  const word = input.text.toLowerCase().match(/\b(ekai|ekak|one|onnu|ondru|oru|dekak|thunak|two|three|rendu|irandu|moonu|moondru|munru)\b/);
  if (word) return words[word[1]];
  if (/ஒன்று|ஒன்னு|ஒரு/.test(input.text)) return "1";
  if (/இரண்டு|ரெண்டு|மூன்று|மூணு/.test(input.text)) return "2-3";
  return null;
}

/** The option a reply names: a tapped id, or typed words in either language. */
function pickOption(input: Incoming, options: Option[]): Option | null {
  if (input.choiceId) return options.find((o) => o.id === input.choiceId) ?? null;
  const text = input.text.trim().toLowerCase();
  if (!text) return null;
  return options.find((o) =>
    o.title.toLowerCase().split(/[ /]+/).some((w) => w.length > 3 && text.includes(w)) ||
    (o.keys ?? []).some((k) => text.includes(k.toLowerCase()))
  ) ?? null;
}
/** The saved answer is always the Singlish title, so the lead table reads the same in every language. */
const pick = (input: Incoming, options: Option[]): string | null => pickOption(input, options)?.title ?? null;

const clean = (text: string, max = 80) => text.replace(/\s+/g, " ").trim().slice(0, max);

/** Source of a new lead: the ad (referral or the ad's pre-filled text), or a direct chat. */
export function leadSource(text: string, hasReferral: boolean): string {
  return hasReferral || AD_TEXT.test(text) ? "fb_ad" : "direct";
}

/** Start the flow for a brand-new chat. */
export function firstTurn(input: Incoming): Turn {
  const lang = firstLang(input.text);
  const patch: Partial<Lead> = { step: "shop_type", status: "new", unclear_count: 0, last_wamid: input.id };
  if (lang !== "si") patch.lang = lang; // the column default is si
  return {
    handled: true,
    patch,
    send: [{ type: "text", body: TEXT[lang].intro }, question("shop_type", lang)!],
  };
}

/** One customer message on an existing lead. */
export function nextTurn(lead: Lead, input: Incoming): Turn {
  if (lead.step === "done" || lead.step === "human") return { handled: false, patch: { step: lead.step }, send: [] };
  if (lead.last_wamid === input.id) return { handled: true, patch: { step: lead.step }, send: [] }; // Meta retry

  const current: Lang = lead.lang === "ta" ? "ta" : "si";
  const typed = input.kind === "text" ? input.text.trim() : "";
  const asked: Lang | null = TO_TAMIL.test(typed) ? "ta" : TO_SINHALA.test(typed) ? "si" : null;
  if (asked) {
    // "Tamil" / "Sinhala" on its own: switch and ask the same question again.
    const again = question(lead.step, asked);
    const patch: Partial<Lead> = { last_wamid: input.id, step: lead.step };
    if (asked !== current) patch.lang = asked;
    return { handled: true, patch, send: again ? [{ type: "text", body: TEXT[asked].switched }, again] : [] };
  }
  // A typed answer in the other script switches the chat to that language and still counts.
  const lang: Lang = (typed && scriptLang(typed)) || current;
  const t = TEXT[lang];
  const base: Partial<Lead> = lang !== current ? { last_wamid: input.id, lang } : { last_wamid: input.id };

  if (input.kind !== "choice" && PERSON_WORDS.test(input.text)) {
    return {
      handled: false, // the Inbox agent and the owner see it
      patch: { ...base, step: "human", status: "needs_human" },
      send: [{ type: "text", body: t.human }],
    };
  }
  if (input.kind !== "choice" && PRICE_WORDS.test(input.text)) {
    const again = question(lead.step, lang);
    return { handled: true, patch: { ...base, step: lead.step }, send: again ? [{ type: "text", body: t.price }, again] : [{ type: "text", body: t.price }] };
  }

  const unclear = (): Turn => {
    const count = (lead.unclear_count ?? 0) + 1;
    if (count >= 2) {
      return {
        handled: false,
        patch: { ...base, step: "human", status: "needs_human", unclear_count: count },
        send: [{ type: "text", body: t.handover }],
      };
    }
    const again = question(lead.step, lang);
    return { handled: true, patch: { ...base, step: lead.step, unclear_count: count }, send: again ? [again] : [] };
  };
  if (input.kind === "other" || !input.text.trim()) return unclear();

  const go = (step: Step, fields: Partial<Lead>, extra: Outgoing[] = []): Turn => {
    const next = question(step, lang);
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
      const choice = input.choiceId ??
        (/demo|call|டெமோ|அழைப்பு/i.test(input.text)
          ? "next_demo"
          : /trial|link|ட்ரயல்|லிங்க்/i.test(input.text)
          ? "next_trial"
          : /passe|later|piragu|apram|பிறகு|அப்புறம்/i.test(input.text)
          ? "next_later"
          : null);
      if (choice === "next_demo") return go("demo_slot", { next_step: "demo" });
      if (choice === "next_trial") {
        return {
          handled: true,
          patch: { ...base, step: "done", status: "qualified", next_step: "trial", unclear_count: 0 },
          send: [{ type: "text", body: t.trial(TRIAL_LINK) }],
        };
      }
      if (choice === "next_later") {
        return {
          handled: true,
          patch: { ...base, step: "done", status: "qualified", next_step: "later", unclear_count: 0 },
          send: [{ type: "text", body: t.later(TRIAL_LINK) }],
        };
      }
      return unclear();
    }
    case "demo_slot": {
      const option = pickOption(input, SLOTS);
      const slot = option?.title ?? clean(input.text, 60);
      const shown = option ? titleIn(option, lang) : slot;
      return {
        handled: true,
        patch: { ...base, step: "done", status: "demo_booked", demo_slot: slot, unclear_count: 0 },
        send: [{ type: "text", body: t.booked(shown, TRIAL_LINK) }],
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
