// Ad proposals on disk, shared with the Gateway's zyqentra-ads plugin.
// Format: <dir>/ads/<id>.json (version 1). Agents only create `pending` proposals; every other
// status change happens here, after a signed-in human acts. The caps are enforced here, at
// approval time, whatever the proposal says.
import { randomBytes } from 'node:crypto';
import { closeSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export const PROPOSAL_ID = /^ad-\d{8}-[0-9a-f]{10}$/;
export const KIND_LABELS = { boost: 'Boost a post', messages: 'Chat ad', traffic: 'Website ad', pause: 'Pause request' };
export const DESTINATION_LABELS = { whatsapp: 'WhatsApp', messenger: 'Messenger', instagram: 'Instagram DM', facebook: 'Facebook' };
// Money is or may still be committed in these states: they count against the monthly cap.
export const COMMITTED = new Set(['creating', 'active', 'paused', 'ended']);
export const MAX_DAYS = 30;
// Currencies Meta bills in hundredths; budgets are sent in that smallest unit.
const CURRENCIES = new Set(['LKR', 'USD', 'EUR', 'GBP', 'INR', 'AUD', 'SGD', 'AED']);

function adsDir(dir) {
  return path.join(dir, 'ads');
}

function writeAtomic(file, data) {
  const tmp = `${file}.${randomBytes(4).toString('hex')}.tmp`;
  writeFileSync(tmp, data);
  renameSync(tmp, file);
}

/** The caps, from the console's environment. Placeholders until the owner sets their own. */
export function adLimits(env = process.env) {
  const amount = (value, fallback) => (Number(value) > 0 ? Number(value) : fallback);
  const currency = String(env.ZYQENTRA_ADS_CURRENCY || 'LKR').toUpperCase();
  if (!CURRENCIES.has(currency)) throw new Error(`ZYQENTRA_ADS_CURRENCY ${currency} is not supported (${[...CURRENCIES].join(', ')}).`);
  return { currency, dailyCap: amount(env.ZYQENTRA_ADS_DAILY_CAP, 1500), monthlyCap: amount(env.ZYQENTRA_ADS_MONTHLY_CAP, 20000) };
}

/** Tell the agents which caps apply, so they propose inside them. */
export function writeLimits(dir, limits) {
  mkdirSync(adsDir(dir), { recursive: true });
  const file = path.join(adsDir(dir), 'limits.json');
  const next = `${JSON.stringify(limits, null, 2)}\n`;
  try {
    if (readFileSync(file, 'utf8') === next) return;
  } catch {
    // Not written yet.
  }
  writeAtomic(file, next);
}

export function readProposal(dir, id) {
  if (!PROPOSAL_ID.test(id)) throw new Error('Unknown proposal.');
  const proposal = JSON.parse(readFileSync(path.join(adsDir(dir), `${id}.json`), 'utf8'));
  if (proposal?.v !== 1 || proposal.id !== id) throw new Error('Unreadable proposal.');
  return proposal;
}

export function writeProposal(dir, proposal) {
  writeAtomic(path.join(adsDir(dir), `${proposal.id}.json`), `${JSON.stringify(proposal, null, 2)}\n`);
}

export function listProposals(dir) {
  let files = [];
  try {
    files = readdirSync(adsDir(dir)).filter((file) => file.endsWith('.json'));
  } catch {
    return [];
  }
  const proposals = [];
  for (const file of files) {
    const id = file.slice(0, -5);
    if (!PROPOSAL_ID.test(id)) continue;
    try {
      proposals.push(readProposal(dir, id));
    } catch {
      // A half-written or foreign file: skip it.
    }
  }
  return proposals.sort((a, b) => b.createdAt - a.createdAt);
}

export function groupProposals(proposals) {
  return {
    review: proposals.filter((proposal) => proposal.status === 'pending' || proposal.status === 'failed'),
    running: proposals.filter((proposal) => proposal.status === 'active' || proposal.status === 'creating' || proposal.status === 'paused'),
    history: proposals.filter((proposal) => proposal.status === 'ended' || proposal.status === 'rejected'),
  };
}

/** The calendar month a timestamp falls in, in Sri Lanka time (UTC+5:30, no daylight saving). */
export function monthKey(ms) {
  return new Date(ms + 5.5 * 3_600_000).toISOString().slice(0, 7);
}

/** Budget this month's approved proposals already commit, optionally leaving one out. */
export function committedThisMonth(proposals, now, exceptId) {
  const month = monthKey(now);
  return proposals
    .filter((proposal) => proposal.id !== exceptId && proposal.budget && COMMITTED.has(proposal.status) && monthKey(proposal.approvedAt ?? proposal.updatedAt) === month)
    .reduce((sum, proposal) => sum + (proposal.budget.total ?? 0), 0);
}

/**
 * Validate the approval form against the caps. The owner may change the daily budget and the
 * number of days; nothing over a cap gets through, whoever asks.
 */
export function parseAdApproval(proposal, form, { limits, committed }) {
  if (proposal.kind === 'pause') return { budget: null };
  if (!proposal.budget) return { error: 'This proposal has no budget.' };
  if (proposal.budget.currency !== limits.currency) {
    return { error: `This proposal is in ${proposal.budget.currency}, but the console is set to ${limits.currency}. Reject it and ask for a new one.` };
  }
  const raw = (name, fallback) => {
    const value = form.get(name);
    return typeof value === 'string' && value.trim() !== '' ? Number(value) : fallback;
  };
  const daily = raw('daily', proposal.budget.daily);
  const days = Math.trunc(raw('days', proposal.budget.days));
  if (!Number.isFinite(daily) || daily <= 0) return { error: 'Enter a daily budget above zero.' };
  if (!Number.isFinite(days) || days < 1 || days > MAX_DAYS) return { error: `Run it for 1 to ${MAX_DAYS} days.` };
  if (daily > limits.dailyCap) return { error: `The daily budget is over your cap of ${limits.currency} ${limits.dailyCap}. Raise ZYQENTRA_ADS_DAILY_CAP to allow more.` };
  const total = Math.round(daily * days * 100) / 100;
  if (committed + total > limits.monthlyCap) {
    return {
      error: `This commits ${limits.currency} ${total}, but only ${limits.currency} ${Math.max(0, limits.monthlyCap - committed)} is left under this month's cap of ${limits.monthlyCap}.`,
    };
  }
  return { budget: { currency: limits.currency, daily, days, total } };
}

/** Meta budgets are integers in the currency's smallest unit. */
export function minorUnits(amount) {
  return Math.round(amount * 100);
}

/**
 * Hold a proposal for one launch. The lock file is created exclusively, so two clicks
 * (or two browser tabs) can never create the same campaign twice.
 */
export function claimProposal(dir, id, allowed, now = Date.now()) {
  const lock = path.join(adsDir(dir), `${id}.lock`);
  let handle;
  try {
    handle = openSync(lock, 'wx');
  } catch {
    try {
      if (now - statSync(lock).mtimeMs < 15 * 60_000) throw new Error('This proposal is already being handled.');
      rmSync(lock, { force: true });
      handle = openSync(lock, 'wx');
    } catch (error) {
      throw error instanceof Error && /already/.test(error.message) ? error : new Error('This proposal is already being handled.');
    }
  }
  closeSync(handle);
  try {
    const proposal = readProposal(dir, id);
    if (!allowed.includes(proposal.status)) throw new Error(`This proposal is ${proposal.status}.`);
    return { proposal, release: () => rmSync(lock, { force: true }) };
  } catch (error) {
    rmSync(lock, { force: true });
    throw error;
  }
}
