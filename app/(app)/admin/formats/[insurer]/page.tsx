import Link from 'next/link';
import { notFound } from 'next/navigation';
import { FormatManager, type FormatRow } from '@/components/format-manager';
import { PageHead } from '@/components/ui';
import { withCtx } from '@/lib/db';
import { SOURCES } from '@/lib/format-fields';
import { requirePage } from '@/lib/session';

export const metadata = { title: 'Formats' };
export default async function Page({ params }: { params: Promise<{ insurer: string }> }) {
  const { actor } = await requirePage('super_admin'), { insurer } = await params; if (!/^[0-9a-f-]{36}$/i.test(insurer)) notFound();
  const d = await withCtx(actor, async (tx) => ({ i: await tx.one('SELECT id, name, endorsement_email FROM insurance_companies WHERE id = $1', [insurer]),
    types: await tx.all<{ id: string; name: string }>(`SELECT id, name FROM endorsement_types t WHERE active AND (NOT EXISTS (SELECT 1 FROM insurance_company_types WHERE insurer_id = $1) OR EXISTS (SELECT 1 FROM insurance_company_types x WHERE x.insurer_id = $1 AND x.type_id = t.id)) ORDER BY sort, name`, [insurer]),
    formats: await tx.all<FormatRow>('SELECT id, type_id, version, file_name, kind, created_at::text, fields, jsonb_array_length(questions) asked FROM insurer_formats WHERE insurer_id = $1 AND active', [insurer]) }));
  if (!d.i) notFound();
  return <><p className="mb-1 text-sm"><Link className="link" href="/admin/insurers">Insurance companies</Link></p><PageHead title={`${d.i.name}: formats`} sub={`Clients fill in these forms. The completed file is emailed to ${d.i.endorsement_email || 'the company (no email address is set yet)'}.`} /><FormatManager insurerId={d.i.id} types={d.types} formats={d.formats} sources={SOURCES} /></>;
}
