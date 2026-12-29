import Link from 'next/link';
import { Card, Empty, PageHead } from '@/components/ui';
import { withCtx } from '@/lib/db';
import { requirePage, STAFF } from '@/lib/session';

export const metadata = { title: 'Clients' };
export default async function Page() {
  const { actor } = await requirePage(...STAFF);
  const rows = await withCtx(actor, (tx) => tx.all(`SELECT o.*, person_name(o.relationship_manager_id) manager, count(e.id) total, count(e.id) FILTER (WHERE e.status NOT IN ('completed','rejected')) open, count(e.id) FILTER (WHERE e.status = 'info_required') waiting, count(e.id) FILTER (WHERE e.status NOT IN ('completed','rejected','info_required') AND e.sla_due_at < now()) late,
    (SELECT count(*) FROM policies p WHERE p.org_id = o.id) policies FROM organisations o LEFT JOIN endorsements e ON e.org_id = o.id GROUP BY o.id ORDER BY open DESC, o.name`));
  const L = (id: string, n: number, view: string, bad = false) => n ? <Link className={`link ${bad ? 'text-bad' : ''}`} href={`/desk/endorsements?org=${id}${view && `&view=${view}`}`}>{n}</Link> : 0;
  return <><PageHead title="Clients" /><Card flush>{rows.length ? <div className="relative overflow-x-auto"><table className="w-full"><thead><tr>{['Client', 'Relationship manager', 'Contact', 'Policies', 'All requests', 'Open', 'Awaiting client', 'Overdue'].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead><tbody>{rows.map((o) => <tr key={o.id}><td className="td font-medium text-navy">{o.name}{!o.active && <span className="ml-2 text-soft">(inactive)</span>}</td><td className="td">{o.manager ?? <span className="text-soft">Not set</span>}</td><td className="td">{o.contact_email}<span className="block text-soft">{o.contact_phone}</span></td><td className="td">{o.policies}</td><td className="td">{L(o.id, o.total, '')}</td><td className="td">{L(o.id, o.open, 'open')}</td><td className="td">{L(o.id, o.waiting, 'client')}</td><td className="td">{L(o.id, o.late, 'overdue', true)}</td></tr>)}</tbody></table></div> : <Empty title="No clients yet">A super admin adds them under Organisations.</Empty>}</Card></>;
}
