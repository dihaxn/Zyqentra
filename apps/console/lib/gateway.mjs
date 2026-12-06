import 'server-only';
import { callGateway } from './gateway-client.mjs';

export { callGateway };

/** Every card on a board, following the Workboard's cursor pages (bounded). */
export async function listAllCards(boardId, maxPages = 10) {
  const cards = [];
  let after;
  for (let page = 0; page < maxPages; page += 1) {
    const result = await callGateway('workboard.cards.list', {
      ...(boardId ? { boardId } : {}),
      ...(after ? { after } : {}),
    });
    cards.push(...(result.cards ?? []));
    if (!result.nextCursor) return { cards, complete: true };
    after = result.nextCursor;
  }
  return { cards, complete: false };
}
