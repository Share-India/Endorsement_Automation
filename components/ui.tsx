import Link from 'next/link';
import type { ReactNode } from 'react';
import { AlertTriangle, Check, CheckCircle2, Clock, PauseCircle, Send, XCircle } from 'lucide-react';
import { INFO_LABEL, STAGE_OF, STAGES, STATUS_LABEL, STATUS_TONE, type Status, type Tone } from '@/lib/status';

const TONE: Record<Tone, string> = { blue: 'bg-sky text-royal-dark', amber: 'bg-warn-bg text-warn', green: 'bg-ok-bg text-ok', red: 'bg-bad-bg text-bad', grey: 'bg-[#eceff4] text-[#42506a]' };
export const Pill = ({ tone, children }: { tone: Tone; children: ReactNode }) => <span className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[13px] font-medium whitespace-nowrap ${TONE[tone]}`}>{children}</span>;
export function StatusBadge({ status, infoKind }: { status: Status; infoKind?: string | null }) {
  const I = status === 'completed' || status === 'approved' ? CheckCircle2 : status === 'rejected' ? XCircle : status === 'info_required' ? AlertTriangle : status === 'on_hold' ? PauseCircle : status === 'submitted' || status === 'sent' ? Send : Clock;
  return <Pill tone={STATUS_TONE[status]}><I size={14} aria-hidden />{status === 'info_required' && infoKind ? INFO_LABEL[infoKind] : STATUS_LABEL[status]}</Pill>;
}
export function PageHead({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) {
  return <div className="mb-5 flex flex-wrap items-end justify-between gap-3"><div><h1 className="text-2xl">{title}</h1>{sub && <p className="mt-0.5 text-soft">{sub}</p>}</div>{children && <div className="flex flex-wrap gap-2">{children}</div>}</div>;
}
export const Card = ({ title, action, children, className = '', flush }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; flush?: boolean }) => <section className={`card ${className}`}>
  {title && <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3"><h2 className="text-base">{title}</h2>{action}</div>}<div className={flush ? '' : 'p-5'}>{children}</div></section>;
export const Empty = ({ title, children }: { title: string; children?: ReactNode }) => <div className="px-5 py-10 text-center"><p className="font-medium text-navy">{title}</p>{children && <div className="mt-1 text-sm text-soft">{children}</div>}</div>;
export function Facts({ items, cols = 2 }: { items: [string, ReactNode][]; cols?: 2 | 3 }) {
  return <dl className={`grid gap-x-6 gap-y-4 sm:grid-cols-2 ${cols === 3 ? 'xl:grid-cols-3' : ''}`}>{items.map(([k, v]) => <div key={k} className="min-w-0"><dt className="text-[13px] text-soft">{k}</dt><dd className="font-medium break-words whitespace-pre-line text-ink">{v || '-'}</dd></div>)}</dl>;
}
/** The client's progress tracker: five steps, with a clear mark where the request is waiting or was refused. */
export function Tracker({ status, infoKind }: { status: Status; infoKind?: string | null }) {
  const at = STAGE_OF[status], waiting = status === 'info_required' || status === 'on_hold', bad = status === 'rejected';
  return <ol className="flex flex-col gap-0 sm:flex-row" aria-label={`Progress: ${STATUS_LABEL[status]}`}>{STAGES.map((s, i) => {
    const done = i < at || status === 'completed', here = i === at && !done;
    const label = i === 4 && bad ? 'Rejected' : i === 3 && here ? (status === 'info_required' ? INFO_LABEL[infoKind ?? 'information'] : STATUS_LABEL[status]) : s;
    const dot = here && bad ? 'bg-bad text-white' : here && waiting ? 'bg-[#e39a1c] text-navy' : here ? 'bg-royal text-white' : done ? 'bg-ok text-white' : 'bg-[#e3e8ef] text-soft';
    return <li key={s} aria-current={here ? 'step' : undefined} className="relative flex flex-1 gap-3 pb-5 last:pb-0 sm:flex-col sm:items-center sm:gap-2 sm:pb-0 sm:text-center">
      {i > 0 && <span aria-hidden className={`absolute bg-current max-sm:-top-5 max-sm:left-[15px] max-sm:h-5 max-sm:w-0.5 sm:top-[15px] sm:right-1/2 sm:h-0.5 sm:w-full ${i <= at ? 'text-ok' : 'text-line'}`} />}
      <span className={`relative z-[1] grid size-8 shrink-0 place-items-center rounded-full text-sm font-semibold ${dot}`}>{done ? <Check size={17} /> : here && bad ? <XCircle size={17} /> : here && waiting ? <AlertTriangle size={16} /> : i + 1}</span>
      <span className={`max-w-36 text-sm max-sm:pt-1 ${here ? 'font-semibold text-navy' : done ? 'text-ink' : 'text-soft'}`}>{label}</span></li>;
  })}</ol>;
}
export function Tile({ label, value, href, tone }: { label: string; value: number; href: string; tone?: 'amber' | 'red' | 'green' }) {
  const c = !value ? 'text-navy' : tone === 'amber' ? 'text-warn' : tone === 'red' ? 'text-bad' : tone === 'green' ? 'text-ok' : 'text-navy';
  return <Link href={href} className="group flex-[1_1_135px] bg-white px-4 py-3.5 hover:bg-sky/50"><div className={`text-[26px] leading-tight font-semibold tabular-nums ${c}`}>{value.toLocaleString('en-IN')}</div><div className="mt-0.5 text-[13px] text-soft group-hover:text-royal-dark">{label}</div></Link>;
}
/** Figures share one bordered strip, so they read as one set of numbers. */
export const Tiles = ({ children }: { children: ReactNode }) => <div className="mb-6 flex flex-wrap gap-px overflow-hidden rounded-card border border-line bg-line">{children}</div>;
export function Pager({ page, pages, total, params }: { page: number; pages: number; total: number; params: Record<string, string | undefined> }) {
  const to = (p: number) => '?' + new URLSearchParams(Object.entries({ ...params, page: String(p) }).filter((x): x is [string, string] => !!x[1]));
  return <div className="flex items-center justify-between gap-3 border-t border-line px-4 py-3 text-sm text-soft"><span>{total.toLocaleString('en-IN')} {total === 1 ? 'record' : 'records'}{pages > 1 && `, page ${page} of ${pages}`}</span>
    {pages > 1 && <span className="flex gap-2">{page > 1 && <Link className="btn btn-ghost btn-sm" href={to(page - 1)}>Previous</Link>}{page < pages && <Link className="btn btn-ghost btn-sm" href={to(page + 1)}>Next</Link>}</span>}</div>;
}
