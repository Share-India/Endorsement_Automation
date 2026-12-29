'use client';
import Link from 'next/link';
import { useState } from 'react';
import { AlertTriangle, ArrowDown, ArrowUp } from 'lucide-react';
import { fmtDate, fmtSince, fmtTime } from '@/lib/format';
import type { EndorsementRow } from '@/lib/queries';
import { api, Button, useAction } from './client';
import { StatusBadge } from './ui';

const COLS = [['ref', 'Reference'], ['status', 'Status'], ['client', 'Client'], ['policy', 'Policy'], ['insurer', 'Insurer'], ['type', 'Type'], ['created', 'Submitted'], ['effective', 'Effective'], ['pending', 'Pending since'], ['assigned', 'Assigned to'], ['updated', 'Last updated']];
export function StaffTable({ rows, staff, params }: { rows: EndorsementRow[]; staff: { id: string; name: string }[]; params: Record<string, string | undefined> }) {
  const [sel, setSel] = useState<string[]>([]), [to, setTo] = useState(''), { busy, run } = useAction(), can = staff.length > 0;
  const sort = (k: string) => '?' + new URLSearchParams(Object.entries({ ...params, sort: k, dir: params.sort === k && params.dir !== 'asc' ? 'asc' : 'desc', page: undefined }).filter((x): x is [string, string] => !!x[1]));
  return <>{sel.length > 0 && <div className="flex flex-wrap items-center gap-3 border-b border-line bg-sky px-4 py-2.5 text-sm"><span className="font-medium">{sel.length} selected</span><select aria-label="Assign to" className="input min-h-8 w-56 py-1" value={to} onChange={(e) => setTo(e.target.value)}><option value="">Assign to</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
    <Button small busy={busy} disabled={!to} onClick={async () => { if (await run(() => api('/api/assign', { ids: sel, userId: to }), 'Assignment saved')) setSel([]); }}>Assign</Button><button type="button" className="link" onClick={() => setSel([])}>Clear</button></div>}
    <div className="relative overflow-x-auto"><table className="w-full"><thead><tr>{can && <th className="th w-8"><input type="checkbox" aria-label="Select all" checked={rows.length > 0 && sel.length === rows.length} onChange={(e) => setSel(e.target.checked ? rows.map((r) => r.id) : [])} /></th>}
      {COLS.map(([k, l]) => <th key={k} className="th" aria-sort={params.sort === k ? (params.dir === 'asc' ? 'ascending' : 'descending') : undefined}>{can ? <Link href={sort(k)} className="inline-flex items-center gap-1 hover:text-navy">{l}{params.sort === k && (params.dir === 'asc' ? <ArrowUp size={13} /> : <ArrowDown size={13} />)}</Link> : l}</th>)}</tr></thead>
      <tbody>{rows.map((e) => <tr key={e.id} className="hover:bg-mist/70">{can && <td className="td"><input type="checkbox" aria-label={`Select ${e.ref}`} checked={sel.includes(e.id)} onChange={(x) => setSel(x.target.checked ? [...sel, e.id] : sel.filter((s) => s !== e.id))} /></td>}
        <td className="td whitespace-nowrap"><Link className="link" href={`/endorsements/${e.id}`}>{e.ref}</Link>{e.attention && <span title={e.attention} className="ml-1.5 inline-block align-text-bottom text-bad"><AlertTriangle size={15} aria-label={e.attention} /></span>}</td><td className="td"><StatusBadge status={e.status} infoKind={e.info_kind} /></td><td className="td min-w-36 max-w-52">{e.org}</td><td className="td whitespace-nowrap">{e.policy_number}</td><td className="td min-w-40 max-w-48">{e.insurer}</td><td className="td min-w-36">{e.type}</td>
        <td className="td whitespace-nowrap">{fmtDate(e.created_at)}</td><td className="td whitespace-nowrap">{fmtDate(e.effective_date)}</td><td className={`td whitespace-nowrap ${e.overdue ? 'font-semibold text-bad' : ''}`}>{e.closed_at ? '-' : fmtSince(e.status_changed_at)}{e.overdue && ', overdue'}</td><td className="td whitespace-nowrap">{e.assignee ?? <span className="text-soft">Not assigned</span>}</td><td className="td whitespace-nowrap">{fmtTime(e.updated_at)}</td></tr>)}</tbody></table></div></>;
}
