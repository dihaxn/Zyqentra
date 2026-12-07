// The only Gateway methods the console may call. Anything else (config, exec,
// plugin management) stays in OpenClaw's own Control UI for administrators.
export const ALLOWED_METHODS = new Set([
  'health',
  'status',
  'workboard.boards.list',
  'workboard.cards.list',
  'workboard.cards.stats',
  'workboard.cards.create',
  'workboard.cards.move',
  'workboard.cards.dispatch',
  // The background worker moves assigned To do cards to Ready; dependencies still hold them.
  'workboard.cards.promote',
  // Team page and chat with the team's agents.
  'agents.list',
  'chat.history',
  'chat.send',
  // Activity page: every session an agent is working in (read-only).
  'sessions.list',
]);

export function assertAllowedMethod(method) {
  if (!ALLOWED_METHODS.has(method)) {
    throw new Error(`The console may not call ${method}.`);
  }
}
