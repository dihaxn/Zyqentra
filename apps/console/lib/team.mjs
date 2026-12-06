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
    role: 'Posts and reels',
    summary: 'Captions, images, Reels, stories and carousels; queues posts for your approval.',
    tint: 'bg-rose-100 text-rose-900 dark:bg-rose-950 dark:text-rose-200',
    starters: ['Make a 10-second Reel about fast billing', 'Write 3 Facebook captions in Sinhala and English', 'Create an Instagram post for our web store builds'],
  },
  {
    id: 'seo',
    name: 'SEO',
    emoji: '🔎',
    role: 'Search visibility',
    summary: 'Audits your sites, plans keywords, writes page fixes and blog drafts as cards.',
    tint: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200',
    starters: ['Audit zyoraerp.com for search', 'What should we rank for in Sri Lanka?', 'Draft a blog post about POS systems for shops'],
  },
  {
    id: 'ads',
    name: 'Ads',
    emoji: '🎯',
    role: 'Campaigns and boosts',
    summary: 'Proposes campaigns and boosts with a budget for your approval, and reads the results.',
    tint: 'bg-orange-100 text-orange-900 dark:bg-orange-950 dark:text-orange-200',
    starters: ['Which post is worth boosting?', 'Propose a WhatsApp chat ad for LKR 1,000 a day', 'How did last week’s ads do?'],
  },
  {
    id: 'inbox',
    name: 'Inbox',
    emoji: '💬',
    role: 'Customer messages',
    summary: 'Drafts replies on Messenger, Instagram and WhatsApp and takes order details.',
    tint: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200',
    starters: ['Who is waiting for a reply?', 'Draft replies for the waiting conversations', 'What do customers ask most?'],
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
