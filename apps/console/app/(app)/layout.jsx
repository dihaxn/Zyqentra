import { Shell } from './shell';
import { shellStatus } from './shell-actions';

export default async function AppLayout({ children }) {
  const initial = await shellStatus().catch(() => null);
  return <Shell initial={initial}>{children}</Shell>;
}
