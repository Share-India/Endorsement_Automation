import { IntegrationActions } from '@/components/integration-actions';
import { Card, Facts, PageHead, Pill } from '@/components/ui';
import { withCtx } from '@/lib/db';
import { env } from '@/lib/env';
import { fmtTime } from '@/lib/format';
import { requirePage } from '@/lib/session';

export const metadata = { title: 'Integrations' };
export default async function Page() {
  const { actor } = await requirePage('super_admin');
  const { s, logs, q } = await withCtx(actor, async (tx) => ({ s: await tx.one('SELECT * FROM mailbox_state WHERE mailbox = $1', [env.mail.address]), logs: await tx.all('SELECT * FROM email_processing_logs ORDER BY id DESC LIMIT 40'), q: (await tx.one(`SELECT count(*) n FROM email_messages WHERE status = 'queued'`))!.n }));
  const m = env.mail, on = (ok: boolean, y = 'Set', n = 'Not set') => <Pill tone={ok ? 'green' : 'amber'}>{ok ? y : n}</Pill>;
  return <><PageHead title="Integrations" sub="Passwords and keys are set on the server in .env and are never shown here" /><div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
    <Card title="Mailbox" className="xl:col-span-2"><Facts cols={3} items={[['Address', m.address], ['Mode', on(m.live, 'Live', 'Off: emails wait in the queue')], ['Login', on(!!m.password || !!m.oauth.url, m.oauth.url ? 'OAuth 2.0' : 'Password set', 'Password not set')], ['Sending server', `${m.smtp.host || '-'}:${m.smtp.port}`], ['Reading server', `${m.imap.host || '-'}:${m.imap.port}`], ['Trial redirect', m.redirectAllTo ? <Pill key="r" tone="amber">All emails go to {m.redirectAllTo}</Pill> : 'Off'],
      ['Last email sent', fmtTime(s?.last_sent_at)], ['Inbox last read', fmtTime(s?.last_read_at)], ['Emails waiting', String(q)]]} />{(s?.last_send_error || s?.last_read_error) && <p className="mt-4 rounded-lg bg-bad-bg px-4 py-3 text-sm text-bad">{[s.last_send_error && `Sending: ${s.last_send_error}`, s.last_read_error && `Reading: ${s.last_read_error}`].filter(Boolean).join(' ')}</p>}<div className="mt-5"><IntegrationActions live={m.live} /></div></Card>
    <Card title="n8n"><Facts items={[['Access token', on(env.automationToken.length >= 32)], ['Address for workflows', `${env.appUrl}/api/automation/`]]} /><p className="mt-4 text-sm text-soft">Import the files from the n8n folder. The steps are in docs/N8N.md.</p></Card>
    <Card title="Gemini"><Facts items={[['Key', on(!!env.geminiKey)], ['Model', env.geminiModel]]} /><p className="mt-4 text-sm text-soft">Optional. Used only when the fixed rules cannot read an email. It never approves, completes or rejects.</p></Card>
    <Card title="Latest incoming emails" flush className="xl:col-span-2"><div className="relative overflow-x-auto"><table className="w-full"><thead><tr>{['Time', 'From', 'Result', 'Reason'].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead><tbody>{logs.map((l) => <tr key={l.id}><td className="td whitespace-nowrap">{fmtTime(l.created_at)}</td><td className="td">{l.detail.from ?? '-'}</td><td className="td">{l.outcome}</td><td className="td">{l.detail.reason ?? l.detail.error ?? ''}</td></tr>)}</tbody></table>{!logs.length && <p className="p-5 text-soft">No emails were read yet.</p>}</div></Card></div></>;
}
