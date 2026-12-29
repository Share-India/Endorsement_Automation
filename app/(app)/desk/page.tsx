import Link from 'next/link';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { StaffTable } from '@/components/staff-table';
import { Card, Empty, PageHead, Tile, Tiles } from '@/components/ui';
import { withCtx } from '@/lib/db';
import { fmtSince } from '@/lib/format';
import { counts, listEndorsements } from '@/lib/queries';
import { requirePage, STAFF } from '@/lib/session';

export const metadata = { title: 'Overview' };
const V = '/desk/endorsements?view=';
export default async function Page() {
  const { actor } = await requirePage(...STAFF);
  const d = await withCtx(actor, async (tx) => ({
    n: await counts(tx, ['today', 'with_insurer', 'processing', 'client', 'completed', 'rejected', 'overdue', 'review', 'unassigned', 'attention']), sent: (await tx.one(`SELECT count(*) n FROM endorsements WHERE sent_at IS NOT NULL`))!.n,
    urgent: await listEndorsements(tx, { view: 'attention', sort: 'updated' }), late: await listEndorsements(tx, { view: 'overdue', sort: 'pending', dir: 'asc' }), recent: await listEndorsements(tx, {}),
    mail: await tx.one(`SELECT count(*) FILTER (WHERE status IN ('failed','bounced')) bad, count(*) FILTER (WHERE status = 'queued' AND created_at < now() - interval '10 minutes') stuck FROM email_messages WHERE direction = 'out' AND kind <> 'notification'`), review: (await tx.one(`SELECT count(*) n FROM unmatched_emails WHERE state = 'open'`))!.n,
    insurers: await tx.all(`SELECT i.id, i.name, count(*) n, count(*) FILTER (WHERE e.sla_due_at < now() AND e.status <> 'info_required') late FROM endorsements e JOIN insurance_companies i ON i.id = e.insurer_id WHERE e.status NOT IN ('completed','rejected') GROUP BY i.id ORDER BY n DESC LIMIT 6`),
  }));
  const todo = ([[d.review, d.review === 1 ? 'email needs matching or confirmation' : 'emails need matching or confirmation', '/desk/review'], [d.n.review, d.n.review === 1 ? 'client reply to check and send on' : 'client replies to check and send on', V + 'review'], [d.mail!.bad, d.mail!.bad === 1 ? 'email failed or was returned' : 'emails failed or were returned', '/desk/emails?status=problem'], [d.mail!.stuck, d.mail!.stuck === 1 ? 'email has waited over 10 minutes' : 'emails have waited over 10 minutes', '/desk/emails?status=queued'], [d.n.unassigned, d.n.unassigned === 1 ? 'open request has no owner' : 'open requests have no owner', V + 'unassigned']] as [number, string, string][]).filter((x) => x[0]);
  return <><PageHead title="Overview" />
    <Tiles><Tile label="Total" value={d.n.total} href="/desk/endorsements" /><Tile label="New today" value={d.n.today} href={V + 'today'} /><Tile label="Sent to insurers" value={d.sent} href="/desk/emails" /><Tile label="Pending with insurers" value={d.n.with_insurer} href={V + 'with_insurer'} /><Tile label="Under process" value={d.n.processing} href={V + 'processing'} />
      <Tile label="Awaiting client" value={d.n.client} href={V + 'client'} tone="amber" /><Tile label="Overdue" value={d.n.overdue} href={V + 'overdue'} tone="red" /><Tile label="Completed" value={d.n.completed} href={V + 'completed'} tone="green" /><Tile label="Rejected" value={d.n.rejected} href={V + 'rejected'} /></Tiles>
    <div className="mb-6 grid grid-cols-1 gap-6 xl:grid-cols-3">
      <Card title="Needs a person" flush>{todo.length ? <ul className="divide-y divide-line">{todo.map(([n, l, h]) => <li key={l}><Link href={h} className="flex items-center gap-3 px-5 py-3 hover:bg-mist"><AlertTriangle size={17} className="shrink-0 text-warn" /><span><b className="tabular-nums">{n}</b> {l}</span></Link></li>)}</ul> : <p className="flex items-center gap-2 p-5 text-ok"><CheckCircle2 size={18} />Nothing is waiting for you.</p>}</Card>
      <Card title="Overdue the longest" flush>{d.late.rows.length ? <ul className="divide-y divide-line">{d.late.rows.slice(0, 5).map((e) => <li key={e.id}><Link href={`/endorsements/${e.id}`} className="flex justify-between gap-3 px-5 py-2.5 text-sm hover:bg-mist"><span className="min-w-0"><span className="block font-medium text-navy">{e.ref}</span><span className="block truncate text-soft">{e.org}, {e.insurer}</span></span><span className="shrink-0 font-medium text-bad">{fmtSince(e.sla_due_at)} late</span></Link></li>)}</ul> : <Empty title="Nothing is overdue" />}</Card>
      <Card title="Open by insurer" flush>{d.insurers.length ? <ul className="divide-y divide-line">{d.insurers.map((i) => <li key={i.id}><Link href={`/desk/endorsements?view=open&insurer=${i.id}`} className="flex justify-between gap-3 px-5 py-2.5 text-sm hover:bg-mist"><span className="truncate">{i.name}</span><span className="shrink-0 tabular-nums"><b>{i.n}</b>{i.late > 0 && <span className="ml-2 text-bad">{i.late} late</span>}</span></Link></li>)}</ul> : <Empty title="No open requests" />}</Card></div>
    <Card title="Latest requests" flush action={<Link href="/desk/endorsements" className="link text-sm">See all</Link>}>{d.recent.rows.length ? <StaffTable rows={d.recent.rows.slice(0, 8)} staff={[]} params={{}} /> : <Empty title="No requests yet">Requests appear here as soon as a client submits them.</Empty>}</Card></>;
}
