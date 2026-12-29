'use client';
import { useState } from 'react';
import { api, Button, useAction } from './client';

const EVENTS: Record<string, string> = { submitted: 'Request submitted', sent: 'Sent to the insurer', info_required: 'Information required', response: 'Insurer replied', completed: 'Completed', rejected: 'Rejected', new: 'New request', email_sent: 'Email sent', email_failed: 'Email failed', client_reply: 'Client replied', overdue: 'Overdue', unmatched: 'Email needs review', acknowledged: 'Acknowledged', under_process: 'Under process', on_hold: 'On hold', approved: 'Approved' };
const LIST: Record<string, string[]> = { auto_apply_statuses: ['acknowledged', 'under_process', 'info_required', 'on_hold', 'approved', 'completed', 'rejected'], client_email_events: ['submitted', 'sent', 'info_required', 'response', 'completed', 'rejected'], staff_email_events: ['new', 'email_sent', 'email_failed', 'response', 'client_reply', 'overdue', 'unmatched'] };
export function WorkflowForm({ rows }: { rows: { key: string; value: any; label: string; help: string }[] }) {
  const { busy, run } = useAction(), [v, set] = useState<Record<string, any>>(Object.fromEntries(rows.map((r) => [r.key, r.value])));
  return <form onSubmit={(e) => { e.preventDefault(); run(() => api('/api/admin/config', { ...v, policy_types: v.policy_types.map((x: string) => x.trim()).filter(Boolean) }, 'PUT'), 'Rules saved'); }}><div className="card divide-y divide-line">{rows.map((r) => <div key={r.key} className="grid gap-3 p-5 md:grid-cols-[1fr_1.1fr]"><div><h2 id={r.key} className="text-[15px]">{r.label}</h2><p className="text-sm text-soft">{r.help}</p></div>
    <div className="self-center">{typeof r.value === 'boolean' ? <label className="flex items-center gap-2"><input type="checkbox" checked={v[r.key]} onChange={(e) => set({ ...v, [r.key]: e.target.checked })} />On</label>
      : LIST[r.key] ? <div role="group" aria-labelledby={r.key} className="grid gap-1.5 sm:grid-cols-2">{LIST[r.key].map((o) => <label key={o} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={v[r.key].includes(o)} onChange={(e) => set({ ...v, [r.key]: e.target.checked ? [...v[r.key], o] : v[r.key].filter((x: string) => x !== o) })} />{EVENTS[o]}</label>)}</div>
        : Array.isArray(r.value) ? <textarea aria-labelledby={r.key} className="input" rows={8} value={v[r.key].join('\n')} onChange={(e) => set({ ...v, [r.key]: e.target.value.split('\n') })} /> : <input aria-labelledby={r.key} className="input max-w-32" type="number" step="any" value={v[r.key]} onChange={(e) => set({ ...v, [r.key]: e.target.value })} />}</div></div>)}</div>
    <Button type="submit" busy={busy} className="mt-5">Save rules</Button></form>;
}
