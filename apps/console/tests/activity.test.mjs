import assert from 'node:assert/strict';
import { test } from 'node:test';
import { activitySession, busyAgents, describeSession, groupActivity, sessionAgent, sessionOrigin, sessionState } from '../lib/activity.mjs';
import { chatItems } from '../lib/chat.mjs';
import { assertAllowedMethod } from '../lib/gateway-methods.mjs';

const leadChat = { key: 'agent:lead:main', agentId: 'lead', isMain: true, createdVia: 'operator', status: 'done', lastActivityAt: 2000 };
const devTask = {
  key: 'agent:dev:subagent:221330a5-e95c-42b8-83e4-00c077eaa94c',
  agentId: 'dev',
  classification: 'subagent',
  createdVia: 'spawn',
  spawnedBy: 'agent:lead:main',
  hasActiveRun: true,
  lastActivityAt: 1000,
  totalTokens: 1200,
};

test('only the team’s own session keys count', () => {
  assert.equal(sessionAgent('agent:dev:main'), 'dev');
  assert.equal(sessionAgent(devTask.key), 'dev');
  for (const key of ['agent:main:main', 'agent:stranger:main', 'dev:main', 'agent:dev:', 'agent:dev:main x', null, 42]) {
    assert.equal(sessionAgent(key), null, String(key));
  }
});

test('sessions say where they came from', () => {
  assert.deepEqual(sessionOrigin(leadChat), { kind: 'chat', label: 'Own chat' });
  assert.deepEqual(sessionOrigin(devTask), { kind: 'handoff', label: 'Task from Lead' });
  assert.equal(sessionOrigin({ ...devTask, spawnedBy: 'agent:dev:main' }).label, 'Helper task');
  assert.equal(sessionOrigin({ key: 'agent:seo:cron:x', createdVia: 'cron' }).kind, 'schedule');
  assert.equal(sessionOrigin({ key: 'agent:inbox:conv:1', createdVia: 'plugin' }).label, 'Conversation');
});

test('run states', () => {
  assert.equal(sessionState(devTask), 'working');
  assert.equal(sessionState(leadChat), 'done');
  assert.equal(sessionState({ status: 'failed' }), 'failed');
  assert.equal(sessionState({ abortedLastRun: true }), 'stopped');
  assert.equal(sessionState({}), 'idle');
});

test('groups by agent, working first, and ignores sessions outside the team', () => {
  const agents = groupActivity([leadChat, devTask, { key: 'agent:main:main', hasActiveRun: true }, { ...leadChat, key: 'agent:lead:x', archived: true }]);
  assert.equal(agents.length, 8);
  assert.equal(agents[0].id, 'dev');
  assert.equal(agents[0].working, true);
  assert.equal(agents[0].sessions[0].tokens, 1200);
  assert.equal(agents[1].id, 'lead');
  assert.equal(agents[1].sessions.length, 1);
  assert.equal(agents.filter((agent) => agent.sessions.length > 0).length, 2);
  assert.equal(activitySession({ ...devTask, agentId: 'lead' }), null);
});

test('busy covers every session, not only the main chat', () => {
  const busy = busyAgents([leadChat, devTask, { key: 'agent:main:main', hasActiveRun: true }]);
  assert.equal(busy.dev, true);
  assert.equal(busy.lead, false);
  assert.equal('main' in busy, false);
});

test('a session’s task, latest steps, reply and a failure after it', () => {
  const items = [
    { kind: 'user', text: 'Check GitHub access' },
    { kind: 'activity', text: 'Used zyqentra_github_list_issues' },
    { kind: 'agent', text: 'Repo reachable, 3 open issues.' },
    { kind: 'user', text: 'Now list PRs' },
    { kind: 'error', text: 'zyqentra_github_list_pull_requests: rate limited' },
  ];
  const handoff = describeSession(items, 'handoff');
  assert.equal(handoff.task, 'Check GitHub access');
  assert.deepEqual(handoff.steps, ['Used zyqentra_github_list_issues']);
  assert.equal(handoff.reply, 'Repo reachable, 3 open issues.');
  assert.match(handoff.error, /rate limited/);
  const chat = describeSession(items, 'chat');
  assert.equal(chat.task, 'Now list PRs');
  assert.equal(chat.reply, null);
  assert.equal(describeSession([{ kind: 'agent', text: 'x'.repeat(2000) }], 'chat').reply.length, 600);
  assert.deepEqual(describeSession(undefined, 'chat'), { task: null, taskFrom: null, steps: [], reply: null, error: null });
});

test('work the Lead sends into a chat is a hand-off, not the agent’s own reply', () => {
  const items = chatItems([
    { role: 'user', content: 'Diagnostic only', timestamp: 1 },
    {
      role: 'assistant',
      content: [{ type: 'text', text: 'Check GitHub access, change nothing.' }],
      timestamp: 2,
      provenance: { kind: 'inter_session', sourceSessionKey: 'agent:lead:main', sourceTool: 'sessions_send' },
      senderSession: { sessionKey: 'agent:lead:main', agentId: 'lead' },
    },
    { role: 'assistant', content: [{ type: 'text', text: 'Done: 3 open issues.' }], timestamp: 3 },
  ]);
  assert.deepEqual(
    items.map((item) => [item.kind, item.from ?? null]),
    [['user', null], ['handoff', 'lead'], ['agent', null]],
  );
  const detail = describeSession(items, 'chat');
  assert.equal(detail.task, 'Check GitHub access, change nothing.');
  assert.equal(detail.taskFrom, 'Lead');
  assert.equal(detail.reply, 'Done: 3 open issues.');
  const unknown = chatItems([{ role: 'assistant', content: 'x', provenance: { kind: 'inter_session' } }]);
  assert.equal(unknown[0].from, 'another agent');
  assert.equal(describeSession(unknown, 'chat').taskFrom, 'another agent');
});

test('the console may list sessions but still not change them', () => {
  assert.doesNotThrow(() => assertAllowedMethod('sessions.list'));
  for (const method of ['sessions.send', 'sessions.delete', 'sessions.patch', 'sessions.create', 'chat.abort']) {
    assert.throws(() => assertAllowedMethod(method), /may not call/);
  }
});
