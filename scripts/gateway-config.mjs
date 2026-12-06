import path from 'node:path';

export const PLUGIN_DIRS = ['plugins/github', 'plugins/qa', 'plugins/social', 'plugins/seo', 'plugins/ads', 'plugins/inbox', 'plugins/memory'];

/**
 * Three model tiers, so each kind of work runs on a model that fits its cost:
 * - plan: the most capable model, for the agents that decide what to do (Lead, Strategist).
 * - work: a mid model, for the agents that do the work (Marketer, SEO, Ads, Dev, QA).
 * - light: a small, cheap model for quick customer replies (Inbox) and for the team's
 *   internal chatter: session titles, summaries, compaction and same-agent helper runs.
 * Each tier can be changed with an environment variable (see .env.example).
 */
export const MODEL_TIERS = {
  plan: 'anthropic/claude-opus-5-5',
  work: 'anthropic/claude-sonnet-5-5',
  light: 'anthropic/claude-haiku-5-5',
};
// How hard each tier thinks before answering.
export const TIER_THINKING = { plan: 'high', work: 'medium', light: 'low' };
export const DEFAULT_MODEL = MODEL_TIERS.work;
export const INBOX_MODEL = MODEL_TIERS.light;
// Sites the SEO agent may crawl and measure. Override with ZYQENTRA_SEO_HOSTS (comma separated).
export const DEFAULT_SEO_HOSTS = ['zyoraerp.com', '*.zyoraerp.com'];
export const MANAGED_REPOSITORIES = ['dihaxn/Zyora-erp', 'dihaxn/Zyqentra'];
// Shared by every agent on top of the minimal profile.
// group:memory reads the agent's memory; zyqentra-memory lets it save to it and to the team notes.
const BASE_TOOLS = ['workboard', 'skills_read', 'skills_search', 'group:memory', 'zyqentra-memory', 'ask_user'];

/**
 * The team. Each agent gets the minimal profile plus only the tools its role needs.
 * Nobody gets a shell, file writes, plugin installs, gateway config, browser or desktop
 * control, and no tool can publish, spend money, message a customer, merge or push:
 * agents only queue proposals and drafts, and a signed-in human acts on them in the console.
 */
export const TEAM = [
  {
    id: 'lead',
    section: 'lead',
    tier: 'plan',
    name: 'Lead',
    emoji: '🧭',
    theme: 'project manager who runs the team',
    tools: [
      'agents_list', 'sessions_spawn', 'sessions_send', 'sessions_list', 'sessions_history', 'subagents', 'zyqentra-social',
      // Read-only views for the daily report: ad proposals, open conversations and new leads.
      'zyqentra_ads_list', 'zyqentra_inbox_list', 'zyqentra_inbox_leads',
    ],
    delegatesTo: ['strategist', 'marketer', 'seo', 'ads', 'dev', 'qa'],
  },
  {
    id: 'strategist',
    section: 'marketing',
    tier: 'plan',
    name: 'Strategist',
    emoji: '📈',
    theme: 'marketing decision maker',
    tools: ['group:web', 'zyqentra-social', 'zyqentra_ads_list', 'zyqentra_ads_insights', 'zyqentra_seo_search_performance'],
  },
  {
    id: 'marketer',
    section: 'marketing',
    tier: 'work',
    name: 'Marketer',
    emoji: '🎬',
    theme: 'content maker: posts, reels, stories and ad creatives',
    tools: ['image_generate', 'video_generate', 'view_image', 'web_fetch', 'zyqentra-social'],
  },
  {
    id: 'seo',
    section: 'marketing',
    tier: 'work',
    name: 'SEO',
    emoji: '🔎',
    theme: 'search visibility specialist',
    tools: ['group:web', 'zyqentra-seo'],
  },
  {
    id: 'ads',
    section: 'marketing',
    tier: 'work',
    name: 'Ads',
    emoji: '🎯',
    theme: 'paid campaign manager who proposes and never spends',
    tools: ['zyqentra-ads', 'zyqentra_social_list_posts', 'zyqentra_social_insights'],
  },
  {
    id: 'inbox',
    section: 'marketing',
    tier: 'light',
    name: 'Inbox',
    emoji: '💬',
    theme: 'customer messages and order intake',
    // Reads untrusted customer text, so it gets nothing else: no Workboard, memory, web or delegation.
    tools: ['zyqentra-inbox'],
    baseTools: false,
  },
  {
    id: 'dev',
    section: 'engineering',
    tier: 'work',
    name: 'Dev',
    emoji: '🛠️',
    theme: 'ZyoraERP engineer',
    tools: ['zyqentra-github', 'web_fetch'],
  },
  {
    id: 'qa',
    section: 'engineering',
    tier: 'work',
    name: 'QA',
    emoji: '🧪',
    theme: 'quality assurance tester',
    tools: ['zyqentra-qa', 'zyqentra-github'],
  },
];

export const TEAM_IDS = TEAM.map((agent) => agent.id);

/** Every tool any agent may call: the global ceiling. Per-agent lists narrow it. */
export const AGENT_TOOL_ALLOWLIST = [...new Set([...BASE_TOOLS, ...TEAM.flatMap((agent) => agent.tools)])];

export function agentToolList(agent) {
  return [...new Set([...(agent.baseTools === false ? [] : BASE_TOOLS), ...agent.tools])];
}

/** The model id for each tier: the defaults, then overrides. `model` (the older setting) sets the work tier. */
export function resolveModels({ model, models = {} } = {}) {
  return {
    plan: models.plan || MODEL_TIERS.plan,
    work: models.work || model || MODEL_TIERS.work,
    light: models.light || MODEL_TIERS.light,
  };
}

/** One agent's model setting. A planner falls back to the work model if its own is unavailable. */
export function agentModel(agent, tiers, inboxModel) {
  if (agent.id === 'inbox' && inboxModel) return inboxModel;
  const primary = tiers[agent.tier];
  return agent.tier === 'plan' && tiers.work !== primary ? { primary, fallbacks: [tiers.work] } : primary;
}

export function teamWorkspace(stateDir, id) {
  return path.join(stateDir, 'team', id);
}

/**
 * The Gateway settings Zyqentra depends on, as `openclaw config set` entries.
 * Kept declarative so the same list configures a laptop, the server and the tests.
 * Secrets are never part of it: they come from the Gateway's environment.
 */
export function gatewayConfigEntries({ root, erpCheckout, stateDir, contentDir, model, models, inboxModel, seoHosts }) {
  if (!path.isAbsolute(root)) throw new Error('root must be an absolute path');
  const state = stateDir ?? path.join(root, '.openclaw-dev', '.openclaw');
  const content = contentDir ?? path.join(root, '.zyqentra-data', 'content');
  if (!path.isAbsolute(state)) throw new Error('stateDir must be an absolute path');
  if (!path.isAbsolute(content)) throw new Error('ZYQENTRA_CONTENT_DIR must be an absolute path');
  if (erpCheckout !== undefined && !path.isAbsolute(erpCheckout)) {
    throw new Error('ZYQENTRA_QA_CHECKOUT must be an absolute path');
  }
  const qaConfig = {
    allowedHosts: ['zyoraerp.com', '*.zyoraerp.com', '*.vercel.app'],
    timeoutMinutes: 30,
    ...(erpCheckout ? { repoPath: erpCheckout } : {}),
  };
  const tiers = resolveModels({ model, models });
  return [
    ['gateway.mode', 'local'],
    ['agents.defaults.model.primary', tiers.work],
    // Internal chatter runs on the light model: session titles, summaries and recaps, the
    // summary written when a long conversation is compacted, and helper runs an agent starts
    // for itself. Work handed to another agent runs on that agent's own model.
    ['agents.defaults.utilityModel', tiers.light],
    ['agents.defaults.compaction.model', tiers.light],
    ['agents.defaults.subagents.model', tiers.light],
    ['tools.profile', 'minimal'],
    ['tools.alsoAllow', AGENT_TOOL_ALLOWLIST],
    ['tools.elevated.enabled', false],
    // Smoke tests drive their own Chromium; agents need neither browser nor desktop control.
    ['plugins.entries.browser.enabled', false],
    ['plugins.entries.cua-computer.enabled', false],
    ['plugins.load.paths', PLUGIN_DIRS.map((dir) => path.join(root, dir))],
    ['plugins.entries.workboard.enabled', true],
    ['plugins.entries.zyqentra-github.enabled', true],
    ['plugins.entries.zyqentra-github.config', { repositories: MANAGED_REPOSITORIES }],
    ['plugins.entries.zyqentra-qa.enabled', true],
    ['plugins.entries.zyqentra-qa.config', qaConfig],
    ['skills.load.extraDirs', [path.join(root, 'skills')]],
    // Social posts are only queued here; the console publishes them after a human approves.
    ['plugins.entries.zyqentra-social.enabled', true],
    ['plugins.entries.zyqentra-social.config', { contentDir: content, mediaRoots: [state] }],
    // Same pattern for ads and customer messages: agents write proposals and drafts into the
    // shared folder; the console, which holds the ads and messaging credentials, acts on them.
    ['plugins.entries.zyqentra-ads.enabled', true],
    ['plugins.entries.zyqentra-ads.config', { contentDir: content }],
    ['plugins.entries.zyqentra-inbox.enabled', true],
    ['plugins.entries.zyqentra-inbox.config', { contentDir: content }],
    // Lets agents save what they learn: their own MEMORY.md and daily notes, and shared team notes.
    ['plugins.entries.zyqentra-memory.enabled', true],
    ['plugins.entries.zyqentra-memory.config', { contentDir: content }],
    ['plugins.entries.zyqentra-seo.enabled', true],
    ['plugins.entries.zyqentra-seo.config', { allowedHosts: seoHosts?.length ? seoHosts : DEFAULT_SEO_HOSTS }],
    // The team. We write each agent's AGENTS.md and SOUL.md ourselves (scripts/setup-gateway.mjs).
    ['agents.ownership', 'explicit'],
    ['agents.defaults.skipBootstrap', true],
    ['agents.defaults.systemAgent.agentId', 'lead'],
    ...TEAM.map((agent) => [
      `agents.entries.${agent.id}`,
      {
        name: agent.name,
        workspace: teamWorkspace(state, agent.id),
        identity: { name: agent.name, emoji: agent.emoji, theme: agent.theme },
        tools: { profile: 'minimal', alsoAllow: agentToolList(agent) },
        subagents: { allowAgents: agent.delegatesTo ?? [] },
        model: agentModel(agent, tiers, inboxModel),
        thinkingDefault: TIER_THINKING[agent.tier],
      },
    ]),
  ];
}
