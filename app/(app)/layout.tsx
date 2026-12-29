import type { ReactNode } from 'react';
import { redirect } from 'next/navigation';
import { Shell } from '@/components/shell';
import { withCtx } from '@/lib/db';
import { actorOf, currentUser } from '@/lib/session';

export default async function AppLayout({ children }: { children: ReactNode }) {
  const u = await currentUser(); if (!u) redirect('/login');
  const n = await withCtx(actorOf(u), async (tx) => ({ unread: (await tx.one('SELECT count(*) n FROM notifications WHERE user_id = $1 AND read_at IS NULL', [u.id]))!.n, review: u.role === 'client' ? 0 : (await tx.one(`SELECT count(*) n FROM unmatched_emails WHERE state = 'open'`))!.n }));
  return <Shell me={{ name: u.name, role: u.role, orgName: u.orgName }} unread={n.unread} review={n.review}>{children}</Shell>;
}
