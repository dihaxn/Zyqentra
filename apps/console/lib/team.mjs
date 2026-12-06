// The team as the console shows it. Ids must match scripts/gateway-config.mjs (a test checks).
// `tint` classes are written out in full so Tailwind keeps them.
export const TEAM = [
  {
    id: 'lead',
    name: 'Lead',
    emoji: '🧭',
    role: 'Project manager',
    summary: 'Turns your goals into cards, assigns the team, follows up and reports daily.',
    tint: 'bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200',
    starters: ['What is the team working on today?', 'Plan this week’s marketing for ZyoraERP', 'Give me a daily report'],
  },
  {
    id: 'strategist',
    name: 'Strategist',
    emoji: '📈',
    role: 'Marketing decisions',
    summary: 'Research, campaign and ad plans, what to post where and when, reads results.',
    tint: 'bg-violet-100 text-violet-900 dark:bg-violet-950 dark:text-violet-200',
    starters: ['Who are ZyoraERP’s competitors in Sri Lanka?', 'Plan a 2-week Facebook and TikTok campaign', 'Draft a Meta ad plan with a LKR 30,000 budget'],
  },
  {
    id: 'marketer',
    name: 'Marketer',
    emoji: '🎬',
    role: 'Content and ads',
    summary: 'Captions, ad copy, images and short videos; queues posts for your approval.',
    tint: 'bg-rose-100 text-rose-900 dark:bg-rose-950 dark:text-rose-200',
    starters: ['Make a 10-second TikTok about fast billing', 'Write 3 Facebook captions in Sinhala and English', 'Create an Instagram post for our web store builds'],
  },
  {
    id: 'dev',
    name: 'Dev',
    emoji: '🛠️',
    role: 'ZyoraERP engineering',
    summary: 'Triages issues, writes implementation plans, reviews pull requests.',
    tint: 'bg-teal-100 text-teal-900 dark:bg-teal-950 dark:text-teal-200',
    starters: ['Triage the open ZyoraERP issues', 'Review the latest pull request', 'Plan a receipt printing fix'],
  },
  {
    id: 'qa',
    name: 'QA',
    emoji: '🧪',
    role: 'Quality assurance',
    summary: 'Runs checks, smoke-tests previews and audits landing pages.',
    tint: 'bg-lime-100 text-lime-900 dark:bg-lime-950 dark:text-lime-200',
    starters: ['Audit the zyoraerp.com landing page', 'Smoke-test the latest preview', 'Which PRs are ready to verify?'],
  },
];

export const TEAM_IDS = TEAM.map((agent) => agent.id);

export function teamMember(id) {
  return TEAM.find((agent) => agent.id === id) ?? null;
}

export function mainSessionKey(agentId) {
  if (!TEAM_IDS.includes(agentId)) throw new Error('Unknown agent.');
  return `agent:${agentId}:main`;
}
