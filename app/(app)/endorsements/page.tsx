import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Download } from 'lucide-react';
import { ClientList } from '@/components/client-list';
import { Card, Empty, PageHead, Pager } from '@/components/ui';
import { withCtx } from '@/lib/db';
import { listEndorsements, type Filters } from '@/lib/queries';
import { requirePage } from '@/lib/session';

export const metadata = { title: 'My endorsements' };
const TABS = [['', 'All'], ['pending', 'Pending'], ['processing', 'Under process'], ['client', 'Need your reply'], ['completed', 'Completed'], ['rejected', 'Rejected']];
export default async function Page({ searchParams }: { searchParams: Promise<Filters> }) {
  const { user, actor } = await requirePage(), f = await searchParams;
  if (user.role !== 'client') redirect('/desk/endorsements');
  const d = await withCtx(actor, async (tx) => ({ ...(await listEndorsements(tx, f)), batches: await tx.all(`SELECT b.id, b.ref, b.valid_rows, t.name type, (SELECT count(*) FROM endorsements e WHERE e.batch_id = b.id AND e.status IN ('completed','rejected')) closed FROM endorsement_batches b JOIN endorsement_types t ON t.id = b.type_id ORDER BY b.created_at DESC LIMIT 6`) }));
  const q = new URLSearchParams(Object.entries(f).filter(([k, v]) => v && k !== 'page') as [string, string][]);
  return <><PageHead title="My endorsements"><a className="btn btn-ghost" href={`/api/export/endorsements?${q}`}><Download size={17} />Export to Excel</a></PageHead>
    <div className="mb-4 flex flex-wrap items-center gap-2"><nav aria-label="Filter by status" className="flex flex-wrap gap-1.5">{TABS.map(([v, l]) => <Link key={v} href={v ? `?view=${v}` : '?'} aria-current={(f.view ?? '') === v ? 'page' : undefined} className={`rounded-lg px-3 py-1.5 text-sm font-medium ${(f.view ?? '') === v ? 'bg-navy text-white' : 'border border-line bg-white text-soft hover:text-navy'}`}>{l}</Link>)}</nav>
      <form className="ml-auto w-full sm:w-72">{f.view && <input type="hidden" name="view" value={f.view} />}<input name="q" type="search" defaultValue={f.q} aria-label="Search" placeholder="Search reference, policy or name" className="input" /></form></div>
    <Card flush>{d.rows.length ? <ClientList rows={d.rows} /> : <Empty title="No requests found">{f.q || f.view ? 'Try another search or filter.' : <Link className="link" href="/new">Raise your first endorsement</Link>}</Empty>}<Pager {...d} params={f} /></Card>
    {d.batches.length > 0 && !f.view && !f.q && <Card title="Bulk uploads" flush className="mt-6"><ul className="divide-y divide-line">{d.batches.map((b) => <li key={b.id}><Link href={`/batches/${b.id}`} className="flex items-center justify-between gap-4 px-5 py-3.5 hover:bg-mist"><span><span className="block font-medium text-navy">{b.type}: {b.valid_rows} records</span><span className="text-sm text-soft">{b.ref}</span></span><span className="text-sm text-soft">{b.closed} of {b.valid_rows} finished</span></Link></li>)}</ul></Card>}</>;
}
