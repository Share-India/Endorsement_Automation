import { route } from '@/lib/api';
import { withCtx } from '@/lib/db';

/** A short fingerprint of what this person can see. The pages ask for it every few seconds and reload when it changes. */
export const GET = route([], ({ actor }) => withCtx(actor, async (tx) => {
  const e = (await tx.one('SELECT count(*) n, max(updated_at) u FROM endorsements'))!, n = (await tx.one('SELECT count(*) FILTER (WHERE read_at IS NULL) unread, max(created_at) m FROM notifications WHERE user_id = $1', [actor.userId]))!;
  const r = actor.role === 'client' ? { n: 0 } : (await tx.one(`SELECT count(*) n FROM unmatched_emails WHERE state = 'open'`))!;
  return { version: [e.n, +(e.u ?? 0), n.unread, +(n.m ?? 0), r.n].join('-'), unread: n.unread };
}));
