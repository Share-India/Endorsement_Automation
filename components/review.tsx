'use client';
import { useState } from 'react';
import { Search } from 'lucide-react';
import { INFO_LABEL, STATUS_LABEL, type Status } from '@/lib/status';
import { api, Button, Field, useAction } from './client';
import { StatusBadge } from './ui';

type C = { id: string; ref: string; org: string; why?: string; status?: Status; type?: string; policy_number?: string };
export type ReviewItem = { emailId: string; kind: string; candidates: C[]; linked: C[]; status: Status | null; infoKind: string | null };
const CHOICES: Status[] = ['acknowledged', 'under_process', 'approved', 'completed', 'info_required', 'on_hold', 'rejected'];
export function ReviewForm({ item }: { item: ReviewItem }) {
  const { busy, run } = useAction(), confirm = item.kind === 'confirm_status';
  const [picked, setPicked] = useState<C[]>(confirm ? item.linked : []), [found, setFound] = useState<C[]>([]), [q, setQ] = useState(''), [status, setStatus] = useState<string>(item.status ?? ''), [kind, setKind] = useState(item.infoKind ?? 'information'), [visible, setVisible] = useState(true), [note, setNote] = useState(''), [searched, setSearched] = useState(false);
  const search = async () => { if (!q.trim()) return; await run(async () => { const r = await api(`/api/endorsements?q=${encodeURIComponent(q)}`, undefined, 'GET'); setFound(r.rows.slice(0, 10)); setSearched(true); }); };
  const toggle = (c: C) => setPicked(picked.some((x) => x.id === c.id) ? picked.filter((x) => x.id !== c.id) : [...picked, c]);
  const list = [...new Map([...picked, ...item.candidates, ...found].map((c) => [c.id, c])).values()];
  return <div className="space-y-4">
    <div><h3 className="mb-2">1. Which endorsement is this about?</h3>
      <form className="mb-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); search(); }}><input className="input" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Find an endorsement" placeholder="Reference, policy number or client" /><Button type="submit" kind="ghost" busy={busy}><Search size={16} />Find</Button></form>
      {list.length ? <ul className="max-h-64 divide-y divide-line overflow-auto rounded-lg border border-line">{list.map((c) => <li key={c.id}><label className="flex items-center gap-3 px-3 py-2 text-sm hover:bg-mist"><input type="checkbox" checked={picked.some((x) => x.id === c.id)} onChange={() => toggle(c)} /><span className="min-w-0 flex-1"><b className="text-navy">{c.ref}</b> {c.org}<span className="block text-soft">{[c.type, c.policy_number, c.why && `Matches by ${c.why}`].filter(Boolean).join(', ')}</span></span>{c.status && <StatusBadge status={c.status} />}</label></li>)}</ul> : <p className="text-sm text-soft">{searched ? 'Nothing found. Try the policy number or client name.' : 'No suggestion. Search for the endorsement above.'}</p>}</div>
    <div className="space-y-3"><h3>2. What does the email say?</h3><Field label="Status"><select className="input" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Do not change the status, only add the email</option>{CHOICES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}</select></Field>
      {status === 'info_required' && <Field label="What is needed"><select className="input" value={kind} onChange={(e) => setKind(e.target.value)}>{Object.entries(INFO_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>}
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={visible} onChange={(e) => setVisible(e.target.checked)} />The client can read this email</label>
      <Field label="Note for the client (optional)"><textarea className="input" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></Field></div>
    <div className="flex flex-wrap gap-2"><Button busy={busy} disabled={!picked.length} onClick={() => run(() => api(`/api/review/${item.emailId}`, { endorsementIds: picked.map((c) => c.id), status: status || null, ...(status === 'info_required' ? { infoKind: kind } : {}), visible, note: note || undefined }), 'Saved')}>{picked.length > 1 ? `Apply to ${picked.length} endorsements` : 'Save'}</Button>
      <Button kind="ghost" busy={busy} onClick={() => run(() => api(`/api/review/${item.emailId}`, { dismiss: true }), 'Removed from the queue')}>Not relevant</Button></div></div>;
}
