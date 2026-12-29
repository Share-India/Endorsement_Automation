import { route } from '@/lib/api';
import { withCtx } from '@/lib/db';

export const GET = route([], ({ actor }) => withCtx(actor, (tx) => tx.all('SELECT id, event, title, body, link, read_at, created_at FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 100', [actor.userId])));
/** Marks one notification, or all, as read. */
export const POST = route([], async ({ req, actor }) => { const { id } = await req.json(); await withCtx(actor, (tx) => tx.run('UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL AND ($2::uuid IS NULL OR id = $2)', [actor.userId, id ?? null])); });
