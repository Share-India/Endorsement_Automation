import Link from 'next/link';
import { ReviewForm } from '@/components/review';
import { Card, Empty, PageHead, Pill } from '@/components/ui';
import { withCtx } from '@/lib/db';
import { fmtSize, fmtTime } from '@/lib/format';
import { requirePage, STAFF } from '@/lib/session';
import { STATUS_LABEL, type Status } from '@/lib/status';

export const metadata = { title: 'Email review' };
export default async function Page({ searchParams }: { searchParams: Promise<{ id?: string; state?: string }> }) {
  const { actor } = await requirePage(...STAFF), p = await searchParams, done = p.state === 'done';
  const d = await withCtx(actor, async (tx) => {
    const rows = await tx.all(`SELECT r.*, m.from_email, m.subject, m.clean_text, m.body_text, m.occurred_at, i.name insurer, person_name(r.resolved_by) who FROM unmatched_emails r JOIN email_messages m ON m.id = r.email_id LEFT JOIN insurance_companies i ON i.id = m.insurer_id WHERE ${done ? `r.state <> 'open'` : `r.state = 'open'`} ORDER BY r.created_at DESC LIMIT 100`);
    const cur = rows.find((r) => r.email_id === p.id) ?? rows[0]; if (!cur) return { rows, cur: null, files: [], linked: [] };
    return { rows, cur, files: await tx.all('SELECT id, file_name, size, blocked FROM email_attachments WHERE email_id = $1', [cur.email_id]), linked: await tx.all(`SELECT e.id, e.ref, o.name org, e.status, t.name type FROM email_message_endorsements l JOIN endorsements e ON e.id = l.endorsement_id JOIN organisations o ON o.id = e.org_id JOIN endorsement_types t ON t.id = e.type_id WHERE l.email_id = $1`, [cur.email_id]) };
  });
  const { cur } = d;
  return <><PageHead title="Email review" sub="Insurer emails that need a person before anything is updated"><Link href={done ? '?' : '?state=done'} className="btn btn-ghost">{done ? 'Show open emails' : 'Show handled emails'}</Link></PageHead>
    {!cur ? <Card><Empty title={done ? 'No handled emails yet' : 'No emails are waiting'}>Emails that cannot be matched with certainty will appear here.</Empty></Card> : <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[280px_minmax(0,1fr)_380px]">
      <Card flush><ul className="max-h-[75vh] divide-y divide-line overflow-auto">{d.rows.map((r) => <li key={r.id}><Link href={`?${done ? 'state=done&' : ''}id=${r.email_id}`} aria-current={r.id === cur.id ? 'true' : undefined} className={`block px-4 py-3 ${r.id === cur.id ? 'bg-sky' : 'hover:bg-mist'}`}><span className="block truncate text-sm font-semibold text-navy">{r.subject || '(no subject)'}</span><span className="block truncate text-[13px] text-soft">{r.insurer ?? r.from_email}, {fmtTime(r.occurred_at)}</span><span className="mt-1 block"><Pill tone={r.kind === 'unmatched' ? 'amber' : 'blue'}>{r.kind === 'unmatched' ? 'Not matched' : 'Confirm status'}</Pill></span></Link></li>)}</ul></Card>
      <Card><p className="mb-4 rounded-lg bg-warn-bg px-4 py-3 text-sm text-warn"><b>Why it is here:</b> {cur.reason}</p><h2 className="text-lg">{cur.subject || '(no subject)'}</h2><p className="mt-1 text-sm text-soft">From {cur.from_email}{cur.insurer && ` (${cur.insurer})`}, {fmtTime(cur.occurred_at)}</p>
        <p className="mt-4 break-words whitespace-pre-wrap">{cur.clean_text || '(no new text)'}</p>{d.files.length > 0 && <ul className="mt-4 space-y-1 border-t border-line pt-3 text-sm">{d.files.map((f) => <li key={f.id}>{f.blocked ? <span className="text-bad">{f.file_name} (blocked: unsafe or unknown file type)</span> : <a className="link" href={`/api/attachments/${f.id}`}>{f.file_name}</a>} <span className="text-soft">{fmtSize(f.size)}</span></li>)}</ul>}
        {cur.body_text !== cur.clean_text && <details className="mt-4 text-sm"><summary className="link">Show the full email with history</summary><p className="mt-2 max-h-80 overflow-auto rounded-lg bg-mist p-3 break-words whitespace-pre-wrap">{cur.body_text}</p></details>}</Card>
      <Card>{done ? <p>{cur.state === 'dismissed' ? 'Marked as not relevant' : 'Linked'} by {cur.who}, {fmtTime(cur.resolved_at)}.{d.linked.map((l) => <Link key={l.id} className="link mt-2 block" href={`/endorsements/${l.id}`}>{l.ref}, {l.org}</Link>)}</p>
        : <>{cur.suggested_status && <p className="mb-4 text-sm text-soft">Suggested by {cur.suggestion_source === 'ai' ? 'AI' : 'the fixed rules'}: <b className="text-ink">{STATUS_LABEL[cur.suggested_status as Status]}</b> ({Math.round(cur.confidence * 100)}% sure)</p>}<ReviewForm key={cur.id} item={{ emailId: cur.email_id, kind: cur.kind, candidates: cur.candidates, linked: d.linked as any, status: cur.suggested_status, infoKind: cur.suggested_info_kind }} /></>}</Card></div>}</>;
}
