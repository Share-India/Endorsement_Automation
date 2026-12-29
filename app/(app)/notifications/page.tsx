import { NotificationList } from '@/components/notifications';
import { withCtx } from '@/lib/db';
import { fmtTime } from '@/lib/format';
import { requirePage } from '@/lib/session';

export const metadata = { title: 'Notifications' };
export default async function Page() {
  const { actor } = await requirePage();
  const rows = await withCtx(actor, (tx) => tx.all('SELECT id, title, body, link, read_at, created_at FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 100', [actor.userId]));
  return <NotificationList rows={rows.map((r) => ({ id: r.id, title: r.title, body: r.body, link: r.link, read: !!r.read_at, at: fmtTime(r.created_at) }))} />;
}
