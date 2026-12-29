import Link from 'next/link';
import { redirect } from 'next/navigation';
import { AlertTriangle, ArrowRight } from 'lucide-react';
import { ClientList } from '@/components/client-list';
import { Card, Empty, PageHead, Tile, Tiles } from '@/components/ui';
import { withCtx } from '@/lib/db';
import { fmtSince, fmtTime } from '@/lib/format';
import { counts, listEndorsements } from '@/lib/queries';
import { requirePage } from '@/lib/session';
import { INFO_LABEL, STATUS_LABEL, type Status } from '@/lib/status';

export default async function Home() {
  const { user, actor } = await requirePage();
  if (user.role !== 'client') redirect('/desk');
  const d = await withCtx(actor, async (tx) => ({
    n: await counts(tx, ['pending', 'processing', 'client', 'completed', 'rejected']), recent: await listEndorsements(tx, { sort: 'created' }), ask: await listEndorsements(tx, { view: 'client', sort: 'pending', dir: 'asc' }, true),
    feed: await tx.all(`SELECT h.id, h.to_status, h.created_at, e.id eid, e.ref FROM endorsement_status_history h JOIN endorsements e ON e.id = h.endorsement_id ORDER BY h.id DESC LIMIT 7`),
  }));
  return <>
    <PageHead title={`Welcome, ${user.name.split(' ')[0]}`} sub={user.orgName} />
    {d.ask.rows.length > 0 && <section className="mb-6 rounded-card border border-[#efcf94] bg-warn-bg p-5"><h2 className="flex items-center gap-2 text-lg text-warn"><AlertTriangle size={20} />{d.ask.rows.length === 1 ? 'One request needs your reply' : `${d.ask.rows.length} requests need your reply`}</h2>
      <ul className="mt-3 divide-y divide-[#efcf94]">{d.ask.rows.slice(0, 5).map((e) => <li key={e.id}><Link href={`/endorsements/${e.id}`} className="flex items-center gap-4 py-3 hover:underline"><span className="min-w-0 flex-1"><span className="block font-semibold text-navy">{e.type}: {INFO_LABEL[e.info_kind ?? 'information']}</span><span className="line-clamp-1 block text-sm">{e.insurer_response || e.description}</span></span><span className="shrink-0 text-sm text-warn max-sm:hidden">Waiting {fmtSince(e.status_changed_at)}</span><ArrowRight size={18} className="shrink-0" /></Link></li>)}</ul></section>}
    <Tiles><Tile label="All requests" value={d.n.total} href="/endorsements" /><Tile label="Pending" value={d.n.pending} href="/endorsements?view=pending" /><Tile label="Under process" value={d.n.processing} href="/endorsements?view=processing" />
      <Tile label="Need your reply" value={d.n.client} href="/endorsements?view=client" tone="amber" /><Tile label="Completed" value={d.n.completed} href="/endorsements?view=completed" tone="green" /><Tile label="Rejected" value={d.n.rejected} href="/endorsements?view=rejected" tone="red" /></Tiles>
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
      <Card title="Recent requests" flush action={<Link href="/endorsements" className="link text-sm">See all</Link>}>{d.recent.rows.length ? <ClientList rows={d.recent.rows.slice(0, 6)} /> : <Empty title="You have no requests yet"><Link href="/new" className="link">Raise your first endorsement</Link></Empty>}</Card>
      <Card title="Latest updates" className="self-start">{d.feed.length ? <ul className="space-y-3.5">{d.feed.map((f) => <li key={f.id} className="text-sm"><Link href={`/endorsements/${f.eid}`} className="font-medium text-navy hover:underline">{STATUS_LABEL[f.to_status as Status]}</Link><span className="block text-soft">{f.ref}<br />{fmtTime(f.created_at)}</span></li>)}</ul> : <p className="text-sm text-soft">Nothing yet.</p>}</Card>
    </div></>;
}
