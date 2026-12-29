import { ArrowDownLeft, ArrowUpRight, Circle, Lock, MessageSquare } from 'lucide-react';
import type { Event } from '@/lib/queries';
import { fmtSize, fmtTime } from '@/lib/format';
import { STATUS_LABEL, type Status } from '@/lib/status';
import { EmailActions } from './staff-actions';
import { Empty, Pill } from './ui';

export function Timeline({ events, staff }: { events: Event[]; staff: boolean }) {
  if (!events.length) return <Empty title="Nothing has happened yet" />;
  return <ol className="relative space-y-6 before:absolute before:top-2 before:bottom-2 before:left-[13px] before:w-px before:bg-line">{events.map((e, i) => {
    const I = e.kind === 'comment' ? (e.internal ? Lock : MessageSquare) : e.kind === 'email' ? (e.direction === 'in' ? ArrowDownLeft : ArrowUpRight) : Circle;
    return <li key={i} className="relative flex gap-3.5"><span className={`relative grid size-7 shrink-0 place-items-center rounded-full border bg-white ${e.kind === 'email' && e.direction === 'in' ? 'border-brand text-brand' : 'border-line text-soft'}`}><I size={e.kind === 'status' ? 9 : 14} fill={e.kind === 'status' ? 'currentColor' : 'none'} /></span>
      <div className="min-w-0 flex-1"><p className="flex flex-wrap items-baseline gap-x-2"><span className="font-medium text-navy">{e.kind === 'status' ? `Status: ${STATUS_LABEL[e.title as Status]}` : e.title}</span><span className="text-[13px] text-soft">{[e.who, fmtTime(e.at)].filter(Boolean).join(', ')}</span>
        {staff && e.kind === 'email' && ['failed', 'bounced', 'queued', 'sending'].includes(e.emailStatus!) && <Pill tone={e.emailStatus === 'queued' || e.emailStatus === 'sending' ? 'amber' : 'red'}>{e.emailStatus === 'bounced' ? 'Returned' : e.emailStatus === 'failed' ? 'Failed' : 'Waiting to be sent'}</Pill>}</p>
        {e.detail?.error && <p className="mt-1 text-sm text-bad">{e.detail.error}</p>}
        {e.body && (staff && e.kind === 'email' && e.direction === 'out' ? <details className="mt-1 text-sm"><summary className="link">{e.detail?.subject}</summary>{e.detail?.cc?.length > 0 && <p className="mt-1 text-soft">CC: {e.detail!.cc.join(', ')}</p>}<p className="mt-1 rounded-lg bg-mist p-3 break-words whitespace-pre-wrap">{e.body}</p></details>
          : <p className={`mt-1 text-sm break-words whitespace-pre-wrap ${e.internal ? 'rounded-lg bg-warn-bg/70 p-3' : e.kind === 'status' ? 'text-soft' : 'rounded-lg bg-mist p-3'}`}>{e.body}</p>)}
        {staff && e.detail?.files?.length > 0 && <ul className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[13px]">{e.detail!.files.map((f: any) => <li key={f.id}>{f.blocked ? <span className="text-bad">{f.file_name} (blocked: unsafe or unknown file type)</span> : <a className="link" href={`/api/attachments/${f.id}`}>{f.file_name}</a>} <span className="text-soft">{fmtSize(f.size)}</span></li>)}</ul>}
        {staff && e.emailId && <EmailActions id={e.emailId} status={e.emailStatus!} inbound={e.direction === 'in'} visible={e.detail?.visible} />}</div></li>;
  })}</ol>;
}
