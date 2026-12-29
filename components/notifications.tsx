'use client';
import { useRouter } from 'next/navigation';
import { api, Button, useAction } from './client';
import { Card, Empty, PageHead } from './ui';

type N = { id: string; title: string; body: string; link: string; read: boolean; at: string };
export function NotificationList({ rows }: { rows: N[] }) {
  const { busy, run } = useAction(), router = useRouter();
  const open = async (n: N) => { if (!n.read) await api('/api/notifications', { id: n.id }).catch(() => {}); router.push(n.link || '/'); router.refresh(); };
  return <><PageHead title="Notifications">{rows.some((r) => !r.read) && <Button kind="ghost" busy={busy} onClick={() => run(() => api('/api/notifications', {}))}>Mark all as read</Button>}</PageHead>
    <Card flush>{rows.length ? <ul className="divide-y divide-line">{rows.map((n) => <li key={n.id}><button type="button" onClick={() => open(n)} className="flex w-full gap-3 px-5 py-3.5 text-left hover:bg-mist">
      <span aria-label={n.read ? undefined : 'Unread'} className={`mt-2 size-2 shrink-0 rounded-full ${n.read ? 'bg-transparent' : 'bg-royal'}`} /><span className="min-w-0 flex-1"><span className={`block ${n.read ? '' : 'font-semibold text-navy'}`}>{n.title}</span>{n.body && <span className="line-clamp-2 block text-sm text-soft">{n.body}</span>}</span><span className="shrink-0 text-[13px] text-soft max-sm:hidden">{n.at}</span></button></li>)}</ul>
      : <Empty title="No notifications yet">Updates on endorsements will appear here.</Empty>}</Card></>;
}
