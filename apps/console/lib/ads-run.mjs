// What happens when the owner acts on an ad proposal. Kept free of Next.js so it is tested
// directly; the server actions add the session check and call these.
import { readFileSync } from 'node:fs';
import { claimProposal, committedThisMonth, listProposals, parseAdApproval, readProposal, writeProposal } from './ads.mjs';
import { mediaPath, readPost } from './content.mjs';

const message = (error) => (error instanceof Error ? error.message : String(error));

/**
 * Approve a pending (or failed) proposal: check the caps, then create the campaign.
 * `api` is createAdsApi(...) or null when ads are not connected.
 */
export async function approveProposal({ dir, id, form, limits, api, now = Date.now }) {
  const current = readProposal(dir, id);
  const committed = committedThisMonth(listProposals(dir), now(), id);
  const approval = parseAdApproval(current, form, { limits, committed });
  if (approval.error) return { ok: false, message: approval.error };
  if (!api) return { ok: false, message: 'Ads are not connected yet: set META_ADS_ACCESS_TOKEN and META_AD_ACCOUNT_ID for the console.' };

  let claim;
  try {
    claim = claimProposal(dir, id, ['pending', 'failed'], now());
    const approvedAt = now();
    const review = { decision: 'approved', at: approvedAt };

    if (claim.proposal.kind === 'pause') {
      const target = readProposal(dir, claim.proposal.targetId);
      if (target.status !== 'active' || !target.meta?.campaignId) return { ok: false, message: `The campaign is ${target.status}; there is nothing to pause.` };
      await api.pause(target.meta.campaignId);
      writeProposal(dir, { ...target, status: 'paused', updatedAt: now() });
      writeProposal(dir, { ...claim.proposal, status: 'ended', updatedAt: now(), review });
      return { ok: true, message: `Paused “${target.name}”.` };
    }

    // "creating" already counts against the cap, so a second approval cannot overshoot meanwhile.
    const proposal = { ...claim.proposal, budget: approval.budget, status: 'creating', approvedAt, updatedAt: approvedAt, review, error: undefined };
    writeProposal(dir, proposal);
    try {
      const post = readPost(dir, proposal.postId);
      const media = post.media ? { ...post.media, bytes: readFileSync(mediaPath(dir, post.media.file)) } : null;
      const meta = await api.launch(proposal, post, media, approvedAt);
      writeProposal(dir, { ...proposal, status: 'active', meta, updatedAt: now() });
      return { ok: true, message: `Running until ${new Date(meta.endsAt).toLocaleDateString()}. Meta reviews new ads first, usually within a day.` };
    } catch (error) {
      // Nothing was switched on: release the budget and show why.
      writeProposal(dir, { ...proposal, status: 'failed', approvedAt: undefined, error: message(error), updatedAt: now() });
      return { ok: false, message: `Not launched: ${message(error)}` };
    }
  } catch (error) {
    return { ok: false, message: message(error) };
  } finally {
    claim?.release();
  }
}

export function rejectProposal({ dir, id, note, now = Date.now }) {
  const proposal = readProposal(dir, id);
  if (!['pending', 'failed'].includes(proposal.status)) return { ok: false, message: `This proposal is ${proposal.status}.` };
  const text = String(note ?? '').trim().slice(0, 1000);
  writeProposal(dir, { ...proposal, status: 'rejected', updatedAt: now(), review: { decision: 'rejected', at: now(), ...(text ? { note: text } : {}) } });
  return { ok: true, message: text ? 'Rejected. The Ads agent will see your note.' : 'Rejected.' };
}

/** The owner pauses a running campaign directly. */
export async function pauseCampaign({ dir, id, api, now = Date.now }) {
  if (!api) return { ok: false, message: 'Ads are not connected.' };
  let claim;
  try {
    claim = claimProposal(dir, id, ['active'], now());
    await api.pause(claim.proposal.meta.campaignId);
    writeProposal(dir, { ...claim.proposal, status: 'paused', updatedAt: now() });
    return { ok: true, message: 'Paused. It will not spend more.' };
  } catch (error) {
    return { ok: false, message: message(error) };
  } finally {
    claim?.release();
  }
}

/**
 * Housekeeping for the background worker: save fresh results for running campaigns and mark
 * the ones past their end date as ended. Never changes anything at Meta.
 */
export async function refreshCampaigns({ dir, api, now = Date.now }) {
  let changed = 0;
  for (const proposal of listProposals(dir)) {
    if (!['active', 'paused'].includes(proposal.status) || !proposal.meta?.campaignId) continue;
    const ended = proposal.status === 'active' && Date.parse(proposal.meta.endsAt) <= now();
    let results = proposal.results;
    if (api) results = await api.results(proposal.meta.campaignId, now()).catch(() => proposal.results);
    if (!ended && results === proposal.results) continue;
    // Re-read: the owner may have paused it while we were asking Meta.
    const fresh = readProposal(dir, proposal.id);
    if (fresh.status !== proposal.status) continue;
    writeProposal(dir, { ...fresh, ...(results ? { results } : {}), status: ended ? 'ended' : fresh.status, updatedAt: now() });
    changed += 1;
  }
  return changed;
}
