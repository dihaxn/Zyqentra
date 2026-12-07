import { loadActivity } from '../../../lib/team-data.mjs';
import { GatewayError, PageHeader } from '../../ui';
import { ActivityPanel } from './activity-panel';

export const dynamic = 'force-dynamic';

async function load() {
  try {
    return { agents: await loadActivity(), error: null, now: Date.now() };
  } catch (error) {
    return { agents: [], error: error instanceof Error ? error.message : String(error), now: Date.now() };
  }
}

export default async function ActivityPage() {
  const { agents, error, now } = await load();
  return (
    <main>
      <PageHeader
        title="Activity"
        description="What each agent is working on, including tasks the Lead handed out. Updates by itself."
      />
      <div className="px-4 py-6 sm:px-8">{error ? <GatewayError error={error} /> : <ActivityPanel initial={{ agents, now }} />}</div>
    </main>
  );
}
