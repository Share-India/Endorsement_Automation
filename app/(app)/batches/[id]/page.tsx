import { notFound } from 'next/navigation';
import { ClientList } from '@/components/client-list';
import { Documents } from '@/components/documents';
import { StaffTable } from '@/components/staff-table';
import { Card, Facts, PageHead } from '@/components/ui';
import { withCtx } from '@/lib/db';
import { fmtTime } from '@/lib/format';
import { listEndorsements } from '@/lib/queries';
import { requirePage } from '@/lib/session';
import { STATUS_LABEL, STATUSES } from '@/lib/status';

export const metadata = { title: 'Bulk upload' };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { user, actor } = await requirePage(), { id } = await params, staff = user.role !== 'client'; if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const d = await withCtx(actor, async (tx) => {
    const b = await tx.one(`SELECT b.*, o.name org, t.name type, p.policy_number, i.name insurer, person_name(b.submitted_by) who FROM endorsement_batches b JOIN organisations o ON o.id = b.org_id JOIN endorsement_types t ON t.id = b.type_id JOIN policies p ON p.id = b.policy_id JOIN insurer_directory i ON i.id = b.insurer_id WHERE b.id = $1`, [id]); if (!b) return null;
    return { b, rows: (await listEndorsements(tx, { q: b.ref, sort: 'ref', dir: 'asc' }, true)).rows, docs: await tx.all(`SELECT d.*, person_name(d.uploaded_by) uploader FROM endorsement_documents d WHERE batch_id = $1 AND endorsement_id IS NULL ORDER BY created_at`, [id]) };
  });
  if (!d) notFound(); const { b, rows } = d, closed = rows.filter((r) => ['completed', 'rejected'].includes(r.status)).length;
  return <><PageHead title={`${b.type}: ${b.valid_rows} records`} sub={b.ref} />
    <div className="mb-5 grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_360px]"><Card title="Bulk upload"><div className="mb-5"><div className="mb-1.5 flex justify-between text-sm"><span className="font-medium text-navy">{closed} of {rows.length} finished</span><span className="text-soft">{STATUSES.filter((s) => rows.some((r) => r.status === s)).map((s) => `${STATUS_LABEL[s]}: ${rows.filter((r) => r.status === s).length}`).join(', ')}</span></div><div className="h-2 overflow-hidden rounded-full bg-line"><div className="h-full bg-ok" style={{ width: `${(closed / Math.max(1, rows.length)) * 100}%` }} /></div></div>
      <Facts cols={3} items={[...(staff ? [['Client', b.org] as [string, string]] : []), ['Policy number', b.policy_number], ['Insurance company', b.insurer], ['Submitted', `${fmtTime(b.created_at)} by ${b.who}`], ['Records in file', `${b.total_rows}${b.total_rows > b.valid_rows ? `, ${b.total_rows - b.valid_rows} not submitted because of errors` : ''}`]]} /></Card><Card title="Documents" flush><Documents docs={d.docs} staff={staff} /></Card></div>
    <Card title="Records" flush>{staff ? <StaffTable rows={rows} staff={[]} params={{}} /> : <ClientList rows={rows} />}</Card></>;
}
