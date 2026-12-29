import nodemailer from 'nodemailer';
import { env } from '../env';
import { withImap } from './transport';

/** Signs in to both servers without sending or changing anything. */
export async function checkMailbox() {
  const lines: { ok: boolean; text: string }[] = [], { host, port } = env.mail.smtp, local = env.mail.isLocal(host);
  if (!env.mail.oauth.url) {
    const t = nodemailer.createTransport({ host, port, secure: port === 465, requireTLS: !local && port !== 465, ignoreTLS: local, connectionTimeout: 15_000, greetingTimeout: 10_000, auth: { user: env.mail.user, pass: env.mail.password } });
    await t.verify().then(() => lines.push({ ok: true, text: `Sending works (${host}:${port})` }), (e) => lines.push({ ok: false, text: `Sending: ${e.code === 'EAUTH' ? 'the login was refused' : e.message}` })); t.close();
  }
  await withImap(async (c) => { const b = await c.mailboxOpen('INBOX', { readOnly: true }); lines.push({ ok: true, text: `Reading works (${env.mail.imap.host}:${env.mail.imap.port}, ${b.exists} emails in the inbox)` }); const s = (await c.list()).find((f) => f.specialUse === '\\Sent'); lines.push({ ok: !!s, text: s ? `Sent folder found: ${s.path}` : 'No Sent folder found. Sent emails will not be copied there.' }); }).catch((e) => lines.push({ ok: false, text: `Reading: ${e.message}` }));
  return lines;
}
