import { Download } from 'lucide-react';
import { Card, PageHead } from '@/components/ui';
import { withCtx } from '@/lib/db';
import type { Field } from '@/lib/fields';
import { fmtTime } from '@/lib/format';
import { requirePage } from '@/lib/session';

export const metadata = { title: 'Bulk templates' };
export default async function Page() {
  const { actor } = await requirePage('super_admin');
  const rows = await withCtx(actor, (tx) => tx.all(`SELECT b.*, t.name, t.bulk_enabled AND t.active usable FROM bulk_upload_templates b JOIN endorsement_types t ON t.id = b.type_id WHERE b.active ORDER BY t.sort, t.name`));
  return <><PageHead title="Bulk templates" sub="Made from the fields of each endorsement type. Edit the type to change its template." /><Card flush><div className="relative overflow-x-auto"><table className="w-full"><thead><tr>{['Endorsement type', 'Version', 'Columns', 'Since', ''].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead><tbody>{rows.map((r) => <tr key={r.id}><td className="td font-medium text-navy">{r.name}</td><td className="td">{r.version}</td><td className="td">{['Effective Date', ...r.columns.map((f: Field) => f.label), 'Remarks'].join(', ')}</td><td className="td whitespace-nowrap">{fmtTime(r.created_at)}</td><td className="td text-right">{r.usable ? <a className="btn btn-ghost btn-sm" href={`/api/bulk/${r.type_id}`}><Download size={14} />Download</a> : <span className="text-soft">Bulk upload is off</span>}</td></tr>)}</tbody></table></div></Card></>;
}
