import { Download } from 'lucide-react';
import { FilterBar } from '@/components/filters';
import { StaffTable } from '@/components/staff-table';
import { Card, Empty, PageHead, Pager } from '@/components/ui';
import { config, withCtx } from '@/lib/db';
import { choices, listEndorsements, type Filters } from '@/lib/queries';
import { requirePage, STAFF } from '@/lib/session';

export const metadata = { title: 'Endorsements' };
export default async function Page({ searchParams }: { searchParams: Promise<Filters> }) {
  const { actor } = await requirePage(...STAFF), f = await searchParams;
  const d = await withCtx(actor, async (tx) => ({ ...(await listEndorsements(tx, f)), c: await choices(tx), policyTypes: (await config(tx)).policy_types }));
  const q = new URLSearchParams(Object.entries(f).filter(([k, v]) => v && k !== 'page') as [string, string][]);
  return <><PageHead title="Endorsements"><a className="btn btn-ghost" href={`/api/export/endorsements?${q}`}><Download size={17} />Export to Excel</a></PageHead><FilterBar params={f} {...d.c} policyTypes={d.policyTypes} search views />
    <Card flush>{d.rows.length ? <StaffTable key={q.toString() + d.page} rows={d.rows} staff={d.c.staff} params={f} /> : <Empty title="No endorsements match">Change or clear the filters.</Empty>}<Pager {...d} params={f} /></Card></>;
}
