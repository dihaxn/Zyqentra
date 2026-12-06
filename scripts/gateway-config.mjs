import path from 'node:path';

export const PLUGIN_DIRS = ['plugins/github', 'plugins/qa', 'plugins/social'];
export const DEFAULT_MODEL = 'anthropic/claude-sonnet-5-5';
export const MANAGED_REPOSITORIES = ['dihaxn/Zyora-erp', 'dihaxn/Zyqentra'];
// Shared by every agent on top of the minimal profile.
const BASE_TOOLS = ['workboard', 'skills_read', 'skills_search', 'group:memory', 'ask_user'];

/**
 * The team. Each agent gets the minimal profile plus only the tools its role needs.
 * Nobody gets a shell, file writes, plugin installs, gateway config, browser or desktop
 * control, and no tool can publish, spend money, merge or push.
 */
export const TEAM = [
  {
    id: 'lead',
    name: 'Lead',
    emoji: '🧭',
    theme: 'project manager who runs the team',
    tools: ['agents_list', 'sessions_spawn', 'sessions_send', 'sessions_list', 'sessions_history', 'subagents', 'zyqentra-social'],
    delegatesTo: ['strategist', 'marketer', 'dev', 'qa'],
  },
  {
    id: 'strategist',
    name: 'Strategist',
    emoji: '📈',
    theme: 'marketing decision maker',
    tools: ['group:web', 'zyqentra-social'],
  },
  {
    id: 'marketer',
    name: 'Marketer',
    emoji: '🎬',
    theme: 'content and ad creative maker',
    tools: ['image_generate', 'video_generate', 'view_image', 'web_fetch', 'zyqentra-social'],
  },
  {
    id: 'dev',
    name: 'Dev',
    emoji: '🛠️',
    theme: 'ZyoraERP engineer',
    tools: ['zyqentra-github', 'web_fetch'],
  },
  {
    id: 'qa',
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
  return [...new Set([...BASE_TOOLS, ...agent.tools])];
}

export function teamWorkspace(stateDir, id) {
  return path.join(stateDir, 'team', id);
}

/**
 * The Gateway settings Zyqentra depends on, as `openclaw config set` entries.
 * Kept declarative so the same list configures a laptop, the server and the tests.
 * Secrets are never part of it: they come from the Gateway's environment.
 */
export function gatewayConfigEntries({ root, erpCheckout, stateDir, contentDir, model = DEFAULT_MODEL }) {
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
  return [
    ['gateway.mode', 'local'],
    ['agents.defaults.model.primary', model],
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
      },
    ]),
  ];
}
