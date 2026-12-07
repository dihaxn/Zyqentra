// Starts the team's Workboard cards without waiting for the Lead to hand each one out.
// Every pass: assigned "To do" cards move to "Ready" (the Workboard keeps a card that waits on
// another card where it is), then the Workboard starts ready cards: at most 3 per pass and one
// per agent, skipping agents that already have a card running or in review.
// Nothing here can publish, spend or message anyone: the agents only queue posts, ad proposals
// and drafts, which still wait for the owner on the Content, Ads and Inbox pages.
// Keep a card from starting by leaving it in Backlog. Set ZYQENTRA_AUTO_WORK=off to stop this.
import { TEAM_IDS } from './team.mjs';

// The Inbox agent reads untrusted customer text, so it only ever works from the inbox pass.
export const AUTO_WORK_AGENTS = TEAM_IDS.filter((id) => id !== 'inbox');

export function autoWorkEnabled(env = process.env) {
  return !/^(off|false|0|no)$/i.test(String(env.ZYQENTRA_AUTO_WORK ?? '').trim());
}

/** Cards the pass may move to Ready: To do, assigned to a team agent, not archived or claimed. */
export function cardsToPromote(cards) {
  return (cards ?? []).filter(
    (card) =>
      card?.status === 'todo' &&
      AUTO_WORK_AGENTS.includes(card.agentId) &&
      !card.metadata?.archivedAt &&
      !card.metadata?.claim,
  );
}

async function allCards(callGateway, maxPages = 10) {
  const cards = [];
  let after;
  for (let page = 0; page < maxPages; page += 1) {
    const result = await callGateway('workboard.cards.list', after ? { after } : {});
    cards.push(...(result?.cards ?? []));
    if (!result?.nextCursor) break;
    after = result.nextCursor;
  }
  return cards;
}

/** One pass. Returns what moved and what started; a card held by its dependencies is not an error. */
export async function startTeamWork({ callGateway }) {
  const report = { promoted: [], held: [], started: [], errors: [] };
  for (const card of cardsToPromote(await allCards(callGateway))) {
    try {
      await callGateway('workboard.cards.promote', { id: card.id });
      report.promoted.push(card.title);
    } catch (error) {
      report.held.push(`${card.title}: ${error instanceof Error ? error.message : error}`);
    }
  }
  const result = await callGateway('workboard.cards.dispatch', {});
  report.started = (result?.started ?? []).map((start) => start.title ?? start.cardId);
  report.errors = (result?.startFailures ?? []).map((failure) => `could not start ${failure.title ?? failure.cardId}: ${failure.error ?? failure.message ?? 'unknown error'}`);
  return report;
}
