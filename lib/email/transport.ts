// The mailbox connection. shareindia.co.in mail is hosted on a cPanel server (MX cp01.premierdc.in), so this uses SMTP and IMAP.
// For Google Workspace or Microsoft 365 the same code signs in with OAuth 2.0 when MAIL_OAUTH_* is set.
import nodemailer from 'nodemailer';
import MailComposer from 'nodemailer/lib/mail-composer';
import { ImapFlow } from 'imapflow';
import { env } from '../env';

export type Mail = { messageId: string; to: string[]; cc: string[]; subject: string; text: string; inReplyTo?: string; references?: string[]; attachments: { filename: string; content: Buffer; contentType: string }[]; automatic?: boolean };
/** retry: try again later. auth: the login was refused, so pause everything. unsure: the server may have accepted it, so a person must decide. fatal: the server refused the email. */
export class SendError extends Error { constructor(message: string, public kind: 'retry' | 'auth' | 'unsure' | 'fatal') { super(message); } }

let token: { value: string; until: number } | null = null;
async function accessToken() {
  const o = env.mail.oauth;
  if (!o.url) return null;
  if (token && token.until > Date.now()) return token.value;
  const r = await fetch(o.url, { method: 'POST', signal: AbortSignal.timeout(20_000), headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'refresh_token', client_id: o.id, client_secret: o.secret, refresh_token: o.refresh }) });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new SendError(`The mail provider refused the OAuth sign-in (${j.error || r.status}).`, 'auth');
  token = { value: j.access_token, until: Date.now() + (j.expires_in - 120) * 1000 };
  return token.value;
}
const escape = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const html = (t: string) => `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.55;color:#202b3c;white-space:pre-wrap">${escape(t).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1">$1</a>')}</div>`;

export async function sendMail(m: Mail): Promise<string> {
  const { host, port } = env.mail.smtp, local = env.mail.isLocal(host), redirect = env.mail.redirectAllTo, accessTok = await accessToken();
  const message: any = {
    from: { name: env.mail.fromName, address: env.mail.address }, to: redirect || m.to, cc: redirect ? [] : m.cc, subject: redirect ? `[TRIAL for ${m.to.join(', ')}] ${m.subject}` : m.subject, text: m.text, html: html(m.text),
    messageId: m.messageId, inReplyTo: m.inReplyTo || undefined, references: m.references?.length ? m.references : undefined, attachments: m.attachments, date: new Date(),
    headers: m.automatic ? { 'Auto-Submitted': 'auto-generated' } : {}, disableFileAccess: true, disableUrlAccess: true,
  };
  const raw = await new MailComposer(message).compile().build(); // built once, so the copy in Sent is identical
  const t = nodemailer.createTransport({ host, port, secure: port === 465, requireTLS: !local && port !== 465, ignoreTLS: local, connectionTimeout: 20_000, greetingTimeout: 15_000, socketTimeout: 60_000,
    auth: accessTok ? { type: 'OAuth2', user: env.mail.user, accessToken: accessTok } : { user: env.mail.user, pass: env.mail.password } } as any);
  // The main recipient goes first and on its own. If that is refused, nobody received anything and a retry is clean.
  const deliver = (to: string[]): Promise<any> => t.sendMail({ envelope: { from: env.mail.address, to }, raw });
  let info: any, ccProblem = '';
  try {
    info = await deliver(redirect ? [redirect] : m.to);
    if (!redirect && m.cc.length) await deliver(m.cc).then((r) => { if (r.rejected?.length) ccProblem = r.rejected.join(', '); }, (e) => { ccProblem = `${m.cc.join(', ')} (${String(e.response || e.message).slice(0, 150)})`; });
  }
  catch (e: any) {
    const msg = String(e.response || e.message).slice(0, 400), code = e.responseCode as number | undefined;
    if (e.code === 'EAUTH') throw new SendError(`The mail server refused the login: ${msg}`, 'auth');
    if (code) throw new SendError(msg, code >= 500 ? 'fatal' : 'retry');
    // No answer from the server. Before DATA nothing was handed over; during or after DATA it may have been.
    throw new SendError(msg, e.command === 'DATA' || (e.code === 'ETIMEDOUT' && e.command !== 'CONN') ? 'unsure' : 'retry');
  } finally { t.close(); }
  if (env.mail.saveSent) await withImap(async (c) => { const f = (await c.list()).find((x) => x.specialUse === '\\Sent'); if (f) await c.append(f.path, raw, ['\\Seen']); }).catch((e) => console.warn('Copy to Sent folder failed:', e.message));
  return String(info.response ?? '').slice(0, 300) + (ccProblem ? ` | CC not delivered: ${ccProblem}` : '');
}

export async function withImap<T>(fn: (c: ImapFlow) => Promise<T>): Promise<T> {
  const { host, port } = env.mail.imap, local = env.mail.isLocal(host), tok = await accessToken();
  const c = new ImapFlow({ host, port, secure: port === 993, doSTARTTLS: port === 993 || local ? undefined : true, auth: tok ? { user: env.mail.user, accessToken: tok } : { user: env.mail.user, pass: env.mail.password },
    logger: false, disableAutoIdle: true, connectionTimeout: 20_000, greetingTimeout: 15_000, socketTimeout: 90_000 });
  c.on('error', () => {}); // also rejected below; without a listener Node would stop the process
  try { await c.connect(); } catch (e: any) { try { c.close(); } catch {} throw new Error(e.authenticationFailed ? 'The mail server refused the login. Check MAIL_USER and MAIL_PASSWORD.' : `Could not connect to ${host}:${port} (${e.code || e.message}).`); }
  try { return await fn(c); } finally { await c.logout().catch(() => c.close()); }
}
