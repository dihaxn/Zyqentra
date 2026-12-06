import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { DEFAULT_MODEL, gatewayConfigEntries } from './gateway-config.mjs';

test('points the Gateway at the repo plugins and skills', () => {
  const entries = Object.fromEntries(gatewayConfigEntries({ root: '/srv/zyqentra', erpCheckout: '/srv/zyora-erp' }));
  assert.deepEqual(
    entries['plugins.load.paths'],
    // path.join, so the expectation also holds on Windows, where separators are backslashes.
    ['github', 'qa', 'social', 'seo', 'ads', 'inbox', 'memory'].map((name) => path.join('/srv/zyqentra', 'plugins', name)),
  );
  assert.deepEqual(entries['skills.load.extraDirs'], [path.join('/srv/zyqentra', 'skills')]);
  assert.equal(entries['plugins.entries.workboard.enabled'], true);
  assert.equal(entries['plugins.entries.zyqentra-qa.config'].repoPath, '/srv/zyora-erp');
  assert.equal(entries['agents.defaults.model.primary'], DEFAULT_MODEL);
});

test('leaves repoPath out when no checkout is given', () => {
  const entries = Object.fromEntries(gatewayConfigEntries({ root: '/srv/zyqentra' }));
  assert.equal('repoPath' in entries['plugins.entries.zyqentra-qa.config'], false);
});

test('never writes secrets into config', () => {
  const text = JSON.stringify(gatewayConfigEntries({ root: '/srv/zyqentra', erpCheckout: '/srv/zyora-erp' }));
  assert.doesNotMatch(text, /token|secret|password|api[_-]?key/i);
});

test('rejects relative paths', () => {
  assert.throws(() => gatewayConfigEntries({ root: 'zyqentra' }), /absolute/);
  assert.throws(() => gatewayConfigEntries({ root: '/srv/zyqentra', erpCheckout: '../erp' }), /absolute/);
});

test('.env parsing for the dev gateway', async () => {
  const { parseEnv } = await import('./dev-gateway.mjs');
  assert.deepEqual(parseEnv('# comment\nA=1\nB="two words"\n  C = \'x\' \nbad line\nD=\n'), { A: '1', B: 'two words', C: 'x', D: '' });
});

test('plugin runtime dependencies merge, and conflicts are refused', async () => {
  const { mergeDependencies } = await import('./pack-plugins.mjs');
  assert.deepEqual(
    mergeDependencies([
      { name: 'a', dependencies: { typebox: '^1.1.38', zeta: '1.0.0' } },
      { name: 'b', dependencies: { typebox: '^1.1.38', 'playwright-core': '1.63.0' } },
    ]),
    { 'playwright-core': '1.63.0', typebox: '^1.1.38', zeta: '1.0.0' },
  );
  assert.throws(
    () => mergeDependencies([{ name: 'a', dependencies: { x: '1' } }, { name: 'b', dependencies: { x: '2' } }]),
    /wants x@2/,
  );
});

test('agents get a minimal tool profile with only Zyqentra, Workboard, skills and memory on top', async () => {
  const { AGENT_TOOL_ALLOWLIST } = await import('./gateway-config.mjs');
  const entries = Object.fromEntries(gatewayConfigEntries({ root: '/srv/zyqentra' }));
  assert.equal(entries['tools.profile'], 'minimal');
  assert.deepEqual(entries['tools.alsoAllow'], AGENT_TOOL_ALLOWLIST);
  assert.equal(entries['tools.elevated.enabled'], false);
  assert.equal(entries['plugins.entries.browser.enabled'], false);
  assert.equal(entries['plugins.entries.cua-computer.enabled'], false);
  for (const risky of RISKY_TOOLS) {
    assert.equal(AGENT_TOOL_ALLOWLIST.includes(risky), false, risky);
  }
});

const RISKY_TOOLS = ['exec', 'group:runtime', 'group:fs', 'write', 'edit', 'apply_patch', 'plugins', 'gateway', 'group:automation', 'cron', 'automations', 'browser', 'computer', 'group:plugins', 'group:openclaw', 'message', 'group:messaging', 'nodes', 'openclaw'];

test('eight team agents, each with the minimal profile and only its own tools', async () => {
  const { TEAM, TEAM_IDS } = await import('./gateway-config.mjs');
  const entries = Object.fromEntries(gatewayConfigEntries({ root: '/srv/zyqentra', stateDir: '/var/oc', contentDir: '/data/content' }));
  assert.deepEqual(TEAM_IDS, ['lead', 'strategist', 'marketer', 'seo', 'ads', 'inbox', 'dev', 'qa']);
  assert.equal(entries['agents.ownership'], 'explicit');
  assert.equal(entries['agents.defaults.systemAgent.agentId'], 'lead');
  for (const agent of TEAM) {
    const entry = entries[`agents.entries.${agent.id}`];
    assert.equal(entry.workspace, path.join('/var/oc', 'team', agent.id));
    assert.equal(entry.tools.profile, 'minimal');
    for (const risky of RISKY_TOOLS) assert.equal(entry.tools.alsoAllow.includes(risky), false, `${agent.id}: ${risky}`);
  }
  const tools = (id) => entries[`agents.entries.${id}`].tools.alsoAllow;
  const having = (tool) => TEAM.filter((agent) => tools(agent.id).includes(tool)).map((agent) => agent.id);
  // Only the marketer makes media; only the lead delegates; nobody but dev/qa touches GitHub.
  assert.deepEqual(having('video_generate'), ['marketer']);
  assert.deepEqual(having('sessions_spawn'), ['lead']);
  assert.deepEqual(having('zyqentra-github'), ['dev', 'qa']);
  assert.deepEqual(entries['agents.entries.lead'].subagents.allowAgents, ['strategist', 'marketer', 'seo', 'ads', 'dev', 'qa']);
  assert.deepEqual(entries['agents.entries.marketer'].subagents.allowAgents, []);
  assert.deepEqual(entries['plugins.entries.zyqentra-social.config'], { contentDir: '/data/content', mediaRoots: ['/var/oc'] });
  // Only the ads agent can propose spend; only the inbox agent can draft customer replies.
  assert.deepEqual(having('zyqentra-ads'), ['ads']);
  assert.deepEqual(having('zyqentra_ads_propose'), []);
  assert.deepEqual(having('zyqentra-inbox'), ['inbox']);
  assert.deepEqual(having('zyqentra_inbox_draft_reply'), []);
  assert.deepEqual(having('zyqentra-seo'), ['seo']);
  assert.deepEqual(entries['plugins.entries.zyqentra-ads.config'], { contentDir: '/data/content' });
  assert.deepEqual(entries['plugins.entries.zyqentra-inbox.config'], { contentDir: '/data/content' });
  // Everyone but the inbox agent can save memory and team notes.
  assert.deepEqual(having('zyqentra-memory'), ['lead', 'strategist', 'marketer', 'seo', 'ads', 'dev', 'qa']);
  assert.deepEqual(entries['plugins.entries.zyqentra-memory.config'], { contentDir: '/data/content' });
});

test('three model tiers: planners, workers and a light model for internal chatter', async () => {
  const { MODEL_TIERS } = await import('./gateway-config.mjs');
  const entries = Object.fromEntries(gatewayConfigEntries({ root: '/srv/zyqentra' }));
  const agent = (id) => entries[`agents.entries.${id}`];
  for (const id of ['lead', 'strategist']) {
    assert.deepEqual(agent(id).model, { primary: MODEL_TIERS.plan, fallbacks: [MODEL_TIERS.work] }, id);
    assert.equal(agent(id).thinkingDefault, 'high', id);
  }
  for (const id of ['marketer', 'seo', 'ads', 'dev', 'qa']) {
    assert.equal(agent(id).model, MODEL_TIERS.work, id);
    assert.equal(agent(id).thinkingDefault, 'medium', id);
  }
  assert.equal(agent('inbox').model, MODEL_TIERS.light);
  assert.equal(entries['agents.defaults.model.primary'], MODEL_TIERS.work);
  for (const key of ['agents.defaults.utilityModel', 'agents.defaults.compaction.model', 'agents.defaults.subagents.model']) {
    assert.equal(entries[key], MODEL_TIERS.light, key);
  }
  assert.match(MODEL_TIERS.plan, /^anthropic\/claude-opus-/);
  assert.match(MODEL_TIERS.work, /^anthropic\/claude-sonnet-/);
  assert.match(MODEL_TIERS.light, /^anthropic\/claude-haiku-/);

  // Each tier can be changed; the older single setting still sets the work tier.
  const custom = Object.fromEntries(
    gatewayConfigEntries({ root: '/srv/zyqentra', model: 'anthropic/old', models: { plan: 'anthropic/p', light: 'anthropic/l' } }),
  );
  assert.deepEqual(custom['agents.entries.lead'].model, { primary: 'anthropic/p', fallbacks: ['anthropic/old'] });
  assert.equal(custom['agents.entries.seo'].model, 'anthropic/old');
  assert.equal(custom['agents.entries.inbox'].model, 'anthropic/l');
  assert.equal(custom['agents.defaults.utilityModel'], 'anthropic/l');
  // No fallback to itself when plan and work are the same model.
  const same = Object.fromEntries(gatewayConfigEntries({ root: '/srv/zyqentra', models: { plan: 'anthropic/x', work: 'anthropic/x' } }));
  assert.equal(same['agents.entries.lead'].model, 'anthropic/x');
});

test('the inbox agent reads untrusted customer text, so it gets its own tools and nothing else', async () => {
  const { INBOX_MODEL } = await import('./gateway-config.mjs');
  const entries = Object.fromEntries(gatewayConfigEntries({ root: '/srv/zyqentra' }));
  const inbox = entries['agents.entries.inbox'];
  assert.deepEqual(inbox.tools.alsoAllow, ['zyqentra-inbox']);
  assert.deepEqual(inbox.subagents.allowAgents, []);
  assert.equal(inbox.model, INBOX_MODEL);
  assert.equal(entries['agents.entries.lead'].subagents.allowAgents.includes('inbox'), false);
  const custom = Object.fromEntries(gatewayConfigEntries({ root: '/srv/zyqentra', inboxModel: 'anthropic/claude-sonnet-5-5', seoHosts: ['zyqentra.com'] }));
  assert.equal(custom['agents.entries.inbox'].model, 'anthropic/claude-sonnet-5-5');
  assert.deepEqual(custom['plugins.entries.zyqentra-seo.config'], { allowedHosts: ['zyqentra.com'] });
});

test('each agent workspace gets its role, the team rules and the company profile', async () => {
  const { agentInstructions } = await import('./setup-gateway.mjs');
  // fileURLToPath, not URL.pathname: on Windows the latter gives "/C:/...", which is not a real path.
  const teamDir = fileURLToPath(new URL('../team/', import.meta.url));
  const { TEAM_IDS } = await import('./gateway-config.mjs');
  for (const id of TEAM_IDS) assert.match(agentInstructions(teamDir, id), /# Your role: /, id);
  const text = agentInstructions(teamDir, 'marketer');
  assert.match(text, /Your role: Marketer/);
  assert.match(text, /Nothing goes public without the human/);
  assert.match(text, /Company profile: Zyqentra/);
});

test('team schedules target team agents with unique keys', async () => {
  const { SCHEDULES } = await import('./team-schedules.mjs');
  const { TEAM_IDS } = await import('./gateway-config.mjs');
  assert.equal(new Set(SCHEDULES.map((job) => job.key)).size, SCHEDULES.length);
  for (const job of SCHEDULES) {
    assert.ok(TEAM_IDS.includes(job.agent), job.key);
    assert.match(job.cron, /^[\d*,/-]+ [\d*,/-]+ [\d*,/-]+ [\d*,/-]+ [\d*,/-]+$/);
  }
});

test('team schedules retry only while the Gateway is starting', async () => {
  const { isStartupDelay } = await import('./team-schedules.mjs');
  assert.equal(isStartupDelay('Agent lead has not completed startup inspection and preparation.'), true);
  assert.equal(isStartupDelay('connect ECONNREFUSED 127.0.0.1:18789'), true);
  assert.equal(isStartupDelay('invalid cron expression'), false);
});
