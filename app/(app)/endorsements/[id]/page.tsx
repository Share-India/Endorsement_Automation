import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AlertTriangle } from 'lucide-react';
import { Documents } from '@/components/documents';
import { ReplyForm } from '@/components/reply-form';
import { AssignSelect, SendNow, StaffActions } from '@/components/staff-actions';
import { Timeline } from '@/components/timeline';
import { Card, Facts, Pill, StatusBadge, Tracker } from '@/components/ui';
import { withCtx } from '@/lib/db';
import { showValue, type Field } from '@/lib/fields';
import { fmtDate, fmtSince, fmtTime } from '@/lib/format';
import { isOwn } from '@/lib/format-fields';
import { documentsOf, getEndorsement, timeline } from '@/lib/queries';
import { requirePage } from '@/lib/session';
import { INFO_LABEL, isClosed } from '@/lib/status';

export const metadata = { title: 'Endorsement' };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { user, actor } = await requirePage(), { id } = await params, staff = user.role !== 'client';
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const d = await withCtx(actor, async (tx) => {
    const e = await getEndorsement(tx, id); if (!e) return null;
    return { e, docs: await documentsOf(tx, id, e.batch_id), events: await timeline(tx, id, staff), people: staff ? await tx.all(`SELECT id, name FROM users WHERE role <> 'client' AND active ORDER BY name`) as { id: string; name: string }[] : [],
      queued: staff ? !!(await tx.one(`SELECT 1 FROM email_messages m JOIN email_message_endorsements l ON l.email_id = m.id WHERE l.endorsement_id = $1 AND m.kind IN ('request','batch_request')`, [id])) : true };
  });
  if (!d) notFound();
  const { e } = d, finals = d.docs.filter((x) => x.category === 'final_copy'), ask = e.status === 'info_required';
  const facts: [string, React.ReactNode][] = [...(staff ? [['Client', <Link key="c" className="link" href={`/desk/endorsements?org=${e.org_id}`}>{e.org}</Link>] as [string, React.ReactNode]] : []), ['Insurance company', e.insurer], ['Policy number', <span key="p">{e.policy_number}{staff && !e.policy_verified && <span className="ml-2"><Pill tone="amber">Not verified</Pill></span>}</span>], ['Policy type', e.policy_type], ['Insured name', e.insured_name], ['Effective date', fmtDate(e.effective_date)],
    ...(e.fields as Field[]).filter((f) => !isOwn(f.key)).map((f): [string, React.ReactNode] => [f.label, showValue(f, e.details[f.key])]), ...(e.remarks ? [['Remarks', e.remarks] as [string, string]] : []), ['Submitted', `${fmtTime(e.created_at)} by ${e.submitted_name}`], ...(e.batch_id ? [['Bulk upload', <Link key="b" className="link" href={`/batches/${e.batch_id}`}>{e.batch_ref}</Link>] as [string, React.ReactNode]] : [])];
  return <>
    <div className="mb-5 flex flex-wrap items-start justify-between gap-4"><div><p className="text-sm text-soft">{e.ref}</p><h1 className="text-2xl">{e.type}</h1></div><div className="flex flex-wrap items-center gap-2">{staff && e.overdue && <Pill tone="red">Overdue</Pill>}<StatusBadge status={e.status} infoKind={e.info_kind} /></div></div>
    {staff && e.attention && <p className="mb-5 flex items-center gap-2 rounded-card border border-bad/25 bg-bad-bg px-4 py-3 text-bad"><AlertTriangle size={18} className="shrink-0" />{e.attention}</p>}
    {staff ? <div className="mb-5 flex flex-wrap items-center gap-2">{!d.queued && <SendNow id={id} />}<StaffActions id={id} status={e.status} sent={!!e.sent_at} docs={d.docs.filter((x) => x.endorsement_id).map((x) => ({ id: x.id, file_name: x.file_name, category: x.category, forwarded_at: x.forwarded_at && String(x.forwarded_at) }))} /></div>
      : <Card className="mb-5"><Tracker status={e.status} infoKind={e.info_kind} /><p className="mt-5 text-center text-sm text-soft">Last updated {fmtTime(e.updated_at)}</p></Card>}
    {!staff && ask && <section className="mb-5 rounded-card border border-[#efcf94] bg-white"><div className="rounded-t-card bg-warn-bg px-5 py-4"><h2 className="flex items-center gap-2 text-lg text-warn"><AlertTriangle size={20} />{INFO_LABEL[e.info_kind ?? 'information']}</h2>{e.insurer_response && <><p className="mt-2 text-sm text-soft">The insurance company wrote:</p><p className="whitespace-pre-wrap">{e.insurer_response}</p></>}</div><div className="p-5"><ReplyForm key={String(e.status_changed_at)} id={id} needed /></div></section>}
    {!staff && finals.length > 0 && <section className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-card border border-ok/30 bg-ok-bg px-5 py-4"><div><h2 className="text-lg text-ok">Your endorsement copy is ready</h2><p className="text-sm">{finals[0].file_name}</p></div><a className="btn btn-primary" href={`/api/documents/${finals[0].id}`}>Download</a></section>}
    <div className={`grid grid-cols-1 gap-5 ${staff ? 'xl:grid-cols-[minmax(0,1fr)_360px]' : 'lg:grid-cols-[minmax(0,1fr)_360px]'}`}><div className="min-w-0 space-y-5">
      {!staff && !ask && e.insurer_response && <Card title="Response from the insurance company"><p className="whitespace-pre-wrap">{e.insurer_response}</p></Card>}
      <Card title="Request"><p className="mb-5 whitespace-pre-wrap">{e.description}</p><Facts items={facts} cols={3} /></Card>
      <Card title={staff ? 'Communication and history' : 'History'}><Timeline events={d.events} staff={staff} /></Card></div>
      <div className="min-w-0 space-y-5">{staff && <Card title="Handling"><div className="space-y-4"><div><span className="mb-1 block text-[13px] text-soft">Assigned to</span><AssignSelect id={id} value={e.assigned_to} staff={d.people} /></div>
        <Facts items={[['In this status for', fmtSince(e.status_changed_at)], [isClosed(e.status) ? 'Closed' : 'Due', isClosed(e.status) ? fmtTime(e.closed_at) : ask ? 'Paused, waiting for client' : fmtTime(e.sla_due_at)], ['Sent to insurer', fmtTime(e.sent_at)], ['First insurer reply', fmtTime(e.first_response_at)]]} /></div></Card>}
        <Card title="Documents" flush><Documents docs={d.docs} staff={staff} /></Card>{!staff && !ask && !isClosed(e.status) && <ReplyForm id={id} needed={false} />}</div></div></>;
}
