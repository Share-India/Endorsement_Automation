import Link from 'next/link';
import { EmailActions } from '@/components/staff-actions';
import { Card, Empty, PageHead, Pill } from '@/components/ui';
import { withCtx } from '@/lib/db';
import { fmtTime } from '@/lib/format';
import { requirePage, STAFF } from '@/lib/session';
import type { Tone } from '@/lib/status';

export const metadata = { title: 'Email log' };
const TABS: Record<string, [string, string]> = { '': ['All with insurers', `m.kind NOT IN ('notification','account')`], problem: ['Failed or returned', `m.status IN ('failed','bounced')`], queued: ['Waiting to be sent', `m.status IN ('queued','sending')`], in: ['Received', `m.direction = 'in'`], notification: ['Notifications', `m.kind = 'notification'`] };
const LOOK: Record<string, [string, Tone]> = { queued: ['Waiting', 'amber'], sending: ['Sending', 'amber'], sent: ['Sent', 'green'], failed: ['Failed', 'red'], bounced: ['Returned', 'red'], received: ['Received', 'blue'] };
export default async function Page({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { actor } = await requirePage(...STAFF), s = (await searchParams).status ?? '', tab = Object.hasOwn(TABS, s) ? s : '';
  const rows = await withCtx(actor, (tx) => tx.all(`SELECT m.id, m.direction, m.kind, m.subject, m.from_email, m.to_emails, m.status, m.attempts, m.last_error, m.next_attempt_at, m.client_visible, coalesce(m.occurred_at, m.created_at) at, (SELECT array_agg(json_build_object('id', e.id, 'ref', e.ref) ORDER BY e.ref) FROM email_message_endorsements l JOIN endorsements e ON e.id = l.endorsement_id WHERE l.email_id = m.id) refs FROM email_messages m WHERE ${TABS[tab][1]} ORDER BY m.created_at DESC LIMIT 200`));
  return <><PageHead title="Email log" sub="The latest 200 emails" /><nav aria-label="Filter" className="mb-4 flex flex-wrap gap-1.5">{Object.entries(TABS).map(([k, [l]]) => <Link key={k} href={k ? `?status=${k}` : '?'} aria-current={k === tab ? 'page' : undefined} className={`rounded-lg px-3 py-1.5 text-sm font-medium ${k === tab ? 'bg-navy text-white' : 'border border-line bg-white text-soft hover:text-navy'}`}>{l}</Link>)}</nav>
    <Card flush>{rows.length ? <div className="relative overflow-x-auto"><table className="w-full"><thead><tr>{['Time', 'Direction', 'Subject', 'From / to', 'Endorsement', 'Status'].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead><tbody>{rows.map((m) => <tr key={m.id}><td className="td whitespace-nowrap">{fmtTime(m.at)}</td><td className="td">{m.direction === 'in' ? 'Received' : 'Sent out'}</td><td className="td max-w-96">{m.subject}</td><td className="td break-all">{m.direction === 'in' ? m.from_email : m.to_emails.join(', ')}</td><td className="td whitespace-nowrap">{m.refs?.slice(0, 2).map((r: any) => <Link key={r.id} className="link block" href={`/endorsements/${r.id}`}>{r.ref}</Link>)}{m.refs?.length > 2 && <span className="text-soft">and {m.refs.length - 2} more</span>}</td>
      <td className="td min-w-48"><Pill tone={LOOK[m.status][1]}>{LOOK[m.status][0]}</Pill>{m.last_error && m.status !== 'sent' && <span className="mt-1 block text-[13px] text-bad">{m.last_error}</span>}{m.status === 'queued' && m.attempts > 0 && <span className="block text-[13px] text-soft">Attempt {m.attempts + 1} at {fmtTime(m.next_attempt_at)}</span>}{['failed', 'bounced'].includes(m.status) && m.kind !== 'account' && <EmailActions id={m.id} status={m.status} inbound={false} />}</td></tr>)}</tbody></table></div> : <Empty title="No emails here" />}</Card></>;
}
